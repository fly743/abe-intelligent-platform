import { useEffect, useMemo, useRef, useState } from 'react'
import { abeApi } from '../api/abeApi.js'
import { caApi } from '../api/caApi.js'
import { Card, CodeBlock, EmptyState, JsonBlock, Loading, ResultBanner, Badge, Markdown } from '../components/ui.jsx'
import { useChatState, setChatState, resetChat, loadChatForEntry, captureChatScope } from '../store/chatStore.js'
import { recordWorkbenchEvidence } from '../store/evidenceStore.js'
import {
  classifyError, effectiveFeatureState, featureState, harnessAvailable, harnessStateOf,
  labelOf, normalizeExecution, redactSensitive, stateOf
} from '../lib/status.js'
import { flattenPolicyAttributes, parsePolicyTree } from '../lib/policyTree.js'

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
  const hasEntry = !!(runId || linkedTaskId)
  const [entryReady, setEntryReady] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const autoStarted = useRef(false)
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
    : (canOperate && chat.messages?.length ? chat.messages : [WELCOME])

  if (!hasEntry) {
    entryBanner = {
      title: '等待从 Harness 工作台插件进入',
      desc: '请在 DeepSeek Harness 中先提出问题，并点击工作台插件返回的链接进入本工作台；进入后可以继续在页面内操作。'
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
    const cached = loadChatForEntry(runId ? `run:${runId}` : linkedTaskId ? `task:${linkedTaskId}` : '')
    if (!hasEntry) return
    setRunLoading(true)
    setRunError('')
    const request = runId ? abeApi.getRun(runId).then(response => {
      if (response.code !== 200 || response.data?.runId !== runId) throw new Error(response.msg || '运行编号不匹配')
      if (linkedTaskId && response.data.result?.codegen?.task?.id !== linkedTaskId) throw new Error('链接中的任务编号与运行记录不一致')
      return response
    }) : caApi.task(linkedTaskId).then(task => {
      if (task.id !== linkedTaskId) throw new Error('B 返回的任务编号不匹配')
      const previous = cached.latest?.codegen?.task?.id === task.id ? cached.latest : null
      return { data: { prompt: task.requirement, result: {
        requirement: task.requirement, plan: { policy: task.policy },
        codegen: { task: { id: task.id, policy: task.policy, expiresAt: task.expiresAt } },
        ...(previous?.autoExecutionAttempted ? {
          autoExecutionAttempted: true, execution: previous.execution || null, success: previous.success,
          execError: previous.execution ? '' : previous.execError || '上次执行结果尚未确认，可重试原任务获取结果。'
        } : {}),
        message: previous?.execution ? '已核对原任务，以下为本页保存的历史执行结果。' : '已核对原 B 任务；未重新创建任务。'
      } } }
    })
    request
      .then((response) => {
        if (cancelled) return
        const snapshot = response.data ?? response
        setRunSnapshot(snapshot)
        const result = snapshot.result || {}
        const snapshotPrompt = snapshot.prompt || result.requirement || ''
        const snapshotAnswer = result.qa?.answer
          || result.plan?.explanation
          || result.answer
          || ''
        setChatState({
          messages: [
            { id: 'entry-info', role: 'assistant', content: runId ? `已载入 Harness 工作台会话 **${runId}**。` : `已从 B 核对原任务 **${linkedTaskId}**，核对后自动执行，无需确认。` },
            { id: `run-user-${snapshot.runId}`, role: 'user', content: snapshotPrompt || '（未记录原始需求）' },
            { id: `run-assistant-${snapshot.runId}`, role: 'assistant', content: snapshotAnswer || '本次运行没有文本问答结果，请在右侧查看访问策略、代码与验证结果。' }
          ],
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
  }, [runId, linkedTaskId, loadAttempt])

  useEffect(() => {
    if (runId || !linkedTaskId || !canOperate || sending || !codegenEnabled
      || latest?.codegen?.task?.id !== linkedTaskId || latest.execution || latest.execError
      || latest.autoExecutionAttempted || autoStarted.current) return
    autoStarted.current = true
    void executeTask(linkedTaskId)
  }, [runId, linkedTaskId, canOperate, sending, codegenEnabled, latest])

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages.length, busy, runLoading])

  async function send() {
    const text = prompt.trim()
    if (!canOperate || !text || sending || inputDisabled) return
    const requirement = chat.pendingRequirement ? `${chat.pendingRequirement}\n补充说明：${text}` : text
    const userId = `u-${Date.now()}`
    const assistantId = `a-${Date.now()}`
    setPrompt('')
    setChatState((previous) => ({
      ...previous,
      messages: [
        ...(previous.messages?.length ? previous.messages : [WELCOME]),
        { id: userId, role: 'user', content: text },
        { id: assistantId, role: 'assistant', loading: true, content: '' }
      ]
    }))
    setBusy('正在解析需求并调度插件…')
    const flowStart = Date.now()

    try {
      const response = await abeApi.dispatch({ prompt: requirement, plugin: 'auto' })
      const data = response.data ?? response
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
      if (created?.id && data.stage !== 'clarify') {
        setBusy('正在执行加解密并等待沙箱验证…')
        const execStart = Date.now()
        try {
          const rawExecution = await caApi.execute(created.id)
          execution = normalizeExecution(rawExecution)
        } catch (failure) {
          execError = failure.message
          execClassification = failure.classification || classifyError({ message: failure.message, ...failure })
        }
        execMs = Date.now() - execStart
        refreshAttributes()
      }

      // 把本次真实问答 / 代码生成执行结果记入集成测试证据，供「集成测试分析」页同步。
      recordWorkbenchEvidence({
        requirement,
        data,
        execution,
        execError,
        dispatchMs: Number(data.durationMs) || (dispatchDoneAt - flowStart),
        execMs,
        totalMs: Date.now() - flowStart
      })

      const enriched = redactSensitive({
        ...data,
        requirement,
        execution,
        execError,
        execClassification,
        finishedAt: new Date().toLocaleString()
      })
      if (data.runId && (execution || execError)) {
        abeApi.appendRunEvent(data.runId, {
          stage: 'execution',
          status: execution ? 'success' : 'error',
          detail: execution ? '加解密与沙箱验证已完成' : execError,
          payload: { execution: execution || null, execError: execError || null }
        }).catch(() => {})
      }
      let reply = answer
      if (questions.length) {
        reply = '还需要补充一些信息才能生成访问策略，请查看右侧问题后继续回复。'
      } else if (!answer && !created?.id && !data.codegen?.error) {
        reply = '本次请求已完成，但未解析到文本回答。请查看右侧联动结果。'
      } else if (!reply) {
        reply = '已生成访问策略和待执行任务，执行结果见右侧。'
      }

      setChatState((previous) => ({
        ...previous,
        messages: (previous.messages?.length ? previous.messages : [WELCOME]).map((message) => (
          message.id === assistantId ? { ...message, loading: false, content: reply } : message
        )),
        latest: enriched,
        pendingRequirement: questions.length ? requirement : ''
      }))
    } catch (error) {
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
          success: false,
          errorCode: classification.code,
          failureStage: classification.code,
          message: error.message,
          brief: classification.brief,
          failed: true,
          requirement,
          finishedAt: new Date().toLocaleString()
        })
      }))
    } finally {
      setBusy('')
      setPrompt('')
    }
  }

  async function executeTask(taskId) {
    if (!taskId || !canOperate || sending || !codegenEnabled || executionInFlight.current) return
    executionInFlight.current = true
    const scopeIsCurrent = captureChatScope()
    setChatState(previous => ({ ...previous, latest: { ...previous.latest, autoExecutionAttempted: true } }))
    setBusy('正在执行任务并等待沙箱验证…')
    const execStart = Date.now()
    try {
      const rawExecution = await caApi.execute(taskId)
      if (!scopeIsCurrent()) return
      const execution = normalizeExecution(rawExecution)
      const current = chat.latest || {}
      const execMs = Date.now() - execStart
      recordWorkbenchEvidence({
        requirement: current.requirement || '',
        data: { ...current, success: true },
        execution,
        execError: '',
        dispatchMs: Number(current.durationMs) || 0,
        execMs,
        totalMs: (Number(current.durationMs) || 0) + execMs
      })
      setChatState((previous) => ({
        ...previous,
        latest: redactSensitive({ ...(previous.latest || {}), execution, execError: '', execClassification: null,
          ...(linkedTaskId && !runId ? {
            success: execution.outcome === 'SUCCESS' && execution.sandbox?.outcome === 'SUCCESS'
              && execution.sandbox?.compilation === 'SUCCESS' && execution.sandbox?.execution === 'SUCCESS'
              && execution.sandbox?.cleanup === 'SUCCESS',
            message: '原任务执行结束，请分别查看业务与 Docker 阶段结果。'
          } : {}) })
      }))
      const currentRunId = new URLSearchParams(window.location.search).get('runId')
      if (currentRunId) {
        abeApi.appendRunEvent(currentRunId, {
          stage: 'execution',
          status: 'success',
          detail: '人工确认并完成加解密/沙箱验证',
          payload: { execution }
        }).catch(() => {})
      }
      refreshAttributes()
    } catch (failure) {
      if (!scopeIsCurrent()) return
      const classification = failure.classification || classifyError({ message: failure.message })
      setChatState((previous) => ({
        ...previous,
        latest: redactSensitive({
          ...(previous.latest || {}),
          execution: null,
          execError: failure.message,
          execClassification: classification
        })
      }))
      const currentRunId = new URLSearchParams(window.location.search).get('runId')
      if (currentRunId) {
        abeApi.appendRunEvent(currentRunId, {
          stage: 'execution',
          status: 'error',
          detail: failure.message,
          payload: { execution: null, execError: failure.message, execClassification: classification }
        }).catch(() => {})
      }
    } finally {
      executionInFlight.current = false
      setBusy('')
    }
  }

  const plan = normalizePlan(latest?.plan)
  const qa = latest?.qa || null
  const answer = qa?.answer || qa?.data?.answer || latest?.plan?.explanation || latest?.answer || ''
  const citations = qa?.citations || qa?.sources || qa?.references || latest?.citations || []
  const codegen = latest?.codegen || null
  const task = codegen?.task || null
  const execution = latest?.execution ? normalizeExecution(latest.execution) : null
  const linkedTaskPending = !!(linkedTaskId && !runId && latest?.codegen?.task?.id === linkedTaskId && !execution && !latest.execError)
  const executionError = latest?.execError
    ? (latest.execClassification || classifyError({ message: latest.execError }))
    : null
  const codegenError = codegen?.error
    ? classifyError(typeof codegen.error === 'string' ? { message: codegen.error } : { ...codegen.error, message: codegen.error.message || codegen.error.error })
    : null
  const latestFailed = !!(latest && (latest.failed || latest.success === false))
  const latestError = latestFailed ? classifyError(latest) : null
  const timeline = latest?.timeline || []
  const questions = latest?.questions || []
  const policyTree = parsePolicyTree(plan?.policy)
  const policyAttributes = policyTree ? flattenPolicyAttributes(policyTree) : []

  const aUsed = !!(latest && (answer || plan || qa || questions.length))
  const bUsed = !!(latest && (codegen || execution))
  const caUsed = !!(latest && (task || execution))

  // 每次提问后 A / B / CA 卡片都展示：未涉及标记「无关」，插件关闭/离线时单独标记。
  const pluginsUsed = useMemo(() => [
    { key: 'A', name: 'A · ABE 知识问答', desc: '问答内容与访问策略解析', used: aUsed, state: qaState, stateLabel: pluginStateLabel(qaState) },
    { key: 'B', name: 'B · 代码生成与验证', desc: '任务生成、加解密执行与沙箱验证', used: bUsed, state: codegenState, stateLabel: pluginStateLabel(codegenState) },
    { key: 'CA', name: '注册中心 · 用户属性', desc: '统一签发与校验用户授权属性', used: caUsed, state: registryState, stateLabel: pluginStateLabel(registryState) }
  ], [aUsed, bUsed, caUsed, qaState, codegenState, registryState])

  return (
    <div className="home-layout">
      <div className="chat-column">
        <Card
          className="chat-card"
          title={hasEntry ? 'C 前端联动工作台' : '等待从 Harness 进入'}
          desc={hasEntry
            ? '已从 Harness 进入本次工作台会话；可以在页面内继续提问、提交需求、确认执行和查看完整结果。'
            : '请先在 DeepSeek Harness 提问，再点击工作台插件返回的链接进入本页面。'}
          extra={runId ? <button type="button" className="ghost-btn" onClick={() => { resetChat(); setPrompt(''); setRunSnapshot(null) }}>新对话</button> : null}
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

              {pluginsUsed.length > 0 && (
                <div className="plugin-used-row">
                  {pluginsUsed.map((item) => {
                    const itemReady = item.state === 'online' || item.state === 'enabled'
                    const badgeTone = !itemReady ? 'gray' : item.used ? 'green' : 'gray'
                    const badgeText = !itemReady ? pluginStateLabel(item.state) : item.used ? '已调用' : '无关'
                    return (
                      <div className="plugin-used" key={item.key} style={{ opacity: itemReady ? 1 : 0.55 }}>
                        <span className="plugin-used-icon">{item.key}</span>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <div>
                            <strong>{item.name}</strong>
                            <p>{item.desc}</p>
                          </div>
                          <Badge tone={badgeTone}>{badgeText}</Badge>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {timeline.length > 0 && (
                <div className="timeline">
                  {timeline.map((item, index) => (
                    <div className={`timeline-item ${item.status}`} key={`${item.step}-${index}`}>
                      <span className="timeline-dot" />
                      <div>
                        <strong>{item.step}</strong>
                        <p>{item.detail}</p>
                      </div>
                    </div>
                  ))}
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
                    <div className="task-card-row"><span>任务编号</span><code>{task.id}</code></div>
                    <div className="task-card-row"><span>访问策略</span><code>{task.policy}</code></div>
                    {task.plaintext && (
                      <div className="task-card-row">
                        <span>演示明文</span>
                        <code>{task.plaintext === '[已脱敏]' ? '已提供（界面脱敏展示）' : task.plaintext}</code>
                      </div>
                    )}
                    {!execution && (
                      <>
                        {(!linkedTaskId || runId || latest.execError) && <button type="button" className="primary-btn" disabled={!canOperate || sending || !codegenEnabled} onClick={() => executeTask(task.id)}>
                          {sending ? '正在执行…' : linkedTaskId && !runId ? '重试执行原任务' : '人工确认并执行加解密验证'}
                        </button>}
                        <p className="muted-text">{linkedTaskId && !runId ? '原 B 任务核对后自动执行；失败时可手动重试，不会重新创建任务。' : '任务由 Harness 代码生成插件创建；该按钮仅确认已创建的待执行任务，不会重新生成策略或代码。'}</p>
                      </>
                    )}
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

                {execution && <ExecutionPanel result={execution} />}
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

        <Card title="状态口径" desc="Harness 插件启用状态决定工具和页面入口；Java 依赖服务健康状态仅表示后端是否可达。">
          <div className="plugin-info-grid">
            {(status?.harnessPlugins?.plugins || []).map((plugin) => {
              const state = harnessStateOf(plugin)
              return (
                <div className="plugin-info" key={plugin.key}>
                  <i className={state === 'enabled' ? 'online' : state === 'disabled' || state === 'not_loaded' ? 'disabled' : 'unknown'} />
                  <div>
                    <strong>{plugin.name} · {plugin.statusLabel}</strong>
                    <p>{plugin.featureLabel} · {plugin.toolName} · 来源：{plugin.evidence || 'Harness profile'}</p>
                  </div>
                </div>
              )
            })}
            {!harnessAvailable(status) && (
              <p className="muted-text">未读取到 Harness profile，页面暂用依赖服务健康状态做降级判断，不能视为 Harness 插件联动通过。</p>
            )}
          </div>
          <div className="plugin-info-grid">
            {(status?.plugins || []).map((plugin) => (
              <div className="plugin-info" key={plugin.key}>
                <i className={stateOf(plugin)} />
                <div>
                  <strong>{plugin.name} · {labelOf(plugin)}</strong>
                  <p>依赖服务健康状态，不作为 Harness 插件启用依据。</p>
                </div>
              </div>
            ))}
          </div>
        </Card>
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

function ExecutionPanel({ result }) {
  const normalized = normalizeExecution(result) || {}
  const success = normalized.outcome === 'SUCCESS' || normalized.success === true
  const attributes = Array.isArray(normalized.attributes) ? normalized.attributes : []
  const sandbox = normalized.sandbox || {}
  const error = classifyError(normalized)
  const compilation = sandbox.compilation || normalized.compilation
  const runStatus = sandbox.execution || (typeof normalized.execution === 'string' ? normalized.execution : '')
  const cleanup = sandbox.cleanup || normalized.cleanup
  const outcome = normalized.outcome || sandbox.outcome || (success ? 'SUCCESS' : '未返回')
  const generatedStatus = normalized.javaSource ? 'SUCCESS' : (success || normalized.policy ? 'SUCCESS' : '—')
  const stages = [
    { key: 'generate', label: '代码生成', status: generatedStatus },
    { key: 'compile', label: '编译', status: compilation || '—' },
    { key: 'run', label: '运行', status: runStatus || '—' },
    { key: 'cleanup', label: '清理', status: cleanup || '—' }
  ]
  const policyEvaluated = success || String(outcome).toUpperCase() === 'POLICY_NOT_SATISFIED'
  const steps = [
    { key: 'keygen', label: '密钥生成', ok: success || !!normalized.javaSource },
    { key: 'encrypt', label: '加密', ok: success || !!normalized.ciphertext },
    { key: 'auth', label: '授权判断', ok: policyEvaluated },
    { key: 'decrypt', label: '解密', ok: success || normalized.recovered != null }
  ]
  const recovered = normalized.recovered
  const recoveredText = recovered === '[已脱敏]' ? '已恢复（界面脱敏展示）' : String(recovered ?? '')

  return (
    <div className="result-stack execution-panel">
      <ResultBanner
        tone={success ? 'success' : 'warn'}
        title={`执行结果 · ${outcome}`}
        desc={normalized.message || (success ? '本次执行成功。' : error.brief)}
      />

      {!success && (
        <div className="error-category-row">
          <Badge tone="red">{error.label}</Badge>
          <span>{error.brief}</span>
          <code>{error.code}</code>
        </div>
      )}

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
        {recovered !== null && recovered !== undefined && (
          <div className="policy-row"><span>恢复明文</span><code>{recoveredText}</code></div>
        )}
        {sandbox && (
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
