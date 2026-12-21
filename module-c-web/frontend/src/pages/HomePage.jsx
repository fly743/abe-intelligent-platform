import { useEffect, useMemo, useRef, useState } from 'react'
import { abeApi } from '../api/abeApi.js'
import { caApi } from '../api/caApi.js'
import { Card, CodeBlock, EmptyState, JsonBlock, Loading, ResultBanner, Badge, Markdown } from '../components/ui.jsx'
import { useChatState, setChatState, resetChat } from '../store/chatStore.js'
import { recordWorkbenchEvidence } from '../store/evidenceStore.js'

const EXAMPLES = [
  '解释 CP-ABE 与传统对称加密、公钥加密的区别',
  '帮我生成 student AND xidian 的 ABE 加密代码并实际运行验证',
  '策略为 (role_doctor AND hospital_a) OR role_admin，用户只有 role_nurse 和 hospital_a，能否访问？',
  '演示 ABE 密钥生成、加密、授权判断和解密的完整流程'
]

const FLOW = ['自然语言需求', 'A 知识问答 / 策略解析', '注册中心属性', 'B 任务生成', '执行与验证', '结果汇总']

const WELCOME = {
  id: 'welcome',
  role: 'assistant',
  content: '你好，我是 ABE 多插件联动工作台。直接用自然语言描述问题或访问需求，系统会自动判断调用哪些插件，并展示问答内容、访问策略、生成代码、加解密流程和运行结果。'
}

function normalizePlan(plan) {
  if (!plan) return null
  if (typeof plan === 'string') return { policy: plan, explanation: '' }
  const policy = plan.policy || plan.expression || plan.accessPolicy || plan.strategy || plan.policyExpression || ''
  const explanation = plan.explanation || plan.reason || plan.description || plan.summary || ''
  const participants = plan.attributes || plan.users || plan.participants || null
  return { policy: typeof policy === 'string' ? policy : JSON.stringify(policy), explanation, participants }
}

