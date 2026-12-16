import { useState } from 'react'
import { abeApi } from '../api/abeApi.js'
import { Card, JsonBlock, Loading, ResultBanner, Badge } from '../components/ui.jsx'

const DEFAULT_QUESTION = '解释 CP-ABE 的访问控制流程，并给出 student AND xidian 策略下的授权判断示例。'

export default function BenchmarkPage({ status }) {
  const [question, setQuestion] = useState(DEFAULT_QUESTION)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)

  const run = async () => {
    if (!question.trim() || loading) return
    setLoading(true)
    setResult(null)
    try {
      const res = await abeApi.compareBenchmark({ prompt: question, question, model: status?.model?.name })
      setResult(res.data || res)
    } catch (error) {
      setResult({ success: false, message: error.message })
    } finally {
      setLoading(false)
    }
  }

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `abe-benchmark-${Date.now()}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const servers = result?.servers || []
  const summary = result?.summary

  return (
    <div className="stack">
      <Card
        title="两台服务器 AB 对照测评"
        desc="对应老师新增要求：在实际运行验收中进行测评。同一问题分别请求两套 A/编排服务，记录成功率、耗时、回答长度和原始返回。"
        extra={<Badge tone="blue">模型由后端配置，前端不提供切换按钮</Badge>}
      >
        <div className="benchmark-config">
          <div><span>服务器 A</span><strong>{status?.benchmark?.server1?.name || '服务器A'}</strong><code>{status?.benchmark?.server1?.url || 'http://localhost:8090'}</code></div>
          <div><span>服务器 B</span><strong>{status?.benchmark?.server2?.name || '服务器B'}</strong><code>{status?.benchmark?.server2?.url || 'http://第二台IP:8090'}</code></div>
          <div><span>当前模型策略</span><strong>{status?.model?.provider} / {status?.model?.name}</strong><code>{status?.model?.routeMode}</code></div>
        </div>
        <textarea className="large-textarea" rows={4} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="输入用于 AB 对照的同一道测试题..." />
        <div className="form-actions">
          <button className="primary-btn" onClick={run} disabled={loading || !question.trim()}>{loading ? '两台服务器实际测评中...' : '开始 AB 对照测评'}</button>
          <button className="ghost-btn" onClick={exportJson} disabled={!result}>导出测评 JSON</button>
        </div>
        {loading && <Loading text="正在并行请求两台服务器，等待实际问答结果..." />}
      </Card>

      {result && (
        <>
          <Card title="测评汇总">
            <ResultBanner tone={summary?.successCount > 0 ? 'success' : 'error'} title={summary?.winnerByLatency || '测评完成'} desc={summary?.note || result.message} />
            <div className="summary-grid four">
              <div><span>成功服务器</span><strong>{summary?.successCount ?? 0}/{summary?.serverCount ?? 2}</strong></div>
              <div><span>平均耗时</span><strong>{summary?.averageLatencyMs ?? 0} ms</strong></div>
              <div><span>最快成功节点</span><strong>{summary?.winnerByLatency || '—'}</strong></div>
              <div><span>测试问题</span><strong className="ellipsis">{result.question?.slice(0, 24) || '—'}</strong></div>
            </div>
          </Card>

          <div className="benchmark-columns">
            {servers.map((server, index) => (
              <Card key={index} title={server.name} desc={server.url} extra={<Badge tone={server.success ? 'green' : 'red'}>{server.success ? '成功' : '失败'}</Badge>}>
                <div className="summary-grid">
                  <div><span>耗时</span><strong>{server.durationMs ?? '—'} ms</strong></div>
                  <div><span>回答长度</span><strong>{server.answerLength ?? 0} 字</strong></div>
                </div>
                <div className="answer-box">{server.answer || '未解析到文本答案，请查看原始返回。'}</div>
                <JsonBlock data={server.rawResponse || server.error} title="服务器原始返回" />
              </Card>
            ))}
          </div>

          <Card title="完整测评记录">
            <JsonBlock data={result} title="AB 测评完整 JSON" />
          </Card>
        </>
      )}

      {!result && !loading && (
        <Card title="测评说明">
          <div className="capability-list">
            <div><strong>同题对照</strong><span>两台服务器使用相同问题、相同模型策略和相同超时设置。</span></div>
            <div><strong>实际运行</strong><span>不是静态截图对比，而是通过 C 后端真实请求 A/编排服务并记录响应。</span></div>
            <div><strong>指标记录</strong><span>记录成功率、响应耗时、回答长度、错误信息和原始 JSON。</span></div>
            <div><strong>验收演示</strong><span>答辩时可展示插件安装/知识库完善前后的回答差异，以及两台服务器的对照结果。</span></div>
          </div>
        </Card>
      )}
    </div>
  )
}
