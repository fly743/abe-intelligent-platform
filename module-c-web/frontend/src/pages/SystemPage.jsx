import { Card, StatusPill, Badge } from '../components/ui.jsx'

const ENDPOINTS = [
  ['GET', '/api/system/status', 'C 后端统一读取 8090 网关健康状态'],
  ['POST', '/api/chat/dispatch', '首页自然语言多插件联动，转发到 8090 /api/orchestrate'],
  ['POST', '/api/qa/ask', 'A 模块知识问答，转发到 8090 /api/qa'],
  ['POST', '/api/qa/extract-policy', 'A 模块需求转访问策略，转发到 8090 /api/extract'],
  ['POST', '/api/codegen/verify', 'B 模块代码生成与运行验证，转发到 8090 /api/codegen'],
  ['GET', '/api/registry/users/{userId}', '注册中心查询用户属性（预留适配）'],
  ['POST', '/api/registry/sign', '注册中心统一签发属性（预留适配）'],
  ['POST', '/api/benchmark/compare', '两台服务器 AB 对照测评'],
  ['GET', '/api/history', '联动调用历史'],
  ['GET', '/api/integration/cases', '集成测试用例清单']
]

export default function SystemPage({ status, onRefresh, loading }) {
  const plugins = status?.plugins || []
  return (
    <div className="stack">
      <Card
        title="插件运行状态与说明"
        desc="C 后端统一调用 8090 编排网关的 /api/health；网关再探测 A/RAG 与 B/CodeGen。注册中心在网关接入前保留标准点位。"
        extra={<button className="primary-btn" onClick={onRefresh} disabled={loading}>{loading ? '刷新中...' : '立即刷新'}</button>}
      >
        <div className="plugin-card-grid">
          {plugins.map((plugin) => (
            <div className={`plugin-card ${plugin.reachable ? 'online' : 'offline'}`} key={plugin.key}>
              <div className="plugin-card-head">
                <div className="plugin-icon">{plugin.key}</div>
                <div>
                  <strong>{plugin.name}</strong>
                  <p>{plugin.description}</p>
                </div>
                <StatusPill status={plugin.reachable ? 'online' : 'offline'} />
              </div>
              <div className="plugin-meta">
                <span>探测地址：<code>{plugin.probeUrl}</code></span>
                <span>HTTP：{plugin.httpStatus || '—'}</span>
                <span>延迟：{plugin.latencyMs ?? '—'} ms</span>
              </div>
              {plugin.error && <p className="error-text">{plugin.error}</p>}
            </div>
          ))}
        </div>
      </Card>

      <div className="page-grid two-col">
        <Card title="模型路由策略" desc="老师要求改用 GPT/Gemini 等模型；前端不放置模型切换按钮，避免演示时误操作。">
          <div className="model-card">
            <Badge tone="green">后端统一配置</Badge>
            <h3>{status?.model?.provider || 'gpt'} / {status?.model?.name || 'gpt-4o-mini'}</h3>
            <p>路由模式：{status?.model?.routeMode || 'backend-config'}</p>
            <p>{status?.model?.note || '模型由 A/D 集成服务或编排层配置，前端只展示当前策略。'}</p>
          </div>
        </Card>

        <Card title="系统集成架构">
          <div className="architecture-flow">
            <div><strong>React 工作台</strong><span>5173 / 左侧导航 / 对话框 / 结果展示</span></div>
            <i>→</i>
            <div><strong>C 模块 SpringBoot</strong><span>8088 / 聚合调度 / 历史记录 / 测试分析</span></div>
            <i>→</i>
            <div><strong>Node 编排网关</strong><span>8090 /api/orchestrate、/api/qa、/api/codegen</span></div>
            <i>→</i>
            <div><strong>A / B 插件</strong><span>A=8080 知识问答与策略解析；B=8081 代码生成验证</span></div>
          </div>
        </Card>
      </div>

      <Card title="C 模块对外接口清单" desc="前端所有请求均通过 /api 前缀访问 C 后端，开发环境由 Vite 代理到 8088；C 后端再统一访问 8090 网关。">
        <div className="table-wrap">
          <table>
            <thead><tr><th>方法</th><th>路径</th><th>说明</th></tr></thead>
            <tbody>
              {ENDPOINTS.map(([method, path, desc]) => (
                <tr key={path}>
                  <td><span className={`method ${method.toLowerCase()}`}>{method}</span></td>
                  <td><code>{path}</code></td>
                  <td>{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
