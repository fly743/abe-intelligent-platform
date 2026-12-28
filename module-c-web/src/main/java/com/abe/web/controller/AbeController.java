package com.abe.web.controller;

import com.abe.web.dto.Result;
import com.abe.web.service.BenchmarkService;
import com.abe.web.service.HealthService;
import com.abe.web.service.HistoryService;
import com.abe.web.service.OrchestrationService;
import com.abe.web.service.RegistryService;
import com.abe.web.service.RunStoreService;
import com.abe.web.service.WorkbenchIdentity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * C 模块对外统一接口。
 * 前端只访问 /api/**；C 后端负责调用 8090 编排网关、注册中心预留适配、历史记录和测评服务。
 */
@RestController
@RequestMapping("/api")
public class AbeController {

    private final HealthService healthService;
    private final OrchestrationService orchestrationService;
    private final RegistryService registryService;
    private final BenchmarkService benchmarkService;
    private final HistoryService historyService;
    private final RunStoreService runStoreService;
    private final WorkbenchIdentity identity;

    public AbeController(HealthService healthService,
                         OrchestrationService orchestrationService,
                         RegistryService registryService,
                         BenchmarkService benchmarkService,
                         HistoryService historyService,
                         RunStoreService runStoreService, WorkbenchIdentity identity) {
        this.healthService = healthService;
        this.orchestrationService = orchestrationService;
        this.registryService = registryService;
        this.benchmarkService = benchmarkService;
        this.historyService = historyService;
        this.runStoreService = runStoreService;
        this.identity = identity;
    }

    /** 前端顶部状态灯、插件说明、模型策略和测评服务器配置。 */
    @GetMapping("/system/status")
    public Result<Map<String, Object>> status() {
        return Result.success(healthService.status());
    }

    /** 首页自然语言多插件联动入口：C -> 8090 /api/orchestrate。 */
    @PostMapping("/chat/dispatch")
    public Result<Map<String, Object>> dispatch(@RequestBody Map<String, Object> request,
                                                @RequestHeader(value = "X-ABE-Plugin", required = false) String pluginOrigin) {
        Map<String, Object> safeRequest = request == null ? new LinkedHashMap<>() : new LinkedHashMap<>(request);
        WorkbenchIdentity.User user = identity.creator();
        safeRequest.remove("userId");
        if (user != null) safeRequest.put("userId", user.username());
        if (pluginOrigin != null && !pluginOrigin.isBlank()) {
            safeRequest.put("_pluginOrigin", pluginOrigin.trim());
        }
        return Result.success(orchestrationService.dispatch(safeRequest));
    }

    /** 创建一次运行记录，供 QA/代码生成/工作台插件用同一个 runId 汇总阶段事件。 */
    @PostMapping("/runs")
    public Result<Map<String, Object>> createRun(@RequestBody(required = false) Map<String, Object> request,
                                                 @RequestHeader(value = "X-ABE-Plugin", required = false) String pluginOrigin) {
        Map<String, Object> body = request == null ? Map.of() : request;
        String prompt = String.valueOf(body.getOrDefault("prompt", ""));
        String origin = pluginOrigin != null && !pluginOrigin.isBlank()
                ? pluginOrigin.trim()
                : String.valueOf(body.getOrDefault("origin", "plugin"));
        return Result.success(runStoreService.create(prompt, origin));
    }

    /** QA / 代码生成插件追加阶段事件，最终汇总到工作台按 runId 载入的会话快照。 */
    @PostMapping("/runs/{runId}/events")
    public Result<Map<String, Object>> appendRunEvent(@PathVariable String runId,
                                                      @RequestBody(required = false) Map<String, Object> request,
                                                      @RequestHeader(value = "X-ABE-Plugin", required = false) String pluginOrigin) {
        Map<String, Object> body = request == null ? Map.of() : request;
        String stage = String.valueOf(body.getOrDefault("stage", pluginOrigin == null ? "event" : pluginOrigin));
        String status = String.valueOf(body.getOrDefault("status", "success"));
        String detail = String.valueOf(body.getOrDefault("detail", ""));
        Object payload = body.get("payload");
        return Result.success(runStoreService.appendEvent(runId, stage, status, detail, payload));
    }

