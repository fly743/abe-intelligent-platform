const BASE_URL = import.meta.env.VITE_API_BASE || '/api'
let currentUsername = ''

export function setCurrentUsername(username) {
  currentUsername = username || ''
}

async function request(path, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)

  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      signal: controller.signal
    })

    const text = await response.text()
    let data = {}
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = { rawText: text }
      }
    }

    if (!response.ok) {
      if (response.status === 401) window.dispatchEvent(new Event('abe-session-expired'))
      throw new Error(data.message || data.msg || `请求失败：HTTP ${response.status}`)
    }
    return data
  } finally {
    clearTimeout(timer)
  }
}

export const abeApi = {
  getStatus: () => request('/system/status'),
  dispatch: (body = {}) => request('/chat/dispatch', { method: 'POST', body: JSON.stringify({ ...body, userId: body.userId || currentUsername || undefined }) }),
  askQa: (body) => request('/qa/ask', { method: 'POST', body: JSON.stringify(body) }),
  extractPolicy: (body) => request('/qa/extract-policy', { method: 'POST', body: JSON.stringify(body) }),
  parsePolicy: (body) => request('/policy/parse', { method: 'POST', body: JSON.stringify(body) }),
  getHistory: () => request('/history'),
  clearHistory: () => request('/history', { method: 'DELETE' }),
  getIntegrationCases: () => request('/integration/cases'),
  getRuns: () => request('/runs'),
  appendRunEvent: (runId, event) => request(`/runs/${encodeURIComponent(runId)}/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event)
  }),
  getRun: async (runId) => {
    const body = await request(`/runs/${encodeURIComponent(runId)}`)
    if (body?.code && body.code !== 200) {
      throw new Error(body.msg || body.message || '运行记录不存在')
    }
    return body
  }
}

/** 从任意结构的返回里递归找一段文本，兼容网关不同版本的字段命名。 */
function deepFind(value, keys, depth = 0) {
  if (value == null || depth > 6) return ''
  if (typeof value === 'string') return ''
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = deepFind(item, keys, depth + 1)
      if (found) return found
    }
    return ''
  }
  if (typeof value === 'object') {
    for (const key of keys) {
      const item = value[key]
      if (typeof item === 'string' && item.trim()) return item
    }
    for (const item of Object.values(value)) {
      const found = deepFind(item, keys, depth + 1)
      if (found) return found
    }
  }
  return ''
}

export function extractAnswer(payload) {
  if (!payload) return ''
  const root = payload.data ?? payload
  if (typeof root === 'string') return root
  const direct = [
    root.answer,
    root.answerText,
    root.content,
    root.response,
    root.result,
    root.text,
    root.message,
    root.qa?.answer,
    root.qa?.data?.answer,
    root.orchestratorResponse?.answer,
    root.orchestratorResponse?.data?.answer
  ].find((item) => typeof item === 'string' && item.trim())
  if (direct) return direct
  return deepFind(root, ['answer', 'answerText', 'content', 'response', 'text'])
}

/** 找 A 模块返回的问答文本（含引用）。 */
export function extractQa(payload) {
  const root = payload?.data ?? payload
  if (!root) return null
  const qa = root.qa || root.answer || root.knowledge || null
  if (!qa) return null
  const answer = typeof qa === 'string' ? qa : extractAnswer(qa)
  const citations = (typeof qa === 'object' && (qa.citations || qa.sources || qa.references)) || []
  return { raw: qa, answer, citations }
}

/** 从返回里递归找生成代码字符串。 */
export function extractSourceCode(payload) {
  const found = []
  const walk = (value, depth = 0) => {
    if (found.length || depth > 7 || value == null) return
    if (typeof value === 'string') {
      if (value.length > 60 && /(public\s+class|import\s+[A-Za-z_]+\.|class\s+AbeExample|ABE)/.test(value)) {
        found.push(value)
      }
      return
    }
    if (Array.isArray(value)) {
      value.forEach((item) => walk(item, depth + 1))
      return
    }
    if (typeof value === 'object') {
      Object.entries(value).forEach(([key, item]) => {
        if (/source|code|java|generated/i.test(key)) walk(item, depth + 1)
        else walk(item, depth + 1)
      })
    }
  }
  walk(payload)
  return found[0] || ''
}
