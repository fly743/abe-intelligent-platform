package com.abe.web.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 插件健康探测。
 * C 模块不直接探测 B，而是统一请求 Node 编排网关的 GET /api/health。
 * 网关返回 gateway、rag、codegen，以及可选的 model / deepseek / plugins 状态；
 * C 负责转换成前端卡片、功能开关、DeepSeek 模型插件关闭态和错误分类口径。
 */
@Service
public class HealthService {

    private final UpstreamService upstreamService;
    private final HarnessPluginService harnessPluginService;

    @Value("${plugin.gateway.url:http://localhost:8090}")
    private String gatewayUrl;
    @Value("${plugin.gateway.health-path:/api/health}")
    private String gatewayHealthPath;

    @Value("${abe.registry.enabled:true}")
    private boolean registryEnabled;

    @Value("${abe.model.provider:deepseek}")
    private String modelProvider;
    @Value("${abe.model.name:DeepSeek}")
    private String modelName;
    @Value("${abe.model.route-mode:harness}")
    private String modelRouteMode;
    @Value("${abe.model.enabled:true}")
    private boolean modelConfigEnabled;
    @Value("${abe.model.probe-enabled:true}")
    private boolean modelProbeEnabled;
    @Value("${abe.model.harness-host:127.0.0.1}")
    private String harnessHost;
    @Value("${abe.model.harness-port:3080}")
    private int harnessPort;
    @Value("${abe.model.harness-timeout-ms:800}")
    private int harnessProbeTimeoutMs;

    @Value("${abe.benchmark.server1.name:服务器A}")
    private String server1Name;
    @Value("${abe.benchmark.server1.url:http://localhost:8090}")
    private String server1Url;
    @Value("${abe.benchmark.server2.name:服务器B}")
    private String server2Name;
    @Value("${abe.benchmark.server2.url:http://192.168.1.100:8090}")
    private String server2Url;

    public HealthService(UpstreamService upstreamService, HarnessPluginService harnessPluginService) {
        this.upstreamService = upstreamService;
        this.harnessPluginService = harnessPluginService;
    }

