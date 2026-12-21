
package com.abe.web.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;

/**
 * AB 对照测评服务。
 * 同一问题分别请求两台服务器/两套 A 实例，记录成功率、耗时、回答长度和原始返回。
 */
@Service
public class BenchmarkService {

    private final UpstreamService upstreamService;

    @Value("${abe.benchmark.server1.name:服务器A}")
    private String server1Name;
    @Value("${abe.benchmark.server1.url:http://localhost:8090}")
    private String server1Url;
    @Value("${abe.benchmark.server2.name:服务器B}")
    private String server2Name;
    @Value("${abe.benchmark.server2.url:http://192.168.1.100:8090}")
    private String server2Url;
    @Value("${abe.benchmark.ask-path:/api/qa}")
    private String askPath;
    @Value("${abe.model.name:gpt-4o-mini}")
    private String modelName;

    public BenchmarkService(UpstreamService upstreamService) {
        this.upstreamService = upstreamService;
    }

    public Map<String, Object> compare(Map<String, Object> request) {
        String question = String.valueOf(request.getOrDefault("prompt", request.getOrDefault("question", "")));
        String model = String.valueOf(request.getOrDefault("model", modelName));

        List<Map<String, Object>> servers = List.of(
                server(server1Name, server1Url),
                server(server2Name, server2Url)
        );

        List<CompletableFuture<Map<String, Object>>> futures = new ArrayList<>();
        for (Map<String, Object> server : servers) {
            futures.add(CompletableFuture.supplyAsync(() -> callServer(server, question, model)));
        }

        List<Map<String, Object>> results = new ArrayList<>();
        for (CompletableFuture<Map<String, Object>> future : futures) {
            try {
                results.add(future.join());
            } catch (Exception e) {
                Map<String, Object> failed = new LinkedHashMap<>();
                failed.put("success", false);
                failed.put("error", e.getMessage());
                results.add(failed);
            }
        }

        long successCount = results.stream().filter(r -> Boolean.TRUE.equals(r.get("success"))).count();
        double avgLatency = results.stream()
                .filter(r -> r.get("durationMs") instanceof Number)
                .mapToLong(r -> ((Number) r.get("durationMs")).longValue())
                .average().orElse(0);

        String winner = "暂无有效结果";
        Map<String, Object> best = null;
        for (Map<String, Object> result : results) {
            if (Boolean.TRUE.equals(result.get("success"))) {
                if (best == null || ((Number) result.getOrDefault("durationMs", Long.MAX_VALUE)).longValue()
                        < ((Number) best.getOrDefault("durationMs", Long.MAX_VALUE)).longValue()) {
                    best = result;
                }
            }
        }
        if (best != null) {
            winner = String.valueOf(best.get("name"));
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("successCount", successCount);
        summary.put("serverCount", servers.size());
        summary.put("averageLatencyMs", Math.round(avgLatency));
        summary.put("winnerByLatency", winner);
        summary.put("note", "测评只做同题对照，不替代正式性能测试；第二台服务器需部署相同 A/编排服务。");

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("question", question);
        result.put("model", model);
        result.put("servers", results);
        result.put("summary", summary);
        return result;
    }

    private Map<String, Object> server(String name, String url) {
        Map<String, Object> server = new LinkedHashMap<>();
        server.put("name", name);
        server.put("url", url);
        return server;
    }

    private Map<String, Object> callServer(Map<String, Object> server, String question, String model) {
        String name = String.valueOf(server.get("name"));
        String url = String.valueOf(server.get("url"));
        long start = System.currentTimeMillis();

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("question", question);
        body.put("prompt", question);
        body.put("model", model);
        body.put("topK", 5);
        body.put("benchmark", true);

        Object response;
        try {
            response = upstreamService.post(url + askPath, body);
        } catch (RuntimeException ex) {
            Map<String, Object> failed = new LinkedHashMap<>();
            failed.put("name", name);
            failed.put("url", url);
            failed.put("success", false);
            failed.put("durationMs", System.currentTimeMillis() - start);
            failed.put("answer", "");
            failed.put("answerLength", 0);
            failed.put("error", ex.getMessage());
            return failed;
        }
        long duration = System.currentTimeMillis() - start;
        boolean success = !(response instanceof Map<?, ?> map && Boolean.FALSE.equals(map.get("success")));
        String answer = extractAnswer(response);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("name", name);
        result.put("url", url);
        result.put("success", success);
        result.put("durationMs", duration);
        result.put("answer", answer);
        result.put("answerLength", answer == null ? 0 : answer.length());
        result.put("rawResponse", response);
        if (!success) {
            result.put("error", response);
        }
        return result;
    }

    @SuppressWarnings("unchecked")
    private String extractAnswer(Object value) {
        if (value == null) {
            return "";
        }
        if (value instanceof String text) {
            return text;
        }
        if (value instanceof Map<?, ?> map) {
            String[] keys = {"answer", "answerText", "content", "response", "result", "text", "message"};
            for (String key : keys) {
                Object item = map.get(key);
                if (item instanceof String text && !text.isBlank()) {
                    return text;
                }
            }
            for (Object item : map.values()) {
                String answer = extractAnswer(item);
                if (!answer.isBlank()) {
                    return answer;
                }
            }
        }
        if (value instanceof List<?> list) {
            for (Object item : list) {
                String answer = extractAnswer(item);
                if (!answer.isBlank()) {
                    return answer;
                }
            }
        }
        return "";
    }
}