// 无浏览器的存储回归：不启动页面、不调用模型。
import assert from 'node:assert/strict'

function storage() {
  const value = {}
  Object.defineProperties(value, {
    getItem: { value(key) { return this[key] ?? null } },
    setItem: { value(key, text) { this[key] = String(text) } },
    removeItem: { value(key) { delete this[key] } },
  })
  return value
}
globalThis.localStorage = storage()
globalThis.window = { localStorage, sessionStorage: storage() }
localStorage.setItem('abe-c-workbench-chat-legacy', 'OLD PRIVATE QUESTION')
localStorage.setItem('abe.integration.evidence.v1', '[{"requirement":"OLD PRIVATE QUESTION"}]')

const store = await import('../frontend/src/store/chatStore.js')
const evidence = await import('../frontend/src/store/evidenceStore.js')
assert.equal(localStorage.getItem('abe-c-workbench-chat-legacy'), null)
assert.equal(localStorage.getItem('abe.integration.evidence.v1'), null)
store.loadChatForUser('alice')
store.loadChatForEntry('run:example')
store.setChatState({ messages: [{ role: 'user', content: '真实问题' }], latest: { runId: 'example' } })
const isCurrent = store.captureChatScope()
assert.equal(isCurrent(), true)
assert.equal(Object.keys(localStorage).some(key => key.startsWith('abe-c-workbench-chat-')), false)
store.setRevealedText({ taskId: 'example-task', text: 'RECOVERED-ONLY-IN-MEMORY' })
assert.equal(JSON.stringify(window.sessionStorage).includes('RECOVERED-ONLY-IN-MEMORY'), false)

// 模拟刷新：重新加载 store，仍应恢复同一账号当前标签页的提问。
const refreshed = await import('../frontend/src/store/chatStore.js?refresh')
refreshed.loadChatForUser('alice')
assert.equal(refreshed.loadChatForEntry('run:example').messages[0].content, '真实问题')
evidence.recordWorkbenchEvidence({ requirement: '输入含保密内容', data: { success: true, qa: { answer: '答复' } } })
assert.equal(evidence.readEvidence().length, 1)
assert.equal(JSON.stringify(localStorage).includes('输入含保密内容'), false)

store.loadChatForUser('bob')
assert.equal(isCurrent(), false)
assert.equal(store.loadChatForEntry('run:example').messages.length, 0)
assert.equal(evidence.readEvidence().length, 0)
assert.equal(window.sessionStorage.getItem('abe-c-workbench-chat-alice-run:example'), null)
evidence.clearEvidence()
evidence.setEvidenceUser('alice')
assert.equal(evidence.readEvidence().length, 1)
store.loadChatForUser('')
assert.equal(evidence.readEvidence().length, 0)
console.log('PASS 聊天刷新恢复、切换账号清理、异步账号隔离、执行原文仅留内存、测试证据按账号隔离')
