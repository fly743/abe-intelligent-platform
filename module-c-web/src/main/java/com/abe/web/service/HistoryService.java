package com.abe.web.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentLinkedDeque;

/**
 * 内存历史记录。
 * 按选题报告安全要求，记录进入内存前先脱敏：
 * plaintext / recovered / 密钥 / 密码 / token 等字段替换为 [已脱敏]，避免明文写入结果或日志。
 * 毕业设计演示足够使用；重启后端后记录清空。
 */
@Service
public class HistoryService {

    private static final String REDACTED = "[已脱敏]";
    private static final Set<String> SENSITIVE_KEYS = Set.of(
            "plaintext", "recovered", "secret", "password", "passwd", "pwd",
            "apikey", "api_key", "privatekey", "private_key", "masterkey", "master_key",
            "token", "accesstoken", "access_token", "refreshtoken", "refresh_token",
            "keymaterial", "key_material", "sessionkey", "session_key"
    );

    private final Deque<Map<String, Object>> history = new ConcurrentLinkedDeque<>();

    @Value("${abe.history.max-size:100}")
    private int maxSize;

    public Map<String, Object> save(Map<String, Object> request, Object response, long durationMs, boolean success) {
        Map<String, Object> record = new LinkedHashMap<>();
        record.put("id", System.currentTimeMillis() + "-" + history.size());
        record.put("time", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
        Object prompt = request == null ? "" : request.getOrDefault("prompt", request.get("question"));
        record.put("prompt", sanitizeString(TaskPrivacy.prompt(prompt == null ? "" : String.valueOf(prompt))));
        record.put("plugin", request == null ? "auto" : request.getOrDefault("plugin", "auto"));
        record.put("model", request == null ? null : request.get("model"));
        record.put("userId", request == null ? null : request.get("userId"));
        record.put("success", success);
        record.put("durationMs", durationMs);
        record.put("request", sanitize(request));
        record.put("response", sanitize(response));
        record.put("redacted", true);

        history.addFirst(record);
        while (history.size() > maxSize) {
            history.removeLast();
        }
        return record;
    }

    public List<Map<String, Object>> list() {
        return new ArrayList<>(history);
    }

    public void clear() {
        history.clear();
    }

    @SuppressWarnings("unchecked")
    private Object sanitize(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Map<?, ?> map) {
            Map<String, Object> copy = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                String key = String.valueOf(entry.getKey());
                if ("execution".equals(key) && entry.getValue() instanceof Map<?, ?> execution) {
                    copy.put(key, TaskPrivacy.execution(execution));
                } else if (List.of("prompt", "question", "requirement").contains(key) && entry.getValue() instanceof String text) {
                    copy.put(key, sanitizeString(TaskPrivacy.prompt(text)));
                } else if (SENSITIVE_KEYS.contains(key.toLowerCase(Locale.ROOT))) {
                    copy.put(key, REDACTED);
                } else {
                    copy.put(key, sanitize(entry.getValue()));
                }
            }
            return copy;
        }
        if (value instanceof List<?> list) {
            List<Object> copy = new ArrayList<>();
            for (Object item : list) {
                copy.add(sanitize(item));
            }
            return copy;
        }
        if (value instanceof String text) {
            return sanitizeString(text);
        }
        return value;
    }

    private String sanitizeString(String text) {
        if (text == null || text.isEmpty()) {
            return text;
        }
        return text
                .replaceAll("sk-[A-Za-z0-9_-]{8,}", "[REDACTED]")
                .replaceAll("(?i)(plaintext|recovered)\\s*[:=]\\s*[^\\s,;\"}]+", "$1=" + REDACTED);
    }
}
