export function taskType(task) { return task?.type || 'VERIFY' }
export function taskLabel(task) {
  return { ENCRYPT: '加密并发布', DECRYPT: '使用当前账号解密', VERIFY: '完整加解密验证' }[taskType(task)] || '未知任务类型'
}
export function privateOperation(text) { return /CT-|加密|解密|encrypt|decrypt|明文|plaintext\s*[:=]|文本\s*[“"‘']/i.test(text || '') }
export function operationSummary(text) { return privateOperation(text) ? 'ABE 加解密操作（输入文本不保存）' : text }

/** 本地历史保留可恢复的任务信息，不复制原始网关返回、模型解释或输入文本。 */
export function privateLatest(value) {
  if (!value) return null
  const task = value.codegen?.task
  const execution = value.execution
  return {
    stage: value.stage, success: value.success, runId: value.runId,
    requirement: 'ABE 加解密操作（输入文本不保存）',
    plan: value.plan?.policy ? { policy: value.plan.policy } : null,
    codegen: task ? { task: { id: task.id, type: task.type, name: task.name, policy: task.policy,
      ciphertextId: task.ciphertextId, expiresAt: task.expiresAt } } : null,
    executionHistorical: !!execution,
    execution: execution ? { ...executionSummary(execution, task?.id), policy: execution.policy,
      javaSource: execution.javaSource, name: execution.name, createdAt: execution.createdAt } : null,
    execError: value.execError || '', message: '加解密会话只保留操作摘要。'
  }
}

/** 运行快照只接收确定的阶段摘要，不上传完整执行对象。 */
export function executionSummary(execution, taskId) {
  return {
    taskId, type: execution.type || 'VERIFY', outcome: execution.outcome,
    ciphertextId: execution.ciphertextId || null,
    sandbox: execution.sandbox ? {
      compilation: execution.sandbox.compilation, execution: execution.sandbox.execution,
      cleanup: execution.sandbox.cleanup, outcome: execution.sandbox.outcome,
    } : null,
  }
}
