import { StatusPill } from './ui.jsx'
import { effectiveFeatureState, harnessAvailable, harnessStateOf, labelOf, stateOf } from '../lib/status.js'

const icons = {
  home: 'M4 11.5 12 4l8 7.5M6 10v10h12V10',
  registry: 'M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6l-8-3Zm-3 9 2 2 4-4',
  ciphertexts: 'M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7Zm6 6h6v4H9v-4Zm1 0v-2a2 2 0 0 1 4 0v2',
  test: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  system: 'M12 3v3m0 12v3m9-9h-3M6 12H3m14.5-5.5-2.1 2.1m-6.8 6.8-2.1 2.1m0-11 2.1 2.1m6.8 6.8 2.1 2.1M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  history: 'M12 8v4l3 2m6-2a9 9 0 1 1-3-6.7L21 8m0-5v5h-5'
}

export default function Sidebar({ items, active, onSelect, status }) {
  const plugins = status?.plugins || []
  const harnessPlugins = status?.harnessPlugins?.plugins || []
  const harnessReady = harnessAvailable(status)
  const disabledCount = status?.disabledCount ?? plugins.filter((p) => stateOf(p) === 'disabled').length
  const offlineCount = status?.offlineCount ?? plugins.filter((p) => stateOf(p) === 'offline').length
  const harnessEnabled = harnessPlugins.filter((p) => harnessStateOf(p) === 'enabled').length
  const harnessLabel = (state) => state === 'enabled' ? '已启用' : state === 'disabled' ? '已禁用' : state === 'not_loaded' ? '未装载' : '未知'

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">ABE</div>
        <div>
          <h1>ABE 智能开发平台</h1>
          <p>C 模块 · 多插件联动工作台</p>
        </div>
      </div>

      <nav className="nav-list">
        {items.map((item) => {
          const state = item.feature ? effectiveFeatureState(status, item.feature) : 'online'
          const disabled = state !== 'online' && state !== 'enabled'
          const stateLabel = state === 'disabled' ? '已禁用' : state === 'not_loaded' ? '未装载' : state === 'offline' ? '离线' : '未就绪'
          const reason = state === 'disabled' ? 'Harness 插件已禁用' : state === 'not_loaded' ? 'Harness 插件未装载' : state === 'offline' ? '依赖服务离线' : '状态未就绪'
          const navClass = `nav-item ${active === item.id ? 'active' : ''} ${disabled ? 'disabled' : ''}`
          return (
            <button
              key={item.id}
              className={navClass}
              onClick={() => !disabled && onSelect(item.id)}
              title={disabled ? `${item.desc}（${reason}）` : item.desc}
              disabled={disabled}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={icons[item.icon] || icons.home} />
              </svg>
              <span>{item.label}</span>
              {disabled && <span className="nav-disabled-tag">{stateLabel}</span>}
            </button>
          )
        })}
      </nav>

      <div className="sidebar-status">
        <div className="sidebar-status-title">
          <span>Harness 插件状态</span>
          <StatusPill
            status={!harnessReady ? 'unknown' : harnessEnabled === harnessPlugins.length ? 'online' : 'offline'}
            text={!harnessReady ? 'profile 未读取' : `${harnessEnabled}/${harnessPlugins.length || 3} 已启用`}
          />
        </div>
        <div className="plugin-mini-list">
          {harnessPlugins.map((p) => {
            const state = harnessStateOf(p)
            return (
              <div className="plugin-mini" key={p.key}>
                <i className={state === 'enabled' ? 'online' : state === 'disabled' || state === 'not_loaded' ? 'disabled' : 'unknown'} />
                <span>{p.name}</span>
                <span className="plugin-mini-state">{harnessLabel(state)}</span>
              </div>
            )
          })}
          {!harnessReady && <p className="muted-text">未读取到 Harness profile，不能把依赖服务在线当作插件在线。</p>}
        </div>
      </div>

      <div className="sidebar-status">
        <div className="sidebar-status-title">
          <span>依赖服务健康</span>
          <StatusPill
            status={disabledCount > 0 ? 'unknown' : offlineCount > 0 ? 'offline' : status?.overallOnline > 0 ? 'online' : 'offline'}
            text={disabledCount > 0
              ? `${disabledCount} 个已关闭${offlineCount > 0 ? ` · ${offlineCount} 个离线` : ''}`
              : `${status?.overallOnline || 0}/${status?.pluginCount || 0}`}
          />
        </div>
        <div className="plugin-mini-list">
          {plugins.map((p) => (
            <div className="plugin-mini" key={p.key}>
              <i className={stateOf(p)} />
              <span>{p.name}</span>
              <span className="plugin-mini-state">{labelOf(p)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="sidebar-footer">
        <p>Harness 插件启用状态决定工具与页面入口；A/B/8090 健康状态只表示依赖服务可达，不替代插件状态。</p>
      </div>
    </aside>
  )
}
