import { Card, Badge, ResultBanner, StatusPill } from '../components/ui.jsx'

const ENDPOINTS = [
  { method: 'GET', path: '/api/system/status', desc: 'C 后端汇总插件健康状态' },
  { method: 'POST', path: '/api/chat/dispatch', desc: '自然语言统一入口：请求经 8090 编排网关调度 A/B 插件' },
  { method: 'POST', path: '/api/qa/ask', desc: '知识问答：直接调用 A 模块 RAG 问答' },
  { method: 'POST', path: '/api/qa/extract-policy', desc: '策略解析：自然语言需求 → ABE 访问策略与属性' },
  { method: 'GET', path: '/api/history', desc: '读取最近 100 条调用记录' },
  { method: 'DELETE', path: '/api/history', desc: '清空调用历史' },
  { method: 'GET', path: '/api/integration/cases', desc: '获取内置集成测试用例清单' },
  { method: 'GET', path: '/api/auth/* 与 /api/ca/*', desc: '由 Vite 代理转发到 B 模块 8081：登录注册、属性签发、任务执行' }
]

const FLOW = [
  { title: 'React 前端', desc: 'Vite 5173 · 联动工作台与各功能页面', badge: '展示层' },
  { title: 'C 模块 SpringBoot 后端', desc: '8088 · 统一 API、状态汇总、历史与测试用例', badge: '聚合层' },
  { title: 'Node 编排网关', desc: '8090 · 理解需求并调度 A/B 插件', badge: '编排层' },
  { title: 'A 模块 & B 模块', desc: 'A：8080 RAG 问答；B：8081 CA 授权、属性签发与任务执行', badge: '能力层' }
]

export default function SystemPage({ status, error, loading, onRefresh }) {
  const plugins = status?.plugins || []

  return (
    <div className="page-stack">
      {error && <ResultBanner tone="error" title="无法获取系统状态" desc={error} />}

      <Card
        title="插件运行状态"
        desc="每 15 秒自动刷新一次，也可点击右上角「刷新状态」立即探测。"
        extra={<StatusPill status={status?.overallOnline > 0 ? 'online' : 'offline'} text={`${status?.overallOnline ?? 0}/${status?.pluginCount ?? plugins.length} 在线`} />}
      >
        {loading && !status && <p className="muted-text">正在探测插件状态…</p>}
        {!loading && plugins.length === 0 && <p className="muted-text">暂无插件状态数据，请确认 C 后端已启动。</p>}
        <div className="plugin-card-grid">
          {plugins.map((plugin) => (
            <div key={plugin.key} className={`plugin-card ${plugin.reachable ? 'online' : 'offline'}`}>
              <div className="plugin-card-head">
                <div className="plugin-icon">{plugin.key?.toUpperCase?.() || 'PL'}</div>
                <div>
                  <strong>{plugin.name}</strong>
                  <Badge tone={plugin.reachable ? 'green' : 'red'}>{plugin.reachable ? '在线' : '离线'}</Badge>
                </div>
              </div>
              <p className="plugin-desc">{plugin.description}</p>
              <div className="plugin-meta">
                <span>探测地址：<code>{plugin.probeUrl || '—'}</code></span>
                <span>HTTP 状态：{plugin.httpStatus ?? '—'}</span>
                <span>响应耗时：{plugin.latencyMs != null ? `${plugin.latencyMs} ms` : '—'}</span>
              </div>
              {plugin.error && <p className="error-text">{plugin.error}</p>}
            </div>
          ))}
        </div>
      </Card>


      <Card title="请求链路" desc="一次自然语言请求从前端到插件再回到前端的完整路径。">
        <div className="architecture-flow">
          {FLOW.map((item, index) => (
            <div key={item.title} className="architecture-node">
              <Badge tone="blue">{item.badge}</Badge>
              <strong>{item.title}</strong>
              <p>{item.desc}</p>
              {index < FLOW.length - 1 && <span className="architecture-arrow">→</span>}
            </div>
          ))}
        </div>
      </Card>

      <Card title="后端接口一览" desc="C 模块后端对外提供的 REST 接口。">
        <div className="table-wrap">
          <table>
            <thead><tr><th style={{ width: 110 }}>方法</th><th style={{ width: 320 }}>路径</th><th>说明</th></tr></thead>
            <tbody>
              {ENDPOINTS.map((item) => (
                <tr key={item.path}>
                  <td><span className={`method ${item.method.toLowerCase().split(' ')[0]}`}>{item.method}</span></td>
                  <td><code>{item.path}</code></td>
                  <td>{item.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {onRefresh && (
        <div className="form-actions">
          <button type="button" className="ghost-btn" onClick={onRefresh} disabled={loading}>{loading ? '刷新中…' : '立即刷新状态'}</button>
        </div>
      )}
    </div>
  )
}