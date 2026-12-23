package com.abe.web.service;

import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;

import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 统一封装对 A、B、注册中心、编排网关和测评服务器的 HTTP 调用。
 * 上游异常不直接抛到前端，而是转成带 errorCode / failureStage 的结构化错误，方便分类展示。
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

        Throwable root = e;
        while (root.getCause() != null && root.getCause() != root) {
            root = root.getCause();
        }
        String rawMessage = e.getMessage() == null ? "" : e.getMessage();
        String lowerMessage = (rawMessage + " " + String.valueOf(root.getMessage())).toLowerCase(Locale.ROOT);
        boolean timeout = e instanceof SocketTimeoutException
                || root instanceof SocketTimeoutException
                || lowerMessage.contains("timed out")
                || lowerMessage.contains("timeout")
                || lowerMessage.contains("read time out");
        boolean connectionRefused = root instanceof ConnectException
                || lowerMessage.contains("connection refused")
                || lowerMessage.contains("failed to connect");

        String errorCode;
        String failureStage;
        String brief;
        int status = -1;

        if (e instanceof HttpStatusCodeException httpError) {
            status = httpError.getStatusCode().value();
            if (status == 400 || status == 415 || status == 422) {
                errorCode = "INPUT_INVALID";
                failureStage = "input";
                brief = "请求内容不合法，未进入执行。";
            } else if (status == 408 || status == 504) {
                errorCode = "TIMEOUT";
                failureStage = "upstream";
                brief = "上游处理超时。";
            } else {
                errorCode = "ENV_UNAVAILABLE";
                failureStage = "gateway";
                brief = "上游服务不可用（HTTP " + status + "）。";
            }
            body.put("message", "上游返回 HTTP " + status + "（" + httpError.getStatusText() + "）");
            body.put("httpStatus", status);
        } else if (timeout) {
            errorCode = "TIMEOUT";
            failureStage = "timeout";
            brief = "上游响应超时。";
            body.put("message", "上游响应超时：" + truncate(rawMessage, 240));
        } else {
            errorCode = "ENV_UNAVAILABLE";
            failureStage = "gateway";
            brief = connectionRefused ? "网关或上游服务连接被拒绝。" : "网关或上游服务不可用。";
            body.put("message", truncate(rawMessage, 300));
        }

        body.put("errorCode", errorCode);
        body.put("failureStage", failureStage);
        body.put("brief", brief);
        return body;
    }

    private String truncate(String value, int max) {
        if (value == null) {
            return "";
        }
        String text = value.replaceAll("\\s+", " ").trim();
        return text.length() <= max ? text : text.substring(0, max) + "…";
    }
}