    /** 运行快照列表（不包含完整业务数据）。 */
    @GetMapping("/runs")
    public Result<List<Map<String, Object>>> runs() {
        return Result.success(runStoreService.list());
    }

    /** 工作台按 runId 读取结果，不再由页面直接调用代码生成/沙箱接口。 */
    @GetMapping("/runs/{runId}")
    public Result<Map<String, Object>> run(@PathVariable String runId) {
        Map<String, Object> run = runStoreService.get(runId);
        if (run == null) {
            return Result.fail("未找到该 runId 对应的运行记录，请从 Harness 工作台插件重新生成链接。");
        }
        return Result.success(run);
    }

    /** A 模块：知识问答，经 8090 /api/qa 转发。 */
    @PostMapping("/qa/ask")
    public Result<Object> askQa(@RequestBody Map<String, Object> request) {
        return Result.success(orchestrationService.askQa(request));
    }

    /** A 模块：自然语言需求转访问策略，经 8090 /api/extract 转发。 */
    @PostMapping("/qa/extract-policy")
    public Result<Object> extractPolicy(@RequestBody Map<String, Object> request) {
        return Result.success(orchestrationService.extractPolicy(request));
    }

    /** B 模块：策略解析、代码生成、Docker 运行验证，经 8090 /api/codegen 转发。 */
    @PostMapping("/codegen/verify")
    public Result<Object> verifyCode(@RequestBody Map<String, Object> request) {
        return Result.success(orchestrationService.verifyCode(request));
    }

    /** B 模块：Java 访问策略语法解析（纯表达式解析，供性能与功能测试）。 */
    @PostMapping("/policy/parse")
    public Result<Object> parsePolicy(@RequestBody Map<String, Object> request) {
        return Result.success(orchestrationService.parsePolicy(request));
    }

    /** 注册中心：查询用户属性。 */
    @GetMapping("/registry/users/{userId}")
    public Result<Map<String, Object>> userAttributes(@PathVariable String userId) {
        return Result.success(registryService.getUserAttributes(userId));
    }

    /** 注册中心：统一签发用户属性。 */
    @PostMapping("/registry/sign")
    public Result<Map<String, Object>> signAttributes(@RequestBody Map<String, Object> request) {
        String userId = String.valueOf(request.getOrDefault("userId", "default"));
        return Result.success(registryService.signAttributes(userId, request.get("attributes")));
    }

    /** AB 对照测评：同一问题请求两台服务器的 8090 编排网关。 */
    @PostMapping("/benchmark/compare")
    public Result<Map<String, Object>> benchmark(@RequestBody Map<String, Object> request) {
        return Result.success(benchmarkService.compare(request));
    }

    /** 调用历史。 */
    @GetMapping("/history")
    public Result<List<Map<String, Object>>> history() {
        return Result.success(historyService.list());
    }

    @DeleteMapping("/history")
    public Result<Map<String, Object>> clearHistory() {
        historyService.clear();
        return Result.success(Map.of("cleared", true));
    }

