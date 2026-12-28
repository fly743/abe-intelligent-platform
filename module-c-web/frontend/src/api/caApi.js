/** 使用同源 Session 访问 B 模块 CA 服务，保留 HTTP 错误供页面判断。 */
async function request(path, options, protectedRoute = true, signal) {
  let response
  try {
    response = await fetch(path, { ...options, credentials: 'same-origin', ...(signal ? { signal } : {}) })
  } catch {
    throw new Error(signal?.aborted ? '请求等待超时，请稍后重试原操作；执行任务时请重试原任务获取结果。' : '无法连接 CA 服务，请检查 B 模块和代理。')
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401 && protectedRoute) {
      window.dispatchEvent(new Event('abe-session-expired'))
    }
    const message = response.status >= 500 && !body?.message
      ? 'CA 服务暂不可用，请检查 B 模块是否已启动。'
      : body?.message || `请求失败（HTTP ${response.status}）`
    throw Object.assign(new Error(message), {
      status: response.status,
      errorCode: body?.errorCode || body?.category || body?.errorType,
      failureStage: body?.failureStage,
      brief: body?.brief
    })
  }
  if (body === null) throw new Error('CA 服务响应无效，请检查接口代理。')
  return body
}

/** 写操作使用当前会话的 CSRF token，登录按 B 的表单协议提交。 */
async function post(path, data, { form = false, protectedRoute = true, timeoutMs = 15000 } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const { headerName, token } = await request('/api/auth/csrf', undefined, protectedRoute, controller.signal)
    return await request(path, {
      method: 'POST',
      headers: {
        [headerName]: token,
        'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json'
      },
      body: form ? new URLSearchParams(data) : JSON.stringify(data)
    }, protectedRoute, controller.signal)
  } finally { clearTimeout(timer) }
}

const taskPath = (id) => `/api/ca/tasks/${encodeURIComponent(id)}`

export const caApi = {
  me: () => request('/api/auth/me', undefined, false),
  login: (credentials) => post('/api/auth/login', credentials, { form: true, protectedRoute: false }),
  register: (credentials) => post('/api/auth/register', credentials, { protectedRoute: false }),
  logout: () => post('/api/auth/logout', {}),
  attributes: () => request('/api/ca/attributes/me'),
  users: () => request('/api/ca/admin/users'),
  userAttributes: (id) => request(`/api/ca/admin/users/${encodeURIComponent(id)}/attributes`),
  grant: (data) => post('/api/ca/admin/attributes/grant', data),
  revoke: (data) => post('/api/ca/admin/attributes/revoke', data),
  myRequests: () => request('/api/ca/attribute-requests/me'),
  requestAttributes: (data) => post('/api/ca/attribute-requests', data),
  pendingRequests: () => request('/api/ca/admin/attribute-requests'),
  reviewRequest: (id, data) => post(`/api/ca/admin/attribute-requests/${encodeURIComponent(id)}/decision`, data),
  task: async (id) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try { return await request(taskPath(id), undefined, true, controller.signal) }
    finally { clearTimeout(timer) }
  },
  execute: (id) => post(`${taskPath(id)}/execute`, {}, { timeoutMs: 90000 }),
  ciphertexts: (page, size, signal) => request(`/api/ca/ciphertexts?page=${page}&size=${size}`, undefined, true, signal)
}
