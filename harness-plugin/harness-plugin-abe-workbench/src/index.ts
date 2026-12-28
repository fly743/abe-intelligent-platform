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
  codegen?: { task?: { id?: string; type?: string; name?: string; ciphertextId?: string; policy?: string }; error?: string }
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

/** 纯打开工作台入口：不带 runId，但带 entry=workbench 让 C 前端直接开放输入。 */
function buildDirectEntryLink(): URL {
  const url = buildWorkbenchLink()
  url.searchParams.delete('runId')
  url.searchParams.delete('task')
  url.searchParams.set('entry', 'workbench')
  return url
}

/**
 * 只表达“进入/打开/调用工作台”或“要工作台链接”，没有具体问题或业务需求。
 * 使用严格整句匹配，避免把“在工作台里生成代码”等真实需求误判成纯入口。
 */
export function isPureWorkbenchEntry(question: string): boolean {
  const raw = question.trim()
  if (!raw) return false

  // 1) 纯英文指令：同时支持 workbench 和 abe_workbench / abe-workbench / abe workbench 标识
  const en = raw.toLowerCase().replace(/\s+/g, ' ').replace(/[.!?。！？]+$/, '').trim()
  const enDirect = /^(?:please\s+|can\s+you\s+|could\s+you\s+|would\s+you\s+)?(?:open|enter|launch|start|go\s+to|call|invoke|run|use)\s+(?:the\s+)?(?:abe[_\s-]+workbench|workbench)(?:\s+(?:plugin|tool|page|ui|webpage|web\s+page))?$/i
  const enLink = /^(?:(?:give|send|show|get)\s+me\s+(?:the\s+)?(?:abe[_\s-]+workbench|workbench)\s+(?:link|url|entry)|(?:abe[_\s-]+workbench|workbench)\s+(?:link|url|entry))$/i
  if (enDirect.test(en) || enLink.test(en)) return true

  // 2) 中文及中英混写：先把 abe_workbench / abe-workbench / abe workbench 统一归一成“工作台”再整句匹配
  let s = raw
    .toLowerCase()
    .replace(/abe[_\s-]*workbench/g, '工作台')
    .replace(/[\s，。！？、,.!?：:；;（）()\[\]【】“”"‘’'～~]/g, '')

  for (let i = 0; i < 6; i += 1) {
    const next = s.replace(/^(请帮我|麻烦帮我|请直接|直接|请|麻烦|帮我|给我|我要|我想|我想让你|现在请|请现在|现在|立刻|马上|辛苦)/, '')
    if (next === s) break
    s = next
  }
  if (!s) return false

  const actionTarget = /^(调用|打开|进入|前往|跳转|跳转到|开启|启动|使用|运行|call|invoke|open)?(一下)?(一个|这个)?((c|c前端|前端|web|web展示|联动|展示)工作台|工作台)(页面|界面|入口|链接|地址|工具|插件)?(吧|一下)?$/
  const linkRequest = /^(给(我)?(一个)?|发(给我)?(一个)?)(一个)?(联动|前端)?工作台(的)?(链接|入口|地址)(吧|一下)?$/
  return actionTarget.test(s) || linkRequest.test(s)
}

function formatDirectEntry(): string {
  const url = buildDirectEntryLink()
  return [
    '### ABE 联动工作台入口',
    '工作台链接已准备好。本次仅打开工作台，未把这句话当作业务问题提交，也没有创建新的 runId。',
    `[点击这里进入 C 前端联动工作台](${url.toString()})`,
    '进入后可直接在工作台内输入问题、提交代码生成需求、确认执行任务并查看结果。',
  ].join('\n\n')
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
    const label = { ENCRYPT: '加密并发布', DECRYPT: '独立解密', VERIFY: '完整验证' }[task.type || 'VERIFY'] || '待执行任务'
    lines.push(`### ${label}\n任务编号：${task.id}\n访问策略：${task.policy ?? '—'}${task.name ? `\n公开名称：${task.name}` : ''}${task.ciphertextId ? `\n密文 ID：${task.ciphertextId}` : ''}\n任务已创建，请进入工作台确认执行，尚未产生加解密结果。`)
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
      'ABE 智能开发平台的 Web 展示插件：返回 C 前端工作台链接（默认 http://localhost:5173）；具体业务问题会创建或复用 runId，单纯进入工作台只返回入口链接、不创建 runId。',
      '当用户本轮只是想进入、打开、调用工作台或索要工作台链接，且没有给出具体问题或业务需求时，必须调用本工具获取入口链接；不要自行把它当成知识问题回答。纯入口指令包括“帮我调用工作台”“请调用 abe_workbench”“调用 abe-workbench”“call abe-workbench”等。此时返回纯入口链接、没有 runId，提示用户点击链接进入后再输入具体问题。',
      '若 abe_encrypt、abe_decrypt 或 abe_codegen_verify 已返回 task 编号/链接，直接保留原链接；调用本工具时必须传同一 taskId，不重复创建任务。若仅有前序 runId，则传同一 runId 复用会话。',
      '当需要把 ABE 问答、访问策略、生成代码、加解密流程和验证结果展示给用户，或生成工作台入口时使用本工具。进入工作台后用户可继续输入、确认执行任务并查看联动结果。',
      'question 参数必须逐字复制用户本轮原始消息全文，禁止扩写、改写、润色或擅自补充示例参数；例如用户只说“请调用 abe_workbench 帮我演示一个 ABE 属性加密示例”，就不得自行添加 demo、student AND xidian、属性密钥或解密条件等内容。',
      '工具只转发用户问题文本与运行编号，不接收或返回账号密码、Session、主密钥、用户私钥等敏感信息。',
      '回答中必须保留工具返回的工作台链接；有 runId 时一并保留 runId，纯入口链接没有 runId 时不要编造 runId。进入 C 前端工作台后可继续操作，但在用户确认执行前不要声称已经完成加解密或解密成功。',
    ].join('\n'),
    parameters: {
      question: { type: 'string', description: '无 taskId 时必填，逐字复制用户本轮原始消息，不扩写或补充；复用 taskId 时可省略。' },
      runId: { type: 'string', description: '前序问答/代码生成插件创建的运行编号；存在时必须透传，以便多插件结果汇总到同一次工作台会话' },
      taskId: { type: 'string', description: 'B 工具已经创建的任务 UUID；传入时只返回同一任务链接，不重新调度或执行' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args) {
      if (args.taskId) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(args.taskId)) throw new Error('请传入 B 工具返回的完整任务编号')
        const url = buildWorkbenchLink()
        url.searchParams.delete('runId')
        url.searchParams.delete('entry')
        url.searchParams.set('task', args.taskId)
        return `[进入工作台执行原任务](${url.toString()})\n\n未重新创建或执行任务；登录后由 B 检查任务归属。`
      }
      const question = String(args.question ?? '').trim()
      if (!question) throw new Error('问题不能为空')
      const existingRunId = String(args.runId ?? '').trim()

      // 特殊入口指令：只说进入/调用工作台且没有前序 runId 时，只给链接，不调用 /api/chat/dispatch。
      if (!existingRunId && isPureWorkbenchEntry(question)) {
        return formatDirectEntry()
      }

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
