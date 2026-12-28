package com.abe.web.service;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.net.InetAddress;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.server.ResponseStatusException;

/** 通过 B 的真实会话核对身份；不采信请求体中的 userId。 */
@Service
public class WorkbenchIdentity {
    public record User(String id, String username) { }
    private final RestTemplate http;
    private static final String VERIFIED = WorkbenchIdentity.class.getName();
    @Value("${ABE_CODEGEN_BASE_URL:http://127.0.0.1:8081}")
    private String authBase;

    public WorkbenchIdentity(RestTemplate http) { this.http = http; }

    public User requireUser() {
        User user = creator();
        if (user == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录工作台");
        return user;
    }

    /** 仅本机无浏览器 Origin 的插件可创建待绑定入口，不能读取已绑定账号的数据。 */
    public User creator() {
        HttpServletRequest request = ((ServletRequestAttributes) RequestContextHolder.currentRequestAttributes()).getRequest();
        if (request.getAttribute(VERIFIED) instanceof User cached) return cached;
        String session = null;
        if (request.getCookies() != null) for (Cookie cookie : request.getCookies()) {
            if ("ABESESSION".equals(cookie.getName())) session = cookie.getValue();
        }
        if (session != null) {
            HttpHeaders headers = new HttpHeaders();
            headers.add(HttpHeaders.COOKIE, "ABESESSION=" + session);
            try {
                Map<?, ?> body = http.exchange(authBase + "/api/auth/me", HttpMethod.GET,
                        new HttpEntity<>(headers), Map.class).getBody();
                if (body == null || body.get("id") == null || !(body.get("username") instanceof String name) || name.isBlank()) {
                    throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "登录状态已失效，请重新登录");
                }
                User user = new User(String.valueOf(body.get("id")), name);
                request.setAttribute(VERIFIED, user);
                return user;
            } catch (HttpClientErrorException failure) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "登录状态已失效，请重新登录");
            } catch (RestClientException failure) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "暂时无法核对登录状态，请稍后重试");
            }
        }
        String plugin = request.getHeader("X-ABE-Plugin");
        if (plugin != null && !plugin.isBlank() && request.getHeader("Origin") == null) {
            try {
                if (InetAddress.getByName(request.getRemoteAddr()).isLoopbackAddress()) return null;
            } catch (java.net.UnknownHostException ignored) { }
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录工作台");
    }
}
