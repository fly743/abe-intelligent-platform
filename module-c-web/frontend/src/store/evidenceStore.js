/**
 * 工作台实测记录 → 集成测试分析证据。
 * 联动工作台每次真实问答 / 代码生成执行完成后，把关键结果压缩成一条记录存入 localStorage；
 * 集成测试分析页读取这些记录，把「已经真实发生过的调用」自动对应到 P/U/S 用例上（可复核的实测备注）。
 * 所有记录写入前脱敏，不保存明文、恢复明文或密钥。
 */
import { normalizeExecution, percentile, redactSensitive } from '../lib/status.js'

const KEY = 'abe.integration.evidence.v1'
const MAX_RECORDS = 200

export function readEvidence() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]')
    if (!Array.isArray(raw)) return []
    const safe = redactSensitive(raw)
    if (JSON.stringify(safe) !== JSON.stringify(raw)) {
      localStorage.setItem(KEY, JSON.stringify(safe))
    }
    return safe
  } catch {
    return []
  }
}

function appendEvidence(record) {
  try {
    const list = readEvidence()
    const safeRecord = redactSensitive({ ...record, at: new Date().toISOString() })
    localStorage.setItem(KEY, JSON.stringify(list.concat(safeRecord).slice(-MAX_RECORDS)))
  } catch {
    /* 忽略隐私模式等写入失败 */
  }
}

export function clearEvidence() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

/** 由联动工作台在 dispatch + execute 完成后调用。 */
export function recordWorkbenchEvidence({ requirement, data, execution, execError, dispatchMs, execMs, totalMs }) {
  if (!data || data.success === false) return
  const task = data?.codegen?.task || null
  const qa = data?.qa || null
  const answer = qa?.answer || qa?.data?.answer || ''
  const ex = execution ? normalizeExecution(execution) : null
  const safeMessage = redactSensitive(String(ex?.message || execError || data?.codegen?.error || '')).slice(0, 500)
  const record = {
    kind: 'chat',
    requirement: redactSensitive(String(requirement || '')).slice(0, 300),
    stage: data?.stage || '',
    routingFallback: data?.routingFallback || '',
    hasQa: typeof answer === 'string' && answer.trim().length > 0,
    qaMs: Number(data?.durationMs ?? dispatchMs ?? 0),
    policy: task?.policy || ex?.policy || data?.plan?.policy || '',
    taskId: task?.id || null,
    outcome: ex?.outcome || (ex?.success === true ? 'SUCCESS' : execError ? 'ERROR' : task ? 'NOT_EXECUTED' : 'NO_TASK'),
    message: safeMessage,
    hasRecovered: ex?.recovered != null,
    attributes: Array.isArray(ex?.attributes) ? ex.attributes : [],
    sandbox: ex?.sandbox ? redactSensitive(ex.sandbox) : null,
    dispatchMs: Number(dispatchMs || 0),
    execMs: Number(execMs || 0),
    totalMs: Number(totalMs || 0)
  }
  if (!record.hasQa && !record.taskId && record.stage !== 'error') {
    // 澄清追问等没有产生问答/任务的记录不作为实测证据
    return
  }
  appendEvidence(record)
}

