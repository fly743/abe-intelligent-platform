import { useRef, useState } from 'react'
import { abeApi, extractAnswer } from '../api/abeApi.js'
import { Card, EmptyState, JsonBlock, Loading, ResultBanner, Badge } from '../components/ui.jsx'

const EXAMPLES = [
  '解释 CP-ABE 与传统对称加密、公钥加密的区别',
  '帮我生成 student AND xidian 的 ABE 加密代码并实际运行验证',
  '策略为 (role_doctor AND hospital_a) OR role_admin，用户只有 role_nurse 和 hospital_a，能否访问？',
  '演示 ABE 密钥生成、加密、授权判断和解密的完整流程'
]

const FLOW = ['自然语言需求', '知识问答与策略解析', '创建待确认任务', '用户确认后执行']

export default function HomePage({ status, onNavigate, onOpenTask }) {
  const [prompt, setPrompt] = useState('')
  const [messages, setMessages] = useState([
    { id: 'welcome', role: 'assistant', content: '输入 ABE 问题或访问需求。生成策略后，可在代码验证页核对并确认加解密任务。' }
  ])
  const [latest, setLatest] = useState(null)
  const [loading, setLoading] = useState(false)
  const bottomRef = useRef(null)

  const send = async () => {
    const text = prompt.trim()
    if (!text || loading) return

    const userMessage = { id: `u-${Date.now()}`, role: 'user', content: text }
    const loadingId = `a-${Date.now()}`
    setMessages((prev) => [...prev, userMessage, { id: loadingId, role: 'assistant', loading: true }])
    setPrompt('')
    setLoading(true)

    try {
      const res = await abeApi.dispatch({ prompt: text, plugin: 'auto' })
      const data = res.data || res
      const answer = extractAnswer(data) || '可在右侧查看解析结果和生成的待确认任务。'
      setLatest(data)
      setMessages((prev) => prev.map((m) => m.id === loadingId ? { ...m, loading: false, content: answer, data } : m))
    } catch (error) {
      setLatest({ success: false, message: error.message })
      setMessages((prev) => prev.map((m) => m.id === loadingId ? {
        ...m,
        loading: false,
        content: `请求失败：${error.message}。请确认 C 后端 8088、编排网关 8090、A/B 服务已启动。`
      } : m))
    } finally {
      setLoading(false)
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 80)
    }
  }

  const answer = latest ? extractAnswer(latest) : ''
  const timeline = latest?.timeline || []
  const codegen = latest?.codegen
  const qa = latest?.qa

  return (
    <div className="home-layout">
      <div className="chat-column">
        <Card className="chat-card" title="自然语言需求" desc="该入口会调用已配置的模型 API，可能产生费用。">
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
                <div className="bubble">
                  {message.loading ? <Loading text="正在调度插件并等待运行结果..." /> : <p>{message.content}</p>}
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
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
              }}
              placeholder="例如：帮我写一段 student AND xidian 的 ABE 加密代码并实际运行验证"
              rows={3}
            />
            <button className="primary-btn send-btn" onClick={send} disabled={loading || !prompt.trim()}>
              {loading ? '正在解析…' : '提交需求'}
            </button>
          </div>
        </Card>
      </div>

      <div className="result-column">
        <Card
          title="联动结果工作台"
          desc="查看问答、访问策略和待确认任务。"
          extra={<Badge tone={latest?.success ? 'green' : latest ? 'red' : 'gray'}>{latest?.success ? '联动成功' : latest ? '存在异常' : '等待请求'}</Badge>}
        >
          {!latest && <EmptyState title="等待自然语言请求" desc="在左侧输入需求后，这里会展示多插件联动全过程。" />}

          {latest && (
            <div className="result-stack">
              <ResultBanner
                tone={latest.success ? 'success' : 'error'}
                title={latest.success ? '多插件联动完成' : '联动过程中出现异常'}
                desc={latest.source ? `调度来源：${latest.source}；总耗时：${latest.durationMs || '—'} ms` : latest.message}
              />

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

              {answer && (
                <div className="result-section">
                  <h3>A 模块问答 / 需求理解</h3>
                  <div className="answer-box">{answer}</div>
                </div>
              )}

              {latest.plan && (
                <div className="result-section">
                  <h3>访问策略解析结果</h3>
                  <JsonBlock data={latest.plan} title="A 模块策略解析" />
                </div>
              )}

              {codegen?.task && (
                <div className="result-section">
                  <h3>待确认的 CA 任务</h3>
                  <p>{codegen.task.policy}</p>
                  <button type="button" className="primary-btn" onClick={() => onOpenTask(codegen.task.id)}>核对并确认任务</button>
                </div>
              )}
              {codegen?.error && <ResultBanner tone="error" title="任务创建失败" desc={codegen.error} />}

              {qa && !answer && (
                <div className="result-section">
                  <h3>A 模块原始返回</h3>
                  <JsonBlock data={qa} title="知识问答原始 JSON" />
                </div>
              )}

              <div className="quick-nav">
                <button className="text-btn" onClick={() => onNavigate('qa')}>进入 ABE 问答页 →</button>
                <button className="text-btn" onClick={() => onNavigate('codegen')}>进入代码验证页 →</button>
                <button className="text-btn" onClick={() => onNavigate('benchmark')}>进入 AB 测评页 →</button>
              </div>
            </div>
          )}
        </Card>

        <Card title="插件说明" desc="首页自动调度，不需要手动选择大模型。">
          <div className="plugin-info-grid">
            {(status?.plugins || []).map((plugin) => (
              <div className="plugin-info" key={plugin.key}>
                <StatusDot reachable={plugin.reachable} />
                <div>
                  <strong>{plugin.name}</strong>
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

function StatusDot({ reachable }) {
  return <i className={reachable ? 'online' : 'offline'} />
}
