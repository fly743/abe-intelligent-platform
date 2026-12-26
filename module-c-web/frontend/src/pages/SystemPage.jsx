import { Card, Badge, ResultBanner, StatusPill } from '../components/ui.jsx'
import { harnessAvailable, harnessStateOf, labelOf, stateOf } from '../lib/status.js'

const ENDPOINTS = [
  { method: 'GET', path: '/api/system/status', desc: 'C 后端汇总 Harness 插件启用状态、依赖服务健康状态与功能开关' },
  { method: 'POST', path: '/api/chat/dispatch', desc: 'Harness 工作台插件调用入口：请求经 8090 编排网关调度 A/B 服务，并生成 runId' },
  { method: 'GET', path: '/api/runs/{runId}', desc: '工作台按 runId 载入一次运行的会话快照，进入后可继续操作' },
  { method: 'POST', path: '/api/runs/{runId}/events', desc: 'QA/代码生成/工作台插件用同一个 runId 追加阶段结果' },
  { method: 'POST', path: '/api/qa/ask', desc: '知识问答：直接调用 A 模块 RAG 问答' },
  { method: 'POST', path: '/api/qa/extract-policy', desc: '策略抽取：自然语言需求 → ABE 访问策略（A 模块模型解析）' },
  { method: 'POST', path: '/api/policy/parse', desc: 'Java 策略语法解析：纯策略表达式 → B 模块 PolicyParser 语法树' },
  { method: 'GET', path: '/api/history', desc: '读取最近 100 条调用记录' },
  { method: 'DELETE', path: '/api/history', desc: '清空调用历史' },
  { method: 'GET', path: '/api/integration/cases', desc: '获取内置集成测试用例清单' },
  { method: 'GET', path: '/api/auth/* 与 /api/ca/*', desc: '由 Vite 代理转发到 B 模块 8081：登录注册、属性签发、任务执行' }
]

const FLOW = [
  { title: 'DeepSeek Harness', desc: '唯一对话入口与 ReAct 调度中心；profile 控制问答/代码生成/Web 展示插件启用范围', badge: '入口层' },
  { title: '三个 ABE 插件', desc: 'abe_qa、abe_codegen_verify、abe_workbench 通过 HTTP 调用 Java 服务并产出统一 runId', badge: '插件层' },
  { title: 'C 模块 SpringBoot 后端', desc: '8088 · 读取 Harness profile、保存 runId 运行快照、管理历史与测试用例', badge: '聚合层' },
  { title: 'Java 依赖服务', desc: '8090 编排网关 → A 8080 RAG；B 8081 策略解析、代码生成、Docker 与注册中心属性签发', badge: '能力层' },
  { title: 'React 工作台', desc: 'Vite 5173 · 通过 Harness 链接带入 runId，载入会话后可继续输入、确认执行并查看结果', badge: '展示层' }
]