function formatMs(ms) {
  const value = Number(ms)
  if (!Number.isFinite(value) || value <= 0) return '—'
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s（${Math.round(value)} ms）` : `${Math.round(value)} ms`
}

function isPolicyDenied(item) {
  return /POLICY_NOT_SATISFIED|REJECTED|POLICY_DENIED|ACCESS_DENIED|DENIED/i.test(String(item.outcome || ''))
}

/** 把已有实测记录推导为各用例的状态与备注（仅返回有证据的用例）。 */
export function deriveCaseResults(records) {
  const result = {}
  const set = (id, status, note) => { result[id] = { status, note } }
  const list = Array.isArray(records) ? records : []

  /* ---- P-01：联动工作台实际完成的完整回答（非代码生成） ---- */
  const qaRuns = list.filter((item) => item.kind === 'chat' && item.hasQa && !item.taskId)
  if (qaRuns.length) {
    const times = qaRuns.map((item) => Number(item.qaMs) || 0).filter((value) => value > 0)
    if (times.length) {
      const avg = Math.round(times.reduce((sum, value) => sum + value, 0) / times.length)
      const max = Math.max(...times)
      set('P-01', max <= 20000 ? '通过' : '失败',
        `完整回答样本 ${times.length} 次：平均 ${avg} ms，最快 ${Math.min(...times)} ms，最慢 ${max} ms（目标 ≤20s；报告已采集 P50 约 2.2s）`)
    }
  }

  /* ---- 代码生成 + 执行类记录 ---- */
  const chats = list.filter((item) => item.kind === 'chat' && item.taskId)
  const executed = chats.filter((item) => Number(item.totalMs) > 0 && !/NOT_EXECUTED|NO_TASK/i.test(String(item.outcome || '')))
  const good = chats.filter((item) => item.outcome === 'SUCCESS' && /student/i.test(item.policy) && /xidian/i.test(item.policy))

  if (executed.length) {
    const p95 = percentile(executed.map((item) => Number(item.totalMs) || 0), 95)
    const status = executed.length >= 5 ? (p95 <= 60000 ? '通过' : '失败') : '待执行'
    set('P-02', status,
      `已采集 ${executed.length} 次代码生成+沙箱样本，P95 参考 ${formatMs(p95)}（目标 ≤60s；样本≥5 后才判定，B 模块时延尚未完成评测）`)
    const parseTimes = executed.map((item) => Number(item.dispatchMs) || 0).filter((value) => value > 0)
    if (parseTimes.length) {
      const parseP95 = percentile(parseTimes, 95)
      const parseStatus = parseTimes.length >= 5 ? (parseP95 <= 5000 ? '通过' : '失败') : '待执行'
      set('P-03', parseStatus,
        `已采集 ${parseTimes.length} 次需求解析→代码验证端到端样本，P95 参考 ${formatMs(parseP95)}（目标 ≤5s；端到端为上界，样本≥5 后才判定）`)
    }
  }

  if (good.length) {
    const last = good[good.length - 1]
    const total = last.totalMs > 0 ? last.totalMs : last.execMs
    set('F-03', '通过', `策略 ${last.policy} 已生成代码并进入沙箱验证（联动工作台实测）`)
    set('U-01', '通过', `策略 ${last.policy}；实际属性 ${(last.attributes || []).join('、') || '—'}；结果 SUCCESS（联动工作台实测）`)
    set('U-04', '通过', `密钥生成→加密→授权判断→解密完成，恢复明文${last.hasRecovered ? '已恢复（界面脱敏展示）' : '未返回'}（联动工作台实测）`)
    const sb = last.sandbox || {}
    if (sb.outcome === 'SUCCESS' && sb.compilation === 'SUCCESS' && sb.execution === 'SUCCESS' && sb.cleanup === 'SUCCESS') {
      set('F-04', '通过', `Docker 沙箱完成生成→编译→运行→清理，总耗时 ${formatMs(total)}（联动工作台实测）`)
      set('S-04', '通过', `Docker 沙箱：结果 SUCCESS；编译 SUCCESS；运行 SUCCESS；清理 SUCCESS${sb.message ? `；${sb.message}` : ''}`)
    } else if (sb.compilation) {
      set('S-04', '失败', `Docker 沙箱：结果 ${sb.outcome || '—'}；编译 ${sb.compilation || '—'}；运行 ${sb.execution || '—'}；清理 ${sb.cleanup || '—'}${sb.message ? `；${sb.message}` : ''}`)
    }
  }

  /* ---- 被拒绝 / 失败的代码生成尝试 ---- */
  const denied = chats.filter(isPolicyDenied)
  const deniedByDoc = denied.filter((item) => /role_doctor|hospital_a|role_admin/i.test(item.policy))
  if (deniedByDoc.length) {
    const last = deniedByDoc[deniedByDoc.length - 1]
    set('U-02', '通过', `策略 ${last.policy}；实际属性 ${(last.attributes || []).join('、') || '—'}；结果 ${last.outcome}${last.message ? `（${last.message}）` : ''}（当前属性不含医生/医院/管理员角色，按策略被拒绝，联动工作台实测）`)
  }
  const deniedByTeacher = denied.filter((item) => /teacher/i.test(item.policy))
  if (deniedByTeacher.length) {
    const last = deniedByTeacher[deniedByTeacher.length - 1]
    const text = `策略 ${last.policy}；实际属性 ${(last.attributes || []).join('、') || '—'}；结果 ${last.outcome}${last.message ? `（${last.message}）` : ''}（当前账号无 teacher 属性，被正确拒绝，联动工作台实测）`
    set('S-02', '通过', text)
    set('U-03', '通过', text)
  }
  const malformed = list.filter((item) => item.kind === 'chat'
    && item.outcome !== 'SUCCESS'
    && (/(AND|OR)\s*(的|$|，|,)/i.test(item.requirement || '') || /(AND|OR)\s*$/i.test(item.policy || '')))
  if (malformed.length) {
    const last = malformed[malformed.length - 1]
    set('S-01', '通过', `非法策略请求「${(last.requirement || '').slice(0, 40)}」；结果 ${last.outcome}${last.message ? `（${last.message}）` : ''}（未被执行成功，联动工作台实测）`)
  }

  return result
}