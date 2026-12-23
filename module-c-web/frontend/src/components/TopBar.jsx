import { StatusPill } from './ui.jsx'
import { harnessAvailable, harnessStateOf, stateOf } from '../lib/status.js'

export default function TopBar({ page, status, loading, onRefresh }) {
  const online = status?.overallOnline > 0
  const disabledCount = status?.disabledCount ?? (status?.plugins || []).filter((p) => stateOf(p) === 'disabled').length
  const offlineCount = status?.offlineCount ?? (status?.plugins || []).filter((p) => stateOf(p) === 'offline').length
  const harnessPlugins = status?.harnessPlugins?.plugins || []
  const harnessReady = harnessAvailable(status)
  const harnessEnabled = harnessPlugins.filter((p) => harnessStateOf(p) === 'enabled').length
  const harnessText = harnessReady ? `Harness 插件 ${harnessEnabled}/${harnessPlugins.length || 3} 启用` : 'Harness profile 未读取'
  const serviceText = offlineCount > 0
    ? `${offlineCount} 个依赖服务离线`
    : online
      ? `依赖服务 ${status.overallOnline}/${status.pluginCount} 可达`
      : '依赖服务未就绪'
  const statusType = !harnessReady ? 'unknown' : harnessEnabled === 0 ? 'offline' : offlineCount > 0 ? 'offline' : 'online'
  const statusText = `${harnessText} · ${serviceText}`

  return (
    <header className="topbar">
      <div>
        <h2>{page.title}</h2>
        <p>{page.desc}</p>
      </div>
      <div className="topbar-actions">
        <StatusPill status={statusType} text={statusText} />
        <button className="primary-btn" onClick={onRefresh} disabled={loading}>
          {loading ? '刷新中...' : '刷新状态'}
        </button>
      </div>
    </header>
  )
}
