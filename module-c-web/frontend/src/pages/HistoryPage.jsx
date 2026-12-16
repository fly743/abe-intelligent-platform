import { useEffect, useState } from 'react'
import { abeApi } from '../api/abeApi.js'
import { Card, JsonBlock, Loading, Badge } from '../components/ui.jsx'

export default function HistoryPage() {
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)

  const load = async () => {
    setLoading(true)
    try {
      const res = await abeApi.getHistory()
      setHistory(res.data || res || [])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const clear = async () => {
    if (!window.confirm('确定清空当前后端内存中的调用历史吗？')) return
    await abeApi.clearHistory()
    setSelected(null)
    load()
  }

  return (
    <div className="page-grid two-col">
      <Card
        title="联动调用历史"
        desc="记录每次自然语言请求、插件来源、模型、耗时和成功状态；当前为后端内存存储，重启后清空。"
        extra={<button className="ghost-btn" onClick={clear}>清空历史</button>}
      >
        {loading ? <Loading /> : history.length === 0 ? (
          <div className="empty-state"><div className="empty-icon">HIS</div><strong>暂无历史记录</strong><p>在联动工作台提交一次请求后，这里会显示记录。</p></div>
        ) : (
          <div className="history-list">
            {history.map((item) => (
              <button key={item.id} className={`history-item ${selected?.id === item.id ? 'active' : ''}`} onClick={() => setSelected(item)}>
                <div className="history-item-head">
                  <Badge tone={item.success ? 'green' : 'red'}>{item.success ? '成功' : '失败'}</Badge>
                  <span>{item.time}</span>
                  <span>{item.durationMs} ms</span>
                </div>
                <strong>{item.prompt || '未命名请求'}</strong>
                <p>插件：{item.plugin || 'auto'} · 模型：{item.model || 'backend-config'} · 用户：{item.userId || '—'}</p>
              </button>
            ))}
          </div>
        )}
      </Card>

      <Card title="历史详情">
        {!selected && <div className="empty-state"><div className="empty-icon">JSON</div><strong>选择一条记录</strong><p>查看完整请求和响应 JSON。</p></div>}
        {selected && <JsonBlock data={selected} title="历史记录完整内容" />}
      </Card>
    </div>
  )
}
