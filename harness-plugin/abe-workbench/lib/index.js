// src/index.ts
import { defineTool } from "@deepseek-ai/dsh-tools";
var name = "abe-workbench";
var inject = ["tools"];
var base = process.env.ABE_WORKBENCH_API_URL ?? "http://127.0.0.1:8088";
var workbench = process.env.ABE_WORKBENCH_URL ?? "http://localhost:5173";
function formatResult(question, data) {
  const url = new URL(workbench);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("\u5DE5\u4F5C\u53F0\u5730\u5740\u5FC5\u987B\u4F7F\u7528 HTTP \u6216 HTTPS");
  url.searchParams.set("page", "home");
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
  lines.push(`### \u524D\u5F80\u5DE5\u4F5C\u53F0
[\u6253\u5F00 ABE \u8054\u52A8\u5DE5\u4F5C\u53F0\u67E5\u770B\u5B8C\u6574\u8FC7\u7A0B](${url.toString()})`);
  return lines.join("\n\n");
}
function apply(ctx) {
  ctx.tools.register(defineTool({
    name: "abe_workbench",
    description: [
      "\u8C03\u7528 ABE \u667A\u80FD\u5F00\u53D1\u5E73\u53F0 C \u6A21\u5757\u8054\u52A8\u5DE5\u4F5C\u53F0\u540E\u7AEF\uFF0C\u8FD4\u56DE\u77E5\u8BC6\u95EE\u7B54\u56DE\u7B54\u3001\u8BBF\u95EE\u7B56\u7565\u89E3\u6790\u4E0E\u4EE3\u7801\u751F\u6210\u4EFB\u52A1\u6458\u8981\uFF0C\u5E76\u9644\u4E0A\u5DE5\u4F5C\u53F0\u7F51\u5740\uFF08\u9ED8\u8BA4 http://localhost:5173\uFF09\u3002",
      "\u5F53\u7528\u6237\u8BE2\u95EE ABE/\u5C5E\u6027\u52A0\u5BC6/\u8BBF\u95EE\u63A7\u5236\u6982\u5FF5\u3001\u9700\u8981\u628A\u9700\u6C42\u8F6C\u4E3A\u8BBF\u95EE\u7B56\u7565\u3001\u6216\u8981\u6C42\u751F\u6210\u5E76\u9A8C\u8BC1 ABE \u52A0\u89E3\u5BC6\u4EE3\u7801\u65F6\u4F7F\u7528\u672C\u5DE5\u5177\u3002",
      "\u5DE5\u5177\u53EA\u8F6C\u53D1\u7528\u6237\u95EE\u9898\u6587\u672C\uFF0C\u4E0D\u63A5\u6536\u6216\u8FD4\u56DE\u8D26\u53F7\u5BC6\u7801\u3001Session\u3001\u4E3B\u5BC6\u94A5\u3001\u7528\u6237\u79C1\u94A5\u7B49\u654F\u611F\u4FE1\u606F\u3002",
      "\u56DE\u7B54\u4E2D\u5FC5\u987B\u4FDD\u7559\u5DE5\u5177\u8FD4\u56DE\u7684\u5DE5\u4F5C\u53F0\u94FE\u63A5\uFF0C\u63D0\u793A\u7528\u6237\u524D\u5F80\u5DE5\u4F5C\u53F0\u67E5\u770B\u5B8C\u6574\u95EE\u7B54\u3001\u7B56\u7565\u3001\u4EE3\u7801\u751F\u6210\u3001\u52A0\u89E3\u5BC6\u6D41\u7A0B\u4E0E\u8FD0\u884C\u7ED3\u679C\uFF1B\u4E0D\u8981\u58F0\u79F0\u5DF2\u5728\u5DE5\u4F5C\u53F0\u5B8C\u6210\u6267\u884C\u6216\u89E3\u5BC6\u6210\u529F\u3002"
    ].join("\n"),
    parameters: {
      question: { type: "string", required: true, description: "\u7528\u6237\u7684\u81EA\u7136\u8BED\u8A00\u95EE\u9898\u6216\u8BBF\u95EE\u9700\u6C42\uFF0C\u4E0D\u542B\u53E3\u4EE4\u4E0E\u654F\u611F\u4FE1\u606F" }
    },
    output: { schema: { type: "string" }, render: (_args, value) => [{ type: "text", text: value }] },
    async execute(args) {
      const question = String(args.question ?? "").trim();
      if (!question) throw new Error("\u95EE\u9898\u4E0D\u80FD\u4E3A\u7A7A");
      let response;
      try {
        response = await fetch(`${base}/api/chat/dispatch`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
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
