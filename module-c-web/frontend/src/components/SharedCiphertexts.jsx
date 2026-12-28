import { useEffect, useState } from 'react'
import { caApi } from '../api/caApi.js'
import { Card, ResultBanner } from './ui.jsx'

/** 共享区仅浏览元数据；任务始终从 DSH 对话发起。 */
export default function SharedCiphertexts({ refreshToken = 0 }) {
  const [page, setPage] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [copyMessage, setCopyMessage] = useState('')
  const size = 6

  useEffect(() => { setPage(0) }, [refreshToken])
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    setLoading(true)
    setError('')
    caApi.ciphertexts(page, size, controller.signal)
      .then(result => {
        if (!active) return
        if (!Array.isArray(result.items)) throw new Error('共享区响应格式无效，请更新 B 服务后重试')
        if (page > 0 && page >= result.totalPages) { setPage(Math.max(0, result.totalPages - 1)); return }
        setData(result)
      })
      .catch(failure => { if (active) { setError(failure.message); setData(null) } })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false; clearTimeout(timer); controller.abort() }
  }, [page, attempt, refreshToken])

  async function copy(id) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(id)
      setCopyMessage('已复制。回到 DSH 对模型说：“帮我解密 ' + id + '”。')
    } catch {
      setCopyMessage('浏览器未允许自动复制，请点击记录中的 ID 输入框，全选后手动复制，再回到 DSH 提出解密需求。')
    }
  }

  return (
    <Card title="共享密文区" desc="名称、发布者和策略对所有登录用户可见；只有授权属性满足策略时，才能解密。"
      extra={<button type="button" className="ghost-btn" disabled={loading} onClick={() => { setPage(0); setAttempt(x => x + 1) }}>刷新</button>}>
      <p className="muted-text">在 DSH 对话中提出“加密并发布”需求。解密时，复制下方完整 ID，再回到 DSH 告诉模型，无需再次提供明文或策略。</p>
      {loading && <p role="status">正在读取共享密文…</p>}
      {error && <><ResultBanner tone="error" title="共享区暂时无法读取" desc={error} />
        <button type="button" className="ghost-btn" onClick={() => setAttempt(x => x + 1)}>重新读取</button></>}
      {!loading && !error && !data?.items?.length && <ResultBanner tone="idle" title="还没有已发布的密文" desc="可在 DSH 对话中提出加密需求并指定公开名称；进入任务链接确认发布后，记录会出现在这里。" />}
      {!loading && !error && <div className="shared-ciphertext-grid">{data?.items?.map(item => (
        <article className="shared-ciphertext-item" key={item.ciphertextId}>
          <strong>{item.name}</strong>
          <p className="muted-text">发布者：{item.creatorName} · {new Date(item.createdAt).toLocaleString()}</p>
          <p>访问策略：<code>{item.policy}</code></p>
          <input className="shared-ciphertext-id" aria-label={`${item.name}的完整密文 ID`} value={item.ciphertextId} readOnly onFocus={event => event.target.select()} />
          <button type="button" className="ghost-btn" onClick={() => copy(item.ciphertextId)}>复制 ID</button>
        </article>
      ))}</div>}
      {copyMessage && <p role="status" className="muted-text">{copyMessage}</p>}
      {!error && <div className="shared-ciphertext-pagination">
        <button type="button" className="ghost-btn" disabled={loading || page === 0} onClick={() => setPage(x => x - 1)}>上一页</button>
        <span>第 {page + 1} / {Math.max(1, data?.totalPages || 0)} 页 · 共 {data?.totalElements || 0} 条</span>
        <button type="button" className="ghost-btn" disabled={loading || !data || page + 1 >= data.totalPages} onClick={() => setPage(x => x + 1)}>下一页</button>
      </div>}
    </Card>
  )
}
