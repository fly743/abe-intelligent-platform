package com.abe.web.service;

import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 统一封装对 A、B、注册中心、编排网关和测评服务器的 HTTP 调用。
 * 上游异常不直接抛到前端，而是转成结构化错误，方便页面展示和联调。
 */
@Service
public class UpstreamService {

    private final RestTemplate restTemplate;

    public UpstreamService(RestTemplate restTemplate) {
        this.restTemplate = restTemplate;
    }

    public Object get(String url) {
        try {
            return restTemplate.getForObject(url, Object.class);
        } catch (Exception e) {
            return errorBody(url, e);
        }
    }

    public Object post(String url, Object body) {
        try {
            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            HttpEntity<Object> entity = new HttpEntity<>(body, headers);
            return restTemplate.postForObject(url, entity, Object.class);
        } catch (Exception e) {
            return errorBody(url, e);
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> postMap(String url, Object body) {
        Object result = post(url, body);
        if (result instanceof Map<?, ?> map) {
            return (Map<String, Object>) map;
        }
        Map<String, Object> wrapper = new LinkedHashMap<>();
        wrapper.put("success", true);
        wrapper.put("data", result);
        return wrapper;
    }

    private Map<String, Object> errorBody(String url, Exception e) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("success", false);
        body.put("upstreamUrl", url);
        body.put("upstreamError", e.getClass().getSimpleName());
        body.put("message", e.getMessage());
        return body;
    }
}
