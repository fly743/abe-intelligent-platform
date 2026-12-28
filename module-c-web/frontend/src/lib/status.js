/**
 * 插件状态、功能开关、错误分类、脱敏与执行结果归一化的前端公共口径。
 * 与后端 HealthService 的 performanceTargets / errorCategories 保持一致。
 */

export const ERROR_CATEGORIES = {
  INPUT_INVALID: {
    label: '输入非法',
    description: '请求格式、策略表达式、属性列表、明文长度或字符校验失败，未进入执行',
    brief: '请求内容不合法，未进入执行。'
  },
  ENV_UNAVAILABLE: {
    label: '环境不可用',
    description: '编排网关、A/B 服务、Docker 或资源层不可用；Docker 不可用时不回退宿主机',
    brief: '网关、依赖服务或 Docker 环境不可用。'
  },
  COMPILE_FAILED: {
    label: '编译失败',
    description: '沙箱编译阶段返回失败（兼容 COMPILATION_FAILED / COMPILE_FAILED）',
    brief: '生成代码未通过编译。'
  },
  EXECUTION_FAILED: {
    label: '执行失败',
    description: '代码已编译通过，但运行阶段抛出异常或未得到预期结果',
    brief: '编译通过，但运行阶段失败。'
  },
  POLICY_NOT_SATISFIED: {
    label: '策略不满足',
    description: '用户属性不满足访问策略（兼容 POLICY_NOT_SATISFIED / REJECTED）',
    brief: '用户属性不满足访问策略，授权拒绝。'
  },
  TIMEOUT: {
    label: '执行超时',
    description: '策略解析、代码生成、沙箱编译、运行或等待响应超过设定时限',
    brief: '处理超过设定时限。'
  },
  CLEANUP_FAILED: {
    label: '清理失败',
    description: '容器、临时文件或资源清理阶段失败',
    brief: '容器或临时资源清理失败。'
  },
  UNKNOWN: {
    label: '未知原因（不作推断）',
    description: '未返回明确错误码或可识别状态时不推断原因；本阶段不开发 AI 自动修复',
    brief: '信息不足，不作原因推断。'
  }
}

const ERROR_ALIASES = {
  INPUT_INVALID: 'INPUT_INVALID',
  INVALID_INPUT: 'INPUT_INVALID',
  VALIDATION_FAILED: 'INPUT_INVALID',
  BAD_REQUEST: 'INPUT_INVALID',
  ENV_UNAVAILABLE: 'ENV_UNAVAILABLE',
  ENVIRONMENT_UNAVAILABLE: 'ENV_UNAVAILABLE',
  SERVICE_UNAVAILABLE: 'ENV_UNAVAILABLE',
  DOCKER_UNAVAILABLE: 'ENV_UNAVAILABLE',
  UPSTREAM_UNAVAILABLE: 'ENV_UNAVAILABLE',
  COMPILE_FAILED: 'COMPILE_FAILED',
  COMPILATION_FAILED: 'COMPILE_FAILED',
  COMPILE_ERROR: 'COMPILE_FAILED',
  COMPILATION_ERROR: 'COMPILE_FAILED',
  EXECUTION_FAILED: 'EXECUTION_FAILED',
  EXECUTION_ERROR: 'EXECUTION_FAILED',
  RUNTIME_FAILED: 'EXECUTION_FAILED',
  RUN_FAILED: 'EXECUTION_FAILED',
  POLICY_NOT_SATISFIED: 'POLICY_NOT_SATISFIED',
  POLICY_DENIED: 'POLICY_NOT_SATISFIED',
  ACCESS_DENIED: 'POLICY_NOT_SATISFIED',
  REJECTED: 'POLICY_NOT_SATISFIED',
  TIMEOUT: 'TIMEOUT',
  TIMED_OUT: 'TIMEOUT',
  EXECUTION_TIMEOUT: 'TIMEOUT',
  PARSE_TIMEOUT: 'TIMEOUT',
  CLEANUP_FAILED: 'CLEANUP_FAILED',
  CLEANUP_ERROR: 'CLEANUP_FAILED',
  UNKNOWN: 'UNKNOWN'
}

