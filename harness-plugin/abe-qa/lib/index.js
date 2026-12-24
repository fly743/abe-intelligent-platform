import { defineTool } from "@deepseek-ai/dsh-tools";
const name = "abe-rag";
const inject = ["tools"];
const BASE_URL = process.env.ABE_RAG_BASE_URL ?? "http://127.0.0.1:8080";
async function postJson(url) {
  const res = await fetch(url, { method: "POST" });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`ABE RAG \u670D\u52A1\u8FD4\u56DE ${res.status}: ${text.slice(0, 200)}`);
  }
  return text ? JSON.parse(text) : {};
}
async function postJsonBody(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`ABE RAG \u670D\u52A1\u8FD4\u56DE ${res.status}: ${text.slice(0, 200)}`);
  }
  return text ? JSON.parse(text) : {};
}
function renderAnswer(value) {
  const lines = [];
  lines.push(value.answer.trim());
  lines.push("");
  if (value.citations.length > 0) {
    lines.push("---");
    lines.push("\u5F15\u7528\u6765\u6E90");
    lines.push("");
    for (const c of value.citations) {
      const where = c.section ? `${c.title} \xB7 ${c.section}` : c.title;
      lines.push(`[${c.ref}] ${where} \u2014 \`${c.source}\`\uFF08\u76F8\u4F3C\u5EA6 ${c.score.toFixed(2)}\uFF09`);
    }
  } else {
    lines.push("> \u672A\u4EA7\u751F\u5F15\u7528\uFF1A\u672C\u6B21\u56DE\u7B54\u6CA1\u6709\u5F15\u7528\u4EFB\u4F55\u7247\u6BB5\uFF08\u68C0\u7D22\u4E3A\u7A7A\u6216\u6A21\u578B\u5224\u5B9A\u8BC1\u636E\u4E0D\u8DB3\uFF09");
  }
  lines.push("");
  lines.push(`<sub>\u8017\u65F6 ${(value.latencyMs / 1e3).toFixed(2)}s</sub>`);
  return lines.join("\n");
}
function renderExtraction(value) {
  const lines = [];
  if (value.needsClarification) {
    lines.push("\u9700\u8981\u8865\u5145\u4FE1\u606F\u540E\u624D\u80FD\u751F\u6210\u4EE3\u7801\uFF1A");
    lines.push("");
    for (const q of value.questions) {
      lines.push(`- ${q}`);
    }
    if (value.explanation) {
      lines.push("");
      lines.push(`\u8BF4\u660E\uFF1A${value.explanation}`);
    }
    return lines.join("\n");
  }
  lines.push(`\u7B56\u7565\uFF1A\`${value.policy}\``);
  lines.push(`\u6D4B\u8BD5\u5C5E\u6027\uFF1A${value.attributes.join(", ")}`);
  lines.push(`\u6F14\u793A\u660E\u6587\uFF1A${value.plaintext}`);
  if (value.explanation) {
    lines.push("");
    lines.push(`\u8BF4\u660E\uFF1A${value.explanation}`);
  }
  lines.push("");
  lines.push(`<sub>\u89E3\u6790\u8017\u65F6 ${(value.latencyMs / 1e3).toFixed(2)}s</sub>`);
  return lines.join("\n");
}
function apply(ctx) {
  ctx.tools.register(
    defineTool({
      name: "abe_qa",
      description: "\u57FA\u4E8E ABE\uFF08\u5C5E\u6027\u57FA\u52A0\u5BC6\uFF09\u77E5\u8BC6\u5E93\u56DE\u7B54\u6982\u5FF5\u3001\u65B9\u6848\u5BF9\u6BD4\u3001\u5B9E\u73B0\u539F\u7406\u4E0E\u5E38\u89C1\u95EE\u9898\uFF0C\u7B54\u6848\u9644\u5E26\u53EF\u6838\u67E5\u7684\u5F15\u7528\u6765\u6E90\uFF1B\u77E5\u8BC6\u5E93\u672A\u8986\u76D6\u7684\u95EE\u9898\u4F1A\u660E\u786E\u62D2\u7B54\u3002\u53EA\u7528\u4E8E\u77E5\u8BC6\u95EE\u7B54\uFF1A\u4E0D\u8981\u7528\u672C\u5DE5\u5177\u5224\u65AD\u7CFB\u7EDF\u8FD0\u884C\u65F6\u72B6\u6001\uFF08\u63A5\u53E3\u662F\u5426\u542F\u7528\u3001Docker \u662F\u5426\u53EF\u7528\u3001\u5F53\u524D\u8D26\u53F7\u662F\u5426\u5DF2\u6388\u6743\u3001\u4EFB\u52A1\u80FD\u5426\u6267\u884C\uFF09\uFF1B\u751F\u6210/\u8FD0\u884C/\u9A8C\u8BC1\u4EE3\u7801\u7C7B\u8BF7\u6C42\u5E94\u4EA4\u7ED9 abe_codegen_verify \u4E0E abe_workbench\u3002",
      parameters: {
        question: {
          type: "string",
          required: true,
          description: "\u7528\u6237\u7684\u95EE\u9898\uFF0C\u4E2D\u6587\u81EA\u7136\u8BED\u8A00"
        },
        topK: {
          type: "number",
          description: "\u53EC\u56DE\u7247\u6BB5\u6570\u91CF\uFF0C\u9ED8\u8BA4 3\uFF0C\u6709\u6548\u8303\u56F4 1-8\uFF08\u53EF\u9009\uFF09"
        }
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            answer: { type: "string" },
            refused: { type: "boolean" },
            latencyMs: { type: "number" },
            citations: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  ref: { type: "number" },
                  docId: { type: "string" },
                  title: { type: "string" },
                  section: { type: "string" },
                  source: { type: "string" },
                  score: { type: "number" }
                }
              }
            }
          }
        },
        render: (_args, value) => [{ type: "text", text: renderAnswer(value) }]
      },
      async execute(args) {
        const topK = Math.min(Math.max(args.topK ?? 3, 1), 8);
        const url = `${BASE_URL}/internal/rag/ask?q=${encodeURIComponent(args.question)}&topK=${topK}`;
        const data = await postJson(url);
        return {
          answer: data.answer ?? "",
          refused: Boolean(data.refused),
          latencyMs: Number(data.latencyMs ?? 0),
          citations: (data.citations ?? []).map((c) => ({
            ref: Number(c.ref ?? 0),
            docId: String(c.docId ?? ""),
            title: String(c.title ?? ""),
            section: String(c.section ?? ""),
            source: String(c.source ?? ""),
            score: Number(c.score ?? 0)
          }))
        };
      }
    })
  );
  ctx.tools.register(
    defineTool({
      name: "abe_rag_health",
      description: "\u68C0\u67E5 ABE \u77E5\u8BC6\u5E93\u670D\u52A1\u72B6\u6001\uFF1A\u96C6\u5408\u540D\u3001embedding \u6A21\u578B\u3001\u5411\u91CF\u7EF4\u5EA6\u3001\u5DF2\u5165\u5E93\u7247\u6BB5\u6570\u3002",
      parameters: {},
      output: {
        schema: { type: "string" },
        render: (_args, value) => [{ type: "text", text: value }]
      },
      async execute() {
        const res = await fetch(`${BASE_URL}/internal/rag/health`);
        if (!res.ok) {
          throw new Error(`ABE RAG \u670D\u52A1\u8FD4\u56DE ${res.status}`);
        }
        const data = await res.json();
        const lines = [
          `\u72B6\u6001\uFF1A${data.status ?? "UNKNOWN"}`,
          `\u96C6\u5408\uFF1A${data.collection ?? "-"}`,
          `embedding\uFF1A${data.embeddingModel ?? "-"}\uFF08${data.dimensions ?? "-"} \u7EF4\uFF09`,
          `\u7247\u6BB5\u6570\uFF1A${data.points ?? "-"}`
        ];
        if (data.chatModel) {
          lines.push(`chat\uFF1A${data.chatModel}`);
        }
        return lines.join("\n");
      }
    })
  );
  ctx.tools.register(
    defineTool({
      name: "abe_extract_policy",
      description: "\u628A\u7528\u6237\u7684\u4E2D\u6587\u81EA\u7136\u8BED\u8A00\u9700\u6C42\u89E3\u6790\u4E3A CP-ABE \u8BBF\u95EE\u7B56\u7565\u3001\u6D4B\u8BD5\u7528\u6237\u5C5E\u6027\u548C\u6F14\u793A\u660E\u6587\uFF0C\u8FD4\u56DE\u7ED3\u6784\u5316\u7684 policy / attributes / plaintext\uFF0C\u53EF\u76F4\u63A5\u4F5C\u4E3A abe_codegen_verify \u7684\u8F93\u5165\u3002\u9700\u6C42\u542B\u7CCA\u65F6\u4F1A\u8FD4\u56DE\u9700\u8981\u8FFD\u95EE\u7684\u95EE\u9898\u3002\u7528\u6237\u53EA\u63CF\u8FF0\u4E86\u4E1A\u52A1\u573A\u666F\u3001\u8FD8\u6CA1\u6709\u660E\u786E\u7B56\u7565\u65F6\u4F7F\u7528\u3002",
      parameters: {
        requirement: {
          type: "string",
          required: true,
          description: "\u7528\u6237\u7684\u539F\u59CB\u9700\u6C42\uFF0C\u4E2D\u6587\u81EA\u7136\u8BED\u8A00"
        }
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            policy: { type: "string" },
            attributes: { type: "array", items: { type: "string" } },
            plaintext: { type: "string" },
            needsClarification: { type: "boolean" },
            questions: { type: "array", items: { type: "string" } },
            explanation: { type: "string" },
            latencyMs: { type: "number" }
          }
        },
        render: (_args, value) => [{ type: "text", text: renderExtraction(value) }]
      },
      async execute(args) {
        const data = await postJsonBody(`${BASE_URL}/internal/rag/extract-policy`, {
          requirement: args.requirement
        });
        return {
          policy: data.policy ?? "",
          attributes: (data.attributes ?? []).map((a) => String(a)),
          plaintext: String(data.plaintext ?? "demo"),
          needsClarification: Boolean(data.needsClarification),
          questions: (data.questions ?? []).map((q) => String(q)),
          explanation: String(data.explanation ?? ""),
          latencyMs: Number(data.latencyMs ?? 0)
        };
      }
    })
  );
}
export {
  apply,
  inject,
  name
};
