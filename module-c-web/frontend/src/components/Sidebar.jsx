import { StatusPill } from './ui.jsx'

const icons = {
  home: 'M4 11.5 12 4l8 7.5M6 10v10h12V10',
  qa: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-5.4A8 8 0 1 1 21 12Z',
  code: 'm8 8-4 4 4 4m8-8 4 4-4 4m-5-11-2 14',
  registry: 'M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6l-8-3Zm-3 9 2 2 4-4',
  benchmark: 'M4 20V10m6 10V4m6 16v-7m4 7H2',
  test: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  system: 'M12 3v3m0 12v3m9-9h-3M6 12H3m14.5-5.5-2.1 2.1m-6.8 6.8-2.1 2.1m0-11 2.1 2.1m6.8 6.8 2.1 2.1M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  history: 'M12 8v4l3 2m6-2a9 9 0 1 1-3-6.7L21 8m0-5v5h-5'
}

export default function Sidebar({ items, active, onSelect, status }) {
  const plugins = status?.plugins || []
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">ABE</div>
        <div>
          <h1>ABE 智能开发平台</h1>
          <p>C 模块 · React 集成工作台</p>
        </div>
      </div>

      <nav className="nav-list">
        {items.map((item) => (
          <button
            key={item.id}
            className={`nav-item ${active === item.id ? 'active' : ''}`}
            onClick={() => onSelect(item.id)}
            title={item.desc}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d={icons[item.icon] || icons.home} />
            </svg>
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-status">
        <div className="sidebar-status-title">
          <span>插件运行状态</span>
          <StatusPill status={status?.overallOnline > 0 ? 'online' : 'offline'} text={`${status?.overallOnline || 0}/${status?.pluginCount || 0}`} />
        </div>
        <div className="plugin-mini-list">
          {plugins.map((p) => (
            <div className="plugin-mini" key={p.key}>
              <i className={p.reachable ? 'online' : 'offline'} />
              <span>{p.name}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="sidebar-footer">
        <p>多插件联动 · 注册中心属性签发 · AB 对照测评 · 集成测试分析</p>
      </div>
    </aside>
  )
}
