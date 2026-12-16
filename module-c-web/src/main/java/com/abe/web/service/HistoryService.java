package com.abe.web.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedDeque;

/**
 * 内存历史记录。
 * 毕业设计演示足够使用；重启后端后记录清空。后续若要持久化，可替换为数据库表。
 */
@Service
public class HistoryService {

    private final Deque<Map<String, Object>> history = new ConcurrentLinkedDeque<>();

    @Value("${abe.history.max-size:100}")
    private int maxSize;

    public Map<String, Object> save(Map<String, Object> request, Object response, long durationMs, boolean success) {
        Map<String, Object> record = new LinkedHashMap<>();
        record.put("id", System.currentTimeMillis() + "-" + history.size());
        record.put("time", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
        record.put("prompt", request == null ? "" : request.getOrDefault("prompt", request.get("question")));
        record.put("plugin", request == null ? "auto" : request.getOrDefault("plugin", "auto"));
        record.put("model", request == null ? null : request.get("model"));
        record.put("userId", request == null ? null : request.get("userId"));
        record.put("success", success);
        record.put("durationMs", durationMs);
        record.put("request", request);
        record.put("response", response);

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
}
