import { useState } from 'react'
import { abeApi } from '../api/abeApi.js'
import { Card, Badge, ResultBanner, Loading, EmptyState, Markdown } from '../components/ui.jsx'
import { recordBenchmarkEvidence } from '../store/evidenceStore.js'

/** 把可能是对象/数组的错误信息转成可渲染文本，避免 React 渲染对象导致白屏。 */
function toText(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  if (typeof value === 'string') return value
  try {
    const inner = value.upstreamError || value.message || value.error
    if (typeof inner === 'string' && inner.trim()) return inner
    const text = JSON.stringify(value)
    return text.length > 300 ? `${text.slice(0, 300)}…` : text
  } catch {
    return fallback
  }
}

export default function BenchmarkPage({ status }) {
  const [question, setQuestion] = useState('解释 CP-ABE 与传统公钥加密的区别，并说明它适合哪些场景。')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const servers = status?.benchmark ? [status.benchmark.server1, status.benchmark.server2].filter(Boolean) : []
  const model = status?.model

  const run = async (event) => {
    event.preventDefault()
    const text = question.trim()
    if (!text) {
      setError('请输入要对比的测试问题。')
      return
    }
    setLoading(true)
    setError('')
    try {
      const response = await abeApi.compareBenchmark({ prompt: text, question: text, model: model?.name })
      const bench = response.data ?? response
      recordBenchmarkEvidence(bench)
      setResult(bench)
    } catch (failure) {
      setError(failure.message)
      setResult(null)
    } finally {
      setLoading(false)
    }
  }

  const exportResult = () => {
    if (!result) return
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `abe-benchmark-${Date.now()}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const summary = result?.summary
  const serverResults = result?.servers || []

  return (
    <div className="page-stack">
      <Card
        title="AB 对照测评"
        desc="同一个问题分别发送到两台部署服务器，对比响应时延、回答长度与成功率，用于评估不同后端的实际表现。"
        extra={<Badge tone={model?.name ? 'blue' : 'gray'}>模型：{model?.name || '后端配置'}</Badge>}
      >
        <div className="benchmark-config">
          {servers.map((server, index) => (
            <div className="benchmark-config-item" key={server.url || index}>
              <span>{server.name || `服务器 ${index + 1}`}</span>
              <code>{server.url || '未配置'}</code>
            </div>
          ))}
        </div>
        <form className="ca-form" onSubmit={run}>
          <label className="field">
            <span>测试问题</span>
            <textarea rows={3} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="输入用于对照测评的问题" />
          </label>
          <div className="form-actions">
            <button type="submit" className="primary-btn" disabled={loading}>{loading ? '正在对比…' : '开始对照测评'}</button>
            {result && <button type="button" className="ghost-btn" onClick={exportResult}>导出 JSON 报告</button>}
          </div>
        </form>
        <p className="muted-text">回答所用模型由后端统一配置，前端只展示测评结果，不提供模型切换入口。</p >
      </Card>

      {error && <ResultBanner tone="error" title="测评失败" desc={error} />}
      {loading && <Card><Loading text="正在同时请求两台服务器，最长等待 30 秒…" /></Card>}

      {!loading && !result && !error && (
        <Card><EmptyState title="暂无测评结果" desc="提交测试问题后，两台服务器的回答会并排展示。" icon="测" /></Card>
      )}

      {!loading && result && (
        <>
          {summary && (
            <Card title="测评摘要" desc={toText(summary.note, `测试问题：${result.question || question}`)}>
              <div className="summary-grid four">
                <div><span>成功服务器</span><strong>{summary.successCount ?? 0}/{summary.serverCount ?? serverResults.length}</strong></div>
                <div><span>平均时延</span><strong>{summary.averageLatencyMs ?? '—'} ms</strong></div>
                <div><span>时延最优</span><strong>{summary.winnerByLatency || '—'}</strong></div>
                <div><span>测试问题字数</span><strong>{(result.question || question).length}</strong></div>
              </div>
            </Card>
          )}

          <div className="benchmark-columns">
            {serverResults.map((server, index) => (
              <Card
                key={server.name || index}
                title={server.name || `服务器 ${index + 1}`}
                desc={server.url}
                extra={<Badge tone={server.success ? 'green' : 'red'}>{server.success ? `${server.durationMs ?? '—'} ms` : '失败'}</Badge>}
              >
                <div className="result-stack">
                  {!server.success && <ResultBanner tone="error" title="该服务器未返回有效回答" desc={toText(server.error, '请检查部署地址与网络连通性。')} />}
                  {server.success && (
                    <>
                      <div className="answer-meta">回答长度：{server.answerLength ?? (typeof server.answer === 'string' ? server.answer.length : 0)} 字符</div>
                      {typeof server.answer === 'string' && server.answer.trim()
                        ? <div className="answer-box"><Markdown text={server.answer} /></div>
                        : <div className="answer-box plain">{toText(server.answer, '（空回答）')}</div>}
                    </>
                  )}
                  {server.rawResponse && (
                    <details className="json-details">
                      <summary>原始响应</summary>
                      <pre className="json-block">{typeof server.rawResponse === 'string' ? server.rawResponse : JSON.stringify(server.rawResponse, null, 2)}</pre>
                    </details>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  )
}