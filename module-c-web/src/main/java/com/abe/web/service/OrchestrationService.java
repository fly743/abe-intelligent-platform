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

        // 兜底：编排网关把纯概念类问题判成 clarify 追问时，C 后端自动改走网关的 /api/qa（直通 A 模块 RAG），
        // 避免「解释/什么是/区别」这类问题始终得不到回答。只对明显的概念问答生效，不拦截生成代码/运行验证类需求。
        boolean fallbackToQa = false;
        Map<String, Object> fallbackQa = null;
        if (transportOk && !stageError && upstreamMap != null
                && "clarify".equals(String.valueOf(upstreamMap.get("stage")))
                && isConceptQuestion(prompt)) {
            Object qaResponse = askQaByGateway(prompt);
            Map<String, Object> qaMap = asMap(qaResponse);
            if (qaMap != null && !isTransportError(qaResponse) && qaMap.get("upstreamError") == null) {
                String answer = deepFindText(qaMap, List.of("answer", "answerText", "content", "response", "result", "text"), 0);
                if (!answer.isBlank()) {
                    fallbackQa = new LinkedHashMap<>();
                    fallbackQa.put("answer", answer);
                    List<Object> citations = deepFindList(qaMap, List.of("citations", "sources", "references"), 0);
                    if (!citations.isEmpty()) {
                        fallbackQa.put("citations", citations);
                    }
                    fallbackQa.put("source", "module-a-rag-via-gateway-qa");
                    fallbackQa.put("raw", qaResponse);
                    fallbackToQa = true;
                }
            }
        }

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

        if (fallbackToQa) {
            result.put("stage", "qa");
            result.put("plan", null);
            result.put("questions", List.of());
            result.put("qa", fallbackQa);
            result.put("routingFallback", "orchestrator-clarify-to-qa");
        }

        List<Map<String, Object>> timeline = new ArrayList<>();
        timeline.add(step("接收自然语言需求", "success", prompt));
        timeline.add(step("调用 8090 编排网关", transportOk ? "success" : "error", gatewayUrl + orchestratePath));
        if (!transportOk) {
            timeline.add(step("网关连接失败", "error", "请确认 orchestrator 已启动，且 8090 端口未被占用"));
        } else if (stageError) {
            timeline.add(step("网关解析需求失败", "error", String.valueOf(upstreamMap.get("error"))));
        } else if (fallbackToQa) {
            timeline.add(step("自动改走知识问答", "success", "编排网关要求澄清，C 后端已调用 " + gatewayUrl + qaPath + " 由 A 模块直接回答概念问题"));
            timeline.add(step("汇总 A/B 结果", "success", "概念问答结果已返回（A · ABE 知识问答）"));
        } else {
            timeline.add(step("汇总 A/B 结果", "success", "查看知识问答及待确认任务"));
        }
        result.put("timeline", timeline);

        long duration = System.currentTimeMillis() - start;
        result.put("durationMs", duration);
             // 所有请求都写入调用历史：包括带 codegen 待确认任务的联动请求（原先只记录无任务的概念问答）。
        historyService.save(request, result, duration, success);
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

    private Object askQaByGateway(String question) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("question", question);
        body.put("topK", 5);
        return upstreamService.post(gatewayUrl + qaPath, body);
    }

    /** 判断是否为纯概念/知识类问题：含问答特征词，且不含生成代码、运行验证等动作词。 */
    private boolean isConceptQuestion(String prompt) {
        if (prompt == null) {
            return false;
        }
        String text = prompt.trim().toLowerCase();
        if (text.isEmpty()) {
            return false;
        }
        String[] actionWords = {"生成", "代码", "写一段", "编写", "实现", "运行", "验证", "执行", "沙箱", "演示", "帮我写"};
        for (String word : actionWords) {
            if (text.contains(word)) {
                return false;
            }
        }
        String[] questionWords = {"什么", "区别", "差异", "原理", "解释", "为什么", "为何", "如何理解", "能否", "是否", "对比", "比较", "怎么"};
        for (String word : questionWords) {
            if (text.contains(word)) {
                return true;
            }
        }
        return false;
    }

    private String deepFindText(Object value, List<String> keys, int depth) {
        if (value == null || depth > 6) {
            return "";
        }
        if (value instanceof Map<?, ?> map) {
            for (String key : keys) {
                Object item = map.get(key);
                if (item instanceof String text && !text.isBlank()) {
                    return text;
                }
            }
            for (Object item : map.values()) {
                String found = deepFindText(item, keys, depth + 1);
                if (!found.isBlank()) {
                    return found;
                }
            }
        } else if (value instanceof List<?> list) {
            for (Object item : list) {
                String found = deepFindText(item, keys, depth + 1);
                if (!found.isBlank()) {
                    return found;
                }
            }
        }
        return "";
    }

    private List<Object> deepFindList(Object value, List<String> keys, int depth) {
        if (value == null || depth > 6) {
            return List.of();
        }
        if (value instanceof Map<?, ?> map) {
            for (String key : keys) {
                Object item = map.get(key);
                if (item instanceof List<?> list && !list.isEmpty()) {
                    return new ArrayList<>(list);
                }
            }
            for (Object item : map.values()) {
                List<Object> found = deepFindList(item, keys, depth + 1);
                if (!found.isEmpty()) {
                    return found;
                }
            }
        } else if (value instanceof List<?> list) {
            for (Object item : list) {
                List<Object> found = deepFindList(item, keys, depth + 1);
                if (!found.isEmpty()) {
                    return found;
                }
            }
        }
        return List.of();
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