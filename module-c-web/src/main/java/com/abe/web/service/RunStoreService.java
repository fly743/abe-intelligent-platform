package com.abe.web.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 一次 Harness 多插件联动运行（runId）的快照存储。
 *
 * 插件向这里写入标准化阶段结果，React 工作台按 runId 载入会话并继续操作，
 * 执行结果继续追加回同一个 runId 快照。
 */
@Service
public class RunStoreService {

    private static final String REDACTED = "[已脱敏]";
    private static final Set<String> SENSITIVE_KEYS = Set.of(
            "plaintext", "recovered", "secret", "password", "passwd", "pwd",
            "apikey", "api_key", "privatekey", "private_key", "masterkey", "master_key",
            "token", "accesstoken", "access_token", "refreshtoken", "refresh_token",
            "keymaterial", "key_material", "sessionkey", "session_key"
    );
    private final WorkbenchIdentity identity;

    public RunStoreService(WorkbenchIdentity identity) { this.identity = identity; }
    private static final DateTimeFormatter TIME_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final Map<String, Map<String, Object>> runs = new ConcurrentHashMap<>();
    private final List<String> order = Collections.synchronizedList(new ArrayList<>());

    @Value("${abe.runs.max-size:100}")
    private int maxSize;

    public synchronized Map<String, Object> create(String prompt, String origin) {
        WorkbenchIdentity.User user = identity.creator();
        String runId = newRunId();
        Map<String, Object> run = new LinkedHashMap<>();
        run.put("runId", runId);
        if (user != null) run.put("_owner", user.id());
        run.put("createdAt", LocalDateTime.now().format(TIME_FORMAT));
        run.put("updatedAt", run.get("createdAt"));
        run.put("origin", origin == null || origin.isBlank() ? "unknown" : origin);
        run.put("prompt", sanitizeString(prompt == null ? "" : prompt));
        run.put("status", "running");
        run.put("success", null);
        run.put("stage", "created");
        run.put("events", new ArrayList<Map<String, Object>>());
        runs.put(runId, run);
        order.add(runId);
        trim();
        return snapshot(run);
    }

    public synchronized Map<String, Object> ensure(String runId, String prompt, String origin) {
        WorkbenchIdentity.User user = identity.creator();
        Map<String, Object> existing = runs.get(runId == null ? "" : runId);
        if (existing == null) throw unavailable();
        authorize(existing, user);
        return snapshot(existing);
    }

    private void authorize(Map<String, Object> run, WorkbenchIdentity.User user) {
        Object owner = run.get("_owner");
        if (owner == null && user != null) run.put("_owner", user.id());
        else if (owner != null && (user == null || !owner.equals(user.id()))) throw unavailable();
    }

