import { defineTool } from "@deepseek-ai/dsh-tools";
const name = "abe-workbench";
const inject = ["tools"];
const base = process.env.ABE_WORKBENCH_API_URL ?? "http://127.0.0.1:8088";
const workbench = process.env.ABE_WORKBENCH_URL ?? "http://localhost:5173";
function buildWorkbenchLink(runId, returnedUrl) {
  const url = new URL(returnedUrl || workbench);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("\u5DE5\u4F5C\u53F0\u5730\u5740\u5FC5\u987B\u4F7F\u7528 HTTP \u6216 HTTPS");
  url.searchParams.set("page", "home");
  if (runId) url.searchParams.set("runId", runId);
  return url;
}
function formatResult(question, data) {
  const lines = [`\u95EE\u9898\uFF1A${question}`];
  const answer = data?.qa?.answer?.trim();
  if (answer) lines.push(`### \u77E5\u8BC6\u95EE\u7B54\u56DE\u7B54
${answer}`);
  const policy = data?.plan?.policy;
  if (policy) {
    lines.push(`### \u8BBF\u95EE\u7B56\u7565
\u7B56\u7565\u8868\u8FBE\u5F0F\uFF1A${policy}${data.plan?.explanation ? `
\u8BF4\u660E\uFF1A${data.plan.explanation}` : ""}`);
  }
  const task = data?.codegen?.task;
  if (task?.id) {
    lines.push(`### \u4EE3\u7801\u751F\u6210\u4EFB\u52A1
\u4EFB\u52A1\u7F16\u53F7\uFF1A${task.id}
\u8BBF\u95EE\u7B56\u7565\uFF1A${task.policy ?? "\u2014"}
\u6F14\u793A\u660E\u6587\uFF1A${task.plaintext ?? "demo"}
\u4EFB\u52A1\u5DF2\u521B\u5EFA\uFF0C\u8BF7\u5728\u8054\u52A8\u5DE5\u4F5C\u53F0\u4E2D\u786E\u8BA4\u5E76\u6267\u884C\uFF08\u52A0\u89E3\u5BC6\u4E0E Docker \u6C99\u7BB1\u9A8C\u8BC1\u5728 B \u6A21\u5757\u4E2D\u5B8C\u6210\uFF09\u3002`);
  }
  if (data?.codegen?.error) lines.push(`### \u4EE3\u7801\u751F\u6210\u63D0\u793A
${data.codegen.error}`);
  if (Array.isArray(data?.timeline) && data.timeline.length) {
    const steps = data.timeline.filter((item) => item?.step).map((item, index) => `${index + 1}. ${item.step}${item.status ? `\uFF08${item.status}\uFF09` : ""}${item.detail ? `\uFF1A${item.detail}` : ""}`);
    if (steps.length) lines.push(`### \u6267\u884C\u8F68\u8FF9
${steps.join("\n")}`);
  }
  if (!answer && !policy && !task?.id) {
    const reason = data?.gatewayResponse?.error || data?.gatewayResponse?.message || data?.message || "C \u540E\u7AEF\u672A\u8FD4\u56DE\u53EF\u5C55\u793A\u7684\u95EE\u7B54\u6216\u4EFB\u52A1\u7ED3\u679C";
    lines.push(`\u63D0\u793A\uFF1A${reason}`);
  }
  const url = buildWorkbenchLink(data?.runId, data?.workbenchUrl);
  lines.push(`### \u524D\u5F80\u5DE5\u4F5C\u53F0
[\u6253\u5F00 C \u524D\u7AEF\u5DE5\u4F5C\u53F0\u7EE7\u7EED\u64CD\u4F5C](${url.toString()})`);
  if (data?.runId) lines.push(`\u8FD0\u884C\u7F16\u53F7\uFF08runId\uFF09\uFF1A${data.runId}`);
  return lines.join("\n\n");
}
function apply(ctx) {
  ctx.tools.register(defineTool({
    name: "abe_workbench",
    description: [
      "ABE \u667A\u80FD\u5F00\u53D1\u5E73\u53F0\u7684 Web \u5C55\u793A\u63D2\u4EF6\uFF1A\u4E3A\u4E00\u6B21\u591A\u63D2\u4EF6\u8054\u52A8\u751F\u6210\u6216\u590D\u7528 runId\uFF0C\u5E76\u8FD4\u56DE C \u524D\u7AEF\u5DE5\u4F5C\u53F0\u94FE\u63A5\uFF08\u9ED8\u8BA4 http://localhost:5173\uFF09\u3002",
      "\u5728 ReAct \u591A\u63D2\u4EF6\u8054\u52A8\u4E2D\uFF0C\u82E5\u95EE\u7B54\u63D2\u4EF6\u6216\u4EE3\u7801\u751F\u6210\u63D2\u4EF6\u5DF2\u8FD4\u56DE runId\uFF0C\u5FC5\u987B\u628A\u540C\u4E00\u4E2A runId \u4F20\u7ED9\u672C\u5DE5\u5177\uFF0C\u76F4\u63A5\u751F\u6210\u8BE5\u6B21\u8FD0\u884C\u7684\u5C55\u793A\u94FE\u63A5\uFF1B\u53EA\u6709\u6CA1\u6709 runId \u65F6\u624D\u7531\u672C\u5DE5\u5177\u8C03\u7528 ABE \u8054\u52A8\u540E\u7AEF\u521B\u5EFA\u8FD0\u884C\u3002",
      "\u5F53\u9700\u8981\u628A ABE \u95EE\u7B54\u3001\u8BBF\u95EE\u7B56\u7565\u3001\u751F\u6210\u4EE3\u7801\u3001\u52A0\u89E3\u5BC6\u6D41\u7A0B\u548C\u9A8C\u8BC1\u7ED3\u679C\u5C55\u793A\u7ED9\u7528\u6237\uFF0C\u6216\u751F\u6210\u5DE5\u4F5C\u53F0\u5165\u53E3\u65F6\u4F7F\u7528\u672C\u5DE5\u5177\u3002\u8FDB\u5165\u5DE5\u4F5C\u53F0\u540E\u7528\u6237\u53EF\u7EE7\u7EED\u8F93\u5165\u3001\u786E\u8BA4\u6267\u884C\u4EFB\u52A1\u5E76\u67E5\u770B\u8054\u52A8\u7ED3\u679C\u3002",
      "question \u53C2\u6570\u5FC5\u987B\u9010\u5B57\u590D\u5236\u7528\u6237\u672C\u8F6E\u539F\u59CB\u6D88\u606F\u5168\u6587\uFF0C\u7981\u6B62\u6269\u5199\u3001\u6539\u5199\u3001\u6DA6\u8272\u6216\u64C5\u81EA\u8865\u5145\u793A\u4F8B\u53C2\u6570\uFF1B\u4F8B\u5982\u7528\u6237\u53EA\u8BF4\u201C\u8BF7\u8C03\u7528 abe_workbench \u5E2E\u6211\u6F14\u793A\u4E00\u4E2A ABE \u5C5E\u6027\u52A0\u5BC6\u793A\u4F8B\u201D\uFF0C\u5C31\u4E0D\u5F97\u81EA\u884C\u6DFB\u52A0 demo\u3001student AND xidian\u3001\u5C5E\u6027\u5BC6\u94A5\u6216\u89E3\u5BC6\u6761\u4EF6\u7B49\u5185\u5BB9\u3002",
      "\u5DE5\u5177\u53EA\u8F6C\u53D1\u7528\u6237\u95EE\u9898\u6587\u672C\u4E0E\u8FD0\u884C\u7F16\u53F7\uFF0C\u4E0D\u63A5\u6536\u6216\u8FD4\u56DE\u8D26\u53F7\u5BC6\u7801\u3001Session\u3001\u4E3B\u5BC6\u94A5\u3001\u7528\u6237\u79C1\u94A5\u7B49\u654F\u611F\u4FE1\u606F\u3002",
      "\u56DE\u7B54\u4E2D\u5FC5\u987B\u4FDD\u7559\u5DE5\u5177\u8FD4\u56DE\u7684\u5DE5\u4F5C\u53F0\u94FE\u63A5\u4E0E runId\uFF1B\u8FDB\u5165 C \u524D\u7AEF\u5DE5\u4F5C\u53F0\u540E\u53EF\u7EE7\u7EED\u64CD\u4F5C\uFF0C\u4F46\u5728\u7528\u6237\u786E\u8BA4\u6267\u884C\u524D\u4E0D\u8981\u58F0\u79F0\u5DF2\u7ECF\u5B8C\u6210\u52A0\u89E3\u5BC6\u6216\u89E3\u5BC6\u6210\u529F\u3002"
    ].join("\n"),
    parameters: {
      question: { type: "string", required: true, description: "\u5FC5\u987B\u9010\u5B57\u590D\u5236\u7528\u6237\u672C\u8F6E\u539F\u59CB\u6D88\u606F\u5168\u6587\uFF0C\u4E0D\u5F97\u6269\u5199\u3001\u6539\u5199\u6216\u8865\u5145\uFF1B\u4EC5\u5254\u9664\u53E3\u4EE4\u3001\u5BC6\u94A5\u7B49\u654F\u611F\u4FE1\u606F\u3002" },
      runId: { type: "string", description: "\u524D\u5E8F\u95EE\u7B54/\u4EE3\u7801\u751F\u6210\u63D2\u4EF6\u521B\u5EFA\u7684\u8FD0\u884C\u7F16\u53F7\uFF1B\u5B58\u5728\u65F6\u5FC5\u987B\u900F\u4F20\uFF0C\u4EE5\u4FBF\u591A\u63D2\u4EF6\u7ED3\u679C\u6C47\u603B\u5230\u540C\u4E00\u6B21\u5DE5\u4F5C\u53F0\u4F1A\u8BDD" }
    },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute(args) {
      const question = String(args.question ?? "").trim();
      if (!question) throw new Error("\u95EE\u9898\u4E0D\u80FD\u4E3A\u7A7A");
      const existingRunId = String(args.runId ?? "").trim();
      if (existingRunId) {
        let snapshot;
        try {
          const check = await fetch(`${base}/api/runs/${encodeURIComponent(existingRunId)}`, {
            headers: { "X-ABE-Plugin": "abe-workbench" },
            signal: AbortSignal.timeout(15e3)
          });
          snapshot = await check.json().catch(() => null);
          if (!check.ok) throw new Error(`HTTP ${check.status}`);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error(`\u65E0\u6CD5\u8BFB\u53D6 runId=${existingRunId} \u7684\u8FD0\u884C\u5FEB\u7167\uFF1A${reason}\u3002\u8BF7\u786E\u8BA4 C \u6A21\u5757 8088 \u5DF2\u542F\u52A8\uFF0C\u4E14\u524D\u5E8F\u63D2\u4EF6\u5DF2\u5199\u5165\u540C\u4E00\u4E2A runId\u3002`);
        }
        const body2 = snapshot;
        if (body2?.code && body2.code !== 200) {
          throw new Error(`\u8FD0\u884C\u5FEB\u7167 ${existingRunId} \u4E0D\u5B58\u5728\u6216\u5DF2\u8FC7\u671F\uFF1A${body2.msg || "\u8BF7\u7531\u524D\u5E8F\u63D2\u4EF6\u91CD\u65B0\u521B\u5EFA\u8FD0\u884C"}`);
        }
        const data2 = body2?.data?.result || {};
        return `${formatResult(question, { ...data2, runId: existingRunId })}

\u5DF2\u590D\u7528\u524D\u5E8F\u63D2\u4EF6\u7684\u8FD0\u884C\u7F16\u53F7\uFF0C\u672A\u91CD\u590D\u8C03\u7528\u95EE\u7B54\u6216\u4EE3\u7801\u751F\u6210\u63A5\u53E3\u3002`;
      }
      let response;
      try {
        response = await fetch(`${base}/api/chat/dispatch`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-ABE-Plugin": "abe-workbench" },
          body: JSON.stringify({ prompt: question, plugin: "auto" }),
          signal: AbortSignal.timeout(9e4)
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`\u65E0\u6CD5\u8FDE\u63A5 ABE \u8054\u52A8\u5DE5\u4F5C\u53F0\u540E\u7AEF\uFF08${base}\uFF09\uFF1A${reason}\u3002\u8BF7\u786E\u8BA4 C \u6A21\u5757 8088\u30018090 \u7F16\u6392\u7F51\u5173\u4EE5\u53CA A/B \u670D\u52A1\u5DF2\u542F\u52A8\u3002`);
      }
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new Error(`ABE \u8054\u52A8\u5DE5\u4F5C\u53F0\u540E\u7AEF\u8FD4\u56DE\u4E86\u975E JSON \u5185\u5BB9\uFF08HTTP ${response.status}\uFF09`);
      }
      const body = payload;
      if (!response.ok) {
        throw new Error(`ABE \u8054\u52A8\u5DE5\u4F5C\u53F0\u540E\u7AEF\u8FD4\u56DE HTTP ${response.status}\uFF1A${body?.msg || body?.message || "\u8BF7\u6C42\u5931\u8D25"}`);
      }
      const data = (body?.data ?? body) || {};
      if (data.success === false || data.stage === "error") {
        const reason = data.gatewayResponse?.error || data.gatewayResponse?.message || data.message || body?.msg || "\u8054\u52A8\u8C03\u5EA6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5 8090 \u7F16\u6392\u7F51\u5173\u4E0E A/B \u63D2\u4EF6";
        throw new Error(`ABE \u8054\u52A8\u5DE5\u4F5C\u53F0\u5904\u7406\u5931\u8D25\uFF1A${reason}`);
      }
      return formatResult(question, data);
    }
  }));
}
export {
  apply,
  inject,
  name
};
