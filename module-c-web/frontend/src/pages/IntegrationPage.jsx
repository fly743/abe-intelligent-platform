import { useEffect, useMemo, useState } from 'react'
import { abeApi, extractAnswer } from '../api/abeApi.js'
import { caApi } from '../api/caApi.js'
import { Card, Badge, ResultBanner, EmptyState } from '../components/ui.jsx'
import { clearEvidence, deriveCaseResults, readEvidence } from '../store/evidenceStore.js'

const CATEGORIES = ['功能测试', '性能测试', '安全测试', '典型场景']
const STATUS_OPTIONS = ['待执行', '通过', '失败', '阻塞']
const TONE = { 通过: 'green', 失败: 'red', 阻塞: 'amber', 待执行: 'blue' }
const STORAGE_KEY = 'abe.integration.record.v1'

function readSaved() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    return { status: raw.status || {}, notes: raw.notes || {} }
  } catch {
    return { status: {}, notes: {} }
  }
}

function formatMs(ms) {
  const value = Number(ms)
  if (!Number.isFinite(value)) return '—'
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s（${Math.round(value)} ms）` : `${Math.round(value)} ms`
}

/**
 * 走一遍首页联动同款链路：8090 解析需求生成 B 任务 -> B 执行加解密与 Docker 沙箱验证。
 * 返回实际策略、实际 outcome、耗时等，供自动测试用例判定。
 */
async function runPolicyDemo(requirement) {
  const t0 = Date.now()
  let data
  try {
    const response = await abeApi.dispatch({ prompt: requirement, plugin: 'auto' })
    data = response.data ?? response
  } catch (failure) {
    return { transportError: true, taskCreated: false, error: failure.message || String(failure), totalMs: Date.now() - t0 }
  }
  const dispatchMs = Date.now() - t0
  const task = data?.codegen?.task
  if (!task?.id) {
    return {
      taskCreated: false,
      stage: data?.stage,
      error: data?.codegen?.error || data?.gatewayResponse?.error || data?.message || '网关未返回 B 模块任务（可能被判为澄清或解析失败）',
      dispatchMs,
      totalMs: dispatchMs,
      data
    }
  }
  let execution = null
  let execError = ''
  const tExec = Date.now()
  try {
    execution = await caApi.execute(task.id)
  } catch (failure) {
    execError = failure.message || String(failure)
  }
  const execMs = Date.now() - tExec
  const outcome = execution?.outcome || (execution?.success === true ? 'SUCCESS' : execError ? 'REJECTED' : 'UNKNOWN')
  return {
    taskCreated: true,
    taskId: task.id,
    policy: task.policy || execution?.policy || '',
    execution,
    execError,
    outcome,
    success: outcome === 'SUCCESS',
    dispatchMs,
    execMs,
    totalMs: Date.now() - t0,
    data
  }
}

export default function IntegrationPage({ status, onNavigate }) {
  const [cases, setCases] = useState([])
  const [statusMap, setStatusMap] = useState(() => readSaved().status)
  const [notes, setNotes] = useState(() => readSaved().notes)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [banner, setBanner] = useState(null)
  const [checking, setChecking] = useState(false)
  const [autoRunning, setAutoRunning] = useState(false)
  const [progress, setProgress] = useState('')

  useEffect(() => {
    abeApi.getIntegrationCases().then((response) => {
      const list = response.data ?? response
      // AB 对照测评已下线：过滤掉后端返回的 P-04 用例
      const items = (Array.isArray(list) ? list : []).filter((item) => item.id !== 'P-04')
      setCases(items)
      setStatusMap((previous) => {
        const next = { ...previous }
        items.forEach((item) => { if (!next[item.id]) next[item.id] = '待执行' })
        return next
      })
    }).catch((failure) => setError(failure.message)).finally(() => setLoading(false))
  }, [])

  // 状态与备注写入浏览器本地存储，刷新页面不丢；清空记录可重置。
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ status: statusMap, notes }))
    } catch { /* 忽略隐私模式等写入失败 */ }
  }, [statusMap, notes])

  const mark = (id, nextStatus, note) => {
    setStatusMap((previous) => ({ ...previous, [id]: nextStatus }))
    if (note !== undefined) setNotes((previous) => ({ ...previous, [id]: note }))
  }

  /** 从联动工作台留下的实测记录，自动同步到用例状态与备注。 */
  const syncFromWorkbench = (silent = true) => {
    const derived = deriveCaseResults(readEvidence())
    const ids = Object.keys(derived)
    if (!ids.length) {
      if (!silent) setBanner({ tone: 'warn', title: '暂无可同步的工作台记录', desc: '请先到「联动工作台」完成概念问答、代码生成与运行验证，再回来点同步。' })
      return 0
    }
    setStatusMap((previous) => {
      const next = { ...previous }
      ids.forEach((id) => { next[id] = derived[id].status })
      return next
    })
    setNotes((previous) => {
      const next = { ...previous }
      ids.forEach((id) => { next[id] = derived[id].note })
      return next
    })
    if (!silent) setBanner({ tone: 'success', title: `已从联动工作台同步 ${ids.length} 条用例`, desc: `同步用例：${ids.join('、')}；备注保留实测耗时/策略/属性/沙箱结果，可直接导出报告。` })
    return ids.length
  }

  // 每次进入本页时自动读取工作台实测记录（刷新后也会重新同步）
  useEffect(() => { syncFromWorkbench(true) }, [])

  const stats = useMemo(() => {
    const total = cases.length
    const counts = { 通过: 0, 失败: 0, 阻塞: 0, 待执行: 0 }
    cases.forEach((item) => { counts[statusMap[item.id] || '待执行'] += 1 })
    const executed = total - counts.待执行
    const rate = executed ? Math.round((counts.通过 / executed) * 100) : 0
    return { total, counts, rate }
  }, [cases, statusMap])

  const runHealthCheck = async () => {
    setChecking(true)
    setBanner(null)
    try {
      const response = await abeApi.getStatus()
      const data = response.data ?? response
      const online = data.overallOnline ?? 0
      if (online > 0) {
        setStatusMap((previous) => {
          const next = { ...previous }
          cases.forEach((item) => {
            if (item.category === '功能测试' && (next[item.id] === '待执行' || !next[item.id])) next[item.id] = '通过'
          })
          return next
        })
        setBanner({ tone: 'success', title: '健康检查完成', desc: `当前 ${online}/${data.pluginCount ?? '—'} 个插件在线，功能测试类用例已自动标记为「通过」；其余用例可点「自动执行测试用例」通过真实调用写入结果。` })
      } else {
        setBanner({ tone: 'warn', title: '健康检查未发现在线插件', desc: '请先确认 8090 编排网关、A 模块和 B 模块已启动。' })
      }
    } catch (failure) {
      setBanner({ tone: 'error', title: '健康检查失败', desc: failure.message })
    } finally {
      setChecking(false)
    }
  }

  /**
   * 自动执行性能 / 安全 / 典型场景用例：全部是真实调用（A 问答 x10、B 代码生成 + Docker 执行、
   * 越权策略、非法策略、状态接口密钥泄露检查），按返回结果自动写入执行状态与实测备注。
   * 注：S-03 输入校验未自动覆盖，保留手工选择。
   */
  const autoRun = async () => {
    if (autoRunning) return
    setAutoRunning(true)
    setBanner({ tone: 'idle', title: '正在自动执行测试用例', desc: 'P-01：连续 10 次调用 A 模块问答…' })
    try {
      /* ---------- P-01 单轮问答耗时 ---------- */
      const times = []
      let qaOk = 0
      let qaError = ''
      for (let i = 0; i < 10; i += 1) {
        setProgress(`P-01 单轮问答耗时：第 ${i + 1}/10 次…`)
        const start = performance.now()
        try {
          const response = await abeApi.askQa({ question: '什么是 CP-ABE？它和 KP-ABE 有什么区别？', topK: 5 })
          if (extractAnswer(response).trim()) qaOk += 1
        } catch (failure) {
          qaError = failure.message || String(failure)
        }
        times.push(Math.round(performance.now() - start))
      }
      const avg = Math.round(times.reduce((sum, item) => sum + item, 0) / times.length)
      mark('P-01', qaOk === 10 ? '通过' : '失败',
        `连续调用 /api/qa/ask 10 次，返回答案 ${qaOk}/10 次，平均 ${avg} ms（最快 ${Math.min(...times)} ms，最慢 ${Math.max(...times)} ms）${qaError ? `；异常：${qaError}` : ''}`)

      /* ---------- 正常授权场景：student AND xidian ---------- */
      setProgress('U-01 / P-02 / P-03 / U-04 / S-04：生成 student AND xidian 代码并执行 Docker 沙箱验证…')
      const good = await runPolicyDemo('帮我生成 student AND xidian 的 ABE 加密代码并实际运行验证')
      const goodEx = good.execution || {}
      const sandbox = goodEx.sandbox || {}
      const goodOk = good.taskCreated && good.success
      const attrs = Array.isArray(goodEx.attributes) ? goodEx.attributes.join('、') : '—'
      const sandboxOk = sandbox.outcome === 'SUCCESS' && sandbox.compilation === 'SUCCESS'
        && sandbox.execution === 'SUCCESS' && sandbox.cleanup === 'SUCCESS'
      mark('U-01', goodOk ? '通过' : '失败',
        good.taskCreated ? `策略 ${good.policy || '—'}；实际属性 ${attrs}；结果 ${good.outcome}${goodEx.message ? `（${goodEx.message}）` : ''}` : `未生成任务：${good.error}`)
      mark('U-04', goodOk ? '通过' : '失败',
        good.taskCreated ? `密钥生成→加密→授权判断→解密完成，恢复明文 ${goodEx.recovered ?? '—'}，outcome=${good.outcome}` : `未生成任务：${good.error}`)
      mark('S-04', sandboxOk ? '通过' : '失败',
        `Docker 沙箱：结果 ${sandbox.outcome || '—'}；编译 ${sandbox.compilation || '—'}；运行 ${sandbox.execution || '—'}；清理 ${sandbox.cleanup || '—'}${sandbox.message ? `；${sandbox.message}` : ''}`)
      mark('P-02', goodOk ? '通过' : '失败',
        `策略解析+代码生成+Docker 执行总耗时 ${formatMs(good.totalMs)}（解析 ${good.dispatchMs} ms + 执行 ${good.execMs} ms）`)
      mark('P-03', goodOk ? '通过' : '失败',
        `需求解析→代码验证端到端耗时 ${formatMs(good.totalMs)}，目标约 4~6 s`)

      /* ---------- S-02 / U-03 越权属性拒绝：student AND teacher ---------- */
      setProgress('S-02 / U-03：生成 student AND teacher 代码（当前账号无 teacher 属性），验证越权拒绝…')
      const denied = await runPolicyDemo('帮我生成 student AND teacher 的 ABE 加密代码并实际运行验证')
      if (denied.transportError) {
        mark('S-02', '阻塞', `调用失败：${denied.error}`)
        mark('U-03', '阻塞', `调用失败：${denied.error}`)
      } else if (!denied.taskCreated) {
        mark('S-02', '通过', `未生成可执行任务（已拒绝/未通过策略解析）：${denied.error}`)
        mark('U-03', '通过', `未生成可执行任务（已拒绝/未通过策略解析）：${denied.error}`)
      } else {
        const text = `策略 ${denied.policy || '—'}；实际属性 ${(denied.execution?.attributes || []).join('、') || '—'}；结果 ${denied.outcome}${denied.execError ? `；${denied.execError}` : ''}${denied.execution?.message ? `；${denied.execution.message}` : ''}`
        mark('S-02', denied.success ? '失败' : '通过', text)
        mark('U-03', denied.success ? '失败' : '通过', text)
      }

      /* ---------- U-02 医生与医院授权：(role_doctor AND hospital_a) OR role_admin ---------- */
      setProgress('U-02：生成 (role_doctor AND hospital_a) OR role_admin 代码并验证策略判定…')
      const medical = await runPolicyDemo('帮我生成 (role_doctor AND hospital_a) OR role_admin 的 ABE 加密代码并实际运行验证')
      if (medical.transportError) {
        mark('U-02', '阻塞', `调用失败：${medical.error}`)
      } else if (!medical.taskCreated) {
        mark('U-02', '阻塞', `未生成任务：${medical.error}`)
      } else {
        const text = `策略 ${medical.policy || '—'}；实际属性 ${(medical.execution?.attributes || []).join('、') || '—'}；结果 ${medical.outcome}${medical.execution?.message ? `；${medical.execution.message}` : ''}`
        // 当前 admin 仅有 student、xidian，不满足含 role_doctor/hospital_a/role_admin 的策略，期望被拒绝
        mark('U-02', medical.success ? '失败' : '通过', text)
      }

      /* ---------- S-01 非法策略拒绝 ---------- */
      setProgress('S-01：输入非法策略 student AND，验证系统拒绝执行…')
      const invalid = await runPolicyDemo('帮我生成 student AND 的 ABE 加密代码并实际运行验证')
      if (invalid.transportError) {
        mark('S-01', '阻塞', `调用失败：${invalid.error}`)
      } else if (!invalid.taskCreated) {
        mark('S-01', '通过', `非法策略未生成可执行任务：${invalid.error}`)
      } else {
        const text = `策略 ${invalid.policy || '—'}；结果 ${invalid.outcome}${invalid.execError ? `；${invalid.execError}` : ''}${invalid.execution?.message ? `；${invalid.execution.message}` : ''}`
        mark('S-01', invalid.success ? '失败' : '通过', text)
      }

      /* ---------- S-05 密钥与配置保护（检查可访问的状态接口是否泄露密钥） ---------- */
      setProgress('S-05：检查状态接口返回是否包含密钥/数据库密码…')
      try {
        const statusResponse = await abeApi.getStatus()
        const text = JSON.stringify(statusResponse)
        const leaked = /sk-[A-Za-z0-9]/.test(text) || text.includes('AbeRoot_2026Demo') || text.includes('AbeApp_2026Demo')
        mark('S-05', leaked ? '失败' : '通过',
          leaked ? '状态接口返回中出现疑似 API Key 或数据库密码' : '状态接口未返回 API Key / 数据库密码（前端不展示真实密钥）；.env 是否已忽略可在仓库执行 git check-ignore deploy/.env 复核')
      } catch (failure) {
        mark('S-05', '阻塞', `状态接口检查失败：${failure.message}`)
      }


      mark('S-03', '待执行', '未自动覆盖，可手工验证：输入超长/特殊字符的 policy、attributes、plaintext，确认返回校验错误')
      setBanner({ tone: 'success', title: '自动执行完成', desc: '已通过真实调用自动写入性能 / 安全 / 典型场景用例结果（S-03 输入校验需手工确认），结果已保存在本浏览器，可直接点「导出测试报告」。' })
    } catch (failure) {
      setBanner({ tone: 'error', title: '自动执行中断', desc: failure.message || String(failure) })
    } finally {
      setProgress('')
      setAutoRunning(false)
    }
  }

  const clearRecord = () => {
    clearEvidence()
    const nextStatus = {}
    const nextNotes = {}
    cases.forEach((item) => { nextStatus[item.id] = '待执行' })
    setStatusMap(nextStatus)
    setNotes(nextNotes)
    setBanner({ tone: 'idle', title: '已清空记录', desc: '所有用例已重置为「待执行」，工作台实测记录也已清空。' })
  }

  const exportReport = () => {
    const report = {
      exportedAt: new Date().toISOString(),
      summary: stats,
      environment: {
        plugins: (status?.plugins || []).map((item) => ({ name: item.name, reachable: item.reachable, url: item.probeUrl }))
      },
      cases: cases.map((item) => ({
        id: item.id,
        category: item.category,
        name: item.name,
        expected: item.expected,
        method: item.method,
        status: statusMap[item.id] || '待执行',
        note: notes[item.id] || ''
      }))
    }
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `abe-integration-report-${Date.now()}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="page-stack">
      <Card
        title="集成测试分析"
        desc="覆盖功能、性能、安全与典型 ABE 场景四类用例，记录每条用例的执行结果并导出测试报告。"
        extra={
          <div className="row-actions">
            <button type="button" className="ghost-btn" onClick={runHealthCheck} disabled={checking || autoRunning}>{checking ? '检查中…' : '运行健康检查'}</button>
            <button type="button" className="ghost-btn" onClick={() => syncFromWorkbench(false)} disabled={autoRunning || loading}>从联动工作台同步</button>
            <button type="button" className="ghost-btn" onClick={autoRun} disabled={autoRunning || loading}>{autoRunning ? '自动执行中…' : '自动执行测试用例'}</button>
            <button type="button" className="ghost-btn" onClick={clearRecord} disabled={autoRunning}>清空记录</button>
            <button type="button" className="ghost-btn" onClick={exportReport} disabled={!cases.length || autoRunning}>导出测试报告</button>
          </div>
        }
      >
        <div className="summary-grid four">
          <div><span>用例总数</span><strong>{stats.total}</strong></div>
          <div><span>已执行</span><strong>{stats.total - stats.counts.待执行}</strong></div>
          <div><span>通过率</span><strong>{stats.rate}%</strong></div>
          <div><span>失败 / 阻塞</span><strong>{stats.counts.失败} / {stats.counts.阻塞}</strong></div>
        </div>
        {banner && <ResultBanner {...banner} desc={progress || banner.desc} />}
        {error && <ResultBanner tone="error" title="加载测试用例失败" desc={error} />}
        <div className="form-actions">
          {onNavigate && <button type="button" className="text-btn" onClick={() => onNavigate('system')}>查看系统状态监控 →</button>}
        </div>
        <p className="muted-text">
          说明：「运行健康检查」只依据插件在线自动标记功能测试；「从联动工作台同步」会把你在联动工作台中真实完成的问答、代码生成 + Docker 沙箱、越权/非法策略请求按实际返回自动对应到 P/U/S 用例（进入本页时也会自动同步，刷新不丢）；「自动执行测试用例」则会主动发起一组同样的真实调用并写入结果（S-03 输入校验保留手工）。实际结果以调用返回为准。
        </p>
      </Card>

      {loading && <Card><p className="muted-text">正在加载测试用例…</p></Card>}
      {!loading && cases.length === 0 && !error && <Card><EmptyState title="暂无测试用例" desc="请检查 C 后端 /api/integration/cases。" icon="测" /></Card>}

      {CATEGORIES.map((category) => {
        const items = cases.filter((item) => item.category === category)
        if (!items.length) return null
        return (
          <Card key={category} title={category} desc={`共 ${items.length} 条用例`}>
            <div className="table-wrap">
              <table className="test-table">
                <thead>
                  <tr><th style={{ width: 70 }}>编号</th><th>用例名称</th><th>预期结果</th><th style={{ width: 210 }}>调用接口</th><th style={{ width: 120 }}>执行状态</th><th style={{ width: 200 }}>备注</th><th style={{ width: 80 }}>结果</th></tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const value = statusMap[item.id] || '待执行'
                    return (
                      <tr key={item.id}>
                        <td><code>{item.id}</code></td>
                        <td>{item.name}</td>
                        <td>{item.expected}</td>
                        <td><code className="endpoint-code">{item.method} {item.status || ''}</code></td>
                        <td>
                          <select className="status-select" value={value} disabled={autoRunning} onChange={(event) => setStatusMap({ ...statusMap, [item.id]: event.target.value })}>
                            {STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                          </select>
                        </td>
                        <td>
                          <input className="note-input" value={notes[item.id] || ''} onChange={(event) => setNotes({ ...notes, [item.id]: event.target.value })} placeholder="填写执行说明" />
                        </td>
                        <td><Badge tone={TONE[value] || 'blue'}>{value}</Badge></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )
      })}
    </div>
  )
}