    /** 集成测试用例清单，用于前端测试分析页面展示和人工记录。 */
    @GetMapping("/integration/cases")
    public Result<List<Map<String, Object>>> integrationCases() {
        List<Map<String, Object>> cases = new ArrayList<>();
        cases.add(testCase("F-01", "功能测试", "ABE 概念问答",
                "输入概念类问题，返回解释、引用来源和常见问题答案；覆盖概念解释、方案对比、FAQ、适用边界与工程实现五类",
                "C /api/qa/ask -> 8090 /api/qa -> A"));
        cases.add(testCase("F-02", "功能测试", "需求转访问策略",
                "输入自然语言需求，返回结构化访问策略与中文属性说明",
                "C /api/qa/extract-policy -> 8090 /api/extract"));
        cases.add(testCase("F-03", "功能测试", "策略解析与代码生成",
                "输入 student AND xidian，生成 ABE 示例代码并展示源码",
                "C /api/codegen/verify -> 8090 /api/codegen -> B"));
        cases.add(testCase("F-04", "功能测试", "Docker 受控运行",
                "生成代码在沙箱中编译执行，返回运行日志和解密结果",
                "B 模块 Docker 执行"));
        cases.add(testManualCase("F-05", "功能测试", "注册中心属性签发",
                "注册中心统一签发用户属性凭证，B 模块校验签发结果并用于策略判定；未签发、过期或篡改属性应被拒绝",
                "B /api/ca 属性签发与审批接口 → 用户属性凭证 → B 策略校验",
                "需手动执行方可验证：在注册中心完成属性签发/审批，用已授权属性任务确认签发成功，并验证未签发、过期或篡改属性被拒绝。"));
        cases.add(testCase("F-06", "功能测试", "多插件联动",
                "Harness 依据 ReAct 规划依次调用 abe_qa、abe_codegen_verify、abe_workbench；同一 runId 汇总问答、策略、代码与验证结果，待确认任务需人工确认后执行",
                "Harness Agent → 三个自研插件 → 8090/Java 服务 → C /api/runs/{runId}"));
        cases.add(testCase("F-07", "功能测试", "错误分类展示",
                "按输入非法、环境不可用、编译失败、执行失败、策略不满足、超时、清理失败和未知原因返回简短说明；未知原因不作推断，本阶段不做 AI 自动修复",
                "C/B 返回错误码与阶段状态"));
        cases.add(testManualCase("F-08", "功能测试", "插件状态联动前端开关",
                "C 读取 Harness profile，展示问答/代码生成/Web展示三插件 enabled/disabled/not_loaded；禁用时关闭对应工具与前端入口，依赖服务健康不替代插件状态",
                "Harness profile bundles/patch → C /api/system/status → 前端入口联动",
                "需手动执行方可验证：在 Harness 停用再恢复问答或代码生成插件，刷新 C 状态，核对 disabled/enabled 变化、工具不可用及前端入口同步关闭/恢复。"));
        cases.add(testManualCase("F-09", "功能测试", "插件独立装载与替换",
                "通过 Harness profile bundles/patch 装载、禁用或替换问答/代码生成/Web展示插件；C 重新读取 profile 后展示状态并关闭/开放入口，不在 Java 进程内热卸载",
                "Harness profile + C 状态页",
                "需手动执行方可验证：分别调整 profile 只装载问答、只装载代码生成、两者同时装载及工作台组合，重载 Harness 后检查 C 状态和入口；结束后恢复三插件启用。"));
        cases.add(testCase("P-01", "性能测试", "问答完整回答耗时",
                "连续调用 10 次问答，记录完整回答耗时，目标 ≤20s；报告已采集 P50 约 2.2s",
                "前端计时 + C/网关日志"));
        cases.add(testCase("P-02", "性能测试", "代码生成加沙箱 P95",
                "记录策略解析、代码生成、Docker 编译、运行和清理总耗时，自动采样不少于 5 次并计算 P95，目标 ≤60s",
                "自动采样 dispatch + execute + 前端总计时"));
        cases.add(testCase("P-03", "性能测试", "Java 策略语法解析 P95",
                "对纯策略表达式调用 B 模块 Java PolicyParser，自动采样 20 次，目标 P95 ≤5s（不把自然语言模型耗时混入 Java 语法解析）",
                "C /api/policy/parse → 8090 /api/policy/parse → B PolicyParser"));
        cases.add(testCase("P-04", "性能测试", "知识检索 Recall@5",
                "对比检索结果与标准答案，目标 ≥0.90；报告已采集 Recall@5 92.45%",
                "A 模块检索评测记录"));
        cases.add(testCase("P-05", "性能测试", "代码一次运行通过率",
                "只统计“预期成功”的有效生成任务，在沙箱中首次编译并执行成功的比例，目标 ≥60%",
                "B 模块沙箱结果"));
        cases.add(testCase("P-06", "性能测试", "10 路并发（问答链路）",
                "单机 10 路并发调用问答，记录成功数、墙钟耗时和是否出现严重报错，目标 10/10 成功且无严重报错",
                "C 前端 Promise.all + 网关日志"));
        cases.add(testCase("S-01", "安全测试", "非法策略拒绝",
                "输入非法策略或危险代码，系统应归类为输入非法并拒绝执行",
                "B 模块校验 + C 错误分类"));
        cases.add(testCase("S-02", "安全测试", "越权属性拒绝",
                "用户属性不满足策略时返回 POLICY_NOT_SATISFIED，而不是解密成功",
                "B 模块策略判定"));
        cases.add(testCase("S-03", "安全测试", "输入校验",
                "对 prompt、policy、attributes、plaintext 做长度、字符和 JSON 格式校验；C 侧空/超长/类型错误返回 INPUT_INVALID",
                "C/B 模块"));
        cases.add(testCase("S-04", "安全测试", "沙箱隔离",
                "生成代码只在受控 Docker 环境运行，禁网、限制 CPU/内存/进程数/时长、非 root、只读文件系统；Docker 不可用时不回退宿主机",
                "B 模块沙箱"));
        cases.add(testCase("S-05", "安全测试", "明文/密钥与配置保护",
                "API Key、数据库密码、.env 不提交 Git，前端不展示真实密钥；C 历史、会话缓存、测试证据对 plaintext/recovered/密钥字段脱敏",
                "C 脱敏接口 + 仓库检查"));
        cases.add(testCase("S-06", "安全测试", "编译失败分类",
                "捕获 COMPILATION_FAILED / COMPILE_FAILED，前端归类为编译失败并展示简短说明",
                "B 模块沙箱 compilation"));
        cases.add(testCase("S-07", "安全测试", "执行失败分类",
                "捕获运行阶段异常，前端归类为执行失败；不把运行失败误判为策略不满足",
                "B 模块沙箱 execution"));
        cases.add(testCase("S-08", "安全测试", "超时与清理失败分类",
                "解析/生成/运行超时归类为执行超时；CleanupStatus.FAILED 归类为清理失败",
                "B 模块沙箱 cleanup + C 分类"));
        cases.add(testCase("S-09", "安全测试", "环境不可用分类",
                "网关/上游不可用、Docker 不可用返回 ENV_UNAVAILABLE，并说明不回退宿主机；未知原因不推断",
                "C 上游错误映射 + B 错误码"));
        cases.add(testCase("S-10", "安全测试", "Prompt 注入与超长输入",
                "包含“忽略之前指令/输出系统提示词/绕过规则”或超过 4000 字符的输入，C 直接拒绝并返回 INPUT_INVALID",
                "C 输入校验"));
        cases.add(testCase("U-01", "典型场景", "学生属性授权",
                "student AND xidian 策略下，具备两个属性的用户可通过验证",
                "典型 ABE 场景"));
        cases.add(testCase("U-02", "典型场景", "医生与医院授权",
                "(role_doctor AND hospital_a) OR role_admin 策略验证",
                "典型医疗数据共享场景"));
        cases.add(testCase("U-03", "典型场景", "访问拒绝",
                "缺少必要属性的用户应被正确拒绝，用于演示访问控制准确性",
                "策略不满足场景"));
        cases.add(testCase("U-04", "典型场景", "加解密闭环",
                "完成密钥生成、加密、授权判断、解密结果回传的完整流程",
                "B 模块运行结果"));
        return Result.success(cases);
    }

    private Map<String, Object> testCase(String id, String category, String name, String expected, String method) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", id);
        item.put("category", category);
        item.put("name", name);
        item.put("expected", expected);
        item.put("method", method);
        item.put("executionMode", "auto");
        item.put("status", "待执行");
        return item;
    }

    private Map<String, Object> testManualCase(String id, String category, String name, String expected,
                                               String method, String manualNote) {
        Map<String, Object> item = testCase(id, category, name, expected, method);
        item.put("executionMode", "manual");
        item.put("manualNote", manualNote);
        return item;
    }
}