const STAGE_ALIASES = {
  INPUT: 'INPUT_INVALID',
  VALIDATION: 'INPUT_INVALID',
  COMPILE: 'COMPILE_FAILED',
  COMPILATION: 'COMPILE_FAILED',
  EXECUTION: 'EXECUTION_FAILED',
  RUNTIME: 'EXECUTION_FAILED',
  POLICY: 'POLICY_NOT_SATISFIED',
  CLEANUP: 'CLEANUP_FAILED',
  TIMEOUT: 'TIMEOUT',
  GATEWAY: 'ENV_UNAVAILABLE',
  ENV: 'ENV_UNAVAILABLE',
  ENVIRONMENT: 'ENV_UNAVAILABLE'
}

const SENSITIVE_KEYS = new Set([
  'plaintext', 'recovered', 'secret', 'password', 'passwd', 'pwd',
  'apikey', 'api_key', 'privatekey', 'private_key', 'masterkey', 'master_key',
  'token', 'accesstoken', 'access_token', 'refreshtoken', 'refresh_token',
  'keymaterial', 'key_material', 'sessionkey', 'session_key'
])

export const PERFORMANCE_TARGETS = {
  qaFirstTokenMs: 3000,
  qaAnswerMs: 20000,
  codegenSandboxP95Ms: 60000,
  policyParseP95Ms: 5000,
  firstRunPassRate: 0.60,
  recallAt5: 0.90,
  concurrentUsers: 10
}

export function getStatusPlugin(status, feature) {
  const plugins = status?.plugins || []
  return plugins.find((plugin) => plugin.feature === feature) || plugins.find((plugin) => plugin.key === feature) || null
}

/** Harness 自研插件（问答 / 代码生成 / Web 展示）与 Java 依赖服务状态分开读取。 */
export function harnessAvailable(status) {
  return status?.harnessPlugins?.available === true
}

export function getHarnessPlugin(status, feature) {
  const plugins = status?.harnessPlugins?.plugins || []
  const normalized = String(feature || '').replace(/^harness/, '').toLowerCase()
  return plugins.find((plugin) => plugin.legacyFeature === feature || plugin.feature === feature)
    || plugins.find((plugin) => plugin.legacyFeature === normalized || plugin.pluginId === `abe-${normalized}`)
    || null
}

export function harnessStateOf(plugin) {
  if (!plugin) return 'unknown'
  const token = normalizeStateToken(plugin.state || plugin.displayState || plugin.status)
  if (token === 'enabled' || token === 'disabled' || token === 'not_loaded' || token === 'unknown' || token === 'error') return token
  if (plugin.enabled === true) return 'enabled'
  if (plugin.enabled === false) return plugin.loaded === false ? 'not_loaded' : 'disabled'
  return 'unknown'
}

export function harnessFeatureState(status, feature) {
  if (!harnessAvailable(status)) return 'unknown'
  return harnessStateOf(getHarnessPlugin(status, feature))
}

/** 有 Harness profile 时以插件启用状态为准；未配置 profile 时才回退到依赖服务状态并明确标记来源。 */
export function effectiveFeatureState(status, feature) {
  if (harnessAvailable(status)) {
    if (feature === 'dispatch') return harnessFeatureState(status, 'workbench')
    if (feature === 'qa' || feature === 'codegen' || feature === 'workbench') return harnessFeatureState(status, feature)
  }
  return featureState(status, feature)
}

export function stateSourceLabel(status) {
  return harnessAvailable(status) ? 'Harness profile（插件启用清单）' : 'Java 依赖服务健康（profile 未读取）'
}

function normalizeStateToken(value) {
  const text = String(value || '').trim().toLowerCase()
  if (!text) return ''
  if (text === 'disabled' || text === '已关闭' || text === '已禁用' || text === '关闭' || text === 'off' || text === 'closed') return 'disabled'
  if (text === 'enabled' || text === '已启用' || text === '启用') return 'enabled'
  if (text === 'not_loaded' || text === 'not-loaded' || text === '未装载') return 'not_loaded'
  if (text === 'online' || text === 'up' || text === '在线' || text === '正常') return 'online'
  if (text === 'offline' || text === 'down' || text === '离线' || text === '不可用') return 'offline'
  if (text === 'unknown' || text === '未知') return 'unknown'
  return text
}

export function stateOf(plugin) {
  if (!plugin) return 'unknown'
  if (plugin.enabled === false) return 'disabled'
  const explicit = normalizeStateToken(plugin.displayState || plugin.status)
  if (explicit === 'disabled' || explicit === 'online' || explicit === 'offline') return explicit
  if (plugin.reachable === true) return 'online'
  if (plugin.reachable === false) return 'offline'
  return 'unknown'
}

