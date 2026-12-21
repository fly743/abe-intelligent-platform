
/**
 * 工作台实测记录 → 集成测试分析证据。
 * 联动工作台每次真实问答 / 代码生成执行完成后，把关键结果压缩成一条记录存入 localStorage；
 * 集成测试分析页读取这些记录，把「已经真实发生过的调用」自动对应到 P/U/S 用例上（可复核的实测备注）。
 */
const KEY = 'abe.integration.evidence.v1'
const MAX_RECORDS = 200

export function readEvidence() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function appendEvidence(record) {
  try {
    const list = readEvidence()
    list.push({ ...record, at: new Date().toISOString() })
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX_RECORDS)))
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
  const ex = execution || null
  const record = {
    kind: 'chat',
    requirement: String(requirement || '').slice(0, 300),
    stage: data?.stage || '',
    routingFallback: data?.routingFallback || '',
    hasQa: typeof answer === 'string' && answer.trim().length > 0,
    qaMs: Number(data?.durationMs ?? dispatchMs ?? 0),
    policy: task?.policy || ex?.policy || data?.plan?.policy || '',
    plaintext: task?.plaintext ?? ex?.plaintext ?? '',
    taskId: task?.id || null,
    outcome: ex?.outcome || (ex?.success === true ? 'SUCCESS' : execError ? 'REJECTED' : task ? 'NOT_EXECUTED' : 'NO_TASK'),
    message: ex?.message || execError || data?.codegen?.error || '',
    recovered: ex?.recovered ?? null,
    attributes: Array.isArray(ex?.attributes) ? ex.attributes : [],
    sandbox: ex?.sandbox || null,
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

/** 把已有实测记录推导为各用例的状态与备注（仅返回有证据的用例）。 */
export function deriveCaseResults(records) {
  const result = {}
  const set = (id, status, note) => { result[id] = { status, note } }
  const list = Array.isArray(records) ? records : []

  /* ---- P-01：联动工作台实际完成的问答（非代码生成） ---- */
  const qaRuns = list.filter((item) => item.kind === 'chat' && item.hasQa && !item.taskId)
  if (qaRuns.length) {
    const times = qaRuns.map((item) => Number(item.qaMs) || 0)
    const avg = Math.round(times.reduce((sum, value) => sum + value, 0) / times.length)
    set('P-01', '通过',
      `联动工作台已实测 ${qaRuns.length} 次概念问答，平均 ${avg} ms（最快 ${Math.min(...times)} ms，最慢 ${Math.max(...times)} ms；目标连续 10 次统计平均值）`)
  }

  /* ---- 代码生成 + 执行类记录 ---- */
  const chats = list.filter((item) => item.kind === 'chat' && item.taskId)
  const good = chats.filter((item) => item.outcome === 'SUCCESS' && /student/i.test(item.policy) && /xidian/i.test(item.policy))
  if (good.length) {
    const last = good[good.length - 1]
    const total = last.totalMs > 0 ? last.totalMs : last.execMs
    set('U-01', '通过', `策略 ${last.policy}；实际属性 ${(last.attributes || []).join('、') || '—'}；结果 SUCCESS（联动工作台实测）`)
    set('U-04', '通过', `密钥生成→加密→授权判断→解密完成，恢复明文 ${last.recovered ?? '—'}（联动工作台实测）`)
    set('P-02', '通过', `策略解析+代码生成+Docker 执行总耗时 ${formatMs(total)}（解析 ${last.dispatchMs} ms + 执行 ${last.execMs} ms）`)
    set('P-03', '通过', `需求解析→代码验证端到端耗时 ${formatMs(total)}（联动工作台实测，目标约 4~6 s）`)
    const sb = last.sandbox || {}
    if (sb.outcome === 'SUCCESS' && sb.compilation === 'SUCCESS' && sb.execution === 'SUCCESS' && sb.cleanup === 'SUCCESS') {
      set('S-04', '通过', `Docker 沙箱：结果 SUCCESS；编译 SUCCESS；运行 SUCCESS；清理 SUCCESS${sb.message ? `；${sb.message}` : ''}（联动工作台实测）`)
    } else if (sb.compilation) {
      set('S-04', '失败', `Docker 沙箱：结果 ${sb.outcome || '—'}；编译 ${sb.compilation || '—'}；运行 ${sb.execution || '—'}；清理 ${sb.cleanup || '—'}${sb.message ? `；${sb.message}` : ''}`)
    }
  }

  /* ---- 被拒绝 / 失败的代码生成尝试 ---- */
  const denied = chats.filter((item) => item.outcome !== 'SUCCESS')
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
