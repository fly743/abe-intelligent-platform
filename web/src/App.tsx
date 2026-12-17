import { useEffect, useState } from 'react'
import CaWorkbench from './CaWorkbench'
import { checkHealth, orchestrate } from './api'
import type { HealthState, OrchestrateResult } from './types'

const EXAMPLES = [
  { label: '心内科医生解密病历', text: '帮我生成一个心内科医生才能解密的病人病历示例' },
  { label: '急诊或管理员看急救记录', text: '急诊科医生或管理员可以查看急救记录' },
  { label: '双属性才能解密', text: '只有同时具备医院A和主治医师属性的用户才能解密' },
]

/** 展示网关观测到的可达性；B 的直接连接与 Docker 执行状态由工作台单独报告。 */
function HealthBar({ health }: { health: HealthState | null }) {
  const ragOk = health?.rag?.status === 'UP'
  const codegenOk = health?.codegen?.reachable === true
  const gatewayOk = Boolean(health?.gateway)
  return (
    <div className="health">
      <span className="health-item">
        <i className={health ? (ragOk ? 'dot ok' : 'dot bad') : 'dot unknown'} />
        知识库
        {health?.rag?.points != null && <em>{health.rag.points} 片段</em>}
      </span>
      <span className="health-item">
        <i className={health ? (codegenOk ? 'dot ok' : 'dot bad') : 'dot unknown'} />
        B 可达性（经网关）
      </span>
      <span className="health-item">
        <i className={health ? (gatewayOk ? 'dot ok' : 'dot bad') : 'dot unknown'} />
        网关{!health && '（未连接）'}
      </span>
    </div>
  )
}

export default function App() {
  const [authenticated, setAuthenticated] = useState(false)
  const [requirement, setRequirement] = useState(EXAMPLES[0].text)
  const [result, setResult] = useState<OrchestrateResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [activeFile, setActiveFile] = useState(0)
  const [health, setHealth] = useState<HealthState | null>(null)

  useEffect(() => {
    const load = () => checkHealth().then(setHealth).catch(() => setHealth(null))
    load()
    const timer = setInterval(load, 30_000)
    return () => clearInterval(timer)
  }, [])

  /** 调用网关整理自然语言并创建待确认任务，不代替用户执行 CA 授权。 */
  async function run() {
    const text = requirement.trim()
    if (!text || loading) return
    setLoading(true)
    setError('')
    setResult(null)
    setActiveFile(0)
    try {
      setResult(await orchestrate(text))
    } catch (e) {
      setError(e instanceof Error ? e.message : '调用失败')
    } finally {
      setLoading(false)
    }
  }

  const plan = result?.plan
  const qa = result?.qa
  const exec = result?.codegen?.execution
  const files = result?.codegen?.generated?.files ?? []

  return (
    <div className="app">
      <header>
        <div>
          <h1>ABE 智能开发工作台</h1>
          <p className="sub">需求 → 策略 → CA 授权 → 可信执行</p>
        </div>
        <HealthBar health={health} />
      </header>

      <CaWorkbench incoming={result?.codegen?.task} onAuth={setAuthenticated} />
      <div className="grid">
        <section className="card">
          <h2>① 需求</h2>
          <p className="muted">可选模型流程：会调用已配置的模型 API，可能产生费用。仅演示 CA 时使用上方直接策略输入，无需启动网关和知识库。</p>
          <textarea
            value={requirement}
            onChange={(e) => setRequirement(e.target.value)}
            rows={6}
            placeholder="描述业务场景，例如：只有心内科医生才能解密病人病历"
          />
          <div className="examples">
            {EXAMPLES.map((ex) => (
              <button key={ex.text} className="chip" onClick={() => setRequirement(ex.text)}>
                {ex.label}
              </button>
            ))}
          </div>
          <button className="primary" onClick={run} disabled={!authenticated || loading || !requirement.trim()}>
            {!authenticated ? '请先登录' : loading ? '整理需求中…' : '整理需求并创建 CA 任务'}
          </button>
          {error && <div className="error">{error}</div>}
          {result?.stage === 'error' && <div className="error">{result.error}</div>}
          {result?.stage === 'clarify' && (
            <div className="clarify">
              <strong>需要补充信息</strong>
              <ul>
                {result.questions?.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </div>
          )}
          {result?.totalMs != null && (
            <div className="muted">总耗时 {(result.totalMs / 1000).toFixed(1)}s</div>
          )}
        </section>

        <section className="card">
          <h2>② 知识依据</h2>
          {!qa && <div className="empty">运行后显示知识库的回答与引用</div>}
          {qa?.error && <div className="error">{qa.error}</div>}
          {qa && !qa.error && (
            <>
              <div className={qa.refused ? 'answer refused' : 'answer'}>{qa.answer}</div>
              {qa.citations?.length > 0 && (
                <div className="citations">
                  <div className="muted">引用来源 {qa.citations.length} 条</div>
                  {qa.citations.map((c) => (
                    <div className="citation" key={`${c.ref}-${c.docId}`}>
                      <span className="ref">[{c.ref}]</span>
                      <div>
                        <div className="cite-title">
                          {c.title}
                          {c.section ? ` · ${c.section}` : ''}
                        </div>
                        <div className="cite-meta">
                          {c.source} · 相似度 {c.score.toFixed(2)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        <section className="card">
          <h2>③ 策略与代码</h2>
          {!plan && <div className="empty">运行后显示访问策略、生成源码与执行结果</div>}
          {plan && !plan.policy && (
            <div className="empty">需求信息不足，暂未生成策略——请先补充左侧追问的信息</div>
          )}
          {plan?.policy && (
            <>
              <div className="policy">{plan.policy}</div>
              <div className="attrs">
                {plan.attributes.map((a) => (
                  <span key={a} className="attr">
                    {a}
                  </span>
                ))}
              </div>
              {plan.explanation && <div className="muted">{plan.explanation}</div>}
            </>
          )}
          {result?.codegen?.task && <p role="status">任务已创建，请到上方 CA 工作台核对策略并确认执行；当前尚未执行。</p>}
          {result && !exec && result.codegen?.error && (
            <div className="error">代码生成服务不可用：{result.codegen.error}</div>
          )}
          {exec && (
            <div className="stages">
              {(
                [
                  ['编译', exec.compilation],
                  ['执行', exec.execution],
                  ['结论', exec.outcome],
                  ['清理', exec.cleanup],
                ] as const
              ).map(([label, value]) => (
                <div className="stage" key={label}>
                  <i className={value === 'SUCCESS' ? 'dot ok' : 'dot bad'} />
                  <span className="stage-label">{label}</span>
                  <span className="stage-value">{value}</span>
                </div>
              ))}
              <div className="exec-msg">{exec.message}</div>
            </div>
          )}
          {files.length > 0 && (
            <div className="code-box">
              <div className="tabs">
                {files.map((f, i) => (
                  <button
                    key={f.name}
                    className={i === activeFile ? 'tab active' : 'tab'}
                    onClick={() => setActiveFile(i)}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
              <pre className="code">{files[Math.min(activeFile, files.length - 1)]?.content}</pre>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
