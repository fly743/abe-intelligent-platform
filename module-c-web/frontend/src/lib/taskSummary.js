export function taskType(task) { return task?.type || 'VERIFY' }
export function taskLabel(task) {
  return { ENCRYPT: '加密并发布', DECRYPT: '使用当前账号解密', VERIFY: '完整加解密验证' }[taskType(task)] || '未知任务类型'
}
export function privateOperation(text) { return /CT-|加密|解密|encrypt|decrypt|明文|plaintext\s*[:=]|文本\s*[“"‘']/i.test(text || '') }
export function operationSummary(text) { return text }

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

/** 展示实际回答及已返回的任务信息，不把待执行任务写成执行成功。 */
export function assistantReply(data) {
  const answer = data?.qa?.answer || data?.qa?.data?.answer || data?.answer || data?.plan?.explanation || ''
  const questions = Array.isArray(data?.questions) ? data.questions : []
  const task = data?.codegen?.task
  const parts = answer ? [answer] : []
  if (questions.length) parts.push(questions.map(q => typeof q === 'string' ? q : q.question || q.message || '').filter(Boolean).join('\n\n'))
  if (task?.id) parts.push(`已创建${taskLabel(task)}任务，等待确认执行。${task.name ? `\n\n名称：${task.name}` : ''}${task.policy ? `\n\n访问策略：${task.policy}` : ''}${task.ciphertextId ? `\n\n密文 ID：${task.ciphertextId}` : ''}`)
  if (data?.codegen?.error) parts.push(typeof data.codegen.error === 'string' ? data.codegen.error : data.codegen.error.message || '任务创建失败')
  return parts.filter(Boolean).join('\n\n') || data?.message || '本次没有返回文本回答或任务，请重新描述需求。'
}

export function executionReply(result) {
  return [result.message || `执行结果：${result.outcome}`, result.ciphertextId ? `密文 ID：${result.ciphertextId}` : '',
    result.sandbox ? `代码验证：${result.sandbox.outcome}；${result.sandbox.message || ''}` : '本次没有新的代码运行结果。'].filter(Boolean).join('\n\n')
}
