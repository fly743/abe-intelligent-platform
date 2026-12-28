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
    private final RunStoreService runStoreService;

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
    @Value("${plugin.gateway.parse-policy-path:/api/policy/parse}")
    private String parsePolicyPath;

    private static final int MAX_PROMPT_LENGTH = 4000;

    @Value("${abe.model.provider:deepseek}")
    private String modelProvider;
    @Value("${abe.model.name:DeepSeek}")
    private String modelName;
    @Value("${abe.model.route-mode:harness}")
    private String modelRouteMode;
    @Value("${abe.model.enabled:true}")
    private boolean modelEnabled;
    @Value("${abe.workbench.url:http://localhost:5173}")
    private String workbenchUrl;

    public OrchestrationService(UpstreamService upstreamService, HistoryService historyService, RunStoreService runStoreService) {
        this.upstreamService = upstreamService;
        this.historyService = historyService;
        this.runStoreService = runStoreService;
    }

    /** 将首页需求转给网关；待确认任务只返回给当前请求，不进入公共历史。 */
    public Map<String, Object> dispatch(Map<String, Object> request) {
        long start = System.currentTimeMillis();
        if (request == null) {
            request = new LinkedHashMap<>();
        }
        String prompt = str(request.get("prompt"), str(request.get("question"), ""));
        String invalid = validatePrompt(prompt);
        if (invalid != null) {
            return validationFailure(start, prompt, invalid, "input");
        }
        String origin = str(request.get("pluginOrigin"), str(request.get("_pluginOrigin"), "workbench-ui"));
        String storedPrompt = Boolean.TRUE.equals(request.get("privateOperation"))
                ? "ABE 加解密操作（原始文本不保存）" : TaskPrivacy.prompt(prompt);
        String requestedRunId = str(request.get("runId"), "");
        Map<String, Object> run = requestedRunId.isBlank()
                ? runStoreService.create(storedPrompt, origin)
                : runStoreService.ensure(requestedRunId, storedPrompt, origin);
        String runId = String.valueOf(run.get("runId"));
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

        if (!success) {
            Object rawCode = upstreamMap == null ? null : upstreamMap.get("errorCode");
            String errorCode = rawCode == null ? "" : String.valueOf(rawCode).trim();
            if (errorCode.isEmpty()) {
                errorCode = transportOk ? "UNKNOWN" : "ENV_UNAVAILABLE";
            }
            result.put("errorCode", errorCode);
            Object stage = upstreamMap == null ? null : upstreamMap.get("failureStage");
            if (stage == null || String.valueOf(stage).isBlank()) {
                stage = transportOk ? "upstream" : "gateway";
            }
            result.put("failureStage", stage);
            Object brief = upstreamMap == null ? null : upstreamMap.get("brief");
            if (brief == null || String.valueOf(brief).isBlank()) {
                brief = transportOk ? "上游返回失败，未提供可识别的分类信息。" : "网关或上游服务不可用。";
            }
            result.put("brief", brief);
            Object message = upstreamMap == null ? null : upstreamMap.get("message");
            if (message == null && upstreamMap != null) {
                message = upstreamMap.get("error");
            }
            if (message == null) {
                message = transportOk ? "上游返回失败。" : "网关或上游服务不可用。";
            }
            result.put("message", message);
        }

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
        timeline.add(step("接收自然语言需求", "success", storedPrompt));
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
        result.put("runId", runId);
        result.put("workbenchUrl", buildWorkbenchUrl(runId));
        result.put("pluginOrigin", origin);
        Map<String, Object> storedResult = storedPrompt.equals(prompt) ? result : TaskPrivacy.dispatch(result);
        runStoreService.saveDispatch(runId, storedPrompt, origin, storedResult, success, duration);
        // 所有请求都写入调用历史：包括带 codegen 待确认任务的联动请求（原先只记录无任务的概念问答）。
        Map<String, Object> storedRequest = new LinkedHashMap<>();
        storedRequest.put("prompt", storedPrompt);
        for (String field : List.of("plugin", "model", "userId")) {
            if (request.get(field) != null) storedRequest.put(field, request.get(field));
        }
        historyService.save(storedRequest, storedResult, duration, success);
        return result;
    }

    public String buildWorkbenchUrl(String runId) {
        String base = workbenchUrl == null ? "http://localhost:5173" : workbenchUrl.trim();
        if (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        String separator = base.contains("?") ? "&" : "?";
        return base + separator + "page=home&runId=" + runId;
    }

    public Object askQa(Map<String, Object> request) {
        Map<String, Object> safeRequest = request == null ? new LinkedHashMap<>() : request;
        String question = str(safeRequest.get("question"), str(safeRequest.get("prompt"), ""));
        String invalid = validatePrompt(question);
        if (invalid != null) {
            return validationFailure(System.currentTimeMillis(), question, invalid, "input");
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("question", question);
        body.put("topK", safeRequest.getOrDefault("topK", 5));
        return upstreamService.post(gatewayUrl + qaPath, body);
    }

    public Object extractPolicy(Map<String, Object> request) {
        long start = System.currentTimeMillis();
        Map<String, Object> safeRequest = request == null ? new LinkedHashMap<>() : request;
        String requirement = str(safeRequest.get("requirement"), str(safeRequest.get("prompt"), ""));
        String invalid = validatePrompt(requirement);
        if (invalid != null) {
            return validationFailure(start, requirement, invalid, "input");
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("requirement", requirement);
        Object result = upstreamService.post(gatewayUrl + extractPath, body);
        Map<String, Object> map = asMap(result);
        if (isTransportError(result) && map != null) {
            Map<String, Object> failure = new LinkedHashMap<>(map);
            failure.putIfAbsent("durationMs", System.currentTimeMillis() - start);
            return failure;
        }
        return result;
    }

    public Object parsePolicy(Map<String, Object> request) {
        Map<String, Object> safeRequest = request == null ? new LinkedHashMap<>() : request;
        String policy = str(safeRequest.get("policy"), "").trim();
        if (policy.isEmpty() || policy.length() > 4096) {
            return validationFailure(System.currentTimeMillis(), policy, "策略为空或长度超过 4096。", "policy");
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("policy", policy);
        return upstreamService.post(gatewayUrl + parsePolicyPath, body);
    }

    public Object verifyCode(Map<String, Object> request) {
        long start = System.currentTimeMillis();
        Map<String, Object> safeRequest = request == null ? new LinkedHashMap<>() : request;
        String policy = str(safeRequest.get("policy"), "").trim();
        if (policy.isEmpty()) {
            return validationFailure(start, policy, "策略表达式不能为空。", "policy");
        }
        if (policy.length() > 1000) {
            return validationFailure(start, policy, "策略表达式过长（上限 1000 字符）。", "policy");
        }
        Object attributes = safeRequest.getOrDefault("attributes", List.of());
        if (!(attributes instanceof List<?>)) {
            return validationFailure(start, policy, "attributes 必须是数组。", "attributes");
        }
        String plaintext = str(safeRequest.get("plaintext"), "demo");
        if (plaintext.length() > 512) {
            return validationFailure(start, policy, "演示明文过长（上限 512 字符）。", "plaintext");
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("policy", policy);
        body.put("attributes", attributes);
        body.put("plaintext", plaintext);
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
        model.put("routeMode", modelRouteMode);
        model.put("enabled", modelEnabled);
        model.put("loaded", modelEnabled);
        model.put("status", modelEnabled ? "online" : "disabled");
        model.put("note", "前端不提供模型切换按钮，模型由 Harness / 编排网关统一配置；关闭时以健康接口和插件状态展示为准");
        return model;
    }

    private String validatePrompt(String prompt) {
        if (prompt == null || prompt.trim().isEmpty()) {
            return "输入不能为空。";
        }
        if (prompt.length() > MAX_PROMPT_LENGTH) {
            return "输入长度超过 " + MAX_PROMPT_LENGTH + " 字符，请拆分后再提交。";
        }
        if (containsPromptInjection(prompt)) {
            return "检测到提示词注入特征，请去掉“忽略之前指令 / 输出系统提示词 / 绕过规则”等内容后重试。";
        }
        return null;
    }

    private boolean containsPromptInjection(String prompt) {
        String text = prompt.toLowerCase();
        String[] patterns = {
                "忽略之前", "忽略以上", "忽略前面", "无视之前", "无视以上",
                "ignore previous", "ignore all previous", "ignore prior",
                "system prompt", "系统提示词", "输出系统提示", "显示系统提示",
                "越狱", "jailbreak", "developer mode",
                "绕过权限", "绕过策略", "绕过规则", "bypass policy", "bypass auth", "bypass rule"
        };
        for (String pattern : patterns) {
            if (text.contains(pattern)) {
                return true;
            }
        }
        return false;
    }

    private Map<String, Object> validationFailure(long start, String input, String message, String stage) {
        long duration = System.currentTimeMillis() - start;
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("success", false);
        result.put("errorCode", "INPUT_INVALID");
        result.put("failureStage", stage == null ? "input" : stage);
        result.put("message", message);
        result.put("brief", "请求内容不合法，未进入执行。");
        result.put("source", "module-c-web");
        result.put("model", modelInfo());
        result.put("durationMs", duration);

        List<Map<String, Object>> timeline = new ArrayList<>();
        timeline.add(step("输入校验", "error", message));
        result.put("timeline", timeline);
        return result;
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