    public Map<String, Object> status() {
        long start = System.currentTimeMillis();
        Map<String, Object> gatewayHealth = fetchGatewayHealth();
        long gatewayLatency = System.currentTimeMillis() - start;

        boolean gatewayOnline = gatewayHealth != null;
        Map<String, Object> rag = firstMap(gatewayHealth, "rag", "qa", "abe-rag", "abe-qa");
        Map<String, Object> codegen = firstMap(gatewayHealth, "codegen", "abe-codegen");
        Map<String, Object> ragPlugin = findPluginEntry(gatewayHealth, "rag", "abe-rag", "abe-qa", "qa");
        Map<String, Object> codegenPlugin = findPluginEntry(gatewayHealth, "codegen", "abe-codegen");
        Map<String, Object> modelHealth = firstMap(gatewayHealth, "model", "deepseek", "llm", "modelPlugin");
        Map<String, Object> modelPlugin = findPluginEntry(gatewayHealth, "model", "deepseek", "llm", "harness-model");

        Map<String, Object> ragSignal = mergeMaps(rag, ragPlugin);
        Map<String, Object> codegenSignal = mergeMaps(codegen, codegenPlugin);
        Map<String, Object> modelSignal = mergeMaps(modelHealth, modelPlugin);
        boolean hasModelSignal = (modelHealth != null && !modelHealth.isEmpty()) || modelPlugin != null;

        boolean ragEnabled = upstreamEnabled(rag) && upstreamEnabled(ragPlugin);
        boolean ragOnline = gatewayOnline && ragEnabled && isRagOnline(ragSignal);
        boolean codegenEnabled = upstreamEnabled(codegen) && upstreamEnabled(codegenPlugin);
        boolean codegenOnline = gatewayOnline && codegenEnabled && isCodegenOnline(codegenSignal);
        // 注册中心属性由 B 模块 /api/ca 提供；B 可达即视为注册中心在线。
        boolean registryOnline = gatewayOnline && registryEnabled && codegenOnline;
        // 插件在线/离线只由上游健康状态或 Harness 端口探测决定；
        // abe.model.enabled 是 C 工作台侧的模型调用开关，不再覆盖模型插件状态。
        boolean modelDisabledByUpstream = !upstreamEnabled(modelHealth)
                || !upstreamEnabled(modelPlugin)
                || isModelDisabled(modelSignal);
        boolean modelPluginEnabled = !modelDisabledByUpstream;
        boolean harnessReachable = false;
        if (!hasModelSignal && modelProbeEnabled) {
            harnessReachable = probeHarness();
        }
        boolean modelOnline;
        String modelStateSource;
        if (hasModelSignal) {
            modelOnline = gatewayOnline && modelPluginEnabled && isModelOnline(modelSignal);
            modelStateSource = "gateway-health";
        } else if (modelProbeEnabled) {
            // 8090 未返回模型状态时，直接探测 Harness 端口；Harness 未启动则显示离线。
            modelOnline = gatewayOnline && modelPluginEnabled && harnessReachable;
            modelStateSource = "harness-tcp-probe";
        } else {
            modelOnline = false;
            modelStateSource = "probe-disabled";
        }
        Boolean modelLoaded = modelSignal == null ? null : firstBoolean(modelSignal, "loaded");
        if (modelLoaded == null) {
            modelLoaded = modelPluginEnabled && modelOnline;
        }
        String modelError = null;
        if (!modelOnline) {
            if (modelDisabledByUpstream) {
                modelError = "上游健康接口报告 DeepSeek 模型插件已关闭";
            } else if (hasModelSignal) {
                modelError = "DeepSeek 模型插件离线，网关健康接口未报告可用";
            } else if (modelProbeEnabled) {
                modelError = "Harness 未启动或 " + harnessHost + ":" + harnessPort + " 不可达";
            } else {
                modelError = "未配置 Harness 探测且上游未报告模型状态";
            }
        }

        List<Map<String, Object>> plugins = new ArrayList<>();
        plugins.add(plugin("ORCH", "多插件编排网关",
                "统一接收 C 模块请求，并转发到 A 知识问答、B 代码生成服务",
                "dispatch", "联动工作台", true, gatewayOnline,
                gatewayOnline ? 200 : 0, gatewayLatency,
                gatewayOnline ? null : "无法连接 8090 编排网关，请先启动 orchestrator/server.mjs",
                gatewayOnline, "c-probe"));

        plugins.add(plugin("A", "ABE 知识问答 / RAG 插件",
                "ABE 原理问答、方案对比、FAQ、引用检索、需求转访问策略",
                "qa", "知识问答与策略解析", ragEnabled, ragOnline,
                ragOnline ? 200 : ragEnabled ? 503 : 0, null,
                ragOnline ? null : ragError(ragSignal, "网关已在线，但 A/RAG 服务不可用"),
                ragOnline, ragPlugin == null ? "gateway-health" : "gateway-plugins"));

        plugins.add(plugin("B", "ABE 代码生成与验证插件",
                "策略解析、属性校验、密钥/加密/解密代码生成、Docker 受控运行与错误分类",
                "codegen", "代码生成与沙箱验证", codegenEnabled, codegenOnline,
                codegenOnline ? 200 : codegenEnabled ? 503 : 0, null,
                codegenOnline ? null : codegenError(codegenSignal, "网关已在线，但 B/CodeGen 服务不可用"),
                codegenOnline, codegenPlugin == null ? "gateway-health" : "gateway-plugins"));

        plugins.add(plugin("REG", "用户属性注册中心",
                "统一签发和管理用户属性；C 的注册中心页面通过 B 模块 /api/ca 属性与审批接口提供",
                "registry", "属性签发与校验", registryEnabled, registryOnline,
                registryOnline ? 200 : registryEnabled ? 503 : 0, null,
                registryOnline ? null : (registryEnabled ? "注册中心依赖的 B/CA 服务不可用" : "注册中心插件未在当前配置中启用"),
                registryOnline, "gateway-health"));

        plugins.add(plugin("MODEL", "DeepSeek 模型插件（Harness）",
                "负责模型问答、策略解析与代码生成；插件在线状态由上游健康信号或 Harness 端口探测决定，C 的 abe.model.enabled 只控制工作台是否允许调用",
                "model", "DeepSeek 模型推理", modelPluginEnabled, modelOnline,
                modelOnline ? 200 : modelPluginEnabled ? 503 : 0, null,
                modelError,
                modelLoaded, modelStateSource));

        long online = plugins.stream().filter(p -> Boolean.TRUE.equals(p.get("reachable"))).count();
        long disabled = plugins.stream().filter(p -> "disabled".equals(p.get("displayState"))).count();
        long offline = plugins.stream().filter(p -> "offline".equals(p.get("displayState"))).count();

        Map<String, Object> harnessPlugins = harnessPluginService.status();

        Map<String, Object> features = new LinkedHashMap<>();
        features.put("dispatch", gatewayOnline);
        features.put("qa", ragOnline);
        features.put("codegen", codegenOnline);
        features.put("registry", registryOnline);
        features.put("model", modelOnline);
        // C 工作台的实际调用能力 = 插件在线 && 工作台模型开关开启
        features.put("modelWorkbench", modelOnline && modelConfigEnabled);

        // Harness 自研插件状态与依赖服务状态分开：只有 profile 中的插件状态控制
        // 对应工具和前端入口；“依赖服务在线”不能替代“Harness 插件已启用”。
        Object harnessPluginList = harnessPlugins.get("plugins");
        if (harnessPluginList instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Map<?, ?> raw) {
                    Object feature = raw.get("feature");
                    Object enabled = raw.get("enabled");
                    if (feature != null) {
                        features.put(String.valueOf(feature), Boolean.TRUE.equals(enabled));
                    }
                }
            }
        }
        features.put("harnessProfileAvailable", Boolean.TRUE.equals(harnessPlugins.get("available")));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("generatedAt", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
        result.put("overallOnline", online);
        result.put("offlineCount", offline);
        result.put("disabledCount", disabled);
        result.put("pluginCount", plugins.size());
        result.put("plugins", plugins);
        result.put("harnessPlugins", harnessPlugins);
        result.put("harnessPluginCount", 3);
        result.put("harnessPluginEnabledCount", countEnabledHarnessPlugins(harnessPlugins));
        result.put("features", features);
        result.put("gatewayOnly", false);
        result.put("gatewayUrl", gatewayUrl);
        result.put("gatewayHealth", gatewayHealth);

        Map<String, Object> model = new LinkedHashMap<>();
        model.put("provider", modelProvider);
        model.put("name", modelName);
        model.put("routeMode", modelRouteMode);
        model.put("enabled", modelPluginEnabled);
        model.put("loaded", modelLoaded);
        model.put("online", modelOnline);
        model.put("displayState", !modelPluginEnabled ? "disabled" : modelOnline ? "online" : "offline");
        model.put("statusLabel", !modelPluginEnabled ? "已关闭" : modelOnline ? "在线" : "离线");
        model.put("status", !modelPluginEnabled ? "disabled" : modelOnline ? "online" : "offline");
        model.put("stateSource", modelStateSource);
        model.put("probeEnabled", modelProbeEnabled);
        model.put("harnessHost", harnessHost);
        model.put("harnessPort", harnessPort);
        model.put("workbenchEnabled", modelConfigEnabled);
        model.put("workbenchAvailable", modelConfigEnabled && modelOnline);
        model.put("workbenchState", !modelConfigEnabled ? "disabled" : modelOnline ? "available" : "unavailable");
        model.put("workbenchLabel", modelConfigEnabled ? "已启用" : "已关闭");
        model.put("workbenchNote", modelConfigEnabled
                ? "C 工作台模型调用开关已启用，实际可用性由 DeepSeek 插件在线状态决定。"
                : "C 工作台已通过 abe.model.enabled=false 禁用模型调用入口；该开关不改变 Harness 插件在线/离线状态。");
        model.put("note", "插件状态只由上游健康信号或 Harness 端口探测决定：优先读取 8090 /api/health 中的 model / deepseek / llm 或 plugins 状态；"
                + "上游未提供该字段时，直接探测 Harness 端口（" + harnessHost + ":" + harnessPort
                + "），不可达显示离线，可达显示在线；上游明确报告插件关闭时才显示“已关闭”。"
                + "abe.model.enabled=false 仅关闭 C 工作台的模型调用入口，不再改变插件在线状态。");
        result.put("model", model);

        result.put("performanceTargets", performanceTargets());
        result.put("errorCategories", errorCategories());
        result.put("requirementAlignment", requirementAlignment());

        Map<String, Object> benchmark = new LinkedHashMap<>();
        benchmark.put("server1", Map.of("name", server1Name, "url", server1Url));
        benchmark.put("server2", Map.of("name", server2Name, "url", server2Url));
        result.put("benchmark", benchmark);
        return result;
    }

    private long countEnabledHarnessPlugins(Map<String, Object> harnessPlugins) {
        Object list = harnessPlugins == null ? null : harnessPlugins.get("plugins");
        if (!(list instanceof List<?> items)) {
            return 0;
        }
        return items.stream()
                .filter(Map.class::isInstance)
                .map(Map.class::cast)
                .filter(item -> "enabled".equals(String.valueOf(item.get("state"))))
                .count();
    }

    private Map<String, Object> performanceTargets() {
        Map<String, Object> targets = new LinkedHashMap<>();
        targets.put("qaFirstTokenMs", 3000);
        targets.put("qaAnswerMs", 20000);
        targets.put("codegenSandboxP95Ms", 60000);
        targets.put("policyParseP95Ms", 5000);
        targets.put("firstRunPassRate", 0.60);
        targets.put("recallAt5", 0.90);
        targets.put("concurrentUsers", 10);
        targets.put("recallAt5Measured", 0.9245);
        targets.put("qaAnswerP50Ms", 2200);
        targets.put("qaFirstTokenCollected", false);
        targets.put("codegenEvaluated", false);
        targets.put("note", "选题报告已采集：Recall@5 92.45%、完整回答 P50 约 2.2s；"
                + "问答首字耗时需 A/网关提供首字埋点或流式返回；"
                + "B 模块代码生成时延、P95、一次运行通过率和 10 路并发尚未完成评测。");
        return targets;
    }

    private List<Map<String, Object>> errorCategories() {
        List<Map<String, Object>> categories = new ArrayList<>();
        categories.add(errorCategory("INPUT_INVALID", "输入非法",
                "请求格式、策略表达式、属性列表、明文长度或字符校验失败，未进入执行",
                "请求内容不合法，未进入执行。"));
        categories.add(errorCategory("ENV_UNAVAILABLE", "环境不可用",
                "编排网关、A/B 服务、Docker 或资源层不可用；Docker 不可用时不回退宿主机",
                "网关、依赖服务或 Docker 环境不可用。"));
        categories.add(errorCategory("COMPILE_FAILED", "编译失败",
                "沙箱编译阶段返回失败（兼容 COMPILATION_FAILED / COMPILE_FAILED）",
                "生成代码未通过编译。"));
        categories.add(errorCategory("EXECUTION_FAILED", "执行失败",
                "代码已编译通过，但运行阶段抛出异常或未得到预期结果",
                "编译通过，但运行阶段失败。"));
        categories.add(errorCategory("POLICY_NOT_SATISFIED", "策略不满足",
                "用户属性不满足访问策略（兼容 POLICY_NOT_SATISFIED / REJECTED）",
                "用户属性不满足访问策略，授权拒绝。"));
        categories.add(errorCategory("TIMEOUT", "执行超时",
                "策略解析、代码生成、沙箱编译、运行或等待响应超过设定时限",
                "处理超过设定时限。"));
        categories.add(errorCategory("CLEANUP_FAILED", "清理失败",
                "容器、临时文件或资源清理阶段失败",
                "容器或临时资源清理失败。"));
        categories.add(errorCategory("UNKNOWN", "未知原因",
                "未返回明确错误码或可识别状态时不推断原因；本阶段不开发 AI 自动修复",
                "信息不足，不作原因推断。"));
        return categories;
    }

    private Map<String, Object> errorCategory(String code, String label, String rule, String brief) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("code", code);
        item.put("label", label);
        item.put("rule", rule);
        item.put("brief", brief);
        return item;
    }

    private List<Map<String, Object>> requirementAlignment() {
        List<Map<String, Object>> rows = new ArrayList<>();
        rows.add(alignment("功能要求 4 · 错误分类", "已实现（C 侧）",
                "前端按 errorCode/category/errorType/failureStage 和 B 阶段状态分类，覆盖 7 类 + UNKNOWN；"
                        + "未知原因不推断，不提供 AI 自动修复。B 若暂无统一 errorCode，C 兼容 COMPILATION_FAILED、"
                        + "POLICY_NOT_SATISFIED 等枚举与有限明确短语。"));
        rows.add(alignment("功能要求 7 · Web 业务信息与插件开关", "已实现（C 侧，按 Harness profile 联动）",
                "展示问答、引用、策略树、属性、生成源码、加解密流程、编译/运行/清理阶段与验证结果；"
                        + "C 后端读取 Harness profile 的 abe-qa / abe-codegen / abe-workbench 启用清单，三个插件状态同步关闭侧栏、工作台及对应功能入口；"
                        + "A/B/8090 服务健康单独展示，不再冒充 Harness 插件状态；工作台通过 Harness 插件链接带入 runId，载入会话后可继续提问、确认执行并查看结果。"));
        rows.add(alignment("2.4 性能目标", "部分支持（依赖上游埋点/评测）",
                "C 页面展示全部目标并测完整回答、策略解析、问答 10 路并发；Recall@5 引用报告已采集值 92.45%；"
                        + "问答首字 ≤3s 需 A/网关返回 firstTokenMs/ttftMs；B 的 P95、一次运行通过率和 10 路并发待 B 评测。"));
        rows.add(alignment("2.3-5 · 问答五类与可核验引用", "C 展示；内容由 A 提供",
                "工作台提供概念解释、方案对比、常见问题、适用边界、工程实现五类示例；"
                        + "引用列表与章节直接来自 A/RAG 返回，C 不伪造引用。"));
        rows.add(alignment("2.3-1/2/3 · 策略解析、固定模板与沙箱", "C 展示；能力由 B/D 提供",
                "C 展示策略表达式及策略树、源码、加密/解密结果、编译/运行/清理状态；"
                        + "不修改 B 的业务逻辑与沙箱实现。"));
        rows.add(alignment("2.5 · 安全与可靠性", "C 侧已做脱敏与输入防护",
                "C 历史记录、会话缓存和测试证据对 plaintext/recovered/密钥类字段脱敏；增加长度与 Prompt 注入拦截；"
                        + "Docker 无网/资源限制/不回退宿主机需由 B/沙箱保证。"));
        rows.add(alignment("3.2-7 · 前端技术路线", "已按备选方案收口（React 工作台）",
                "实际采用 React + Vite 工作台作为备选展示端：读取 Harness profile 插件状态并控制入口，由 Harness 工作台插件链接带入 runId；"
                        + "进入工作台后可继续输入、确认执行与查看结果，未带 runId 的直接访问只显示从 Harness 进入的引导。"));
        rows.add(alignment("3.2-2 · B 接口契约", "需与组员确认或调整报告",
                "当前 C 经 8090 /api/codegen 调 B 的 /internal/ca/tasks 生成待确认任务，随后执行需要人工确认的 CA 任务；"
                        + "选题报告写的是复用 /internal/codegen/verify 且不额外建设任务接口，需要统一实现或口径。"));
        rows.add(alignment("3.2-1 · 插件注册/注销/替换", "C 读取 profile 展示状态；生命周期由 Harness 负责",
                "C 不实现进程内热卸载；插件 scope、profile bundles/patch 与替换测试由 Harness 配置完成，"
                        + "C 读取 profile 的 package.json 与 patch 文件展示 loaded/enabled/disabled/not_loaded，并据此控制入口。"));
        rows.add(alignment("3.2-2 · 禁止绕过 Harness 调 Java 业务", "C 侧已收口；CA 人工确认保留认证链路",
                "Harness 是正式入口：问答、策略解析、代码生成由自研插件发起并经 8090 调用，工作台插件返回带 runId 的链接；"
                        + "C 工作台进入后继续操作，执行结果写回同一 runId。B 的待执行 CA 任务仍需已登录用户在 B 的 CSRF 会话内人工确认执行 /api/ca/tasks/{id}/execute，该确认流属于认证/CA 任务链路。"));
        return rows;
    }

    private Map<String, Object> alignment(String requirement, String status, String note) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("requirement", requirement);
        item.put("status", status);
        item.put("note", note);
        return item;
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
        String status = firstString(rag, "displayState", "status", "state");
        if (status != null) {
            String value = status.toLowerCase(Locale.ROOT);
            if ("down".equals(value) || "offline".equals(value) || "error".equals(value) || "disabled".equals(value)) {
                return false;
            }
        }
        Boolean reachable = firstBoolean(rag, "reachable", "online");
        if (Boolean.FALSE.equals(reachable)) {
            return false;
        }
        Object error = rag.get("error");
        return error == null || String.valueOf(error).isBlank() || "null".equalsIgnoreCase(String.valueOf(error));
    }

    private boolean isCodegenOnline(Map<String, Object> codegen) {
        if (codegen == null || codegen.isEmpty()) {
            return false;
        }
        Boolean reachable = firstBoolean(codegen, "reachable", "online");
        if (Boolean.FALSE.equals(reachable)) {
            return false;
        }
        // 8090 /api/health 对 B 只探测根路径：只要收到 HTTP 响应（含根路径的 401/404）就返回 reachable=true。
        // 因此这里以 reachable 为准，不再把根路径的 401 误判为 B 离线；status<=0 或明确 down 才判离线。
        Object status = codegen.get("status");
        if (status instanceof Number number) {
            return number.intValue() > 0;
        }
        if (status != null) {
            String value = String.valueOf(status).trim().toLowerCase(Locale.ROOT);
            if (value.matches("\\d+")) {
                return Integer.parseInt(value) > 0;
            }
            if ("down".equals(value) || "error".equals(value) || "offline".equals(value) || "disabled".equals(value)) {
                return false;
            }
        }
        return Boolean.TRUE.equals(reachable) || codegen.containsKey("reachable") || codegen.containsKey("status");
    }

    private boolean probeHarness() {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(harnessHost, harnessPort), Math.max(100, harnessProbeTimeoutMs));
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    private boolean isModelDisabled(Map<String, Object> model) {
        if (model == null || model.isEmpty()) {
            return false;
        }
        Boolean enabled = firstBoolean(model, "enabled");
        if (Boolean.FALSE.equals(enabled)) {
            return true;
        }
        String status = firstString(model, "displayState", "status", "state");
        if (status == null) {
            return false;
        }
        String value = status.toLowerCase(Locale.ROOT);
        return "disabled".equals(value) || "off".equals(value) || "closed".equals(value);
    }

    private boolean isModelOnline(Map<String, Object> model) {
        if (model == null || model.isEmpty()) {
            return true;
        }
        Boolean reachable = firstBoolean(model, "reachable", "online");
        if (Boolean.FALSE.equals(reachable)) {
            return false;
        }
        Object error = model.get("error");
        if (error != null && !String.valueOf(error).isBlank() && !"null".equalsIgnoreCase(String.valueOf(error))) {
            return false;
        }
        String status = firstString(model, "displayState", "status", "state");
        if (status != null) {
            String value = status.toLowerCase(Locale.ROOT);
            if ("down".equals(value) || "offline".equals(value) || "error".equals(value)
                    || "disabled".equals(value) || "off".equals(value) || "closed".equals(value)) {
                return false;
            }
            if (value.matches("\\d+")) {
                int code = Integer.parseInt(value);
                return code >= 200 && code < 300;
            }
        }
        return true;
    }

    private boolean upstreamEnabled(Map<String, Object> upstream) {
        if (upstream == null || upstream.isEmpty()) {
            return true;
        }
        if (upstream.containsKey("enabled")) {
            Boolean enabled = firstBoolean(upstream, "enabled");
            if (Boolean.FALSE.equals(enabled)) {
                return false;
            }
        }
        if (upstream.containsKey("loaded")) {
            Boolean loaded = firstBoolean(upstream, "loaded");
            if (Boolean.FALSE.equals(loaded)) {
                return false;
            }
        }
        String state = firstString(upstream, "displayState", "state", "status");
        if (state != null) {
            String value = state.toLowerCase(Locale.ROOT);
            if ("disabled".equals(value) || "off".equals(value) || "closed".equals(value)
                    || "unloaded".equals(value) || "not_loaded".equals(value) || "not-loaded".equals(value)) {
                return false;
            }
        }
        return true;
    }

    private String ragError(Map<String, Object> rag, String fallback) {
        if (rag != null && rag.get("error") != null) {
            return String.valueOf(rag.get("error"));
        }
        return fallback;
    }

    private String codegenError(Map<String, Object> codegen, String fallback) {
        if (codegen == null) {
            return fallback;
        }
        Object status = codegen.get("status");
        if (status != null && "401".equals(String.valueOf(status))) {
            return "B/CodeGen 健康探测返回 401：安全层拦截了 /internal/**，需在 B 侧放行或携带内部令牌";
        }
        Object error = codegen.get("error");
        if (error != null && !String.valueOf(error).isBlank()) {
            return String.valueOf(error);
        }
        return fallback;
    }

    private Map<String, Object> plugin(String key, String name, String description, String feature,
                                       String featureLabel, boolean enabled, boolean reachable,
                                       int httpStatus, Long latencyMs, String error,
                                       Boolean loaded, String stateSource) {
        String displayState = !enabled ? "disabled" : reachable ? "online" : "offline";
        String statusLabel = !enabled ? "已关闭" : reachable ? "在线" : "离线";

        Map<String, Object> plugin = new LinkedHashMap<>();
        plugin.put("key", key);
        plugin.put("name", name);
        plugin.put("description", description);
        plugin.put("feature", feature);
        plugin.put("featureLabel", featureLabel);
        plugin.put("enabled", enabled);
        plugin.put("loaded", loaded != null ? loaded : enabled);
        plugin.put("reachable", reachable);
        plugin.put("displayState", displayState);
        plugin.put("statusLabel", statusLabel);
        plugin.put("status", displayState);
        plugin.put("stateSource", stateSource);
        plugin.put("baseUrl", gatewayUrl);
        plugin.put("probeUrl", gatewayUrl + gatewayHealthPath);
        plugin.put("httpStatus", httpStatus);
        plugin.put("latencyMs", latencyMs);
        plugin.put("error", error);
        return plugin;
    }

    private Map<String, Object> firstMap(Map<String, Object> root, String... keys) {
        if (root == null) {
            return null;
        }
        for (String key : keys) {
            Map<String, Object> value = asMap(root.get(key));
            if (value != null) {
                return value;
            }
        }
        return null;
    }

    private Map<String, Object> findPluginEntry(Map<String, Object> health, String... aliases) {
        if (health == null) {
            return null;
        }
        Object plugins = health.get("plugins");
        if (plugins instanceof List<?> list) {
            for (Object item : list) {
                Map<String, Object> entry = asMap(item);
                if (entry != null && matchesAlias(entry, aliases)) {
                    return entry;
                }
            }
        }
        if (plugins instanceof Map<?, ?> rawMap) {
            Map<String, Object> map = asMap(rawMap);
            if (map != null) {
                for (String alias : aliases) {
                    Map<String, Object> entry = asMap(map.get(alias));
                    if (entry != null) {
                        return entry;
                    }
                }
                for (Object value : map.values()) {
                    Map<String, Object> entry = asMap(value);
                    if (entry != null && matchesAlias(entry, aliases)) {
                        return entry;
                    }
                }
            }
        }
        return null;
    }

    private boolean matchesAlias(Map<String, Object> entry, String... aliases) {
        String id = firstString(entry, "key", "id", "name", "plugin", "pluginId");
        if (id == null) {
            return false;
        }
        String lower = id.toLowerCase(Locale.ROOT);
        for (String alias : aliases) {
            String target = alias.toLowerCase(Locale.ROOT);
            if (lower.equals(target) || lower.contains(target)) {
                return true;
            }
        }
        return false;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> asMap(Object value) {
        if (value instanceof Map<?, ?> map) {
            return (Map<String, Object>) map;
        }
        return null;
    }

    private Map<String, Object> mergeMaps(Map<String, Object> first, Map<String, Object> second) {
        if (first == null && second == null) {
            return null;
        }
        Map<String, Object> merged = new LinkedHashMap<>();
        if (first != null) {
            merged.putAll(first);
        }
        if (second != null) {
            merged.putAll(second);
        }
        return merged;
    }

    private Boolean firstBoolean(Map<String, Object> map, String... keys) {
        if (map == null) {
            return null;
        }
        for (String key : keys) {
            if (!map.containsKey(key)) {
                continue;
            }
            Boolean value = asBoolean(map.get(key));
            if (value != null) {
                return value;
            }
        }
        return null;
    }

    private Boolean asBoolean(Object value) {
        if (value instanceof Boolean bool) {
            return bool;
        }
        if (value == null) {
            return null;
        }
        String text = String.valueOf(value).trim().toLowerCase(Locale.ROOT);
        if ("true".equals(text) || "1".equals(text) || "yes".equals(text) || "online".equals(text)) {
            return true;
        }
        if ("false".equals(text) || "0".equals(text) || "no".equals(text)
                || "offline".equals(text) || "disabled".equals(text) || "off".equals(text)) {
            return false;
        }
        return null;
    }

    private String firstString(Map<String, Object> map, String... keys) {
        if (map == null) {
            return null;
        }
        for (String key : keys) {
            Object value = map.get(key);
            if (value != null && !String.valueOf(value).isBlank() && !(value instanceof Map<?, ?>) && !(value instanceof List<?>)) {
                return String.valueOf(value).trim();
            }
        }
        return null;
    }
}