package com.abe.web.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 注册中心适配层。
 * 团队 README 未列出独立注册中心模块，因此默认 abe.registry.enabled=false。
 * 组员提供真实接口后，只需要修改 application.properties 和本类中的 HTTP 路径。
 */
@Service
public class RegistryService {

    private final UpstreamService upstreamService;

    @Value("${abe.registry.enabled:false}")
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
            result.put("message", "注册中心模块尚未在团队 README 中提供；当前为标准预留点位，不阻塞 A/B/D 联调。");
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
