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

/** 加密发布先由模型解析自然语言，缺项检查由解析服务及 B 任务接口共同完成。 */
async function extractEncryption(requirement) {
  return fetchJson(`${RAG}/internal/rag/extract-encryption`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requirement }),
  })
}

/** 8080：知识问答（POST，参数在 query string） */
async function ask(question, topK = 5) {
  const url = `${RAG}/internal/rag/ask?q=${encodeURIComponent(question)}&topK=${topK}`
  return fetchJson(url, { method: 'POST' })
}

/** B 模块 Java 策略语法解析（纯表达式解析，不调用自然语言模型）。 */
async function parsePolicySyntax(policy) {
  return fetchJson(`${CODEGEN}/internal/policy/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ policy }),
  })
}

/** 只创建待确认任务；自然语言中的属性不能成为用户授权。 */
async function createCaTask(plan) {
  const type = plan.type ?? 'VERIFY'
  const input = type === 'DECRYPT'
    ? { type, ciphertextId: plan.ciphertextId }
    : { type, policy: plan.policy, plaintext: type === 'VERIFY' ? plan.plaintext ?? 'demo' : plan.plaintext,
        ...(type === 'ENCRYPT' ? { name: plan.name } : {}) }
  const task = await fetchJson(`${CODEGEN}/internal/ca/tasks`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, requirement: plan.requirement }),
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

/** 代码生成/执行类意图：含有生成或运行验证代码的动作描述。 */
const CODEGEN_INTENT_RE = /(生成|编写|写出|写一段|写个|产出|制作|实现).{0,24}(代码|示例|程序|demo)|(运行|执行|编译).{0,12}(验证|代码|示例|程序|加密|解密)|(加密|解密)(代码|示例|程序)|(帮我|请|如何|怎么)?(加密|解密)(一下|以下|这段|这份|此)|(?:帮我|请|我要|我想|需要)\s*(?:加密|encrypt)/i
/** 知识问答类意图：问概念、对比、原理、流程、适用边界等。 */
const KNOWLEDGE_INTENT_RE = /(什么是|是什么|什么意思|区别|不同|对比|比较|原理|为什么|为何|如何理解|如何工作|怎么实现|如何实现|适用|边界|常见问题|FAQ|解释|介绍|概念|机制|分类|有哪些|有什么|流程|步骤|演示|定义|基础|特点|优缺点|优点|缺点|场景|能否|是否|吗|[？?])/
/** 明确要求验证或生成/运行示例代码时，继续走完整验证，不默认公开发布。 */
const VERIFY_INTENT_RE = /(?:完整|全流程).{0,12}(?:验证|演示)|(?:加解密|加密.{0,8}解密).{0,12}(?:验证|演示)|(?:生成|编写|写出|写一段|写个|产出|制作|实现|运行|执行|编译).{0,24}(?:代码|示例|程序|demo)/i
/** 用户明确拒绝发布时尊重其选择，保留原有不发布的验证流程。 */
const NO_PUBLISH_INTENT_RE = /(?:不(?:要|用|必|需要|想)?|别|勿|无需|禁止|暂不|先不)\s*(?:再|自动)?(?:发布|共享|公开)|(?:do\s+not|don't|never)\s+(?:publish|share)|without\s+(?:publishing|sharing)/i

function isKnowledgeIntent(requirement) {
  return KNOWLEDGE_INTENT_RE.test(requirement)
}

function isCodegenIntent(requirement) {
  return CODEGEN_INTENT_RE.test(requirement)
}

function isPureKnowledgeIntent(requirement) {
  return isKnowledgeIntent(requirement) && !isCodegenIntent(requirement)
}

/**
 * 一次完整联动（入口意图分流）：
 *   纯知识问答 → 直接问 A（RAG），不走策略抽取、不追问属性、不建 CA 任务
 *   纯代码生成/执行 → 解析策略后只创建 CA 待确认任务，不调通用问答
 *   混合请求 → 并行问答 + 创建任务
 *   代码生成但缺策略 → clarify 追问策略与明文
 *
 * stage 取值：
 *   clarify  信息不足，返回追问问题
 *   done     完成（qa / codegen 各自可能失败，见各自 error 字段）
 *   error    解析阶段就失败
 */
async function orchestrate(requirement) {
  const startedAt = Date.now()

  const clarify = question => ({ stage: 'clarify', questions: [question], qa: null, totalMs: Date.now() - startedAt })
  // 已有密文解密不走策略抽取，也不要求再次提供明文或用户属性。
  if (/(解密|decrypt)/i.test(requirement) && /CT-|(?:帮我|我要|需要|请)\s*(?:尝试|执行)?解密|^\s*(?:解密|decrypt)/i.test(requirement)) {
    const ids = [...new Set(requirement.match(/CT-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) || [])]
    if (ids.length !== 1) return clarify('请从共享密文区复制一个完整的 CT-UUID 密文 ID，再说明需要解密；无需提供明文、策略或属性。')
    try {
      const codegen = await createCaTask({ requirement, type: 'DECRYPT', ciphertextId: 'CT-' + ids[0].slice(3) })
      return { stage: 'done', plan: { policy: codegen.task.policy }, codegen, qa: null, totalMs: Date.now() - startedAt }
    } catch (e) { return { stage: 'error', message: e.message, totalMs: Date.now() - startedAt } }
  }

  // 普通加密需求默认创建加密发布待确认任务，不要求出现“发布”或固定名称/文本格式。
  // 知识问答、明确不发布及完整代码验证仍保留各自原有流程。
  if (/加密|encrypt/i.test(requirement) && !isPureKnowledgeIntent(requirement)
      && !VERIFY_INTENT_RE.test(requirement) && !NO_PUBLISH_INTENT_RE.test(requirement)) {
    let plan
    try {
      plan = await extractEncryption(requirement)
      if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new Error('invalid extraction response')
    } catch {
      return { stage: 'error', message: '暂时无法解析加密需求，请稍后重试；无需调整成固定格式。', totalMs: Date.now() - startedAt }
    }
    const questions = []
    if (typeof plan.plaintext !== 'string' || !plan.plaintext.trim() || !requirement.includes(plan.plaintext)) questions.push('需要加密的原始文本是什么？')
    if (typeof plan.name !== 'string' || !plan.name.trim() || !requirement.includes(plan.name)) questions.push('这条共享资料叫什么名字？')
    if (typeof plan.policy !== 'string' || !plan.policy.trim()) questions.push('哪些人可以解密这条资料？')
    if (questions.length) return { stage: 'clarify', questions, qa: null, totalMs: Date.now() - startedAt }
    if (plan.needsClarification) return clarify('访问条件还有歧义，请说明需要同时满足还是满足任意一项即可。')
    try {
      const codegen = await createCaTask({ requirement, type: 'ENCRYPT', name: plan.name, policy: plan.policy, plaintext: plan.plaintext })
      return { stage: 'done', plan: { policy: plan.policy }, codegen, qa: null, totalMs: Date.now() - startedAt }
    } catch { return { stage: 'error', message: '加密发布任务暂时无法创建，请检查名称、文本长度和访问条件，或稍后从 DSH 重试。', totalMs: Date.now() - startedAt } }
  }

  // 1) 纯知识问答：直接走 A，不触发策略抽取与追问
  if (isPureKnowledgeIntent(requirement)) {
    const qa = await ask(requirement, 5).catch((e) => ({ error: String(e?.message ?? e) }))
    return {
      stage: 'done',
      qa,
      totalMs: Date.now() - startedAt,
    }
  }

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

  // 2) 非知识问答（纯代码生成/执行，或仅给出策略）：只创建 CA 待确认任务，不把执行指令交给 RAG
  if (!isKnowledgeIntent(requirement)) {
    const [codegenResult] = await Promise.allSettled([
      createCaTask({ ...plan, requirement }),
    ])
    return {
      stage: 'done',
      plan: { ...plan, attributes: [] },
      qa: null,
      codegen: codegenResult.status === 'fulfilled'
        ? codegenResult.value
        : { error: String(codegenResult.reason?.message ?? codegenResult.reason) },
      totalMs: Date.now() - startedAt,
    }
  }

  // 3) 混合请求：既问知识又要生成/执行，并行问答 + 创建任务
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

  'POST /api/policy/parse': async (body) => {
    if (!body.policy) return { status: 400, body: { error: 'policy 不能为空' } }
    return { status: 200, body: await parsePolicySyntax(body.policy) }
  },

  'POST /api/codegen': async (body) => {
    if (body.type !== 'DECRYPT' && !body.policy) return { status: 400, body: { error: 'policy 不能为空' } }
    return { status: 200, body: await createCaTask(body) }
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
  console.log(`  接口：GET /api/health | POST /api/extract | /api/policy/parse | /api/qa | /api/codegen | /api/orchestrate`)
})
