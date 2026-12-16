const BASE_URL = import.meta.env.VITE_API_BASE || '/api'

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
      throw new Error(data.message || `请求失败：HTTP ${response.status}`)
    }
    return data
  } finally {
    clearTimeout(timer)
  }
}

export const abeApi = {
  getStatus: () => request('/system/status'),
  dispatch: (body) => request('/chat/dispatch', { method: 'POST', body: JSON.stringify(body) }),
  askQa: (body) => request('/qa/ask', { method: 'POST', body: JSON.stringify(body) }),
  extractPolicy: (body) => request('/qa/extract-policy', { method: 'POST', body: JSON.stringify(body) }),
  verifyCode: (body) => request('/codegen/verify', { method: 'POST', body: JSON.stringify(body) }),
  getUserAttributes: (userId) => request(`/registry/users/${encodeURIComponent(userId)}`),
  signAttributes: (body) => request('/registry/sign', { method: 'POST', body: JSON.stringify(body) }),
  compareBenchmark: (body) => request('/benchmark/compare', { method: 'POST', body: JSON.stringify(body) }),
  getHistory: () => request('/history'),
  clearHistory: () => request('/history', { method: 'DELETE' }),
  getIntegrationCases: () => request('/integration/cases')
}

export function extractAnswer(payload) {
  if (!payload) return ''
  const root = payload.data ?? payload
  if (typeof root === 'string') return root
  const candidates = [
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
  ]
  return candidates.find((item) => typeof item === 'string' && item.trim()) || ''
}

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