export default function SystemPage({ status, error, loading, onRefresh }) {
  const plugins = status?.plugins || []
  const errorCategories = status?.errorCategories || []
  const offlineCount = status?.offlineCount ?? plugins.filter((plugin) => stateOf(plugin) === 'offline').length

  return (
    <div className="page-stack">
      {error && <ResultBanner tone="error" title="无法获取系统状态" desc={error} />}

      <Card
        title="Harness 自研插件状态"
        extra={<StatusPill
          status={!harnessAvailable(status) ? 'unknown' : status?.harnessPluginEnabledCount === 3 ? 'online' : 'offline'}
          text={!harnessAvailable(status) ? 'profile 未读取' : `${status?.harnessPluginEnabledCount ?? 0}/3 已启用`}
        />}
      >
        {!harnessAvailable(status) && (
          <ResultBanner
            tone="warn"
            title="未读取到 Harness profile"
            desc={status?.harnessPlugins?.error || '请确认 Harness 已启动，或设置 ABE_HARNESS_PROFILE_DIR 指向实际 profile 目录。不能用 A/B/8090 服务在线替代 Harness 插件状态。'}
          />
        )}
        <div className="plugin-card-grid">
          {(status?.harnessPlugins?.plugins || []).map((plugin) => {
            const state = harnessStateOf(plugin)
            const badgeTone = state === 'enabled' ? 'green' : state === 'disabled' || state === 'not_loaded' ? 'gray' : 'red'
            return (
              <div key={plugin.key} className={`plugin-card ${state === 'enabled' ? 'online' : state === 'disabled' || state === 'not_loaded' ? 'disabled' : 'offline'}`}>
                <div className="plugin-card-head">
                  <div className="plugin-icon">{plugin.key?.slice(0, 2)}</div>
                  <div>
                    <strong>{plugin.name}</strong>
                    <Badge tone={badgeTone}>{plugin.statusLabel}</Badge>
                  </div>
                </div>
                <p className="plugin-desc">{plugin.description}</p>
                <div className="plugin-meta">
                  <span>插件 ID：<code>{plugin.pluginId}</code></span>
                  <span>Agent 工具：<code>{plugin.toolName}</code></span>
                  <span>对应入口：<code>{plugin.featureLabel}</code></span>
                  <span>状态来源：<code>{plugin.evidence || 'harness-profile'}</code></span>
                  <span>已装载：{plugin.loaded === true ? '是' : plugin.loaded === false ? '否' : '—'}</span>
                </div>
              </div>
            )
          })}
        </div>
      </Card>

      <Card
        title="Java 依赖服务健康状态"
        extra={<StatusPill status={status?.disabledCount > 0 ? 'unknown' : offlineCount > 0 ? 'offline' : status?.overallOnline > 0 ? 'online' : 'offline'} text={status?.disabledCount > 0 ? `${status.disabledCount} 个已关闭${offlineCount > 0 ? ` · ${offlineCount} 个离线` : ''}` : offlineCount > 0 ? `${offlineCount} 个离线` : `${status?.overallOnline ?? 0}/${status?.pluginCount ?? plugins.length} 在线`} />}
      >
        {loading && !status && <p className="muted-text">正在探测依赖服务状态…</p>}
        {!loading && plugins.length === 0 && <p className="muted-text">暂无依赖服务状态数据，请确认 C 后端已启动。</p>}
        <div className="plugin-card-grid">
          {plugins.map((plugin) => {
            const state = stateOf(plugin)
            const badgeTone = state === 'online' ? 'green' : state === 'disabled' ? 'gray' : 'red'
            return (
              <div key={plugin.key} className={`plugin-card ${state}`}>
                <div className="plugin-card-head">
                  <div className="plugin-icon">{plugin.key?.toUpperCase?.() || 'PL'}</div>
                  <div>
                    <strong>{plugin.name}</strong>
                    <Badge tone={badgeTone}>{labelOf(plugin)}</Badge>
                  </div>
                </div>
                <p className="plugin-desc">{plugin.description}</p>
                <div className="plugin-meta">
                  <span>功能入口：<code>{plugin.featureLabel || plugin.feature || '—'}</code></span>
                  <span>状态来源：<code>{plugin.stateSource || '—'}</code></span>
                  <span>已装载：{plugin.loaded === true ? '是' : plugin.loaded === false ? '否' : '—'}</span>
                  <span>探测地址：<code>{plugin.probeUrl || '—'}</code></span>
                  <span>HTTP 状态：{plugin.httpStatus ?? '—'}</span>
                  <span>响应耗时：{plugin.latencyMs != null ? `${plugin.latencyMs} ms` : '—'}</span>
                </div>
                {plugin.error && <p className="error-text">{plugin.error}</p>}
              </div>
            )
          })}
        </div>
      </Card>



      <Card title="错误分类口径" desc="前端只按上游返回的错误码、阶段状态或明确短语分类；未知原因不作推断，本阶段不开发 AI 自动修复。返回给用户的说明保持简短。">
        <div className="table-wrap">
          <table>
            <thead><tr><th style={{ width: 150 }}>分类</th><th style={{ width: 260 }}>简短说明</th><th>判定规则</th></tr></thead>
            <tbody>
              {errorCategories.map((item) => (
                <tr key={item.code}>
                  <td><Badge tone={item.code === 'UNKNOWN' ? 'gray' : 'blue'}>{item.label}</Badge></td>
                  <td>{item.brief || '—'}</td>
                  <td>{item.rule}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="请求链路" desc="一次自然语言请求从前端到插件再回到前端的完整路径。">
        <div className="architecture-flow">
          {FLOW.map((item, index) => (
            <div key={item.title}>
              <Badge tone="blue">{item.badge}</Badge>
              <strong>{item.title}</strong>
              <p>{item.desc}</p>
              {index < FLOW.length - 1 && <span>→</span>}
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
