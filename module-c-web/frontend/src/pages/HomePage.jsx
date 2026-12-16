import { useRef, useState } from 'react'
import { abeApi, extractAnswer, extractSourceCode } from '../api/abeApi.js'
import { Card, CodeBlock, EmptyState, JsonBlock, Loading, ResultBanner, Badge } from '../components/ui.jsx'

const EXAMPLES = [
  '解释 CP-ABE 与传统对称加密、公钥加密的区别',
  '帮我生成 student AND xidian 的 ABE 加密代码并实际运行验证',
  '策略为 (role_doctor AND hospital_a) OR role_admin，用户只有 role_nurse 和 hospital_a，能否访问？',
  '演示 ABE 密钥生成、加密、授权判断和解密的完整流程'
]

const FLOW = ['自然语言需求', 'A 知识问答/策略解析', '注册中心属性', 'B 代码生成', 'Docker 运行验证', '结果汇总展示']

export default function HomePage({ status, onNavigate }) {
  const [prompt, setPrompt] = useState('')
  const [userId, setUserId] = useState('user-001')
  const [messages, setMessages] = useState([
    { id: 'welcome', role: 'assistant', content: '你好，我是 ABE 多插件联动工作台。输入自然语言需求后，C 模块会调度 A 问答插件、注册中心和 B 代码验证插件。' }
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
      const res = await abeApi.dispatch({ prompt: text, userId, plugin: 'auto' })
      const data = res.data || res
      const answer = extractAnswer(data) || '联动请求已完成，可在右侧查看插件返回、代码和原始 JSON。'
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
  const sourceCode = latest ? extractSourceCode(latest) : ''
  const timeline = latest?.timeline || []
  const codegen = latest?.codegen
  const qa = latest?.qa

  return (
    <div className="home-layout">
      <div className="chat-column">
        <Card className="chat-card" title="统一自然语言交互入口" desc="支持 A 问答、策略解析、注册中心属性、B 代码生成与运行验证联动。">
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
            <label className="user-id-field">
              <span>当前用户</span>
              <input value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="user-001" />
            </label>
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
              {loading ? '联动执行中...' : '提交并联动执行'}
            </button>
          </div>
        </Card>
      </div>

      <div className="result-column">
        <Card
          title="联动结果工作台"
          desc="展示问答内容、访问策略、生成代码、加解密流程、运行日志和原始返回。"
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

              {latest.registry && (
                <div className="result-section">
                  <h3>注册中心用户属性</h3>
                  <JsonBlock data={latest.registry} title="注册中心返回" />
                </div>
              )}

              {latest.policyAnalysis && (
                <div className="result-section">
                  <h3>访问策略解析结果</h3>
                  <JsonBlock data={latest.policyAnalysis} title="A 模块策略解析" />
                </div>
              )}

              {sourceCode && <CodeBlock code={sourceCode} title="B 模块生成代码" />}

              {codegen && (
                <div className="result-section">
                  <h3>B 模块运行验证</h3>
                  <JsonBlock data={codegen} title="代码生成与 Docker 运行结果" />
                </div>
              )}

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
