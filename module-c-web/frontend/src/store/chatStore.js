import { setEvidenceUser } from './evidenceStore.js'
import { useSyncExternalStore } from 'react'
import { redactSensitive } from '../lib/status.js'

/**
 * 工作台会话的全局存储。
 * 目的：切换左侧导航页面时，对话和最近一次联动结果不会因为组件卸载而丢失；
 * 同时按用户名写入 sessionStorage，刷新页面也能恢复。
 */
// 旧版持久缓存曾包含原始问答，升级后清除，避免在共用电脑上遗留。
try {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith('abe-c-workbench-chat-')) window.localStorage.removeItem(key)
  }
} catch { /* 浏览器限制存储时仅使用内存 */ }

function clearUserCache(username) {
  try {
    const prefix = `abe-c-workbench-chat-${username}-`
    for (const key of Object.keys(window.sessionStorage)) if (key.startsWith(prefix)) window.sessionStorage.removeItem(key)
  } catch { /* ignore */ }
}

let currentUser = 'default'
let currentEntry = ''
let generation = 0
let revealedText = null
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
    const saved = JSON.stringify(redactSensitive(state))
    window.sessionStorage.setItem(storageKey(), saved)
    if (state.latest?.runId) window.sessionStorage.setItem(`abe-c-workbench-chat-${currentUser}-run:${state.latest.runId}`, saved)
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

/** 只在当前登录会话内保留原文，不参与 persist、历史或运行快照。 */
export function useRevealedText() {
  return useSyncExternalStore(subscribe, () => revealedText, () => null)
}

export function setRevealedText(value) {
  revealedText = value;
  emit()
}

/** 异步执行完成时，禁止把上一账号/入口的结果写入当前会话。 */
export function captureChatScope() {
  const user = currentUser, entry = currentEntry, version = generation
  return () => user === currentUser && entry === currentEntry && version === generation
}

export function setChatState(updater) {
  const next = typeof updater === 'function' ? updater(state) : { ...state, ...updater }
  // 写入全局状态与 sessionStorage 前再次脱敏，避免已有缓存或上游返回把明文/密钥留在浏览器。
  state = next.latest ? { ...next, latest: redactSensitive(next.latest) } : next
  emit()
  persist()
}

export function resetChat() {
  generation += 1
  revealedText = null
  state = { messages: [], latest: null, pendingRequirement: '' }
  emit()
  persist()
}

/** 登录用户变化时，读取该用户自己的会话缓存。 */
export function loadChatForUser(username) {
  setEvidenceUser(username)
  if (currentUser !== (username || 'default')) clearUserCache(currentUser)
  generation += 1
  revealedText = null
  state = { messages: [], latest: null, pendingRequirement: '' }
  currentEntry = ''
  currentUser = username || 'default'
  emit()
}

/** 任务与运行分别隔离；旧版仅按用户名保存的缓存不作为当前入口结果。 */
export function loadChatForEntry(entry) {
  // 同一账号仅切换导航时继续使用内存会话；整页刷新后才从脱敏缓存恢复。
  if (entry === currentEntry) return state
  generation += 1
  revealedText = null
  currentEntry = entry
  let restored = { messages: [], latest: null, pendingRequirement: '' }
  try {
    const raw = currentEntry && window.sessionStorage.getItem(storageKey())
    if (raw) {
      const parsed = JSON.parse(raw)
      restored = {
        messages: Array.isArray(parsed.messages) ? redactSensitive(parsed.messages) : [],
        latest: parsed.latest ? redactSensitive(parsed.latest) : null,
        pendingRequirement: parsed.pendingRequirement || ''
      }
    }
  } catch {
    restored = { messages: [], latest: null, pendingRequirement: '' }
  }
  state = restored
  emit()
  // 若旧缓存包含明文/密钥，读取时脱敏后立即回写，避免继续留在 sessionStorage。
  persist()
  return state
}

export function clearChatForUser() {
  generation += 1
  revealedText = null
  try {
    window.sessionStorage.removeItem(storageKey())
  } catch {
    /* ignore */
  }
  state = { messages: [], latest: null, pendingRequirement: '' }
  emit()
}
