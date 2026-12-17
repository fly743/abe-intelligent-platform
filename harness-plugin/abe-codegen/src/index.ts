import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'abe-codegen'
export const inject = ['tools']
const base = process.env.ABE_CODEGEN_BASE_URL ?? 'http://127.0.0.1:8081'
const workbench = process.env.ABE_WORKBENCH_URL ?? 'http://localhost:5173'

/** 插件只创建需求任务，不接收登录凭据、用户属性或密钥。 */
export function apply(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: 'abe_codegen_verify',
    description: [
      '为 CA 可信 ABE 演示创建待确认任务，返回工作台链接。此工具不会直接签发私钥或执行加解密。',
      '先澄清访问策略的 AND/OR 分组，将中文属性转为有意义的 ASCII 标识符，并向用户解释映射。',
      '只支持正向属性、AND、OR 和括号，不支持 NOT、数值比较或任意门限；存在歧义先询问。',
      '不询问或推测测试用户属性，用户说自己是医生也不能构成授权。真实属性由登录后的 CA 查询。',
      '策略明确后直接创建任务。明文未指定时使用 demo，只允许非敏感演示明文。',
      '禁止请求或传入账号密码、Session、主密钥、用户私钥。',
      '回答必须保留工具返回的工作台链接，提示用户登录并确认执行；不能声称已生成运行结果或解密成功。',
    ].join('\n'),
    parameters: {
      requirement: { type: 'string', required: true, description: '原始需求与属性命名映射说明，不包含口令或敏感信息' },
      policy: { type: 'string', required: true, description: '访问策略，如 dept_emergency AND role_doctor；属性名最长 64 位 ASCII' },
      plaintext: { type: 'string', required: true, description: '非敏感演示文本，未指定时用 demo；不超过 4096 UTF-8 字节' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args) {
      const response = await fetch(`${base}/internal/ca/tasks`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requirement: args.requirement, policy: args.policy, plaintext: args.plaintext }),
        signal: AbortSignal.timeout(15000),
      })
      if (!response.ok) throw new Error(`CA 任务服务返回 HTTP ${response.status}，尚未执行加解密`)
      const task = await response.json() as { id: string; policy: string; expiresAt: string }
      const url = new URL(workbench)
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('工作台地址必须使用 HTTP 或 HTTPS')
      url.searchParams.set('task', task.id)
      return [
        `访问策略：${task.policy}`,
        `[前往工作台登录并确认执行](${url.toString()})`,
        `任务到期时间：${task.expiresAt}`,
        '尚未执行加解密。实际用户属性来自 CA 授权记录，登录后由后端签发并使用私钥，插件不获取密钥。',
      ].join('\n\n')
    },
  }))
}
