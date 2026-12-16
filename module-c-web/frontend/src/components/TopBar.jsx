import { StatusPill } from './ui.jsx'

export default function TopBar({ page, status, loading, onRefresh }) {
  return (
    <header className="topbar">
      <div>
        <h2>{page.title}</h2>
        <p>{page.desc}</p>
      </div>
      <div className="topbar-actions">
        <div className="model-readonly" title="模型由 C 后端/编排层统一配置，前端不提供切换按钮">
          <span>当前模型策略</span>
          <strong>{status?.model?.provider || 'gpt'} / {status?.model?.name || 'backend-config'}</strong>
        </div>
        <StatusPill status={status?.overallOnline > 0 ? 'online' : 'offline'} text={status?.overallOnline > 0 ? '插件在线' : '等待后端'} />
        <button className="primary-btn" onClick={onRefresh} disabled={loading}>
          {loading ? '刷新中...' : '刷新状态'}
        </button>
      </div>
    </header>
  )
}
