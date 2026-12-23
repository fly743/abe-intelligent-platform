import { useSyncExternalStore } from 'react'
import { redactSensitive } from '../lib/status.js'

/**
 * 工作台会话的全局存储。
 * 目的：切换左侧导航页面时，对话和最近一次联动结果不会因为组件卸载而丢失；
 * 同时按用户名写入 localStorage，刷新页面也能恢复。
 */
let currentUser = 'default'
let state = { messages: [], latest: null, pendingRequirement: '' }
const listeners = new Set()

function storageKey() {
  return `abe-c-workbench-chat-${currentUser}`
}

function emit() {
  listeners.forEach((listener) => listener())
}

function persist() {
  try {
    window.localStorage.setItem(storageKey(), JSON.stringify(state))
  } catch {
    /* 存储不可用时静默忽略，不影响页面使用 */
  }
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot() {
  return state
}

export function useChatState() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function setChatState(updater) {
  const next = typeof updater === 'function' ? updater(state) : { ...state, ...updater }
  // 写入全局状态与 localStorage 前再次脱敏，避免已有缓存或上游返回把明文/密钥留在浏览器。
  state = next.latest ? { ...next, latest: redactSensitive(next.latest) } : next
  emit()
  persist()
}

export function resetChat() {
  state = { messages: [], latest: null, pendingRequirement: '' }
  emit()
  persist()
}

/** 登录用户变化时，读取该用户自己的会话缓存。 */
export function loadChatForUser(username) {
  currentUser = username || 'default'
  let restored = { messages: [], latest: null, pendingRequirement: '' }
  try {
    const raw = window.localStorage.getItem(storageKey())
    if (raw) {
      const parsed = JSON.parse(raw)
      restored = {
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        latest: parsed.latest ? redactSensitive(parsed.latest) : null,
        pendingRequirement: parsed.pendingRequirement || ''
      }
    }
  } catch {
    restored = { messages: [], latest: null, pendingRequirement: '' }
  }
  state = restored
  emit()
  // 若旧缓存包含明文/密钥，读取时脱敏后立即回写，避免继续留在 localStorage。
  persist()
}

export function clearChatForUser() {
  try {
    window.localStorage.removeItem(storageKey())
  } catch {
    /* ignore */
  }
  state = { messages: [], latest: null, pendingRequirement: '' }
  emit()
}