export function labelOf(plugin) {
  if (!plugin) return '未知'
  const state = stateOf(plugin)
  if (state === 'disabled') return '已关闭'
  if (state === 'online') return '在线'
  if (state === 'offline') return '离线'
  return plugin.statusLabel || '未知'
}

export function featureState(status, feature) {
  const plugin = getStatusPlugin(status, feature)
  if (plugin) return stateOf(plugin)
  if (status?.features && Object.prototype.hasOwnProperty.call(status.features, feature)) {
    return status.features[feature] ? 'online' : (status ? 'offline' : 'unknown')
  }
  return status ? 'offline' : 'unknown'
}

export function featureEnabled(status, feature) {
  const state = effectiveFeatureState(status, feature)
  return state === 'enabled' || state === 'online'
}

function includesAny(text, words) {
  const lower = String(text || '').toLowerCase()
  return words.some((word) => lower.includes(word.toLowerCase()))
}

function normalizeErrorCode(raw) {
  const code = String(raw || '').trim().toUpperCase().replace(/[-\s]+/g, '_')
  if (!code) return null
  return ERROR_ALIASES[code] || null
}

function normalizeStageCode(raw) {
  const stage = String(raw || '').trim().toUpperCase().replace(/[-\s]+/g, '_')
  if (!stage) return null
  if (ERROR_ALIASES[stage]) return ERROR_ALIASES[stage]
  if (STAGE_ALIASES[stage]) return STAGE_ALIASES[stage]
  for (const [prefix, code] of Object.entries(STAGE_ALIASES)) {
    if (stage.startsWith(prefix)) return code
  }
  return null
}

function statusText(value) {
  if (value == null) return ''
  if (typeof value === 'object') {
    return String(value.status || value.state || value.result || value.message || '').trim().toUpperCase()
  }
  return String(value).trim().toUpperCase()
}

function classifyResult(code) {
  const category = ERROR_CATEGORIES[code] || ERROR_CATEGORIES.UNKNOWN
  return { code, label: category.label, description: category.description, brief: category.brief }
}

/**
 * 只在有明确错误码、B 阶段枚举或明确短语时分类；
 * 不能确定时返回 UNKNOWN，不对未知原因作推断。
 */
export function classifyError(result) {
  if (result == null) return classifyResult('UNKNOWN')
  const value = typeof result === 'string' ? { message: result } : result

  const nestedExecution = value.execution && typeof value.execution === 'object' ? value.execution : {}
  const sandbox = value.sandbox || nestedExecution.sandbox || {}
  const explicitCandidates = [
    value.errorCode, value.category, value.errorType, value.failureType, value.failureStage,
    value.outcome, sandbox.outcome, nestedExecution.outcome
  ]
  for (const raw of explicitCandidates) {
    const code = normalizeErrorCode(raw)
    if (code) return classifyResult(code)
  }
  // failureStage 可能是 input / compile / execution / policy / cleanup 等阶段名
  const stageCode = normalizeStageCode(value.failureStage)
  if (stageCode) return classifyResult(stageCode)

  const cleanup = statusText(sandbox.cleanup || sandbox.cleanupStatus || value.cleanup || value.cleanupStatus)
  const compilation = statusText(sandbox.compilation || sandbox.compilationStatus || value.compilation || value.compilationStatus)
  const execution = statusText(sandbox.execution || sandbox.executionStatus || (typeof value.execution === 'string' ? value.execution : ''))
  const outcome = statusText(value.outcome || sandbox.outcome || nestedExecution.outcome)

  if (outcome === 'POLICY_NOT_SATISFIED' || outcome === 'REJECTED' || outcome === 'POLICY_DENIED'
      || outcome === 'ACCESS_DENIED' || outcome.includes('POLICY_NOT_SATISFIED')) {
    return classifyResult('POLICY_NOT_SATISFIED')
  }
  if (cleanup.includes('FAIL') || cleanup === 'ERROR' || cleanup.includes('CLEANUP_FAILED')) {
    return classifyResult('CLEANUP_FAILED')
  }
  if (compilation.includes('FAIL') || compilation === 'ERROR' || compilation.includes('COMPILE')) {
    return classifyResult('COMPILE_FAILED')
  }
  if (execution.includes('FAIL') || execution === 'ERROR' || execution.includes('RUNTIME')) {
    return classifyResult('EXECUTION_FAILED')
  }

  const message = [
    value.message, value.error, value.detail, value.brief, sandbox.message, nestedExecution.message
  ].filter(Boolean).join(' ')

  if (includesAny(message, ['timed out', 'timeout', 'read time out', '超时', '超过时限'])) {
    return classifyResult('TIMEOUT')
  }
  if (includesAny(message, ['policy not satisfied', 'not satisfy', 'policy denied', 'access denied',
    'unauthorized', '不满足策略', '属性不足', '拒绝授权', '策略不满足'])) {
    return classifyResult('POLICY_NOT_SATISFIED')
  }
  if (includesAny(message, ['cleanup failed', 'cleanup error', '清理失败', '容器清理失败'])) {
    return classifyResult('CLEANUP_FAILED')
  }
  if (includesAny(message, ['compilation failed', 'compile failed', 'compilation error',
    '编译失败', '编译错误', '编译未通过'])) {
    return classifyResult('COMPILE_FAILED')
  }
  if (includesAny(message, ['execution failed', 'runtime failed', 'runtime error',
    '运行异常', '执行异常', '执行失败', '运行失败'])) {
    return classifyResult('EXECUTION_FAILED')
  }
  if (includesAny(message, ['input invalid', 'invalid input', 'illegal argument', 'bad request',
    '输入非法', '请求内容不合法', '格式错误', '校验失败', '非法策略', '不能为空', '为空',
    '过长', '提示词注入', '注入特征'])) {
    return classifyResult('INPUT_INVALID')
  }
  if (includesAny(message, ['connection refused', 'failed to connect', 'service unavailable',
    'docker unavailable', '环境不可用', '服务不可用', '无法连接', '网关不可用'])) {
    return classifyResult('ENV_UNAVAILABLE')
  }
  return classifyResult('UNKNOWN')
}

