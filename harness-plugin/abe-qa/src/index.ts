import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

/**
 * ABE knowledge QA plugin for DeepSeek Harness.
 *
 * Layering: Harness (this plugin) -> HTTP -> Java service (retrieval + DeepSeek + citation check).
 * The plugin only validates params, forwards the request and renders the result.
 *
 * Env: ABE_RAG_BASE_URL (default http://127.0.0.1:8080)
 */

export const name = 'abe-rag'

export const inject = ['tools']

const BASE_URL = process.env.ABE_RAG_BASE_URL ?? 'http://127.0.0.1:8080'

interface Citation {
  ref: number
  docId: string
  title: string
  section: string
  source: string
  score: number
}

interface AskResponse {
  question: string
  answer: string
  refused: boolean
  reason?: string | null
  citations: Citation[]
  retrievedCount: number
  invalidRefs: number[]
  latencyMs: number
}

interface AskValue {
  answer: string
  refused: boolean
  latencyMs: number
  citations: Citation[]
}

interface PolicyPlanResponse {
  requirement: string
  policy: string | null
  attributes: string[]
  plaintext: string
  needsClarification: boolean
  questions: string[]
  explanation: string
  latencyMs: number
}

interface PolicyPlanValue {
  policy: string
  attributes: string[]
  plaintext: string
  needsClarification: boolean
  questions: string[]
  explanation: string
  latencyMs: number
}

async function postJson(url: string): Promise<unknown> {
  const res = await fetch(url, { method: 'POST' })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`ABE RAG 服务返回 ${res.status}: ${text.slice(0, 200)}`)
  }
  return text ? JSON.parse(text) : {}
}

async function postJsonBody(url: string, body: unknown): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`ABE RAG 服务返回 ${res.status}: ${text.slice(0, 200)}`)
  }
  return text ? JSON.parse(text) : {}
}

function renderAnswer(value: AskValue): string {
  const lines: string[] = []
  lines.push(value.answer.trim())
  lines.push('')
  if (value.citations.length > 0) {
    lines.push('---')
    lines.push('引用来源')
    lines.push('')
    for (const c of value.citations) {
      const where = c.section ? `${c.title} · ${c.section}` : c.title
      lines.push(`[${c.ref}] ${where} — \`${c.source}\`（相似度 ${c.score.toFixed(2)}）`)
    }
  } else {
    lines.push('> 未产生引用：本次回答没有引用任何片段（检索为空或模型判定证据不足）')
  }
  lines.push('')
  lines.push(`<sub>耗时 ${(value.latencyMs / 1000).toFixed(2)}s</sub>`)
  return lines.join('\n')
}

function renderExtraction(value: PolicyPlanValue): string {
  const lines: string[] = []
  if (value.needsClarification) {
    lines.push('需要补充信息后才能生成代码：')
    lines.push('')
    for (const q of value.questions) {
      lines.push(`- ${q}`)
    }
    if (value.explanation) {
      lines.push('')
      lines.push(`说明：${value.explanation}`)
    }
    return lines.join('\n')
  }
  lines.push(`策略：\`${value.policy}\``)
  lines.push(`测试属性：${value.attributes.join(', ')}`)
  lines.push(`演示明文：${value.plaintext}`)
  if (value.explanation) {
    lines.push('')
    lines.push(`说明：${value.explanation}`)
  }
  lines.push('')
  lines.push(`<sub>解析耗时 ${(value.latencyMs / 1000).toFixed(2)}s</sub>`)
  return lines.join('\n')
}

