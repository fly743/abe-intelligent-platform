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
  runId?: string
  workbenchUrl?: string
}

/** 把 C 后端返回整理成一段文本：问答回答 + 策略 + 任务 + 轨迹 + 工作台会话链接。 */
function buildWorkbenchLink(runId?: string, returnedUrl?: string): URL {
  const url = new URL(returnedUrl || workbench)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('工作台地址必须使用 HTTP 或 HTTPS')
  url.searchParams.set('page', 'home')
  if (runId) url.searchParams.set('runId', runId)
  return url
}

/** 把 C 后端返回整理成一段文本：问答回答 + 策略 + 任务 + 轨迹 + 工作台会话链接。 */
function formatResult(question: string, data: DispatchResult): string {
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
  const url = buildWorkbenchLink(data?.runId, data?.workbenchUrl)
  lines.push(`### 前往工作台\n[打开 C 前端工作台继续操作](${url.toString()})`)
  if (data?.runId) lines.push(`运行编号（runId）：${data.runId}`)
  return lines.join('\n\n')
}

export function apply(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: 'abe_workbench',
    description: [
      'ABE 智能开发平台的 Web 展示插件：为一次多插件联动生成或复用 runId，并返回 C 前端工作台链接（默认 http://localhost:5173）。',
      '在 ReAct 多插件联动中，若问答插件或代码生成插件已返回 runId，必须把同一个 runId 传给本工具，直接生成该次运行的展示链接；只有没有 runId 时才由本工具调用 ABE 联动后端创建运行。',
      '当需要把 ABE 问答、访问策略、生成代码、加解密流程和验证结果展示给用户，或生成工作台入口时使用本工具。进入工作台后用户可继续输入、确认执行任务并查看联动结果。',
      'question 参数必须逐字复制用户本轮原始消息全文，禁止扩写、改写、润色或擅自补充示例参数；例如用户只说“请调用 abe_workbench 帮我演示一个 ABE 属性加密示例”，就不得自行添加 demo、student AND xidian、属性密钥或解密条件等内容。',
      '工具只转发用户问题文本与运行编号，不接收或返回账号密码、Session、主密钥、用户私钥等敏感信息。',
      '回答中必须保留工具返回的工作台链接与 runId；进入 C 前端工作台后可继续操作，但在用户确认执行前不要声称已经完成加解密或解密成功。',
    ].join('\n'),
    parameters: {
      question: { type: 'string', required: true, description: '必须逐字复制用户本轮原始消息全文，不得扩写、改写或补充；仅剔除口令、密钥等敏感信息。' },
      runId: { type: 'string', description: '前序问答/代码生成插件创建的运行编号；存在时必须透传，以便多插件结果汇总到同一次工作台会话' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args) {
      const question = String(args.question ?? '').trim()
      if (!question) throw new Error('问题不能为空')
      const existingRunId = String(args.runId ?? '').trim()

      // 多插件联动：前序插件已创建 runId 时只进入对应工作台会话，不重复调用业务。
      if (existingRunId) {
        let snapshot: unknown
        try {
          const check = await fetch(`${base}/api/runs/${encodeURIComponent(existingRunId)}`, {
            headers: { 'X-ABE-Plugin': 'abe-workbench' },
            signal: AbortSignal.timeout(15000),
          })
          snapshot = await check.json().catch(() => null)
          if (!check.ok) throw new Error(`HTTP ${check.status}`)
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          throw new Error(`无法读取 runId=${existingRunId} 的运行快照：${reason}。请确认 C 模块 8088 已启动，且前序插件已写入同一个 runId。`)
        }
        const body = snapshot as { code?: number; msg?: string; data?: { runId?: string; result?: DispatchResult } }
        if (body?.code && body.code !== 200) {
          throw new Error(`运行快照 ${existingRunId} 不存在或已过期：${body.msg || '请由前序插件重新创建运行'}`)
        }
        const data: DispatchResult = body?.data?.result || {}
        return `${formatResult(question, { ...data, runId: existingRunId })}\n\n已复用前序插件的运行编号，未重复调用问答或代码生成接口。`
      }

      let response: Response
      try {
        response = await fetch(`${base}/api/chat/dispatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-ABE-Plugin': 'abe-workbench' },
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
