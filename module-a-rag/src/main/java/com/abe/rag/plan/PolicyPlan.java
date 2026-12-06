package com.abe.rag.plan;

import java.util.List;

/**
 * 一次需求解析结果：把中文自然语言需求转换成 codegen 插件可直接消费的结构化输入。
 *
 * <p>该结果是 A 模块与 B 模块之间的显式契约：前端或编排层拿到 policy/attributes 后，
 * 可以直接调用 {@code POST /internal/codegen/verify}，不必再让模型临场猜测。
 *
 * @param requirement        原始需求文本，便于前端回显
 * @param policy             CP-ABE 访问策略表达式；needsClarification 时为 null
 * @param attributes         测试用户属性，必须是 policy 中属性的子集
 * @param plaintext          演示明文
 * @param needsClarification 信息不足、无法确定策略时为 true
 * @param questions          需要向用户追问的问题（needsClarification 时非空）
 * @param explanation        一句话说明解析依据，供演示时口头解释
 * @param latencyMs          解析耗时
 */
public record PolicyPlan(String requirement, String policy, List<String> attributes,
                         String plaintext, boolean needsClarification,
                         List<String> questions, String explanation, long latencyMs) {
}
