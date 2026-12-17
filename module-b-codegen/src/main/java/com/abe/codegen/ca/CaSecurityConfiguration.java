package com.abe.codegen.ca;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.*;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.util.matcher.RequestMatcher;

@Configuration(proxyBeanMethods = false)
public class CaSecurityConfiguration {
    /** 统一提供 BCrypt 密码哈希器，用于注册存储和登录核验。 */
    @Bean PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(); }
    /** 将数据库账号、密码哈希与角色转换为 Spring Security 的登录身份。 */
    @Bean UserDetailsService userDetailsService(UserService users) {
        return username -> {
            try {
                var u = users.current(username);
                return User.withUsername(u.getUsername()).password(u.getPasswordHash()).roles(u.getRole().name()).build();
            } catch (org.springframework.web.server.ResponseStatusException e) { throw new UsernameNotFoundException("账号不存在"); }
        };
    }
    private static void json(HttpServletResponse response, int status, String message) throws java.io.IOException {
        response.setStatus(status); response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"message\":\"" + message + "\"}");
    }
    /** 配置 Session 登录、退出、CSRF 校验与各接口的角色权限。
     * 只在 Web 服务中创建过滤器链，本地初始化命令不启动 HTTP 服务。 */
    @Bean
    @org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication
    SecurityFilterChain caSecurity(HttpSecurity http) throws Exception {
        RequestMatcher internal = request -> request.getServletPath().startsWith("/internal/");
        http.authorizeHttpRequests(auth -> auth
                .requestMatchers("/api/auth/csrf", "/api/auth/register", "/api/auth/login", "/error", "/actuator/health").permitAll()
                .requestMatchers("/internal/**").access((authentication, context) -> {
                    String ip = context.getRequest().getRemoteAddr();
                    return new org.springframework.security.authorization.AuthorizationDecision(
                            ip.equals("127.0.0.1") || ip.equals("0:0:0:0:0:0:0:1") || ip.equals("::1"));
                })
                .requestMatchers("/api/ca/admin/**").hasRole("ADMIN")
                .anyRequest().authenticated())
            .csrf(csrf -> csrf.ignoringRequestMatchers(internal))
            .requestCache(cache -> cache.disable())
            .formLogin(form -> form.loginProcessingUrl("/api/auth/login")
                .successHandler((req, res, auth) -> json(res, 200, "登录成功"))
                .failureHandler((req, res, error) -> json(res, 401, "用户名或密码错误")))
            .logout(logout -> logout.logoutUrl("/api/auth/logout").invalidateHttpSession(true).deleteCookies("ABESESSION")
                .logoutSuccessHandler((req, res, auth) -> json(res, 200, "已退出")))
            .exceptionHandling(errors -> errors
                .authenticationEntryPoint((req, res, error) -> json(res, 401, "请先登录"))
                .accessDeniedHandler((req, res, error) -> json(res, 403, "权限不足或 CSRF token 无效")));
        return http.build();
    }
}
