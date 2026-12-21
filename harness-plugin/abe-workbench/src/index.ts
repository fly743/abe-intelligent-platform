import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'abe-workbench'
export const inject = ['tools']
const base = process.env.ABE_WORKBENCH_API_URL ?? 'http://127.0.0.1:8088'
const workbench = process.env.ABE_WORKBENCH_URL ?? 'http://localhost:5173'

interface DispatchResult {
  success?: boolean
  stage?: string
  message?: string
  durationMs?: number
  qa?: { answer?: string; citations?: unknown[] }
  plan?: { policy?: string; explanation?: string }
  codegen?: { task?: { id?: string; policy?: string; plaintext?: string }; error?: string }
  timeline?: { step?: string; status?: string; detail?: string }[]
  gatewayResponse?: { error?: string; message?: string }
}

/** 把 C 后端返回整理成一段文本：问答回答 + 策略 + 任务 + 轨迹 + 工作台链接。 */
function formatResult(question: string, data: DispatchResult): string {
  const url = new URL(workbench)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('工作台地址必须使用 HTTP 或 HTTPS')
  url.searchParams.set('page', 'home')
  const lines: string[] = [`问题：${question}`]
  const answer = data?.qa?.answer?.trim()
  if (answer) lines.push(`### 知识问答回答\n${answer}`)
  const policy = data?.plan?.policy
  if (policy) {
    lines.push(`### 访问策略\n策略表达式：${policy}${data.plan?.explanation ? `\n说明：${data.plan.explanation}` : ''}`)
  }
  const task = data?.codegen?.task
  if (task?.id) {
    lines.push(`### 代码生成任务\n任务编号：${task.id}\n访问策略：${task.policy ?? '—'}\n演示明文：${task.plaintext ?? 'demo'}\n任务已创建，请在联动工作台中确认并执行（加解密与 Docker 沙箱验证在 B 模块中完成）。`)
  }
  if (data?.codegen?.error) lines.push(`### 代码生成提示\n${data.codegen.error}`)
  if (Array.isArray(data?.timeline) && data.timeline.length) {
    const steps = data.timeline
      .filter((item) => item?.step)
      .map((item, index) => `${index + 1}. ${item.step}${item.status ? `（${item.status}）` : ''}${item.detail ? `：${item.detail}` : ''}`)
    if (steps.length) lines.push(`### 执行轨迹\n${steps.join('\n')}`)
  }
  if (!answer && !policy && !task?.id) {
    const reason = data?.gatewayResponse?.error || data?.gatewayResponse?.message || data?.message || 'C 后端未返回可展示的问答或任务结果'
    lines.push(`提示：${reason}`)
  }
  lines.push(`### 前往工作台\n[打开 ABE 联动工作台查看完整过程](${url.toString()})`)
  return lines.join('\n\n')
}

export function apply(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: 'abe_workbench',
    description: [
      '调用 ABE 智能开发平台 C 模块联动工作台后端，返回知识问答回答、访问策略解析与代码生成任务摘要，并附上工作台网址（默认 http://localhost:5173）。',
      '当用户询问 ABE/属性加密/访问控制概念、需要把需求转为访问策略、或要求生成并验证 ABE 加解密代码时使用本工具。',
      '工具只转发用户问题文本，不接收或返回账号密码、Session、主密钥、用户私钥等敏感信息。',
      '回答中必须保留工具返回的工作台链接，提示用户前往工作台查看完整问答、策略、代码生成、加解密流程与运行结果；不要声称已在工作台完成执行或解密成功。',
    ].join('\n'),
    parameters: {
      question: { type: 'string', required: true, description: '用户的自然语言问题或访问需求，不含口令与敏感信息' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args) {
      const question = String(args.question ?? '').trim()
      if (!question) throw new Error('问题不能为空')
      let response: Response
      try {
        response = await fetch(`${base}/api/chat/dispatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: question, plugin: 'auto' }),
          signal: AbortSignal.timeout(90000),
        })
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        throw new Error(`无法连接 ABE 联动工作台后端（${base}）：${reason}。请确认 C 模块 8088、8090 编排网关以及 A/B 服务已启动。`)
      }
      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        throw new Error(`ABE 联动工作台后端返回了非 JSON 内容（HTTP ${response.status}）`)
      }
      const body = payload as { code?: number; msg?: string; message?: string; data?: DispatchResult } & DispatchResult
      if (!response.ok) {
        throw new Error(`ABE 联动工作台后端返回 HTTP ${response.status}：${body?.msg || body?.message || '请求失败'}`)
      }
      const data: DispatchResult = (body?.data ?? body) || {}
      if (data.success === false || data.stage === 'error') {
        const reason = data.gatewayResponse?.error || data.gatewayResponse?.message || data.message || body?.msg || '联动调度失败，请检查 8090 编排网关与 A/B 插件'
        throw new Error(`ABE 联动工作台处理失败：${reason}`)
      }
      return formatResult(question, data)
    },
  }))
}
