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
 * 原始问题可能包含待加密内容，只允许所属账号访问。
 * plaintext / recovered 等结构化字段及密钥、密码、token 另外脱敏。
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

    private final WorkbenchIdentity identity;
    private final RunStoreService runs;
    public HistoryService(WorkbenchIdentity identity, RunStoreService runs) {
        this.identity = identity;
        this.runs = runs;
    }

    private final Deque<Map<String, Object>> history = new ConcurrentLinkedDeque<>();

    @Value("${abe.history.max-size:100}")
    private int maxSize;

    public synchronized Map<String, Object> save(Map<String, Object> request, Object response, long durationMs, boolean success) {
        WorkbenchIdentity.User user = identity.creator();
        Map<String, Object> record = new LinkedHashMap<>();
        record.put("id", System.currentTimeMillis() + "-" + history.size());
        record.put("time", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
        Object prompt = request == null ? "" : request.getOrDefault("prompt", request.get("question"));
        record.put("prompt", sanitizeString(prompt == null ? "" : String.valueOf(prompt)));
        record.put("plugin", request == null ? "auto" : request.getOrDefault("plugin", "auto"));
        record.put("model", request == null ? null : request.get("model"));
        record.put("userId", user == null ? null : user.username());
        if (user != null) record.put("_owner", user.id());
        if (response instanceof Map<?, ?> map) record.put("runId", map.get("runId"));
        record.put("success", success);
        record.put("durationMs", durationMs);
        record.put("request", sanitize(request));
        record.put("response", sanitize(response));
        record.put("redacted", true);

        history.addFirst(record);
        while (history.size() > maxSize) {
            history.removeLast();
        }
        return visible(record, user);
    }

    public synchronized List<Map<String, Object>> list() {
        WorkbenchIdentity.User user = identity.requireUser();
        List<Map<String, Object>> result = new ArrayList<>();
        for (Map<String, Object> record : history) if (owned(record, user)) result.add(visible(record, user));
        return result;
    }

    public synchronized void clear() {
        WorkbenchIdentity.User user = identity.requireUser();
        history.removeIf(record -> owned(record, user));
    }

    private boolean owned(Map<String, Object> record, WorkbenchIdentity.User user) {
        Object owner = record.get("_owner");
        return user.id().equals(owner) || (owner == null && runs.belongsTo((String) record.get("runId"), user.id()));
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> visible(Map<String, Object> record, WorkbenchIdentity.User user) {
        Map<String, Object> copy = new LinkedHashMap<>(record);
        copy.remove("_owner");
        if (user != null) {
            copy.put("userId", user.username());
            if (copy.get("request") instanceof Map<?, ?> request) {
                Map<String, Object> body = new LinkedHashMap<>((Map<String, Object>) request);
                body.put("userId", user.username());
                copy.put("request", body);
            }
        }
        return copy;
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
                    copy.put(key, sanitizeString(text));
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
                .replaceAll("(?i)(password|passwd|api_key|token|private_key|master_key)\\s*[:=]\\s*[^\\s,;\"}]+", "$1=" + REDACTED);
    }
}