/** 递归脱敏：历史、会话缓存、测试证据和界面展示前都调用。 */
export function redactSensitive(value) {
  if (value == null) return value
  if (Array.isArray(value)) return value.map(redactSensitive)
  if (typeof value === 'object') {
    const copy = {}
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        copy[key] = '[已脱敏]'
      } else {
        copy[key] = redactSensitive(item)
      }
    }
    return copy
  }
  if (typeof value === 'string') {
    return value
      .replace(/sk-[A-Za-z0-9_-]{8,}/g, '[REDACTED]')
      .replace(/(password|passwd|api_key|token|private_key|master_key)\s*[:=]\s*[^\s,;"}]+/gi, '$1=[已脱敏]')
  }
  return value
}

/**
 * B 模块不同接口可能把阶段字段放在顶层、execution 对象或 sandbox 中；
 * 统一成前端面板可直接读取的结构，不改变业务结论。
 */
export function normalizeExecution(result) {
  if (!result || typeof result !== 'object') return result
  const nested = result.execution && typeof result.execution === 'object' ? result.execution : null
  let sandbox = result.sandbox || nested?.sandbox || null
  if (!sandbox && nested) {
    const hasStage = nested.compilation !== undefined || nested.cleanup !== undefined
      || nested.outcome !== undefined || typeof nested.execution === 'string' || nested.executionStatus !== undefined
    if (hasStage) {
      sandbox = {
        compilation: nested.compilation ?? nested.compilationStatus,
        execution: typeof nested.execution === 'string' ? nested.execution : nested.executionStatus,
        cleanup: nested.cleanup ?? nested.cleanupStatus,
        outcome: nested.outcome,
        message: nested.message
      }
    }
  }
  const executionStatus = typeof result.execution === 'string'
    ? result.execution
    : (typeof nested?.execution === 'string' ? nested.execution : nested?.executionStatus)
  return {
    ...result,
    ...(nested || {}),
    sandbox: sandbox || null,
    outcome: result.outcome || nested?.outcome || sandbox?.outcome,
    message: result.message || nested?.message || sandbox?.message,
    attributes: result.attributes || nested?.attributes || [],
    recovered: result.recovered ?? nested?.recovered,
    javaSource: result.javaSource || nested?.javaSource || nested?.generated?.javaSource,
    policy: result.policy || nested?.policy,
    execution: executionStatus
  }
}

export function isExecutionSuccess(result) {
  const normalized = normalizeExecution(result)
  if (!normalized) return false
  if (normalized.success === true) return true
  return String(normalized.outcome || '').toUpperCase() === 'SUCCESS'
}

export function percentile(values, p) {
  const numbers = (values || []).map(Number).filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
  if (!numbers.length) return null
  const index = Math.min(numbers.length - 1, Math.max(0, Math.ceil((p / 100) * numbers.length) - 1))
  return numbers[index]
}