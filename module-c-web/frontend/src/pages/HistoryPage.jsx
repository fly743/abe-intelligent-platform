import { useEffect, useState } from 'react'
import { abeApi } from '../api/abeApi.js'
import { Card, Badge, JsonBlock, EmptyState, ResultBanner, Loading } from '../components/ui.jsx'

function pluginLabel(item) {
  const response = item?.response && typeof item.response === 'object' ? item.response : {}
  const gateway = response.gatewayResponse && typeof response.gatewayResponse === 'object' ? response.gatewayResponse : {}
  const qa = response.qa ?? gateway.qa
  const codegen = response.codegen ?? gateway.codegen
  const plan = response.plan ?? gateway.plan
  const labels = []
  if (plan != null && codegen != null) labels.push('A 策略抽取')
  if (codegen != null) labels.push('ABE 代码生成与验证插件（B）')
  if (qa != null || response.routingFallback) labels.push('ABE 知识问答插件（A）')
  if (!labels.length && plan != null) labels.push('A 策略抽取（未创建代码任务）')
  if (!labels.length && item.plugin && item.plugin !== 'auto') return `指定路由：${item.plugin}`
  if (!labels.length) {
    return response.stage === 'error' || response.success === false
      ? '网关编排失败（未获取到 A/B 结果）'
      : 'C 编排入口（未识别到具体插件返回）'
  }
  return [...new Set(labels)].join(' + ')
}

export default function HistoryPage() {
  const [items, setItems] = useState([])
  const [selected, setSelected] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const response = await abeApi.getHistory()
      const list = response.data ?? response
      const safe = Array.isArray(list) ? list : []
      setItems(safe)
      setSelected(safe[0] || null)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const clear = async () => {
    if (!window.confirm('确认清空当前账号的调用历史吗？此操作不可恢复。')) return
    try {
      await abeApi.clearHistory()
      setItems([])
      setSelected(null)
      setMessage('调用历史已清空。')
    } catch (failure) {
      setError(failure.message)
    }
  }

  return (
    <div className="page-stack">
      <Card
        title="调用历史"
        desc="仅显示当前账号的调用记录，其他账号无法查看。后端重启后记录清空。"
        extra={
          <div className="row-actions">
            <button type="button" className="ghost-btn" onClick={load} disabled={loading}>{loading ? '刷新中…' : '刷新'}</button>
            <button type="button" className="ghost-btn danger" onClick={clear} disabled={!items.length}>清空历史</button>
          </div>
        }
      >
        {message && <ResultBanner tone="success" title={message} />}
        {error && <ResultBanner tone="error" title="加载失败" desc={error} />}
        {loading && !items.length && <Loading text="正在读取调用历史…" />}
        {!loading && !items.length && !error && <EmptyState title="暂无调用记录" desc="在工作台发起一次自然语言请求后会记录在这里。" icon="史" />}

        {!!items.length && (
          <div className="history-layout">
            <div className="history-list">
              {items.map((item) => (
                <button key={item.id} type="button" className={`history-item ${selected?.id === item.id ? 'active' : ''}`} onClick={() => setSelected(item)}>
                  <div className="history-item-head">
                    <strong>{item.prompt ? item.prompt.slice(0, 26) : '（无输入）'}</strong>
                    <Badge tone={item.success ? 'green' : 'red'}>{item.success ? '成功' : '失败'}</Badge>
                  </div>
                  <p>{item.time} · {item.durationMs ?? '—'} ms · {pluginLabel(item)}</p>
                </button>
              ))}
            </div>
            <div className="history-detail">
              {selected ? (
                <>
                  <div className="policy-card">
                    <div className="policy-row"><span>请求内容</span><p>{selected.prompt || '—'}</p></div>
                    <div className="policy-row"><span>时间 / 耗时</span><p>{selected.time || '—'} · {selected.durationMs ?? '—'} ms</p></div>
                    <div className="policy-row"><span>调用插件</span><p>{pluginLabel(selected)}</p></div>
                    <div className="policy-row"><span>调用用户</span><p>{selected.userId || '旧记录未保存用户'}</p></div>
                    {selected.runId && <a href={`?page=home&runId=${encodeURIComponent(selected.runId)}`}>打开这段工作台对话 →</a>}
                  </div>
                  <JsonBlock data={selected} title="完整记录 JSON" />
                </>
              ) : (
                <EmptyState title="选择左侧记录查看详情" icon="史" />
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
