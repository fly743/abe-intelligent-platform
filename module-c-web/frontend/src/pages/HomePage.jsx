import { useEffect, useMemo, useRef, useState } from 'react'
import { abeApi } from '../api/abeApi.js'
import { caApi } from '../api/caApi.js'
import { Card, CodeBlock, EmptyState, JsonBlock, Loading, ResultBanner, Badge, Markdown } from '../components/ui.jsx'
import { useChatState, setChatState, resetChat, loadChatForEntry, captureChatScope, useRevealedText, setRevealedText } from '../store/chatStore.js'
import { recordWorkbenchEvidence } from '../store/evidenceStore.js'
import { classifyError, effectiveFeatureState, featureState, normalizeExecution, redactSensitive } from '../lib/status.js'
import { flattenPolicyAttributes, parsePolicyTree } from '../lib/policyTree.js'
import { taskType, taskLabel, privateOperation, operationSummary, executionSummary, assistantReply, executionReply } from '../lib/taskSummary.js'

const EXAMPLES = [
  '什么是 ABE？它和传统对称加密、公钥加密有什么区别？',
  'CP-ABE 和 KP-ABE 的适用边界有什么不同？',
  'ABE 属性撤销的常见问题有哪些？',
  'ABE 在医疗数据共享中的工程实现流程是什么？',
  '帮我生成 student AND xidian 的 ABE 加密代码并实际运行验证',
  '策略为 (role_doctor AND hospital_a) OR role_admin，用户只有 role_nurse 和 hospital_a，能否访问？',
  '演示 ABE 密钥生成、加密、授权判断和解密的完整流程'
]

const FLOW = ['自然语言需求', 'A 知识问答 / 策略解析', '注册中心属性', 'B 任务生成', '执行与验证', '结果汇总']

const WELCOME = {
  id: 'welcome',
  role: 'assistant',
  content: '你好，我是 ABE 多插件联动工作台。已从 DeepSeek Harness 进入本次工作台会话，可以直接在下方继续描述需求，系统会按已启用的问答、代码生成与验证插件完成联动，并展示问答、访问策略、生成代码、加解密流程和运行结果。'
}

const DIRECT_WELCOME = {
  id: 'direct-welcome',
  role: 'assistant',
  content: '已通过 Harness 工作台入口直接进入。无需再发送“调用工作台”，请直接在下方输入具体问题或代码生成需求，提交后系统会联动 A/B 插件并在右侧展示访问策略、代码与运行结果。'
}

const PLUGIN_GUIDES = [
  {
    key: 'A',
    title: 'ABE 知识问答插件',
    text: '基于项目 ABE 知识库，回答 ABE 基础概念、CP-ABE/KP-ABE/MA-ABE 方案对比、访问策略与加解密原理、属性撤销、工程实现及医疗应用流程，答案附引用来源，资料未覆盖时明确拒答；不判断系统运行状态，也不执行代码生成与验证。',
    tone: 'a'
  },
  {
    key: 'B',
    title: 'ABE 代码生成与验证插件',
    text: '通过 DSH 对话发起文本加密发布、已有密文解密或完整代码验证，生成 Java 示例代码，并使用当前账号的真实授权属性执行。',
    tone: 'b'
  }
]

function normalizePlan(plan) {
  if (!plan) return null
  if (typeof plan === 'string') return { policy: plan, explanation: '' }
  const policy = plan.policy || plan.expression || plan.accessPolicy || plan.strategy || plan.policyExpression || ''
  const explanation = plan.explanation || plan.reason || plan.description || plan.summary || ''
  const participants = plan.attributes || plan.users || plan.participants || null
  return { policy: typeof policy === 'string' ? policy : JSON.stringify(policy), explanation, participants }
}

function pluginStateLabel(state) {
  if (state === 'enabled') return '已启用'
  if (state === 'disabled') return '已禁用'
  if (state === 'not_loaded') return '未装载'
  if (state === 'offline') return '离线'
  if (state === 'online') return '在线'
  return '未就绪'
}

