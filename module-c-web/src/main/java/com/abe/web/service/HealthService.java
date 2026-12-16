package com.abe.web.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 插件健康探测。
 * C 模块不再分别直连 A/B，而是统一请求 Node 编排网关的 GET /api/health。
 * 网关会返回 gateway、rag、codegen 三部分状态，C 只负责转换成前端卡片结构。
 */
@Service
public class HealthService {

    private final UpstreamService upstreamService;

    @Value("${plugin.gateway.url:http://localhost:8090}")
    private String gatewayUrl;
    @Value("${plugin.gateway.health-path:/api/health}")
    private String gatewayHealthPath;

    @Value("${abe.registry.enabled:false}")
    private boolean registryEnabled;

    @Value("${abe.model.provider:gpt}")
    private String modelProvider;
    @Value("${abe.model.name:gpt-4o-mini}")
    private String modelName;
    @Value("${abe.model.route-mode:backend-config}")
    private String modelRouteMode;

    @Value("${abe.benchmark.server1.name:服务器A}")
    private String server1Name;
    @Value("${abe.benchmark.server1.url:http://localhost:8090}")
    private String server1Url;
    @Value("${abe.benchmark.server2.name:服务器B}")
    private String server2Name;
    @Value("${abe.benchmark.server2.url:http://192.168.1.100:8090}")
    private String server2Url;

    public HealthService(UpstreamService upstreamService) {
        this.upstreamService = upstreamService;
    }

    public Map<String, Object> status() {
        long start = System.currentTimeMillis();
        Map<String, Object> gatewayHealth = fetchGatewayHealth();
        long gatewayLatency = System.currentTimeMillis() - start;

        boolean gatewayOnline = gatewayHealth != null;
        Map<String, Object> rag = asMap(gatewayHealth == null ? null : gatewayHealth.get("rag"));
        Map<String, Object> codegen = asMap(gatewayHealth == null ? null : gatewayHealth.get("codegen"));

        boolean ragOnline = gatewayOnline && isRagOnline(rag);
        boolean codegenOnline = gatewayOnline && isCodegenOnline(codegen);

        List<Map<String, Object>> plugins = new ArrayList<>();
        plugins.add(plugin("ORCH", "多插件编排网关",
                "统一接收 C 模块请求，并转发到 A 知识问答、B 代码生成服务",
                gatewayUrl + gatewayHealthPath, gatewayOnline,
                gatewayOnline ? 200 : 0, gatewayLatency,
                gatewayOnline ? null : "无法连接 8090 编排网关，请先启动 orchestrator/server.mjs"));

        plugins.add(plugin("A", "ABE 知识问答 / RAG 插件",
                "ABE 原理问答、方案对比、FAQ、引用检索、需求转访问策略",
                gatewayUrl + gatewayHealthPath, ragOnline,
                ragOnline ? 200 : 503, null,
                ragOnline ? null : ragError(rag, "网关已在线，但 A/RAG 服务不可用")));

        plugins.add(plugin("B", "ABE 代码生成与验证插件",
                "策略解析、属性校验、密钥/加密/解密代码生成、Docker 受控运行与错误分析",
                gatewayUrl + gatewayHealthPath, codegenOnline,
                codegenOnline ? 200 : 503, null,
                codegenOnline ? null : codegenError(codegen, "网关已在线，但 B/CodeGen 服务不可用")));

        if (registryEnabled) {
            plugins.add(plugin("REG", "用户属性注册中心",
                    "统一签发和管理用户属性；当前需由 8090 网关增加注册中心转发路由",
                    gatewayUrl + gatewayHealthPath, false, 0, null,
                    "8090 网关当前未提供注册中心健康路由，暂不直接探测 8083"));
        }

        long online = plugins.stream().filter(p -> Boolean.TRUE.equals(p.get("reachable"))).count();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("generatedAt", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
        result.put("overallOnline", online);
        result.put("pluginCount", plugins.size());
        result.put("plugins", plugins);
        result.put("gatewayOnly", true);
        result.put("gatewayUrl", gatewayUrl);
        result.put("gatewayHealth", gatewayHealth);

        Map<String, Object> model = new LinkedHashMap<>();
        model.put("provider", modelProvider);
        model.put("name", modelName);
        model.put("routeMode", modelRouteMode);
        model.put("note", "模型在 A/D 集成服务或编排层配置，前端不提供模型切换按钮");
        result.put("model", model);

        Map<String, Object> benchmark = new LinkedHashMap<>();
        benchmark.put("server1", Map.of("name", server1Name, "url", server1Url));
        benchmark.put("server2", Map.of("name", server2Name, "url", server2Url));
        result.put("benchmark", benchmark);
        return result;
    }

    private Map<String, Object> fetchGatewayHealth() {
        Object response = upstreamService.get(gatewayUrl + gatewayHealthPath);
        if (!(response instanceof Map<?, ?> map)) {
            return null;
        }
        // UpstreamService 连接失败时会返回 success=false + upstreamError。
        if (Boolean.FALSE.equals(map.get("success")) && map.containsKey("upstreamError")) {
            return null;
        }
        return asMap(response);
    }

    private boolean isRagOnline(Map<String, Object> rag) {
        if (rag == null || rag.isEmpty()) {
            return false;
        }
        Object status = rag.get("status");
        if ("DOWN".equalsIgnoreCase(String.valueOf(status))) {
            return false;
        }
        return !rag.containsKey("error") || rag.get("error") == null;
    }

    private boolean isCodegenOnline(Map<String, Object> codegen) {
        return codegen != null && Boolean.TRUE.equals(codegen.get("reachable"));
    }

    private String ragError(Map<String, Object> rag, String fallback) {
        if (rag != null && rag.get("error") != null) {
            return String.valueOf(rag.get("error"));
        }
        return fallback;
    }

    private String codegenError(Map<String, Object> codegen, String fallback) {
        if (codegen != null && codegen.get("error") != null) {
            return String.valueOf(codegen.get("error"));
        }
        return fallback;
    }

    private Map<String, Object> plugin(String key, String name, String description, String probeUrl,
                                       boolean reachable, int httpStatus, Long latencyMs, String error) {
        Map<String, Object> plugin = new LinkedHashMap<>();
        plugin.put("key", key);
        plugin.put("name", name);
        plugin.put("description", description);
        plugin.put("baseUrl", gatewayUrl);
        plugin.put("probeUrl", probeUrl);
        plugin.put("reachable", reachable);
        plugin.put("status", reachable ? "online" : "offline");
        plugin.put("httpStatus", httpStatus);
        plugin.put("latencyMs", latencyMs);
        plugin.put("error", error);
        return plugin;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> asMap(Object value) {
        if (value instanceof Map<?, ?> map) {
            return (Map<String, Object>) map;
        }
        return null;
    }
}