    private org.springframework.web.server.ResponseStatusException unavailable() {
        return new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.NOT_FOUND, "运行记录不存在、已过期或不属于当前账号");
    }

    public synchronized boolean belongsTo(String runId, String userId) {
        Map<String, Object> run = runs.get(runId == null ? "" : runId);
        return run != null && userId.equals(run.get("_owner"));
    }

    /** 保存一次 dispatch 的完整结果，供工作台按 runId 载入会话并继续操作。 */
    public synchronized Map<String, Object> saveDispatch(String runId, String prompt, String origin,
                                            Map<String, Object> result, boolean success, long durationMs) {
        Map<String, Object> existing = ensure(runId, prompt, origin);
        String safeId = String.valueOf(existing.get("runId"));
        Map<String, Object> run = runs.get(safeId);
        if (run == null) throw unavailable();
        String now = LocalDateTime.now().format(TIME_FORMAT);
        run.put("updatedAt", now);
        run.put("origin", origin == null || origin.isBlank() ? "unknown" : origin);
        run.put("prompt", sanitizeString(prompt == null ? "" : prompt));
        run.put("status", success ? "completed" : "failed");
        run.put("success", success);
        Object stage = result == null ? null : result.get("stage");
        run.put("stage", stage == null ? (success ? "completed" : "failed") : String.valueOf(stage));
        run.put("durationMs", durationMs);
        Object safeResult = sanitize(result);
        run.put("result", safeResult);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> turns = new ArrayList<>((List<Map<String, Object>>) run.getOrDefault("turns", List.of()));
        Map<String, Object> turn = new LinkedHashMap<>();
        turn.put("prompt", sanitizeString(prompt == null ? "" : prompt));
        turn.put("result", safeResult);
        turns.add(turn);
        if (turns.size() > 100) turns.remove(0);
        run.put("turns", turns);
        appendEventInternal(run, "dispatch",
                success ? "success" : "error",
                success ? "多插件联动已完成并写入运行快照" : "多插件联动失败，已保留错误快照",
                null);
        return snapshot(run);
    }

    /** QA / codegen / workbench 插件可追加自己的阶段事件，同一个 runId 会汇总到同一份快照。 */
    public synchronized Map<String, Object> appendEvent(String runId, String stage, String status, String detail, Object payload) {
        Map<String, Object> existing = ensure(runId, "", "plugin");
        String safeId = String.valueOf(existing.get("runId"));
        Map<String, Object> run = runs.get(safeId);
        if (run == null) {
            return existing;
        }
        Object payloadMap = sanitize(payload);
        appendEventInternal(run, stage, status, detail, payloadMap);
        if (payloadMap instanceof Map<?, ?> map) {
            mergeResult(run, map);
            if ("execution".equals(stage) && map.get("execution") instanceof Map<?, ?> execution) {
                @SuppressWarnings("unchecked")
                List<Map<String, Object>> turns = new ArrayList<>((List<Map<String, Object>>) run.getOrDefault("turns", List.of()));
                // 重试同一任务只更新回执，避免刷新后重复展示。
                turns.removeIf(turn -> turn.get("execution") instanceof Map<?, ?> old
                        && java.util.Objects.equals(old.get("taskId"), execution.get("taskId")));
                turns.add(Map.of("execution", TaskPrivacy.execution(execution)));
                if (turns.size() > 100) turns.remove(0);
                run.put("turns", turns);
            }
        }
        run.put("updatedAt", LocalDateTime.now().format(TIME_FORMAT));
        return snapshot(run);
    }

    public synchronized Map<String, Object> get(String runId) {
        WorkbenchIdentity.User user = identity.requireUser();
        String safeId = safeRunId(runId);
        if (safeId == null) {
            return null;
        }
        Map<String, Object> run = runs.get(safeId);
        if (run == null) throw unavailable();
        authorize(run, user);
        return snapshot(run);
    }

    public synchronized List<Map<String, Object>> list() {
        String userId = identity.requireUser().id();
        List<Map<String, Object>> items = new ArrayList<>();
        synchronized (order) {
            for (int index = order.size() - 1; index >= 0; index--) {
                Map<String, Object> run = runs.get(order.get(index));
                if (run != null && userId.equals(run.get("_owner"))) {
                    items.add(summary(run));
                }
            }
        }
        return items;
    }

    public synchronized void clear() {
        String userId = identity.requireUser().id();
        order.removeIf(id -> {
            if (!belongsTo(id, userId)) return false;
            runs.remove(id);
            return true;
        });
    }

    private void appendEventInternal(Map<String, Object> run, String stage, String status, String detail, Object payload) {
        Object rawEvents = run.get("events");
        List<Map<String, Object>> events;
        if (rawEvents instanceof List<?> list) {
            events = new ArrayList<>();
            for (Object item : list) {
                if (item instanceof Map<?, ?> map) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> cast = (Map<String, Object>) map;
                    events.add(cast);
                }
            }
        } else {
            events = new ArrayList<>();
        }
        Map<String, Object> event = new LinkedHashMap<>();
        event.put("stage", stage == null || stage.isBlank() ? "event" : stage);
        event.put("status", status == null || status.isBlank() ? "unknown" : status);
        event.put("detail", sanitizeString(detail == null ? "" : detail));
        event.put("time", LocalDateTime.now().format(TIME_FORMAT));
        if (payload != null) {
            event.put("payload", payload);
        }
        events.add(event);
        run.put("events", events);
    }

    private void mergeResult(Map<String, Object> run, Map<?, ?> payload) {
        Object current = run.get("result");
        Map<String, Object> merged = new LinkedHashMap<>();
        if (current instanceof Map<?, ?> map) {
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                merged.put(String.valueOf(entry.getKey()), entry.getValue());
            }
        }
        for (Map.Entry<?, ?> entry : payload.entrySet()) {
            String key = String.valueOf(entry.getKey());
            if ("qa".equals(key) || "plan".equals(key) || "codegen".equals(key)
                    || "execution".equals(key) || "execError".equals(key)
                    || "execClassification".equals(key) || "finishedAt".equals(key)
                    || "timeline".equals(key) || "stage".equals(key) || "requirement".equals(key)) {
                merged.put(key, entry.getValue());
            }
        }
        if (!merged.isEmpty()) {
            run.put("result", merged);
        }
    }

    private Map<String, Object> snapshot(Map<String, Object> run) {
        Map<String, Object> copy = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : run.entrySet()) {
            if (entry.getKey().startsWith("_")) continue;
            Object value = entry.getValue();
            if (value instanceof Map<?, ?> map) {
                copy.put(entry.getKey(), new LinkedHashMap<>(map));
            } else if (value instanceof List<?> list) {
                copy.put(entry.getKey(), new ArrayList<>(list));
            } else {
                copy.put(entry.getKey(), value);
            }
        }
        return copy;
    }

    private Map<String, Object> summary(Map<String, Object> run) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("runId", run.get("runId"));
        item.put("createdAt", run.get("createdAt"));
        item.put("updatedAt", run.get("updatedAt"));
        item.put("origin", run.get("origin"));
        item.put("prompt", run.get("prompt"));
        item.put("status", run.get("status"));
        item.put("success", run.get("success"));
        item.put("stage", run.get("stage"));
        item.put("durationMs", run.get("durationMs"));
        return item;
    }

    private void trim() {
        while (order.size() > Math.max(10, maxSize)) {
            String removed = order.remove(0);
            runs.remove(removed);
        }
    }

    private String newRunId() {
        return "run-" + java.util.UUID.randomUUID();
    }

    private String safeRunId(String runId) {
        if (runId == null) {
            return null;
        }
        String trimmed = runId.trim();
        if (trimmed.matches("[A-Za-z0-9_-]{4,80}")) {
            return trimmed;
        }
        return null;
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
