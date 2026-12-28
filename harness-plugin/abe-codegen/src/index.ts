import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'abe-codegen'
export const inject = ['tools']
const base = process.env.ABE_CODEGEN_BASE_URL ?? 'http://127.0.0.1:8081'
const workbench = process.env.ABE_WORKBENCH_URL ?? 'http://localhost:5173'
type TaskType = 'ENCRYPT' | 'DECRYPT' | 'VERIFY'
interface TaskInput { type: TaskType; requirement?: string; name?: string; policy?: string; plaintext?: string; ciphertextId?: string }
interface Task { id: string; type: TaskType; policy: string; name?: string; ciphertextId?: string; expiresAt: string }

const safeguards = [
  '只创建任务并返回工作台链接；实际执行使用工作台当前登录账号，模型不能声明用户身份或授权属性。',
  '禁止请求或传入账号密码、Session、主密钥、用户私钥。只使用非敏感演示文本。',
  '必须保留返回的工作台链接，提示用户进入后确认执行；不能声称已加密、发布或解密成功。',
  '已返回 task 链接时直接提供该链接；如继续调用 abe_workbench，必须传入同一个 taskId，不要重复调度创建任务。',
].join('\n')
const policyGuide = '明确 AND/OR 分组；将中文属性映射为有意义的 ASCII 标识符并解释映射。只支持正向属性、AND、OR 和括号，不支持 NOT、数值比较或任意门限；有歧义先澄清，不猜测用户授权。'
const output = {
  schema: { type: 'string' as const },
  render: (_args: unknown, value: string) => [{ type: 'text' as const, text: value }],
}

async function createTask(input: TaskInput): Promise<string> {
  const url = new URL(workbench)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('工作台地址必须使用 HTTP 或 HTTPS')
  let response: Response
  try {
    response = await fetch(`${base}/internal/ca/tasks`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input), signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw new Error('暂时无法创建任务，请稍后重试或检查 B 服务连接；尚未执行加解密')
  }
  const body = await response.json().catch(() => null) as (Task & { message?: string }) | null
  if (!response.ok) throw new Error(body?.message || `任务服务返回 HTTP ${response.status}，尚未执行加解密`)
  if (!body?.id || !/^[0-9a-f-]{36}$/i.test(body.id) || body.type !== input.type) {
    throw new Error('任务服务响应不完整或版本不兼容，请更新并重启 B 服务后重试')
  }
  url.searchParams.set('page', 'home')
  url.searchParams.delete('runId')
  url.searchParams.delete('entry')
  url.searchParams.set('task', body.id)
  const labels = { ENCRYPT: '加密并发布', DECRYPT: '独立解密', VERIFY: '完整加解密验证' }
  return [
    `任务类型：${labels[input.type]}；任务编号：${body.id}`,
    body.name ? `公开名称：${body.name}` : '',
    body.ciphertextId ? `密文 ID：${body.ciphertextId}` : '',
    `访问策略：${body.policy}`,
    `[前往工作台登录并确认执行](${url.toString()})`,
    `任务到期时间：${body.expiresAt}`,
    input.type === 'ENCRYPT' ? '确认发布后，名称、发布者和策略对所有登录用户可见；发布者无需具备解密属性。' : '',
    '任务已创建，尚未执行。实际结果以工作台返回为准；属性不足时可先申请授权，再重试未过期的解密任务。',
  ].filter(Boolean).join('\n\n')
}

/** 用户在 DSH 对话，工具创建任务；登录凭据与密钥始终不进入插件。 */
export function apply(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: 'abe_encrypt',
    description: [
      '根据用户需求创建独立加密并发布到公共共享密文区的任务，不执行解密。需要公开名称、访问策略和用户明确提供的演示文本。',
      '普通加密请求默认使用本工具创建加密发布任务，无需用户额外说“发布”，也不追问是否发布；不能默认改用 abe_codegen_verify。说明名称、发布者和策略会公开，由用户在工作台确认后执行。',
      '名称、名字、名为、描述均可表达公开名称。缺少名称、原始文本或访问条件时只追问缺项，禁止自行补 demo 或编造内容；用户明确不发布时不得调用本工具。',
      policyGuide, safeguards,
    ].join('\n'),
    parameters: {
      requirement: { type: 'string', required: true, description: '用户本轮原始问题，按原文保留，不改写成摘要；不包含密码或密钥' },
      name: { type: 'string', required: true, description: '1 至 100 字符的公开名称，不包含敏感内容' },
      policy: { type: 'string', required: true, description: '明确的访问策略，例如 teacher OR researcher' },
      plaintext: { type: 'string', required: true, description: '用户明确指定的非敏感演示文本，1 至 4096 UTF-8 字节' },
    },
    output,
    async execute(args) { return createTask({ type: 'ENCRYPT', requirement: args.requirement, name: args.name, policy: args.policy, plaintext: args.plaintext }) },
  }))

  ctx.tools.register(defineTool({
    name: 'abe_decrypt',
    description: [
      '为共享密文 ID 创建独立解密任务。用户从工作台共享区复制完整 ID 后，在 DSH 提出解密需求时使用。',
      '只需要密文 ID，不要求用户再次提供明文、名称、策略或属性；不要调用策略抽取或重新加密，不猜测/补造不存在的 ID。',
      safeguards,
    ].join('\n'),
    parameters: {
      requirement: { type: 'string', required: true, description: '用户本轮原始解密问题，按原文保留，不包含凭据' },
      ciphertextId: { type: 'string', required: true, description: '共享区复制的完整 CT-UUID 密文 ID，不是任务编号或 runId' },
    },
    output,
    async execute(args) { return createTask({ type: 'DECRYPT', requirement: args.requirement, ciphertextId: args.ciphertextId }) },
  }))

  ctx.tools.register(defineTool({
    name: 'abe_codegen_verify',
    description: [
      '创建真实授权下的完整加解密代码验证任务，不发布共享密文。用户明确要求完整演示、代码运行验证，或明确要求不发布并使用完整验证流程时使用。',
      '普通加密请求默认调用 abe_encrypt 创建加密发布任务，未提到“发布”不能作为改用本工具的理由。解密已有 CT- 密文应调用 abe_decrypt，不要用本工具替代。',
      '明文未指定时可沿用 demo；不接受模拟用户属性，真实属性来自当前工作台账号。',
      policyGuide, safeguards,
    ].join('\n'),
    parameters: {
      requirement: { type: 'string', required: true, description: '用户本轮原始问题，按原文保留，不包含密码或密钥' },
      policy: { type: 'string', required: true, description: '访问策略，如 dept_emergency AND role_doctor' },
      plaintext: { type: 'string', required: true, description: '非敏感演示文本，未指定时使用 demo，不超过 4096 UTF-8 字节' },
    },
    output,
    async execute(args) { return createTask({ type: 'VERIFY', requirement: args.requirement, policy: args.policy, plaintext: args.plaintext }) },
  }))
}
