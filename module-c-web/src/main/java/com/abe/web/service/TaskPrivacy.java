package com.abe.web.service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 加解密会话的持久化边界：问答保留原文，执行对象仅保存允许的摘要字段。 */
final class TaskPrivacy {
    static Map<String, Object> execution(Map<?, ?> value) {
        Map<String, Object> summary = pick(value, List.of("type", "taskId", "outcome", "ciphertextId"));
        if (value.get("sandbox") instanceof Map<?, ?> sandbox) {
            summary.put("sandbox", pick(sandbox, List.of("compilation", "execution", "cleanup", "outcome")));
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
