import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'

// 独立随机端口及模拟 A/B 服务，不调用真实模型或创建真实密文。
test('自然表达加密发布及已有路由回归', async t => {
  const calls = []
  let plan, failExtraction = false
  const stub = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}
    calls.push({ path: req.url, body })
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/internal/rag/extract-encryption') {
      if (failExtraction) { res.statusCode = 503; res.end('{}'); return }
      res.end(JSON.stringify(plan)); return
    }
    if (req.url === '/internal/rag/extract-policy') {
      res.end(JSON.stringify({ policy: 'role_doctor', plaintext: 'demo' })); return
    }
    if (req.url === '/internal/ca/tasks') {
      res.end(JSON.stringify({ id: 'test-task', type: body.type, policy: body.policy, name: body.name })); return
    }
    res.end(JSON.stringify({ status: 'UP', answer: '知识回答' }))
  })
  stub.listen(0, '127.0.0.1'); await once(stub, 'listening')
  const reservation = createServer()
  reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening')
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  const stubBase = `http://127.0.0.1:${stub.address().port}`
  const child = spawn(process.execPath, [new URL('./server.mjs', import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, '')], {
    env: { ...process.env, ORCH_PORT: String(port), ABE_RAG_BASE_URL: stubBase, ABE_CODEGEN_BASE_URL: stubBase, ORCH_TIMEOUT_MS: '2000' },
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  })
  t.after(async () => {
    if (child.exitCode === null) { child.kill(); await once(child, 'exit') }
    await new Promise(resolve => stub.close(resolve))
  })
  let ready = false
  for (let attempt = 0; attempt < 100; attempt++) {
    try { await fetch(`http://127.0.0.1:${port}/api/health`); ready = true; break } catch { }
    await new Promise(resolve => setTimeout(resolve, 30))
  }
  assert.ok(ready, '隔离网关应正常启动')

  async function run(requirement, extracted) {
    plan = extracted
    calls.length = 0
    const response = await fetch(`http://127.0.0.1:${port}/api/orchestrate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requirement }),
    })
    assert.equal(response.status, 200)
    return response.json()
  }
  const taskCalls = () => calls.filter(c => c.path === '/internal/ca/tasks')
  const first = '帮我加密这段文本：今天是个好日子，只有A医院医生能看，描述是今日天气，并发布到共享密文区'
  const complete = { name: '今日天气', plaintext: '今天是个好日子', policy: 'hospital_a AND role_doctor' }

  await t.test('无引号的完整输入先调用模型再创建独立加密任务', async () => {
    assert.equal((await run(first, complete)).stage, 'done')
    assert.equal(calls[0].path, '/internal/rag/extract-encryption')
    assert.equal(calls[0].body.requirement, first)
    assert.equal(taskCalls()[0].body.type, 'ENCRYPT')
    assert.equal(taskCalls()[0].body.plaintext, '今天是个好日子')
    assert.equal(taskCalls()[0].body.name, '今日天气')
  })
  await t.test('分轮补充的独立引号文本无需重复固定前缀', async () => {
    const request = first + '\n补充说明：“今天是个好日子”，名称为今日天气，只有A医院医生能看，并发布到共享密文区'
    assert.equal((await run(request, complete)).stage, 'done')
    assert.equal(taskCalls().length, 1)
  })
  for (const [field, expected] of [['name', '名字'], ['plaintext', '文本'], ['policy', '哪些人']]) {
    await t.test(`缺少 ${field} 时只追问这一项`, async () => {
      const result = await run(first, { ...complete, [field]: null, needsClarification: true })
      assert.equal(result.stage, 'clarify')
      assert.equal(result.questions.length, 1)
      assert.ok(result.questions[0].includes(expected))
      assert.equal(taskCalls().length, 0)
    })
  }
  await t.test('模型补出的 demo 或名称不能绕过原文检查', async () => {
    for (const extracted of [{ ...complete, plaintext: 'demo' }, { ...complete, name: '模型自动报告' }]) {
      assert.equal((await run(first, extracted)).stage, 'clarify')
      assert.equal(taskCalls().length, 0)
    }
  })
  await t.test('知识问答不被共享加密关键词误判为发布', async () => {
    const result = await run('什么是共享加密的访问策略？', null)
    assert.equal(result.stage, 'done')
    assert.ok(result.qa)
    assert.equal(taskCalls().length, 0)
    assert.ok(calls.every(c => !c.path.includes('extract-encryption')))
  })
  await t.test('已有密文解密仍只传密文编号', async () => {
    const cid = 'CT-12345678-1234-1234-1234-123456789abc'
    assert.equal((await run(`帮我解密 ${cid}`, null)).stage, 'done')
    assert.equal(taskCalls()[0].body.type, 'DECRYPT')
    assert.equal(taskCalls()[0].body.ciphertextId, cid)
  })
  await t.test('完整算法验证继续使用原策略解析及 demo 默认值', async () => {
    assert.equal((await run('生成 role_doctor 的完整加密验证代码', null)).stage, 'done')
    assert.ok(calls.some(c => c.path === '/internal/rag/extract-policy'))
    assert.equal(taskCalls()[0].body.type, 'VERIFY')
    assert.equal(taskCalls()[0].body.plaintext, 'demo')
  })
  await t.test('解析服务失败或返回损坏内容时不创建任务也不要求固定格式', async () => {
    failExtraction = true
    assert.equal((await run(first, complete)).stage, 'error')
    assert.equal(taskCalls().length, 0)
    failExtraction = false
    assert.equal((await run(first, null)).stage, 'error')
    assert.equal(taskCalls().length, 0)
  })
})
