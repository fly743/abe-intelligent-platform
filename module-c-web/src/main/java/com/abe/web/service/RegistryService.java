package com.abe.web.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 注册中心历史占位适配层。
 * 当前注册中心页面由 B 模块 /api/ca 属性/审批接口提供；
 * 本类仅保留 /api/registry 历史占位，默认关闭，避免请求不存在的 8083 服务。
 */
@Service
public class RegistryService {

    private final UpstreamService upstreamService;

    @Value("${abe.registry.legacy-enabled:false}")
    private boolean enabled;
    @Value("${plugin.registry.url:http://localhost:8083}")
    private String registryUrl;
    @Value("${plugin.registry.user-attributes-path:/api/registry/users/{userId}/attributes}")
    private String userAttributesPath;
    @Value("${plugin.registry.sign-path:/api/registry/sign}")
    private String signPath;
    @Value("${abe.registry.mock-enabled:false}")
    private boolean mockEnabled;

    public RegistryService(UpstreamService upstreamService) {
        this.upstreamService = upstreamService;
    }

    public Map<String, Object> getUserAttributes(String userId) {
        if (!enabled) {
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("available", false);
            result.put("enabled", false);
            result.put("userId", userId);
            result.put("source", "registry-center");
            result.put("message", "注册中心已由 B 模块 /api/ca 属性与审批接口提供，请使用 /api/ca/* 接口；当前历史占位接口未启用。");
            return result;
        }
        if (mockEnabled) {
            return mockUser(userId);
        }

        String path = userAttributesPath.replace("{userId}", userId == null ? "default" : userId);
        Object upstream = upstreamService.get(registryUrl + path);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("available", !(upstream instanceof Map<?, ?> map && Boolean.FALSE.equals(map.get("success"))));
        result.put("enabled", true);
        result.put("userId", userId);
        result.put("source", "registry-center");
        result.put("attributes", upstream);
        result.put("message", "已从注册中心获取用户属性");
        return result;
    }

    public Map<String, Object> signAttributes(String userId, Object attributes) {
        if (!enabled) {
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("available", false);
            result.put("enabled", false);
            result.put("userId", userId);
            result.put("source", "registry-center");
            result.put("message", "注册中心接口未启用；拿到组员接口后可在此接入统一签名。");
            return result;
        }
        if (mockEnabled) {
            Map<String, Object> result = mockUser(userId);
            result.put("signedToken", "MOCK-SIGNED-TOKEN-" + userId);
            result.put("message", "演示模式：仅用于界面预览，不能替代真实注册中心");
            return result;
        }

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("userId", userId);
        body.put("attributes", attributes);
        Object upstream = upstreamService.post(registryUrl + signPath, body);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("available", !(upstream instanceof Map<?, ?> map && Boolean.FALSE.equals(map.get("success"))));
        result.put("enabled", true);
        result.put("userId", userId);
        result.put("source", "registry-center");
        result.put("signedResult", upstream);
        result.put("message", "已请求注册中心统一签发属性");
        return result;
    }

    private Map<String, Object> mockUser(String userId) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("available", true);
        result.put("mock", true);
        result.put("enabled", true);
        result.put("userId", userId);
        result.put("source", "local-mock");
        result.put("attributes", List.of("student", "xidian"));
        result.put("signedToken", "MOCK-SIGNED-TOKEN-" + userId);
        result.put("message", "演示模式：仅用于界面预览，不能替代真实注册中心");
        return result;
    }
}
