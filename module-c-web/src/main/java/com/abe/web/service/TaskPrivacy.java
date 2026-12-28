package com.abe.web.service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/** 加解密会话的持久化边界：自然语言可能含明文，执行摘要不能依赖字段名脱敏。 */
final class TaskPrivacy {
    private static final Pattern PRIVATE_PROMPT = Pattern.compile(
            "(?is)(CT-|明文|plaintext\\s*[:=]|文本\\s*[“\"‘']|(?:加密|解密|encrypt|decrypt).*(?:[“\"‘']|文本|发布|共享|名称|命名)|文本.*(?:加密|解密))");
    private TaskPrivacy() { }

    static String prompt(String text) {
        return text != null && PRIVATE_PROMPT.matcher(text).find() ? "ABE 加解密操作（原始文本不保存）" : text;
    }

    static Map<String, Object> execution(Map<?, ?> value) {
        Map<String, Object> summary = pick(value, List.of("type", "taskId", "outcome", "ciphertextId"));
        if (value.get("sandbox") instanceof Map<?, ?> sandbox) {
            summary.put("sandbox", pick(sandbox, List.of("compilation", "execution", "cleanup", "outcome")));
        }
        return summary;
    }

    static Map<String, Object> dispatch(Map<String, Object> value) {
        Map<String, Object> summary = pick(value, List.of("success", "stage", "source", "runId", "durationMs", "totalMs"));
        summary.put("message", "加解密操作仅保存阶段摘要，输入文本与恢复明文不进入历史。");
        if (value.get("codegen") instanceof Map<?, ?> codegen) {
            if (codegen.get("task") instanceof Map<?, ?> task) {
                summary.put("codegen", Map.of("task", pick(task, List.of("id", "type", "name", "ciphertextId", "policy", "expiresAt"))));
                if (task.get("policy") != null) summary.put("plan", Map.of("policy", task.get("policy")));
            } else if (codegen.get("error") != null) {
                summary.put("codegen", Map.of("error", "任务创建失败，详情请在本次对话中查看"));
            }
        }
        if ("clarify".equals(value.get("stage"))) {
            summary.put("questions", List.of("请在 DSH 原对话中补充名称、演示文本或访问条件。"));
        }
        return summary;
    }

    private static Map<String, Object> pick(Map<?, ?> value, List<String> keys) {
        Map<String, Object> result = new LinkedHashMap<>();
        for (String key : keys) {
            Object item = value.get(key);
            if (item instanceof String || item instanceof Number || item instanceof Boolean) result.put(key, item);
        }
        return result;
    }
}