export default function HomePage({ status, onNavigate }) {
  const chat = useChatState()
  const messages = chat.messages?.length ? chat.messages : [WELCOME]
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState('')
  const [attributes, setAttributes] = useState(null)
  const [attrError, setAttrError] = useState('')
  const [attrBusy, setAttrBusy] = useState(false)
  const bottomRef = useRef(null)
  const latest = chat.latest || null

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

  useEffect(() => { refreshAttributes() }, [])
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages.length, busy])

  const sending = !!busy

  async function send() {
    const text = prompt.trim()
    if (!text || sending) return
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
      if (data.success === false || data.stage === 'error') {
        const reason = data.gatewayResponse?.error || data.gatewayResponse?.message || data.message || data.error || '需求解析失败，请检查编排服务。'
        throw new Error(reason)
      }
      const questions = data.stage === 'clarify' ? (data.questions ?? []) : []
      const created = data.codegen?.task
      const qa = data.qa || null
      const answer = qa?.answer || qa?.data?.answer || data.plan?.explanation || ''
      const dispatchDoneAt = Date.now()

      let execution = null
      let execError = ''
      let execMs = 0
      if (created?.id && data.stage !== 'clarify') {
        setBusy('正在执行加解密并等待沙箱验证…')
        const execStart = Date.now()
        try {
          execution = await caApi.execute(created.id)
        } catch (failure) {
          execError = failure.message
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

      const enriched = { ...data, requirement, execution, execError, finishedAt: new Date().toLocaleString() }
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
      const failureText = `请求失败：${error.message}。请确认 8090 编排网关、A 模块和 B 模块已启动。`
      setChatState((previous) => ({
        ...previous,
        messages: (previous.messages?.length ? previous.messages : [WELCOME]).map((message) => (
          message.id === assistantId ? { ...message, loading: false, failed: true, content: failureText } : message
        )),
        latest: { success: false, message: error.message, failed: true, requirement, finishedAt: new Date().toLocaleString() }
      }))
    } finally {
      setBusy('')
      setPrompt('')
    }
  }

  async function executeTask(taskId) {
    if (!taskId || sending) return
    setBusy('正在执行任务并等待沙箱验证…')
    const execStart = Date.now()
    try {
      const execution = await caApi.execute(taskId)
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
        latest: { ...(previous.latest || {}), execution, execError: '' }
      }))
      refreshAttributes()
    } catch (failure) {
      setChatState((previous) => ({
        ...previous,
        latest: { ...(previous.latest || {}), execution: null, execError: failure.message }
      }))
    } finally {
      setBusy('')
    }
  }

  const plan = normalizePlan(latest?.plan)
  const qa = latest?.qa || null
  const answer = qa?.answer || qa?.data?.answer || latest?.plan?.explanation || latest?.answer || ''
  const citations = qa?.citations || qa?.sources || qa?.references || latest?.citations || []
  const codegen = latest?.codegen || null
  const task = codegen?.task || null
  const execution = latest?.execution || null
  const timeline = latest?.timeline || []
  const questions = latest?.questions || []

  const aUsed = !!(latest && (answer || plan || qa || questions.length))
  const bUsed = !!(latest && (codegen || execution))
  const caUsed = !!(latest && (task || execution))

  // 每次提问后 A / B 卡片都展示：未涉及的插件明确标记为「无关」。
  const pluginsUsed = useMemo(() => [
    { key: 'A', name: 'A · ABE 知识问答', desc: '问答内容与访问策略解析', used: aUsed },
    { key: 'B', name: 'B · 代码生成与验证', desc: '任务生成、加解密执行与沙箱验证', used: bUsed },
    { key: 'CA', name: '注册中心 · 用户属性', desc: '统一签发与校验用户授权属性', used: caUsed }
  ], [aUsed, bUsed, caUsed])

  return (
    <div className="home-layout">
      <div className="chat-column">
        <Card
          className="chat-card"
          title="自然语言对话"
          desc="描述你要了解的 ABE 问题，或需要加密保护的访问需求。"
          extra={<button type="button" className="ghost-btn" onClick={() => { resetChat(); setPrompt('') }}>新对话</button>}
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

          <div className="example-chips">
            {EXAMPLES.map((example) => (
              <button key={example} type="button" className="chip" onClick={() => setPrompt(example)}>{example}</button>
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
              placeholder="例如：帮我写一段 student AND xidian 的 ABE 加密代码并实际运行验证"
              rows={3}
              disabled={sending}
            />
            <button className="primary-btn send-btn" onClick={send} disabled={sending || !prompt.trim()}>
              {sending ? '联动执行中…' : (chat.pendingRequirement ? '补充并执行' : '提交需求')}
            </button>
          </div>
        </Card>

        <Card
          title="我的授权属性"
          extra={<button type="button" className="ghost-btn" disabled={attrBusy} onClick={refreshAttributes}>{attrBusy ? '刷新中…' : '刷新属性'}</button>}
        >
          {attrError && <ResultBanner tone="warn" title="属性服务暂不可用" desc={attrError} />}
          {!attrError && attributes === null && <p className="muted-text">正在读取当前用户的授权属性…</p>}
          {!attrError && attributes && attributes.length === 0 && (
            <p className="muted-text">当前账号还没有授权属性，B 模块执行策略校验时会返回授权不满足。可前往「注册中心属性」提交属性申请。</p>
          )}
          {!attrError && attributes && attributes.length > 0 && (
            <div className="attr-chips">
              {attributes.map((item) => <span className="attr-chip" key={item}>{item}</span>)}
            </div>
          )}
          <div className="form-actions">
            <button type="button" className="text-btn" onClick={() => onNavigate?.('registry')}>前往注册中心属性 →</button>
          </div>
        </Card>
      </div>

      <div className="result-column">
        <Card
          title="联动结果"
          desc="自动汇总本次请求涉及的问答内容、访问策略、生成代码、加解密流程与运行结果。"
          extra={<Badge tone={latest?.success ? 'green' : latest ? 'red' : 'gray'}>{latest?.success ? '联动成功' : latest ? '存在异常' : '等待请求'}</Badge>}
        >
          {!latest && <EmptyState title="等待自然语言请求" desc="在左侧输入问题或需求，这里会展示多插件联动全过程。" />}

          {latest && (
            <div className="result-stack">
              <ResultBanner
                tone={latest.failed || latest.success === false ? 'error' : 'success'}
                title={latest.failed || latest.success === false ? '本次联动出现异常' : '多插件联动完成'}
                desc={latest.message
                  ? latest.message
                  : `${latest.source ? `调度来源：${latest.source}；` : ''}${latest.durationMs ? `网关耗时 ${latest.durationMs} ms；` : ''}${latest.finishedAt ? `完成于 ${latest.finishedAt}` : ''}`}
              />

              {pluginsUsed.length > 0 && (
                <div className="plugin-used-row">
                  {pluginsUsed.map((item) => (
                    <div className="plugin-used" key={item.key} style={{ opacity: item.used ? 1 : 0.55 }}>
                      <span className="plugin-used-icon">{item.key}</span>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <div>
                          <strong>{item.name}</strong>
                          <p>{item.desc}</p>
                        </div>
                        <Badge tone={item.used ? 'green' : 'gray'}>{item.used ? '已调用' : '无关'}</Badge>
                      </div>
                    </div>
                  ))}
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

              <div className="result-section plugin-block plugin-block-a" style={{ opacity: aUsed ? 1 : 0.75 }}>
                  <div className="plugin-block-head">
                    <span className="plugin-block-tag a">A</span>
                    <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                      <div>
                        <h3>ABE 知识问答与访问策略</h3>
                        <p className="muted-text">ABE 知识问答插件 · 概念解释、方案对比、引用检索与需求转策略</p>
                      </div>
                      <Badge tone={aUsed ? 'green' : 'gray'}>{aUsed ? '已调用' : '无关'}</Badge>
                    </div>
                  </div>

                  {!aUsed && (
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
                      </div>
                      <JsonBlock data={latest.plan} title="访问策略原始返回" />
                    </>
                  )}

                  {qa && !plan && <JsonBlock data={qa} title="知识问答原始返回" />}
                </div>

              <div className="result-section plugin-block plugin-block-b" style={{ opacity: bUsed ? 1 : 0.75 }}>
                  <div className="plugin-block-head">
                    <span className="plugin-block-tag b">B</span>
                    <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                      <div>
                        <h3>代码生成与运行验证</h3>
                        <p className="muted-text">ABE 代码生成与验证插件 · 策略解析、密钥/加密/解密代码生成、沙箱运行验证</p>
                      </div>
                      <Badge tone={bUsed ? 'green' : 'gray'}>{bUsed ? '已调用' : '无关'}</Badge>
                    </div>
                  </div>

                  {!bUsed && (
                    <ResultBanner tone="idle" title="与本次问题无关" desc="本次问题不涉及 ABE 代码生成与运行验证，B 插件未调用。" />
                  )}

                  {codegen?.error && <ResultBanner tone="error" title="任务生成失败" desc={codegen.error} />}

                  {task && (
                    <div className="task-card">
                      <div className="task-card-row"><span>任务编号</span><code>{task.id}</code></div>
                      <div className="task-card-row"><span>访问策略</span><code>{task.policy}</code></div>
                      {task.plaintext && <div className="task-card-row"><span>演示明文</span><code>{task.plaintext}</code></div>}
                      {!execution && (
                        <button type="button" className="primary-btn" disabled={sending} onClick={() => executeTask(task.id)}>
                          {sending ? '正在执行…' : '执行加解密验证'}
                        </button>
                      )}
                    </div>
                  )}

                  {latest.execError && <ResultBanner tone="error" title="任务执行失败" desc={latest.execError} />}

                  {execution && <ExecutionPanel result={execution} />}
                </div>

              {!answer && !plan && !codegen && !latest.failed && (
                <ResultBanner tone="warn" title="本次未返回可展示的插件结果" desc="可展开下方原始返回查看网关响应。" />
              )}

              <JsonBlock data={latest} title="本次联动完整原始返回" />

              <div className="quick-nav">
                {onNavigate && <button className="text-btn" onClick={() => onNavigate('history')}>查看调用历史 →</button>}
              </div>
            </div>
          )}
        </Card>

        <Card title="插件状态与说明" desc="系统自动判断本次请求调用哪些插件，无需手动选择。">
          <div className="plugin-info-grid">
            {(status?.plugins || []).map((plugin) => (
              <div className="plugin-info" key={plugin.key}>
                <i className={plugin.reachable ? 'online' : 'offline'} />
                <div>
                  <strong>{plugin.name} {plugin.reachable ? '· 在线' : '· 离线'}</strong>
                  <p>{plugin.description}</p>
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
/* B 插件执行结果 */
/* ------------------------------------------------------------------ */

function ExecutionPanel({ result }) {
  const success = result.outcome === 'SUCCESS' || result.success === true
  const attributes = Array.isArray(result.attributes) ? result.attributes : []
  const sandbox = result.sandbox || null
  const steps = [
    { key: 'keygen', label: '密钥生成', ok: success || !!result.javaSource },
    { key: 'encrypt', label: '加密', ok: success || !!result.ciphertext },
    { key: 'auth', label: '授权判断', ok: success },
    { key: 'decrypt', label: '解密', ok: success || !!result.recovered }
  ]

  return (
    <div className="result-stack execution-panel">
      <ResultBanner
        tone={success ? 'success' : 'warn'}
        title={`执行结果 · ${result.outcome || (success ? 'SUCCESS' : '未通过')}`}
        desc={result.message}
      />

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
        {result.policy && <div className="policy-row"><span>实际执行策略</span><code>{result.policy}</code></div>}
        {attributes.length > 0 && <div className="policy-row"><span>本次真实属性</span><p>{attributes.join('、')}</p></div>}
        {result.recovered !== null && result.recovered !== undefined && (
          <div className="policy-row"><span>恢复明文</span><code>{String(result.recovered)}</code></div>
        )}
        {sandbox && (
          <div className="policy-row">
            <span>Docker 沙箱</span>
            <p>
              结果 {sandbox.outcome || '—'}；编译 {sandbox.compilation || '—'}；运行 {sandbox.execution || '—'}；清理 {sandbox.cleanup || '—'}
              {sandbox.message ? `；${sandbox.message}` : ''}
            </p>
          </div>
        )}
      </div>

      {result.ciphertext && (
        <details className="json-details">
          <summary>查看业务密文</summary>
          <pre className="json-block ciphertext">{result.ciphertext}</pre>
        </details>
      )}

      {result.javaSource && <CodeBlock code={result.javaSource} title="生成的 ABE 代码" />}
    </div>
  )
}