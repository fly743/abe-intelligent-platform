import { useState } from 'react'
import { abeApi, extractAnswer } from '../api/abeApi.js'
import { Card, JsonBlock, Loading, ResultBanner, Badge } from '../components/ui.jsx'

const QUICK_QUESTIONS = [
  '什么是 CP-ABE？它和普通公钥加密有什么区别？',
  'ABE 中属性、访问策略、密钥和密文之间是什么关系？',
  '请对比 KP-ABE 与 CP-ABE 的适用场景。',
  'ABE 在医疗数据共享、政务数据访问控制中有哪些应用？'
]

export default function QaPage({ status }) {
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [policyRequirement, setPolicyRequirement] = useState('')
  const [policyLoading, setPolicyLoading] = useState(false)
  const [policyResult, setPolicyResult] = useState(null)

  const ask = async () => {
    if (!question.trim() || loading) return
    setLoading(true)
    setResult(null)
    try {
      const res = await abeApi.askQa({ question, prompt: question, model: status?.model?.name })
      setResult(res.data || res)
    } catch (error) {
      setResult({ success: false, message: error.message })
    } finally {
      setLoading(false)
    }
  }

  const extractPolicy = async () => {
    if (!policyRequirement.trim() || policyLoading) return
    setPolicyLoading(true)
    setPolicyResult(null)
    try {
      const res = await abeApi.extractPolicy({ requirement: policyRequirement, prompt: policyRequirement })
      setPolicyResult(res.data || res)
    } catch (error) {
      setPolicyResult({ success: false, message: error.message })
    } finally {
      setPolicyLoading(false)
    }
  }

  const answer = extractAnswer(result)
  const citations = result?.citations || result?.data?.citations || result?.sources || []
  const pluginA = status?.plugins?.find((p) => p.key === 'A')

  return (
    <div className="page-grid two-col">
      <div className="stack">
        <Card
          title="ABE 知识问答插件"
          desc="对应实施方案第 1 项：整理 ABE 原理、算法和应用资料，实现概念解释、方案对比和常见问题解答。"
          extra={<Badge tone={pluginA?.reachable ? 'green' : 'red'}>{pluginA?.reachable ? 'A 在线' : 'A 离线'}</Badge>}
        >
          <div className="quick-list">
            {QUICK_QUESTIONS.map((q) => (
              <button key={q} className="chip" onClick={() => setQuestion(q)}>{q}</button>
            ))}
          </div>
          <textarea className="large-textarea" value={question} onChange={(e) => setQuestion(e.target.value)} rows={5} placeholder="输入 ABE 概念、算法、方案对比或常见问题..." />
          <div className="form-actions">
            <button className="primary-btn" onClick={ask} disabled={loading || !question.trim()}>{loading ? '检索与问答中...' : '提交知识问答'}</button>
            <button className="ghost-btn" onClick={() => { setQuestion(''); setResult(null) }}>清空</button>
          </div>
        </Card>

        <Card title="自然语言需求转访问策略" desc="A 模块可把“谁能看什么”的自然语言需求解析为策略表达式，供 B 模块继续生成代码。">
          <textarea className="large-textarea" value={policyRequirement} onChange={(e) => setPolicyRequirement(e.target.value)} rows={3} placeholder="例如：医生和医院 A 的用户可以访问，管理员也可以访问" />
          <div className="form-actions">
            <button className="primary-btn" onClick={extractPolicy} disabled={policyLoading || !policyRequirement.trim()}>{policyLoading ? '解析中...' : '解析访问策略'}</button>
          </div>
          {policyLoading && <Loading text="正在调用 A 模块策略解析接口..." />}
          {policyResult && <JsonBlock data={policyResult} title="策略解析结果" />}
        </Card>
      </div>

      <div className="stack">
        <Card title="问答结果与引用依据" desc="页面优先展示答案、引用来源和原始 JSON，方便答辩演示与联调核对。">
          {loading && <Loading />}
          {!loading && !result && <div className="empty-state"><div className="empty-icon">QA</div><strong>等待提问</strong><p>提交问题后，这里展示 A 模块返回的知识回答。</p></div>}
          {result && (
            <div className="result-stack">
              <ResultBanner tone={result.success === false ? 'error' : 'success'} title={result.success === false ? '问答请求失败' : '问答返回成功'} desc={result.message || '已收到 A 模块响应'} />
              {answer && <div className="answer-box">{answer}</div>}
              {Array.isArray(citations) && citations.length > 0 && (
                <div className="result-section">
                  <h3>引用来源</h3>
                  <div className="citation-list">
                    {citations.map((item, index) => (
                      <div className="citation-item" key={index}>
                        <strong>[{index + 1}] {item.title || item.source || item.file || '知识片段'}</strong>
                        <p>{item.content || item.text || item.snippet || JSON.stringify(item)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <JsonBlock data={result} title="A 模块原始返回" />
            </div>
          )}
        </Card>

        <Card title="插件能力说明">
          <div className="capability-list">
            <div><strong>概念解释</strong><span>CP-ABE、KP-ABE、属性、策略、密钥、密文等基础概念。</span></div>
            <div><strong>方案对比</strong><span>对比不同 ABE 方案、适用场景、安全模型和性能特点。</span></div>
            <div><strong>FAQ 解答</strong><span>覆盖密钥生成、加密、解密、策略不满足等常见问题。</span></div>
            <div><strong>检索增强</strong><span>基于知识库检索和引用校验，减少无依据回答。</span></div>
          </div>
        </Card>
      </div>
    </div>
  )
}