export function apply(ctx: Context): void {
  ctx.tools.register(
    defineTool({
      name: 'abe_qa',
      description:
        '基于 ABE（属性基加密）知识库回答概念、方案对比、实现原理与常见问题，答案附带可核查的引用来源；知识库未覆盖的问题会明确拒答。只用于知识问答：不要用本工具判断系统运行时状态（接口是否启用、Docker 是否可用、当前账号是否已授权、任务能否执行）；生成/运行/验证代码类请求应交给 abe_codegen_verify 与 abe_workbench。',
      parameters: {
        question: {
          type: 'string',
          required: true,
          description: '用户的问题，中文自然语言',
        },
        topK: {
          type: 'number',
          description: '召回片段数量，默认 3，有效范围 1-8（可选）',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            answer: { type: 'string' },
            refused: { type: 'boolean' },
            latencyMs: { type: 'number' },
            citations: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  ref: { type: 'number' },
                  docId: { type: 'string' },
                  title: { type: 'string' },
                  section: { type: 'string' },
                  source: { type: 'string' },
                  score: { type: 'number' },
                },
              },
            },
          },
        },
        render: (_args, value) => [{ type: 'text', text: renderAnswer(value) }],
      },
      async execute(args) {
        const topK = Math.min(Math.max(args.topK ?? 3, 1), 8)
        const url = `${BASE_URL}/internal/rag/ask?q=${encodeURIComponent(args.question)}&topK=${topK}`
        const data = (await postJson(url)) as AskResponse
        return {
          answer: data.answer ?? '',
          refused: Boolean(data.refused),
          latencyMs: Number(data.latencyMs ?? 0),
          citations: (data.citations ?? []).map((c) => ({
            ref: Number(c.ref ?? 0),
            docId: String(c.docId ?? ''),
            title: String(c.title ?? ''),
            section: String(c.section ?? ''),
            source: String(c.source ?? ''),
            score: Number(c.score ?? 0),
          })),
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'abe_rag_health',
      description: '检查 ABE 知识库服务状态：集合名、embedding 模型、向量维度、已入库片段数。',
      parameters: {},
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      async execute() {
        const res = await fetch(`${BASE_URL}/internal/rag/health`)
        if (!res.ok) {
          throw new Error(`ABE RAG 服务返回 ${res.status}`)
        }
        const data = (await res.json()) as Record<string, unknown>
        const lines = [
          `状态：${data.status ?? 'UNKNOWN'}`,
          `集合：${data.collection ?? '-'}`,
          `embedding：${data.embeddingModel ?? '-'}（${data.dimensions ?? '-'} 维）`,
          `片段数：${data.points ?? '-'}`,
        ]
        if (data.chatModel) {
          lines.push(`chat：${data.chatModel}`)
        }
        return lines.join('\n')
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'abe_extract_policy',
      description:
        '把用户的中文自然语言需求解析为 CP-ABE 访问策略、测试用户属性和演示明文，返回结构化的 policy / attributes / plaintext，可直接作为 abe_codegen_verify 的输入。需求含糊时会返回需要追问的问题。用户只描述了业务场景、还没有明确策略时使用。',
      parameters: {
        requirement: {
          type: 'string',
          required: true,
          description: '用户的原始需求，中文自然语言',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            policy: { type: 'string' },
            attributes: { type: 'array', items: { type: 'string' } },
            plaintext: { type: 'string' },
            needsClarification: { type: 'boolean' },
            questions: { type: 'array', items: { type: 'string' } },
            explanation: { type: 'string' },
            latencyMs: { type: 'number' },
          },
        },
        render: (_args, value) => [{ type: 'text', text: renderExtraction(value) }],
      },
      async execute(args) {
        const data = (await postJsonBody(`${BASE_URL}/internal/rag/extract-policy`, {
          requirement: args.requirement,
        })) as PolicyPlanResponse
        return {
          policy: data.policy ?? '',
          attributes: (data.attributes ?? []).map((a) => String(a)),
          plaintext: String(data.plaintext ?? 'demo'),
          needsClarification: Boolean(data.needsClarification),
          questions: (data.questions ?? []).map((q) => String(q)),
          explanation: String(data.explanation ?? ''),
          latencyMs: Number(data.latencyMs ?? 0),
        }
      },
    }),
  )
}
