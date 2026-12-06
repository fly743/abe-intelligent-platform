import type { HealthState, OrchestrateResult } from './types'

/** 开发期走 vite 代理；生产构建可用 VITE_API_BASE 指向网关地址。 */
const BASE = import.meta.env.VITE_API_BASE ?? ''

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  const text = await res.text()
  if (!res.ok) {
    let message = text.slice(0, 300)
    try {
      message = JSON.parse(text).error ?? message
    } catch {
      // 非 JSON 错误体，保留原文
    }
    throw new Error(message)
  }
  return (text ? JSON.parse(text) : {}) as T
}

export function orchestrate(requirement: string): Promise<OrchestrateResult> {
  return request<OrchestrateResult>('/api/orchestrate', {
    method: 'POST',
    body: JSON.stringify({ requirement }),
  })
}

export function checkHealth(): Promise<HealthState> {
  return request<HealthState>('/api/health')
}
