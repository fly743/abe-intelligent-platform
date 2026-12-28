import { useSyncExternalStore } from 'react'
import { redactSensitive } from '../lib/status.js'
import { privateLatest, privateOperation } from '../lib/taskSummary.js'

/**
 * 工作台会话的全局存储。
 * 目的：切换左侧导航页面时，对话和最近一次联动结果不会因为组件卸载而丢失；
 * 同时按用户名写入 localStorage，刷新页面也能恢复。
 */
let currentUser = 'default'
let currentEntry = ''
let state = { messages: [], latest: null, pendingRequirement: '' }
const listeners = new Set()

function storageKey() {
  return `abe-c-workbench-chat-${currentUser}-${currentEntry}`
}

function emit() {
  listeners.forEach((listener) => listener())
}

function persist() {
  if (!currentEntry) return
  try {
    const saved = state.privateSession ? {
      ...state, latest: privateLatest(state.latest), pendingRequirement: '',
      messages: [{ id: 'private-summary', role: 'assistant', content: '此会话包含加解密操作，历史仅保存任务摘要；可重新确认任务查看当前授权下的结果。' }]
    } : state
    window.localStorage.setItem(storageKey(), JSON.stringify(saved))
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

/** 异步执行完成时，禁止把上一账号/入口的结果写入当前会话。 */
export function captureChatScope() {
  const user = currentUser, entry = currentEntry
  return () => user === currentUser && entry === currentEntry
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
  loadChatForEntry('')
}

/** 任务与运行分别隔离；旧版仅按用户名保存的缓存不作为当前入口结果。 */
export function loadChatForEntry(entry) {
  currentEntry = entry
  let restored = { messages: [], latest: null, pendingRequirement: '' }
  try {
    const raw = currentEntry && window.localStorage.getItem(storageKey())
    if (raw) {
      const parsed = JSON.parse(raw)
      const privateSession = !!parsed.privateSession || !!parsed.latest?.codegen?.task
        || (parsed.messages || []).some(message => privateOperation(message.content))
      restored = {
        privateSession,
        messages: privateSession ? [{ id: 'private-summary', role: 'assistant', content: '已载入加解密任务摘要，原始对话文本未保存。' }] : (Array.isArray(parsed.messages) ? parsed.messages : []),
        latest: parsed.latest ? redactSensitive(privateSession ? privateLatest(parsed.latest) : parsed.latest) : null,
        pendingRequirement: privateSession ? '' : parsed.pendingRequirement || ''
      }
    }
  } catch {
    restored = { messages: [], latest: null, pendingRequirement: '' }
  }
  state = restored
  emit()
  // 若旧缓存包含明文/密钥，读取时脱敏后立即回写，避免继续留在 localStorage。
  persist()
  return state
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
