import { createServer } from 'node:http'

/**
 * ABE 编排网关：把 A（问答）、B（代码生成）和需求解析串成一条链路。
 *
 * 设计原则：
 * - 不依赖 Harness 内部协议，前端只对接本网关；
 * - 零第三方依赖，node 18+ 直接运行；
 * - 每一步都可单独调用，orchestrate 只是组合；
 * - 问答与代码生成并行执行，缩短总耗时。
 *
 * Env:
 *   ORCH_PORT            默认 8090
 *   ABE_RAG_BASE_URL     默认 http://127.0.0.1:8080
 *   ABE_CODEGEN_BASE_URL 默认 http://127.0.0.1:8081
 *   ORCH_TIMEOUT_MS      单步超时，默认 180000
 */

const PORT = Number(process.env.ORCH_PORT ?? 8090)
const RAG = process.env.ABE_RAG_BASE_URL ?? 'http://127.0.0.1:8080'
const CODEGEN = process.env.ABE_CODEGEN_BASE_URL ?? 'http://127.0.0.1:8081'
const TIMEOUT_MS = Number(process.env.ORCH_TIMEOUT_MS ?? 180000)

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': process.env.ORCH_CORS_ORIGIN ?? '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

function sendJson(res, status, body) {
  res.writeHead(status, { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

async function readJson(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  return JSON.parse(text)
}

async function fetchJson(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`${new URL(url).pathname} -> ${res.status}: ${text.slice(0, 300)}`)
  }
  return text ? JSON.parse(text) : {}
}

/** 8080：需求 → {policy, attributes, plaintext} */
async function extractPolicy(requirement) {
  return fetchJson(`${RAG}/internal/rag/extract-policy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requirement }),
  })
}

/** 8080：知识问答（POST，参数在 query string） */
async function ask(question, topK = 5) {
  const url = `${RAG}/internal/rag/ask?q=${encodeURIComponent(question)}&topK=${topK}`
  return fetchJson(url, { method: 'POST' })
}

/** 只创建待确认任务；自然语言中的属性不能成为用户授权。 */
async function createCaTask(plan) {
  const task = await fetchJson(`${CODEGEN}/internal/ca/tasks`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requirement: plan.requirement ?? '', policy: plan.policy, plaintext: plan.plaintext ?? 'demo' }),
  })
  return { task }
}

/** 只探测可达性：任何 HTTP 响应（含 404）都算服务在线 */
async function probe(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) })
    return { reachable: true, status: res.status }
  } catch (e) {
    return { reachable: false, error: String(e?.message ?? e) }
  }
}

/** 健康检查：并行探测两个 Java 服务 */
async function health() {
  const [rag, codegen] = await Promise.all([
    fetchJson(`${RAG}/internal/rag/health`).catch((e) => ({ status: 'DOWN', error: String(e?.message ?? e) })),
    probe(CODEGEN),
  ])
  return { gateway: 'UP', rag, codegen }
}

/**
 * 一次完整联动：
 *   需求 → 解析策略 → 并行（问答 + 生成验证）
 *
 * stage 取值：
 *   clarify  信息不足，返回追问问题
 *   done     全部完成（qa / codegen 各自可能失败，见各自 error 字段）
 *   error    解析阶段就失败
 */
async function orchestrate(requirement) {
  const startedAt = Date.now()
  let plan
  try {
    plan = await extractPolicy(requirement)
  } catch (e) {
    return { stage: 'error', error: `需求解析失败：${e.message}` }
  }

  if (plan.needsClarification) {
    // 解析不出策略，不代表用户在要代码——也可能只是一个知识提问。
    // 兜底用原话问一次知识库：答得出就展示答案，答不出前端会显示拒答。
    const qa = await ask(requirement, 5).catch((e) => ({ error: String(e?.message ?? e) }))
    return {
      stage: 'clarify',
      plan,
      questions: plan.questions ?? [],
      qa,
      totalMs: Date.now() - startedAt,
    }
  }

  // 问答既带用户原话，也带已解析的策略，避免答非所问
  const context = `\n\n（系统已解析出访问策略：${plan.policy}）`
  const [qaResult, codegenResult] = await Promise.allSettled([
    ask(`${requirement}${context}`, 5),
    createCaTask({ ...plan, requirement }),
  ])

  return {
    stage: 'done',
    plan: { ...plan, attributes: [] },
    qa: qaResult.status === 'fulfilled'
      ? qaResult.value
      : { error: String(qaResult.reason?.message ?? qaResult.reason) },
    codegen: codegenResult.status === 'fulfilled'
      ? codegenResult.value
      : { error: String(codegenResult.reason?.message ?? codegenResult.reason) },
    totalMs: Date.now() - startedAt,
  }
}

const routes = {
  'GET /api/health': async () => ({ status: 200, body: await health() }),

  'POST /api/extract': async (body) => {
    if (!body.requirement) return { status: 400, body: { error: 'requirement 不能为空' } }
    return { status: 200, body: await extractPolicy(body.requirement) }
  },

  'POST /api/qa': async (body) => {
    if (!body.question) return { status: 400, body: { error: 'question 不能为空' } }
    return { status: 200, body: await ask(body.question, body.topK ?? 5) }
  },

  'POST /api/codegen': async (body) => {
    if (!body.policy) return { status: 400, body: { error: 'policy 不能为空' } }
    return { status: 200, body: await createCaTask({ policy: body.policy, plaintext: body.plaintext ?? 'demo' }) }
  },

  'POST /api/orchestrate': async (body) => {
    if (!body.requirement) return { status: 400, body: { error: 'requirement 不能为空' } }
    return { status: 200, body: await orchestrate(body.requirement) }
  },
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS)
    res.end()
    return
  }

  const key = `${req.method} ${new URL(req.url, `http://${req.headers.host}`).pathname}`
  const handler = routes[key]
  if (!handler) {
    sendJson(res, 404, { error: `未知接口：${key}`, routes: Object.keys(routes) })
    return
  }

  try {
    const body = req.method === 'POST' ? await readJson(req) : {}
    const result = await handler(body)
    sendJson(res, result.status, result.body)
  } catch (e) {
    console.error(`[orchestrator] ${key} 失败：`, e)
    sendJson(res, 502, { error: String(e?.message ?? e) })
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`ABE orchestrator listening on http://127.0.0.1:${PORT}`)
  console.log(`  RAG     -> ${RAG}`)
  console.log(`  codegen -> ${CODEGEN}`)
  console.log(`  接口：GET /api/health | POST /api/extract | /api/qa | /api/codegen | /api/orchestrate`)
})
