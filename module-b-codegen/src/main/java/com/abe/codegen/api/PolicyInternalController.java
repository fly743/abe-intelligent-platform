package com.abe.codegen.api;

import com.abe.codegen.policy.PolicyException;
import com.abe.codegen.policy.PolicyNode;
import com.abe.codegen.policy.PolicyParser;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Java 访问策略语法解析验证接口，仅供本机集成测试与内部服务调用。
 * 解析对象是纯策略表达式，不走自然语言模型调用。
 */
@RestController
@RequestMapping("/internal/policy")
public class PolicyInternalController {

    public record ParseRequest(String policy) { }

    @PostMapping("/parse")
    public Map<String, Object> parse(@RequestBody ParseRequest request) {
        if (request == null || request.policy() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "policy 不能为空");
        }
        long start = System.nanoTime();
        try {
            PolicyNode root = new PolicyParser().parse(request.policy());
            long durationNs = System.nanoTime() - start;
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("success", true);
            result.put("policy", request.policy());
            result.put("rootType", root.getClass().getSimpleName());
            result.put("durationMs", Math.max(1L, Math.round(durationNs / 1_000_000.0)));
            return result;
        } catch (PolicyException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        }
    }
}
