import { StatusPill } from './ui.jsx'

export default function TopBar({ page, status, loading, onRefresh }) {
  const online = status?.overallOnline > 0
  return (
    <header className="topbar">
      <div>
        <h2>{page.title}</h2>
        <p>{page.desc}</p>
      </div>
      <div className="topbar-actions">
        <StatusPill
          status={online ? 'online' : 'offline'}
          text={online ? `${status.overallOnline}/${status.pluginCount} 插件在线` : '服务未就绪'}
        />
        <button className="primary-btn" onClick={onRefresh} disabled={loading}>
          {loading ? '刷新中...' : '刷新状态'}
        </button>
      </div>
    </header>
  )
}