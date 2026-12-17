package com.abe.web.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * C 模块核心调度服务。
 * 统一调用团队已有的 Node 编排网关：
 *   POST /api/orchestrate  自然语言一键联动
 *   POST /api/qa           单独知识问答
 *   POST /api/extract      需求转访问策略
 *   POST /api/codegen      单独代码生成与验证
 * C 后端不再直连 8080/8081，避免端口和转发逻辑分散。
 */
@Service
public class OrchestrationService {

    private final UpstreamService upstreamService;
    private final HistoryService historyService;

    @Value("${plugin.gateway.url:http://localhost:8090}")
    private String gatewayUrl;
    @Value("${plugin.gateway.orchestrate-path:/api/orchestrate}")
    private String orchestratePath;
    @Value("${plugin.gateway.qa-path:/api/qa}")
    private String qaPath;
    @Value("${plugin.gateway.extract-path:/api/extract}")
    private String extractPath;
    @Value("${plugin.gateway.codegen-path:/api/codegen}")
    private String codegenPath;

    @Value("${abe.model.provider:gpt}")
    private String modelProvider;
    @Value("${abe.model.name:gpt-4o-mini}")
    private String modelName;

    public OrchestrationService(UpstreamService upstreamService, HistoryService historyService) {
        this.upstreamService = upstreamService;
        this.historyService = historyService;
    }

    /** 将首页需求转给网关；待确认任务只返回给当前请求，不进入公共历史。 */
    public Map<String, Object> dispatch(Map<String, Object> request) {
        long start = System.currentTimeMillis();
        String prompt = str(request.get("prompt"), str(request.get("question"), ""));
        request.put("prompt", prompt);
        request.put("question", prompt);
        request.put("requirement", str(request.get("requirement"), prompt));
        request.putIfAbsent("model", modelName);
        request.put("modelProvider", modelProvider);
        request.put("source", "module-c-web");

        Object upstream = upstreamService.post(gatewayUrl + orchestratePath, request);
        Map<String, Object> upstreamMap = asMap(upstream);

        boolean transportOk = !isTransportError(upstream);
        boolean stageError = upstreamMap != null && "error".equals(String.valueOf(upstreamMap.get("stage")));
        boolean success = transportOk && !stageError;

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("success", success);
        result.put("source", "node-orchestrator");
        result.put("gatewayUrl", gatewayUrl + orchestratePath);
        result.put("gatewayResponse", upstream);
        result.put("model", modelInfo());

        if (upstreamMap != null) {
            result.put("stage", upstreamMap.get("stage"));
            result.put("plan", upstreamMap.get("plan"));
            result.put("questions", upstreamMap.get("questions"));
            result.put("qa", upstreamMap.get("qa"));
            result.put("codegen", upstreamMap.get("codegen"));
            result.put("totalMs", upstreamMap.get("totalMs"));
        }

        List<Map<String, Object>> timeline = new ArrayList<>();
        timeline.add(step("接收自然语言需求", "success", prompt));
        timeline.add(step("调用 8090 编排网关", transportOk ? "success" : "error", gatewayUrl + orchestratePath));
        if (!transportOk) {
            timeline.add(step("网关连接失败", "error", "请确认 orchestrator 已启动，且 8090 端口未被占用"));
        } else if (stageError) {
            timeline.add(step("网关解析需求失败", "error", String.valueOf(upstreamMap.get("error"))));
        } else {
            timeline.add(step("汇总 A/B 结果", "success", "查看知识问答及待确认任务"));
        }
        result.put("timeline", timeline);

        long duration = System.currentTimeMillis() - start;
        result.put("durationMs", duration);
        Map<String, Object> codegen = asMap(result.get("codegen"));
        if (codegen == null || codegen.get("task") == null) {
            historyService.save(request, result, duration, success);
        }
        return result;
    }

    public Object askQa(Map<String, Object> request) {
        String question = str(request.get("question"), str(request.get("prompt"), ""));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("question", question);
        body.put("topK", request.getOrDefault("topK", 5));
        return upstreamService.post(gatewayUrl + qaPath, body);
    }

    public Object extractPolicy(Map<String, Object> request) {
        String requirement = str(request.get("requirement"), str(request.get("prompt"), ""));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("requirement", requirement);
        return upstreamService.post(gatewayUrl + extractPath, body);
    }

    public Object verifyCode(Map<String, Object> request) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("policy", request.getOrDefault("policy", ""));
        body.put("attributes", request.getOrDefault("attributes", List.of()));
        body.put("plaintext", request.getOrDefault("plaintext", "demo"));
        return upstreamService.post(gatewayUrl + codegenPath, body);
    }

    private boolean isTransportError(Object response) {
        if (response instanceof Map<?, ?> map) {
            return Boolean.FALSE.equals(map.get("success")) && map.containsKey("upstreamError");
        }
        return false;
    }

    private Map<String, Object> modelInfo() {
        Map<String, Object> model = new LinkedHashMap<>();
        model.put("provider", modelProvider);
        model.put("name", modelName);
        model.put("routeMode", "backend-config");
        model.put("note", "前端不提供模型切换按钮，模型由 A/D 集成服务或编排层统一配置");
        return model;
    }

    private Map<String, Object> step(String step, String status, String detail) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("step", step);
        item.put("status", status);
        item.put("detail", detail);
        return item;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> asMap(Object value) {
        if (value instanceof Map<?, ?> map) {
            return (Map<String, Object>) map;
        }
        return null;
    }

    private String str(Object value, String defaultValue) {
        return value == null ? defaultValue : String.valueOf(value);
    }
}
