import { Card, Badge, ResultBanner, StatusPill } from '../components/ui.jsx'
import { harnessAvailable, harnessStateOf, labelOf, stateOf, PERFORMANCE_TARGETS } from '../lib/status.js'

const ENDPOINTS = [
  { method: 'GET', path: '/api/system/status', desc: 'C 后端汇总 Harness 插件启用状态、依赖服务健康状态与功能开关' },
  { method: 'POST', path: '/api/chat/dispatch', desc: 'Harness 工作台插件调用入口：请求经 8090 编排网关调度 A/B 服务，并生成 runId' },
  { method: 'GET', path: '/api/runs/{runId}', desc: '工作台按 runId 载入一次运行的会话快照，进入后可继续操作' },
  { method: 'POST', path: '/api/runs/{runId}/events', desc: 'QA/代码生成/工作台插件用同一个 runId 追加阶段结果' },
  { method: 'POST', path: '/api/qa/ask', desc: '知识问答：直接调用 A 模块 RAG 问答' },
  { method: 'POST', path: '/api/qa/extract-policy', desc: '策略解析：自然语言需求 → ABE 访问策略与属性' },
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

function formatMs(ms) {
  const value = Number(ms)
  if (!Number.isFinite(value)) return '—'
  if (value >= 1000 && value % 1000 === 0) return `${value / 1000} s`
  return `${value} ms`
}

function formatPercent(value) {
  const num = Number(value)
  return Number.isFinite(num) ? `${Math.round(num * 100)}%` : '—'
}

export default function SystemPage({ status, error, loading, onRefresh }) {
  const plugins = status?.plugins || []
  const model = status?.model || {}
  const targets = status?.performanceTargets || PERFORMANCE_TARGETS
  const errorCategories = status?.errorCategories || []
  const alignment = status?.requirementAlignment || []
  const modelPlugin = plugins.find((plugin) => plugin.feature === 'model')
  const modelState = model.displayState || (modelPlugin ? stateOf(modelPlugin) : model.enabled === false ? 'disabled' : model.online ? 'online' : 'offline')
  const offlineCount = status?.offlineCount ?? plugins.filter((plugin) => stateOf(plugin) === 'offline').length

  const targetRows = [
    { label: '问答首字响应', value: formatMs(targets.qaFirstTokenMs), note: '目标 ≤3s；需 A/网关返回 firstTokenMs/ttftMs 或流式输出后自动采集' },
    { label: '问答完整回答', value: formatMs(targets.qaAnswerMs), note: '目标 ≤20s；报告已采集 P50 约 2.2s' },
    { label: '代码生成 + 沙箱验证', value: formatMs(targets.codegenSandboxP95Ms), note: 'P95 ≤60s；B 模块时延与 P95 待评测' },
    { label: '策略解析', value: formatMs(targets.policyParseP95Ms), note: 'P95 ≤5s；C 侧按真实请求采样，样本≥5 后判定' },
    { label: '代码一次运行通过率', value: formatPercent(targets.firstRunPassRate), note: '目标 ≥60%；仅统计“预期成功”的有效生成任务，B 待补充样本' },
    { label: '知识检索 Recall@5', value: formatPercent(targets.recallAt5), note: '目标 ≥0.90；报告已采集 92.45%' },
    { label: '单机并发', value: `${targets.concurrentUsers} 路`, note: '无严重报错；C 可测问答 10 路并发，B 代码生成并发热待评测' }
  ]

  return (
    <div className="page-stack">
      {error && <ResultBanner tone="error" title="无法获取系统状态" desc={error} />}

      <Card
        title="Harness 自研插件状态"
        desc="读取 Harness profile 的 bundles / patch 启用清单。只有这里的问答、代码生成、Web 展示插件状态决定工具和页面入口；A/B/8090 服务健康状态单独列在下方。"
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
          {status?.harnessPlugins?.note && <p className="muted-text">{status.harnessPlugins.note}</p>}
        </div>
      </Card>

      <Card
        title="Java 依赖服务健康状态"
        desc="每 15 秒自动刷新一次，也可点击右上角「刷新状态」立即探测。这里只表示 A/B/8090/注册中心/模型端口是否可达，不代表 Harness 插件已启用。"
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

      <Card title="DeepSeek 模型插件状态" desc="插件在线/离线只由 Harness 端口探测或上游健康信号决定；C 的 abe.model.enabled 只控制工作台是否允许调用模型，不改变插件状态。">
        <div className="model-card">
          <div className="plugin-used-row">
            <div>
              <strong>{model.name || 'DeepSeek'}</strong>
              <p>提供方：{model.provider || '—'}；接入方式：{model.routeMode || '—'}；状态来源：{model.stateSource || '—'}</p>
            </div>
            <Badge tone={modelState === 'disabled' ? 'gray' : modelState === 'online' ? 'green' : 'red'}>
              {modelState === 'disabled' ? '已关闭' : modelState === 'online' ? '在线' : '离线'}
            </Badge>
          </div>
          <p>{model.note || '模型配置在 Harness / 编排层，前端不提供模型切换按钮。'}</p>
          <p>
            C 工作台模型调用开关：
            <strong>{model.workbenchEnabled === false ? '已关闭' : '已启用'}</strong>
            {model.workbenchEnabled === false
              ? '（仅禁用 C 工作台输入和提交，不代表 Harness 插件关闭或离线）'
              : '（实际可用性仍取决于插件在线状态）'}
          </p>
          <p className="muted-text">
            判定顺序：优先读取 8090 /api/health 的 model / deepseek / llm 或 plugins 状态；上游未返回时直接 TCP 探测 Harness 端口。
            <code>ABE_MODEL_ENABLED=false</code> 只关闭 C 工作台调用入口，不再改变插件在线/离线判定。
          </p>
        </div>
      </Card>

      <Card title="性能目标对照" desc="以下阈值来自选题报告；已完成的问答侧指标直接展示，B 模块代码生成时延、通过率和并发结果待后续评测。">
        <div className="summary-grid four">
          {targetRows.map((item) => (
            <div key={item.label}>
              <span>{item.label}</span>
              <strong>{item.value}</strong>
              <p className="muted-text">{item.note}</p>
            </div>
          ))}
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

      {alignment.length > 0 && (
        <Card title="选题报告逐条对照" desc="C 模块侧可独立落实的项已实现；依赖 B/网关/报告口径的项在此列出，便于后续与组员统一。">
          <div className="table-wrap">
            <table>
              <thead><tr><th style={{ width: 250 }}>选题报告要求</th><th style={{ width: 190 }}>C 侧状态</th><th>说明</th></tr></thead>
              <tbody>
                {alignment.map((item) => {
                  const tone = item.status.includes('已实现') ? 'green'
                    : item.status.includes('部分') ? 'amber'
                      : item.status.includes('需') || item.status.includes('存在') ? 'blue' : 'amber'
                  return (
                    <tr key={item.requirement}>
                      <td><strong>{item.requirement}</strong></td>
                      <td><Badge tone={tone}>{item.status}</Badge></td>
                      <td>{item.note}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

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
