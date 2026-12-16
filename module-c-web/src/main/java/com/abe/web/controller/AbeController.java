package com.abe.web.controller;

import com.abe.web.dto.Result;
import com.abe.web.service.BenchmarkService;
import com.abe.web.service.HealthService;
import com.abe.web.service.HistoryService;
import com.abe.web.service.OrchestrationService;
import com.abe.web.service.RegistryService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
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

    public AbeController(HealthService healthService,
                         OrchestrationService orchestrationService,
                         RegistryService registryService,
                         BenchmarkService benchmarkService,
                         HistoryService historyService) {
        this.healthService = healthService;
        this.orchestrationService = orchestrationService;
        this.registryService = registryService;
        this.benchmarkService = benchmarkService;
        this.historyService = historyService;
    }

    /** 前端顶部状态灯、插件说明、模型策略和测评服务器配置。 */
    @GetMapping("/system/status")
    public Result<Map<String, Object>> status() {
        return Result.success(healthService.status());
    }

    /** 首页自然语言多插件联动入口：C -> 8090 /api/orchestrate。 */
    @PostMapping("/chat/dispatch")
    public Result<Map<String, Object>> dispatch(@RequestBody Map<String, Object> request) {
        return Result.success(orchestrationService.dispatch(request));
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
        cases.add(testCase("F-01", "功能测试", "ABE 概念问答", "输入 CP-ABE 概念问题，返回解释、引用来源和常见问题答案", "C /api/qa/ask -> 8090 /api/qa -> A"));
        cases.add(testCase("F-02", "功能测试", "需求转访问策略", "输入自然语言需求，返回结构化访问策略", "C /api/qa/extract-policy -> 8090 /api/extract"));
        cases.add(testCase("F-03", "功能测试", "策略解析与代码生成", "输入 student AND xidian，生成 ABE 示例代码", "C /api/codegen/verify -> 8090 /api/codegen -> B"));
        cases.add(testCase("F-04", "功能测试", "Docker 受控运行", "生成代码在沙箱中编译执行，返回运行日志和解密结果", "B 模块 Docker 执行"));
        cases.add(testCase("F-05", "功能测试", "注册中心属性签发", "查询并签发用户属性，B 模块使用可信属性进行策略校验", "注册中心接口（待 8090 网关接入）"));
        cases.add(testCase("F-06", "功能测试", "多插件联动", "自然语言请求依次完成问答、策略解析、属性获取和代码验证", "C /api/chat/dispatch -> 8090 /api/orchestrate"));
        cases.add(testCase("P-01", "性能测试", "单轮问答耗时", "记录 A 模块问答响应时间，连续执行 10 次并统计平均值", "前端计时 + C/网关日志"));
        cases.add(testCase("P-02", "性能测试", "代码生成验证耗时", "记录策略解析、代码生成、Docker 编译和执行总耗时", "B 模块返回 durationMs"));
        cases.add(testCase("P-03", "性能测试", "全链路耗时", "记录需求解析到代码验证完成的端到端耗时，目标约 4~6 秒", "C 模块 timeline / 网关 totalMs"));
        cases.add(testCase("P-04", "性能测试", "AB 服务器对照", "同一问题分别请求两台服务器，比较成功率、耗时和回答完整度", "/api/benchmark/compare"));
        cases.add(testCase("S-01", "安全测试", "非法策略拒绝", "输入非法策略或危险代码，系统应拒绝执行并返回错误分析", "B 模块校验"));
        cases.add(testCase("S-02", "安全测试", "越权属性拒绝", "用户属性不满足策略时返回 POLICY_NOT_SATISFIED，而不是解密成功", "B 模块策略判定"));
        cases.add(testCase("S-03", "安全测试", "输入校验", "对 policy、attributes、plaintext 做长度、字符和 JSON 格式校验", "C/B 模块"));
        cases.add(testCase("S-04", "安全测试", "沙箱隔离", "生成代码只在受控 Docker 环境运行，限制网络、文件和执行时间", "B 模块沙箱"));
        cases.add(testCase("S-05", "安全测试", "密钥与配置保护", "API Key、数据库密码、.env 不提交 Git，前端不展示真实密钥", "仓库检查"));
        cases.add(testCase("U-01", "典型场景", "学生属性授权", "student AND xidian 策略下，具备两个属性的用户可通过验证", "典型 ABE 场景"));
        cases.add(testCase("U-02", "典型场景", "医生与医院授权", "(role_doctor AND hospital_a) OR role_admin 策略验证", "典型医疗数据共享场景"));
        cases.add(testCase("U-03", "典型场景", "访问拒绝", "缺少必要属性的用户应被正确拒绝，用于演示访问控制准确性", "策略不满足场景"));
        cases.add(testCase("U-04", "典型场景", "加解密闭环", "完成密钥生成、加密、授权判断、解密结果回传的完整流程", "B 模块运行结果"));
        return Result.success(cases);
    }

    private Map<String, Object> testCase(String id, String category, String name, String expected, String method) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", id);
        item.put("category", category);
        item.put("name", name);
        item.put("expected", expected);
        item.put("method", method);
        item.put("status", "待执行");
        return item;
    }
}