export default function HomePage({ status, onNavigate }) {
  const chat = useChatState()
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState('')
  const [attributes, setAttributes] = useState(null)
  const [attrError, setAttrError] = useState('')
  const [attrBusy, setAttrBusy] = useState(false)
  const [runSnapshot, setRunSnapshot] = useState(null)
  const [runLoading, setRunLoading] = useState(false)
  const [runError, setRunError] = useState('')
  const bottomRef = useRef(null)
  const runId = useMemo(() => new URLSearchParams(window.location.search).get('runId') || '', [])
  const linkedTaskId = useMemo(() => new URLSearchParams(window.location.search).get('task') || '', [])
  const directEntry = useMemo(() => new URLSearchParams(window.location.search).get('entry') === 'workbench', [])
  const hasEntry = !!(runId || linkedTaskId || directEntry)
  const [entryReady, setEntryReady] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const revealed = useRevealedText()
  const setRevealed = setRevealedText
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const executionInFlight = useRef(false)
  const canOperate = hasEntry && entryReady && !runLoading && !runError
  const latest = canOperate ? (chat.latest || runSnapshot?.result || null) : null

  const orchState = effectiveFeatureState(status, 'dispatch')
  const qaState = effectiveFeatureState(status, 'qa')
  const codegenState = effectiveFeatureState(status, 'codegen')
  const registryState = featureState(status, 'registry')
  const modelState = featureState(status, 'model')
  const modelWorkbenchEnabled = status?.model?.workbenchEnabled !== false
  const orchEnabled = orchState === 'online' || orchState === 'enabled'
  const qaEnabled = qaState === 'online' || qaState === 'enabled'
  const codegenEnabled = codegenState === 'online' || codegenState === 'enabled'
  const registryEnabled = registryState === 'online'
  // 模型插件在线且 C 工作台开关未关闭才允许提交；从 Harness 链接带入 runId 后可继续操作。
  const modelEnabled = modelState === 'online' && modelWorkbenchEnabled
  const sending = !!busy
  const inputDisabled = !canOperate || sending || !orchEnabled || !modelEnabled || (!qaEnabled && !codegenEnabled)

  let entryBanner = null
  if (modelState === 'unknown' || orchState === 'unknown') {
    entryBanner = {
      title: '正在读取插件状态',
      desc: '请稍候，状态同步后将自动启用或禁用工作台入口。'
    }
  } else if (modelState === 'disabled') {
    entryBanner = {
      title: 'DeepSeek 模型插件已关闭',
      desc: '上游健康状态明确报告 DeepSeek 模型插件已关闭，自然语言输入、示例问题、提交按钮和模型相关入口已禁用。'
    }
  } else if (modelState === 'offline') {
    entryBanner = {
      title: 'DeepSeek 模型插件离线',
      desc: '模型插件当前不可用，工作台输入已禁用，请在系统状态页查看上游健康状态。'
    }
  } else if (modelState === 'online' && !modelWorkbenchEnabled) {
    entryBanner = {
      title: 'C 工作台模型调用已关闭',
      desc: 'DeepSeek 模型插件本身在线，但 C 工作台配置了 abe.model.enabled=false，已禁用自然语言输入、示例问题和提交按钮；该开关不会改变插件在线状态。'
    }
  } else if (!orchEnabled) {
    entryBanner = {
      title: orchState === 'disabled' ? '多插件编排网关已关闭' : '多插件编排网关离线',
      desc: '当前不能发起自然语言联动请求，请先启动 8090 编排网关。'
    }
  } else if (!qaEnabled && !codegenEnabled) {
    entryBanner = {
      title: 'A/B 插件均不可用',
      desc: '知识问答与代码生成入口均不可用，工作台暂不能提交请求。'
    }
  }

  const messages = runLoading
    ? [{ id: 'run-loading', role: 'assistant', loading: true, content: '' }]
    : (canOperate && chat.messages?.length ? chat.messages : directEntry ? [DIRECT_WELCOME] : [WELCOME])

  if (!hasEntry) {
    entryBanner = {
      title: '等待从 Harness 工作台插件进入',
      desc: '可在 DeepSeek Harness 中说“打开/调用工作台”直接获取入口链接，或先提出问题再点击带 runId 的工作台链接。'
    }
  } else if (runError) {
    entryBanner = { title: '任务或运行记录读取失败', desc: runError }
  }

  const refreshAttributes = async () => {
    setAttrBusy(true)
    setAttrError('')
    try {
      const list = await caApi.attributes()
      setAttributes(Array.isArray(list) ? list : [])
    } catch (error) {
      setAttributes(null)
      setAttrError(error.message)
    } finally {
      setAttrBusy(false)
    }
  }

  useEffect(() => {
    if (registryEnabled) refreshAttributes()
  }, [registryEnabled])

  useEffect(() => {
    let cancelled = false
    setEntryReady(false)
    setRunSnapshot(null)
    const cached = loadChatForEntry(runId ? `run:${runId}` : linkedTaskId ? `task:${linkedTaskId}` : directEntry ? 'workbench:direct' : '')
    // 纯入口链接（entry=workbench）：直接进入可提问的空白工作台，不请求不存在的 runId。
    if (directEntry && !runId && !linkedTaskId) {
      setRunError('')
      setRunLoading(false)
      setEntryReady(true)
      return undefined
    }
    if (!hasEntry) return
    setRunLoading(true)
    setRunError('')
    const request = runId ? abeApi.getRun(runId).then(async response => {
      if (response.code !== 200 || response.data?.runId !== runId) throw new Error(response.msg || '运行编号不匹配')
      if (linkedTaskId && response.data.result?.codegen?.task?.id !== linkedTaskId) throw new Error('链接中的任务编号与运行记录不一致')
      const originalTask = response.data.result?.codegen?.task
      if (originalTask?.id) {
        try {
          const verified = await caApi.task(originalTask.id)
          const previous = response.data.result.execution || (cached.latest?.codegen?.task?.id === verified.id ? cached.latest.execution : null)
          response.data.result = { ...response.data.result, execution: previous || null, executionHistorical: !!previous, ...(previous ? { success: true } : {}), codegen: { ...response.data.result.codegen, task: verified } }
        } catch (failure) {
          if (failure.status === 401) throw failure
          // 旧任务过期或 B 暂不可用时，仍可读取本人的问答并继续提问。
          response.data.result = { ...response.data.result, taskUnavailable: true, taskLoadError: failure.message }
        }
      }
      return response
    }) : caApi.task(linkedTaskId).then(task => {
      if (task.id !== linkedTaskId) throw new Error('B 返回的任务编号不匹配')
      return { data: { prompt: task.requirement, result: {
        requirement: task.requirement, plan: { policy: task.policy },
        codegen: { task },
        execution: cached.latest?.codegen?.task?.id === task.id ? cached.latest.execution || null : null,
        executionHistorical: cached.latest?.codegen?.task?.id === task.id && !!cached.latest.execution,
        ...(cached.latest?.codegen?.task?.id === task.id && cached.latest.execution ? { success: true } : {}),
        message: '已核对原任务；已有执行记录会保留，刷新后原文需重新获取。'
      } } }
    })
    request
      .then((response) => {
        if (cancelled) return
        const snapshot = response.data ?? response
        setRunSnapshot(snapshot)
        const result = { ...(snapshot.result || {}), ...(snapshot.runId ? { runId: snapshot.runId } : {}) }
        const snapshotPrompt = operationSummary(snapshot.prompt || result.requirement || '')
        setChatState({
          messages: snapshot.turns?.length ? snapshot.turns.flatMap((turn, index) => turn.execution ? [
            { id: `turn-execution-${index}`, role: 'assistant', content: executionReply(turn.execution), resultTaskId: turn.execution.taskId }
          ] : [
            { id: `turn-user-${index}`, role: 'user', content: turn.prompt || '（未记录原始需求）' },
            { id: `turn-assistant-${index}`, role: 'assistant', content: assistantReply(turn.result) }
          ]) : ((snapshot.runId && cached.latest?.runId === snapshot.runId) || (result.codegen?.task?.id && cached.latest?.codegen?.task?.id === result.codegen.task.id)) && cached.messages?.length ? cached.messages : [
            { id: 'entry-info', role: 'assistant', content: runId ? `已载入 Harness 工作台会话 **${runId}**。` : `已从 B 核对原任务 **${linkedTaskId}**，请在右侧确认任务类型后执行。` },
            { id: `run-user-${snapshot.runId}`, role: 'user', content: snapshotPrompt || '（未记录原始需求）' },
            { id: `run-assistant-${snapshot.runId}`, role: 'assistant', content: assistantReply(result) }
          ],
          privateSession: !!result.codegen?.task || privateOperation(snapshotPrompt),
          latest: result,
          pendingRequirement: result.stage === 'clarify' ? snapshotPrompt : ''
        })
        setEntryReady(true)
      })
      .catch((error) => {
        if (cancelled) return
        resetChat()
        setRunSnapshot(null)
        setRunError(error.message || '读取运行快照失败')
      })
      .finally(() => { if (!cancelled) setRunLoading(false) })
    return () => { cancelled = true }
  }, [runId, linkedTaskId, directEntry, loadAttempt])

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages.length, busy, runLoading])

  async function send() {
    const text = prompt.trim()
    if (!canOperate || !text || sending || inputDisabled) return
    setRevealed(null)
    const scopeIsCurrent = captureChatScope()
    const requirement = chat.pendingRequirement ? `${chat.pendingRequirement}\n补充说明：${text}` : text
    const userId = `u-${Date.now()}`
    const assistantId = `a-${Date.now()}`
    setPrompt('')
    setChatState((previous) => ({
      ...previous,
      privateSession: previous.privateSession || privateOperation(requirement),
      messages: [
        ...(previous.messages?.length ? previous.messages : [WELCOME]),
        { id: userId, role: 'user', content: operationSummary(text) },
        { id: assistantId, role: 'assistant', loading: true, content: '' }
      ]
    }))
    setBusy('正在解析需求并调度插件…')
    const flowStart = Date.now()
    let dispatchRunId = chat.latest?.runId

    try {
      const response = await abeApi.dispatch({ prompt: requirement, plugin: 'auto', runId: chat.latest?.runId || undefined })
      if (!alive.current || !scopeIsCurrent()) return
      const data = response.data ?? response
      dispatchRunId = data.runId || dispatchRunId
      if (data.runId) {
        const nextUrl = new URL(window.location.href)
        nextUrl.searchParams.set('page', 'home')
        nextUrl.searchParams.set('runId', data.runId)
        nextUrl.searchParams.delete('task')
        window.history.replaceState({}, '', nextUrl)
      }
      if (data.success === false || data.stage === 'error') {
        const classification = classifyError(data)
        const reason = data.brief || data.message || data.gatewayResponse?.brief || data.gatewayResponse?.message
          || data.gatewayResponse?.error || data.error || classification.brief || '需求解析失败，请检查编排服务。'
        const failure = new Error(reason)
        failure.classification = classification
        throw failure
      }
      const questions = data.stage === 'clarify' ? (data.questions ?? []) : []
      const created = data.codegen?.task
      const qa = data.qa || null
      const answer = qa?.answer || qa?.data?.answer || data.plan?.explanation || ''
      const dispatchDoneAt = Date.now()

      let execution = null
      let execError = ''
      let execClassification = null
      let execMs = 0
      // 把本次真实问答 / 代码生成执行结果记入集成测试证据，供「集成测试分析」页同步。
      recordWorkbenchEvidence({
        requirement: operationSummary(requirement),
        data: created ? { stage: data.stage, codegen: data.codegen } : data,
        execution,
        execError,
        dispatchMs: Number(data.durationMs) || (dispatchDoneAt - flowStart),
        execMs,
        totalMs: Date.now() - flowStart
      })

      const enriched = redactSensitive({
        ...data,
        requirement: operationSummary(requirement),
        execution,
        execError,
        execClassification,
        finishedAt: new Date().toLocaleString()
      })
      const reply = assistantReply(data)

      setChatState((previous) => ({
        ...previous,
        messages: (previous.messages?.length ? previous.messages : [WELCOME]).map((message) => (
          message.id === assistantId ? { ...message, loading: false, content: reply } : message
        )),
        latest: enriched,
        pendingRequirement: questions.length ? requirement : ''
      }))
    } catch (error) {
      if (!alive.current || !scopeIsCurrent()) return
      const classification = error.classification || classifyError({ message: error.message })
      const hint = classification.code === 'ENV_UNAVAILABLE'
        ? '请确认 8090 编排网关、DeepSeek 模型插件、A 模块和 B 模块已启动。'
        : classification.code === 'UNKNOWN'
          ? '上游未返回可识别错误码，本阶段不作原因推断，请查看原始返回或系统状态页。'
          : ''
      const failureText = `请求失败：${error.message}。${hint}`
      setChatState((previous) => ({
        ...previous,
        messages: (previous.messages?.length ? previous.messages : [WELCOME]).map((message) => (
          message.id === assistantId ? { ...message, loading: false, failed: true, content: failureText } : message
        )),
        latest: redactSensitive({
          runId: dispatchRunId,
          success: false,
          errorCode: classification.code,
          failureStage: classification.code,
          message: error.message,
          brief: classification.brief,
          failed: true,
          requirement: operationSummary(requirement),
          finishedAt: new Date().toLocaleString()
        })
      }))
    } finally {
      if (alive.current && scopeIsCurrent()) { setBusy(''); setPrompt('') }
    }
  }

  async function executeTask(taskId) {
    if (!taskId || !canOperate || sending || !codegenEnabled || executionInFlight.current) return
    const current = chat.latest || {}
    const currentTask = current.codegen?.task
    if (!['ENCRYPT', 'DECRYPT', 'VERIFY'].includes(taskType(currentTask))) return
    executionInFlight.current = true
    const scopeIsCurrent = captureChatScope()
    setRevealed(null)
    setBusy(`正在${taskLabel(currentTask)}，并等待代码验证…`)
    const execStart = Date.now()
    try {
      const raw = await caApi.execute(taskId)
      if (!alive.current || !scopeIsCurrent()) return
      const execution = normalizeExecution(raw)
      if (execution.outcome === 'SUCCESS' && typeof execution.recovered === 'string') {
        setRevealed({ taskId, text: execution.recovered })
      }
      // 原始文本仅在当前登录会话内存中保留，不进入持久化缓存、证据或运行快照。
      const safeExecution = redactSensitive(execution)
      const summary = executionSummary(execution, taskId)
      recordWorkbenchEvidence({ requirement: current.requirement || taskLabel(currentTask),
        data: { success: true, codegen: { task: currentTask } }, execution: safeExecution,
        execError: '', dispatchMs: 0, execMs: Date.now() - execStart, totalMs: Date.now() - execStart })
      setChatState(previous => ({ ...previous,
        messages: [...(previous.messages || []).filter(message => message.id !== `execution-${taskId}`),
          { id: `execution-${taskId}`, role: 'assistant', content: executionReply(execution), resultTaskId: taskId }],
        latest: { ...(previous.latest || {}), execution: safeExecution, executionHistorical: false, execError: '', execClassification: null,
          success: true, message: '任务已完成，请分别查看业务结果与代码运行状态。' } }))
      const currentRunId = new URLSearchParams(window.location.search).get('runId')
      if (currentRunId) abeApi.appendRunEvent(currentRunId, {
        stage: 'execution', status: execution.outcome === 'SUCCESS' ? 'success' : 'rejected',
        detail: '当前账号任务已执行，明文不写入运行快照', payload: { execution: summary }
      }).catch(() => {})
      refreshAttributes()
    } catch (failure) {
      if (!alive.current || !scopeIsCurrent()) return
      const classification = failure.classification || classifyError({ message: failure.message, ...failure })
      setChatState(previous => ({ ...previous, latest: {
        ...(previous.latest || {}), execution: null, execError: failure.message, execClassification: classification
      } }))
    } finally {
      executionInFlight.current = false
      if (alive.current && scopeIsCurrent()) setBusy('')
    }
  }

  const plan = normalizePlan(latest?.plan)
  const qa = latest?.qa || null
  const answer = qa?.answer || qa?.data?.answer || latest?.plan?.explanation || latest?.answer || ''
  const citations = qa?.citations || qa?.sources || qa?.references || latest?.citations || []
  const codegen = latest?.codegen || null
  const task = codegen?.task || null
  const execution = latest?.execution ? normalizeExecution(latest.execution) : null
  const linkedTaskPending = !!(task && !execution && !latest.execError)
  const executionError = latest?.execError
    ? (latest.execClassification || classifyError({ message: latest.execError }))
    : null
  const codegenError = codegen?.error
    ? classifyError(typeof codegen.error === 'string' ? { message: codegen.error } : { ...codegen.error, message: codegen.error.message || codegen.error.error })
    : null
  const latestFailed = !!(latest && (latest.failed || latest.success === false))
  const latestError = latestFailed ? classifyError(latest) : null
  const questions = latest?.questions || []
  const policyTree = parsePolicyTree(plan?.policy)
  const policyAttributes = policyTree ? flattenPolicyAttributes(policyTree) : []

  const aUsed = !!(latest && (answer || plan || qa || questions.length))
  const bUsed = !!(latest && (codegen || execution))

  return (
    <div className="home-page-stack">
      <Card
        className="plugin-guide-card"
        title="AB 插件说明与操作指引"
        desc="在左侧输入具体问题或代码生成需求后提交即可触发联动；右侧查看结果、确认待执行任务。"
      >
        <div className="plugin-guide-grid">
          {PLUGIN_GUIDES.map((item) => (
            <div className={`plugin-guide-item ${item.tone}`} key={item.key}>
              <span className={`plugin-guide-tag ${item.tone}`}>{item.key}</span>
              <div className="plugin-guide-body">
                <strong>{item.title}</strong>
                <p>{item.text}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="plugin-guide-steps">操作顺序：输入问题或需求 → 提交需求（触发多插件联动） → 查看右侧结果 / 人工确认执行 → 必要时按追问补充信息</div>
      </Card>

      <div className="home-layout">
        <div className="chat-column">
        <Card
          className="chat-card"
          title={hasEntry ? 'C 前端联动工作台' : '等待从 Harness 进入'}
          desc={hasEntry
            ? '已从 Harness 进入本次工作台会话；可以在页面内继续提问、提交需求、确认执行和查看完整结果。'
            : '可直接在 Harness 输入“打开工作台”获取纯入口链接，或先提问再点击带 runId 的链接。'}
          extra={(runId || directEntry) ? <button type="button" className="ghost-btn" disabled={sending} onClick={() => {
            setRevealed(null); loadChatForEntry('workbench:direct'); resetChat(); setPrompt(''); setRunSnapshot(null)
            setRunError(''); setEntryReady(true)
            const url = new URL(window.location.href)
            url.searchParams.delete('runId'); url.searchParams.delete('task'); url.searchParams.set('entry', 'workbench')
            window.history.replaceState({}, '', url)
          }}>新对话</button> : null}
        >
          <div className="flow-strip">
            {FLOW.map((step, index) => (
              <div className="flow-item" key={step}>
                <span>{index + 1}</span>
                <p>{step}</p>
                {index < FLOW.length - 1 && <i>→</i>}
              </div>
            ))}
          </div>

          {entryBanner && (
            <ResultBanner tone="warn" title={entryBanner.title} desc={entryBanner.desc} />
          )}

          <div className="chat-messages">
            {messages.map((message) => (
              <div key={message.id} className={`chat-message ${message.role}`}>
                <div className="avatar">{message.role === 'user' ? '我' : 'ABE'}</div>
                <div className={`bubble ${message.failed ? 'bubble-error' : ''}`}>
                  {message.loading
                    ? <Loading text={busy || '正在调度插件并等待运行结果...'} />
                    : <Markdown text={message.content} />}
                  {message.resultTaskId && revealed?.taskId === message.resultTaskId && <pre className="json-block">{revealed.text}</pre>}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          {runError && <button type="button" className="ghost-btn" disabled={runLoading} onClick={() => setLoadAttempt(value => value + 1)}>重试载入原任务或运行记录</button>}
          {hasEntry ? (
            <>
              <div className="example-chips">
                {EXAMPLES.map((example) => (
                  <button key={example} type="button" className="chip" disabled={inputDisabled} onClick={() => setPrompt(example)}>{example}</button>
                ))}
              </div>

              <div className="chat-input-area">
                {chat.pendingRequirement && (
                  <div className="pending-tip">正在补充上一条需求的追问信息，提交后会合并执行。</div>
                )}
                <textarea
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      send()
                    }
                  }}
                  placeholder={entryBanner ? `${entryBanner.title}，输入暂不可用` : '继续描述需求，或确认执行右侧待执行任务…'}
                  rows={3}
                  disabled={inputDisabled}
                />
                <button className="primary-btn send-btn" onClick={send} disabled={inputDisabled || !prompt.trim()}>
                  {sending ? '联动执行中…' : (chat.pendingRequirement ? '补充并执行' : '提交需求')}
                </button>
              </div>
            </>
          ) : (
            <ResultBanner
              tone="warn"
              title="请从 DeepSeek Harness 工作台插件进入"
              desc="在 DeepSeek Harness 中提出问题，点击 abe_workbench 返回的链接后，即可在 C 前端工作台内继续输入、生成代码、确认执行和查看结果。"
            />
          )}
        </Card>

        <Card
          title="我的授权属性"
          extra={<button type="button" className="ghost-btn" disabled={attrBusy || !registryEnabled} onClick={refreshAttributes}>{attrBusy ? '刷新中…' : '刷新属性'}</button>}
        >
          {!registryEnabled && (
            <ResultBanner
              tone="warn"
              title={registryState === 'disabled' ? '注册中心插件已关闭' : '注册中心插件离线或未就绪'}
              desc="属性签发与校验入口暂不可用，可在系统状态页查看具体原因。"
            />
          )}
          {registryEnabled && attrError && <ResultBanner tone="warn" title="属性服务暂不可用" desc={attrError} />}
          {registryEnabled && !attrError && attributes === null && <p className="muted-text">正在读取当前用户的授权属性…</p>}
          {registryEnabled && !attrError && attributes && attributes.length === 0 && (
            <p className="muted-text">当前账号还没有授权属性，B 模块执行策略校验时会返回授权不满足。可前往「注册中心属性」提交属性申请。</p>
          )}
          {registryEnabled && !attrError && attributes && attributes.length > 0 && (
            <div className="attr-chips">
              {attributes.map((item) => <span className="attr-chip" key={item}>{item}</span>)}
            </div>
          )}
          <div className="form-actions">
            <button type="button" className="text-btn" disabled={!registryEnabled} onClick={() => onNavigate?.('registry')}>前往注册中心属性 →</button>
          </div>
        </Card>
      </div>

      <div className="result-column">
        <Card
          title="联动结果"
          desc="自动汇总本次请求涉及的问答内容、访问策略、生成代码、加解密流程与运行结果。"
          extra={<Badge tone={linkedTaskPending ? 'gray' : latest?.success && !latest?.failed ? 'green' : latest ? 'red' : 'gray'}>{linkedTaskPending ? '等待执行结果' : latest?.success && !latest?.failed ? '联动成功' : latest ? '存在异常' : '等待请求'}</Badge>}
        >
          {!latest && <EmptyState title="等待自然语言请求" desc="在左侧输入问题或需求，这里会展示多插件联动全过程。" />}

          {latest && (
            <div className="result-stack">
              <ResultBanner
                tone={linkedTaskPending ? 'idle' : latestFailed ? 'error' : 'success'}
                title={linkedTaskPending ? '原任务已载入' : latestFailed ? '本次联动出现异常' : '多插件联动完成'}
                desc={latest.message
                  ? latest.message
                  : `${latest.source ? `调度来源：${latest.source}；` : ''}${latest.durationMs ? `网关耗时 ${latest.durationMs} ms；` : ''}${latest.finishedAt ? `完成于 ${latest.finishedAt}` : ''}`}
              />

              {latestError && (
                <div className="error-category-row">
                  <Badge tone="red">{latestError.label}</Badge>
                  <span>{latestError.brief}</span>
                  <code>{latestError.code}</code>
                </div>
              )}

              {!!questions.length && (
                <div className="result-section">
                  <h3>需要补充的信息</h3>
                  <ul className="question-list">
                    {questions.map((question) => <li key={question}>{question}</li>)}
                  </ul>
                </div>
              )}

              <div className="result-section plugin-block plugin-block-a" style={{ opacity: qaEnabled ? 1 : 0.75 }}>
                <div className="plugin-block-head">
                  <span className="plugin-block-tag a">A</span>
                  <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <div>
                      <h3>ABE 知识问答与访问策略</h3>
                      <p className="muted-text">ABE 知识问答插件 · 概念解释、方案对比、引用检索与需求转策略</p>
                    </div>
                    <Badge tone={qaEnabled ? (aUsed ? 'green' : 'gray') : 'gray'}>
                      {qaEnabled ? (aUsed ? '已调用' : '无关') : pluginStateLabel(qaState)}
                    </Badge>
                  </div>
                </div>

                {!qaEnabled && (
                  <ResultBanner
                    tone="warn"
                    title={`A 知识问答插件${pluginStateLabel(qaState)}`}
                    desc="A 插件不可用，当前不会返回新的知识问答、引用来源或访问策略解析；已返回的结果仍保留展示。"
                  />
                )}

                {qaEnabled && !aUsed && (
                  <ResultBanner tone="idle" title="与本次问题无关" desc="本次问题不涉及 ABE 知识问答与访问策略解析，A 插件未调用。" />
                )}

                {answer && (
                  <>
                    <h4 className="sub-title">问答内容</h4>
                    <div className="answer-box"><Markdown text={answer} /></div>
                  </>
                )}

                {!!citations.length && (
                  <details className="json-details">
                    <summary>引用来源（{citations.length}）</summary>
                    <ul className="citation-items">
                      {citations.map((item, index) => (
                        <li key={index}>
                          <strong>[{item.ref ?? index + 1}] {item.title || item.source || '知识片段'}</strong>
                          {item.section && <span>· {item.section}</span>}
                          {item.content && <p>{item.content}</p>}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {plan && (
                  <>
                    <h4 className="sub-title">访问策略</h4>
                    <div className="policy-card">
                      <div className="policy-row">
                        <span>策略表达式</span>
                        <code className="policy-code">{plan.policy || '—'}</code>
                      </div>
                      {plan.explanation && (
                        <div className="policy-row">
                          <span>策略说明</span>
                          <p>{plan.explanation}</p>
                        </div>
                      )}
                      {policyAttributes.length > 0 && (
                        <div className="policy-row">
                          <span>策略属性</span>
                          <div className="attr-chips">
                            {policyAttributes.map((attr) => <span className="attr-chip" key={attr}>{attr}</span>)}
                          </div>
                        </div>
                      )}
                    </div>
                    <PolicyTreeView expression={plan.policy} />
                    <JsonBlock data={latest.plan} title="访问策略原始返回" />
                  </>
                )}

                {qa && !plan && <JsonBlock data={qa} title="知识问答原始返回" />}
              </div>

              <div className="result-section plugin-block plugin-block-b" style={{ opacity: codegenEnabled ? 1 : 0.75 }}>
                <div className="plugin-block-head">
                  <span className="plugin-block-tag b">B</span>
                  <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <div>
                      <h3>代码生成与运行验证</h3>
                      <p className="muted-text">ABE 代码生成与验证插件 · 策略解析、密钥/加密/解密代码生成、沙箱运行验证</p>
                    </div>
                    <Badge tone={codegenEnabled ? (bUsed ? 'green' : 'gray') : 'gray'}>
                      {codegenEnabled ? (bUsed ? '已调用' : '无关') : pluginStateLabel(codegenState)}
                    </Badge>
                  </div>
                </div>

                {!codegenEnabled && (
                  <ResultBanner
                    tone="warn"
                    title={`B 代码生成与验证插件${pluginStateLabel(codegenState)}`}
                    desc="B 插件不可用，当前不会生成新代码或返回新的 Docker 沙箱结果；已返回的结果仍保留展示。"
                  />
                )}

                {codegenEnabled && !bUsed && (
                  <ResultBanner tone="idle" title="与本次问题无关" desc="本次问题不涉及 ABE 代码生成与运行验证，B 插件未调用。" />
                )}

                {codegen?.error && (
                  <>
                    <ResultBanner tone="error" title="任务生成失败" desc={typeof codegen.error === 'string' ? codegen.error : (codegen.error.message || codegen.error.error || '未返回明确原因')} />
                    {codegenError && (
                      <div className="error-category-row">
                        <Badge tone="red">{codegenError.label}</Badge>
                        <span>{codegenError.brief}</span>
                        <code>{codegenError.code}</code>
                      </div>
                    )}
                  </>
                )}

                {task && (
                  <div className="task-card">
                    <div className="task-card-row"><span>任务类型</span><strong>{taskLabel(task)}</strong></div>
                    {task.name && <div className="task-card-row"><span>公开名称</span><span>{task.name}</span></div>}
                    {task.ciphertextId && <div className="task-card-row"><span>密文 ID</span><code>{task.ciphertextId}</code></div>}
                    <div className="task-card-row"><span>任务编号</span><code>{task.id}</code></div>
                    <div className="task-card-row"><span>访问策略</span><code>{task.policy}</code></div>
                    {taskType(task) !== 'DECRYPT' && task.plaintext && (
                      <div className="task-card-row">
                        <span>演示明文</span>
                        <code>{task.plaintext === '[已脱敏]' ? '已提供（界面脱敏展示）' : task.plaintext}</code>
                      </div>
                    )}
                    {taskType(task) === 'ENCRYPT' && <ResultBanner tone="warn" title="确认公开发布"
                      desc="执行后，名称、发布者、策略和密文 ID 对所有登录用户可见，请确认名称没有敏感内容。" />}
                    {latest.taskUnavailable && <p className="muted-text">原任务暂不可执行：{latest.taskLoadError}。可以继续提问或重新创建任务。</p>}
                    <button type="button" className="primary-btn" disabled={!canOperate || sending || !codegenEnabled || latest.taskUnavailable || !['ENCRYPT', 'DECRYPT', 'VERIFY'].includes(taskType(task))} onClick={() => executeTask(task.id)}>
                      {sending ? '正在执行…' : execution ? (taskType(task) === 'ENCRYPT' ? '查看原发布结果' : taskType(task) === 'DECRYPT' ? '按当前授权重试解密' : '重新读取验证结果') : `${latest.execError ? '重试：' : '确认：'}${taskLabel(task)}`}
                    </button>
                    <p className="muted-text">执行 DSH 创建的同一任务，不会因重试重复发布。授权获批后，可重试未过期的解密任务。</p>
                  </div>
                )}

                {latest.execError && (
                  <ResultBanner tone="error" title="任务执行失败" desc={latest.execError} />
                )}
                {executionError && (
                  <div className="error-category-row">
                    <Badge tone="red">{executionError.label}</Badge>
                    <span>{executionError.brief}</span>
                    <code>{executionError.code}</code>
                  </div>
                )}

                {execution && <ExecutionPanel result={execution} historical={!!latest.executionHistorical && revealed?.taskId !== task?.id} revealedText={revealed?.taskId === task?.id ? revealed.text : null} onRequestAttributes={() => onNavigate?.('registry')} />}
                {execution?.type === 'ENCRYPT' && execution.outcome === 'SUCCESS' && onNavigate && (
                  <button type="button" className="text-btn" onClick={() => onNavigate('ciphertexts')}>已发布，前往共享密文区查看 →</button>
                )}
              </div>

              {!answer && !plan && !codegen && !latestFailed && (
                <ResultBanner tone="warn" title="本次未返回可展示的插件结果" desc="可展开下方原始返回查看网关响应。" />
              )}

              <JsonBlock data={latest} title="本次联动完整原始返回（已脱敏）" />

              <div className="quick-nav">
                {onNavigate && <button className="text-btn" onClick={() => onNavigate('history')}>查看调用历史 →</button>}
              </div>
            </div>
          )}
        </Card>
      </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* 访问策略树 */
/* ------------------------------------------------------------------ */

function PolicyTreeView({ expression }) {
  const tree = useMemo(() => parsePolicyTree(expression), [expression])
  if (!expression) return null
  if (!tree) return <p className="muted-text">策略树解析失败，已保留原始表达式展示。</p>
  return (
    <div className="policy-tree-box">
      <div className="policy-tree-title">访问策略树</div>
      <div className="policy-tree">
        <PolicyNode node={tree} />
      </div>
    </div>
  )
}

function PolicyNode({ node }) {
  if (!node) return null
  if (node.type === 'ATTR') return <span className="policy-node attr">{node.value}</span>
  return (
    <div className={`policy-branch ${node.type === 'AND' ? 'and' : 'or'}`}>
      <span className="policy-op">{node.type}</span>
      <div className="policy-children">
        <PolicyNode node={node.left} />
        <PolicyNode node={node.right} />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* B 插件执行结果 */
/* ------------------------------------------------------------------ */

function stageState(status) {
  const text = String(status || '').toUpperCase()
  if (!text || text === '—' || text === 'NOT_RUN' || text === 'PENDING') return 'pending'
  if (text === 'SUCCESS' || text === 'OK' || text === 'PASSED') return 'done'
  if (text.includes('FAIL') || text.includes('ERROR') || text.includes('TIMEOUT') || text.includes('REJECT')) return 'failed'
  return 'pending'
}

function ExecutionPanel({ result, revealedText, onRequestAttributes, historical }) {
  const normalized = normalizeExecution(result) || {}
  const success = normalized.outcome === 'SUCCESS' || normalized.success === true
  const attributes = Array.isArray(normalized.attributes) ? normalized.attributes : []
  const sandbox = normalized.sandbox || {}
  const error = classifyError(normalized)
  const compilation = sandbox.compilation || normalized.compilation
  const runStatus = sandbox.execution || (typeof normalized.execution === 'string' ? normalized.execution : '')
  const cleanup = sandbox.cleanup || normalized.cleanup
  const outcome = normalized.outcome || sandbox.outcome || (success ? 'SUCCESS' : '未返回')
  const generatedStatus = normalized.javaSource ? 'SUCCESS' : 'NOT_RUN'
  const stages = [
    { key: 'generate', label: '代码生成', status: generatedStatus },
    { key: 'compile', label: '编译', status: compilation || '—' },
    { key: 'run', label: '运行', status: runStatus || '—' },
    { key: 'cleanup', label: '清理', status: cleanup || '—' }
  ]
  const policyEvaluated = success || String(outcome).toUpperCase() === 'POLICY_NOT_SATISFIED'
  const type = taskType(normalized)
  const steps = type === 'ENCRYPT' ? [
    { key: 'encrypt', label: '加密', ok: success }, { key: 'publish', label: '保存并发布', ok: success && !!normalized.ciphertextId }
  ] : type === 'DECRYPT' ? [
    { key: 'read', label: '读取已有密文', ok: !!normalized.ciphertextId },
    { key: 'auth', label: '当前账号授权判断', ok: policyEvaluated }, { key: 'decrypt', label: '解密', ok: success }
  ] : [
    { key: 'keygen', label: '可信私钥签发', ok: attributes.length > 0 && policyEvaluated },
    { key: 'encrypt', label: '加密', ok: !!normalized.ciphertext }, { key: 'decrypt', label: '解密', ok: success }
  ]

  return (
    <div className="result-stack execution-panel">
      <ResultBanner
        tone={success ? 'success' : 'warn'}
        title={`${historical ? '上次结果 · ' : ''}${taskLabel(normalized)} · ${outcome}`}
        desc={historical ? '这是上次执行记录；刷新后原文需重新获取，操作时会使用当前账号授权。' : normalized.message || (success ? '本次执行成功。' : error.brief)}
      />

      {!success && (
        <div className="error-category-row">
          <Badge tone="red">{error.label}</Badge>
          <span>{error.brief}</span>
          <code>{error.code}</code>
        </div>
      )}
      {outcome === 'POLICY_NOT_SATISFIED' && onRequestAttributes && <button type="button" className="ghost-btn" onClick={onRequestAttributes}>前往申请属性</button>}

      <div className="stage-grid">
        {stages.map((stage) => {
          const state = stageState(stage.status)
          return (
            <div className={`stage-card ${state}`} key={stage.key}>
              <span>{stage.label}</span>
              <strong>{stage.status || '—'}</strong>
            </div>
          )
        })}
      </div>

      <div className="crypto-flow">
        {steps.map((step, index) => (
          <div key={step.key} className={`crypto-step ${step.ok ? 'done' : 'pending'}`}>
            <span>{index + 1}</span>
            <strong>{step.label}</strong>
            {index < steps.length - 1 && <i>→</i>}
          </div>
        ))}
      </div>

      <div className="policy-card">
        {normalized.policy && <div className="policy-row"><span>实际执行策略</span><code>{normalized.policy}</code></div>}
        {attributes.length > 0 && <div className="policy-row"><span>本次真实属性</span><p>{attributes.join('、')}</p></div>}
        {normalized.ciphertextId && <div className="policy-row"><span>密文 ID</span><code>{normalized.ciphertextId}</code></div>}
        {revealedText !== null && revealedText !== undefined && <div className="policy-row"><span>解密文本（当前登录会话内保留）</span><code>{revealedText}</code></div>}
        {success && type !== 'ENCRYPT' && revealedText == null && <p className="muted-text">明文未保存在历史中，点击重试可按当前授权重新获取结果。</p>}
        {!normalized.sandbox && <p className="muted-text">本次没有新的 Docker 运行结果，不能据此确认代码运行成功。</p>}
        {normalized.sandbox && (
          <div className="policy-row">
            <span>Docker 沙箱阶段</span>
            <p>
              结果 {sandbox.outcome || outcome || '—'}；编译 {compilation || '—'}；运行 {runStatus || '—'}；清理 {cleanup || '—'}
              {sandbox.message ? `；${sandbox.message}` : ''}
            </p>
          </div>
        )}
      </div>

      {normalized.ciphertext && (
        <details className="json-details">
          <summary>查看业务密文</summary>
          <pre className="json-block ciphertext">{normalized.ciphertext}</pre>
        </details>
      )}

      {normalized.javaSource && <CodeBlock code={normalized.javaSource} title="生成的 ABE 代码" />}
    </div>
  )
}
