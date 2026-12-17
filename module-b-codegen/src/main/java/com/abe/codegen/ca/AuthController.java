package com.abe.codegen.ca;

import com.abe.codegen.ca.entity.UserRole;
import java.security.Principal;
import java.util.Map;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final UserService users;
    public AuthController(UserService users) { this.users = users; }
    public record Registration(String username, String password) { }
    /** 为浏览器生成当前会话的 CSRF token，后续写请求通过请求头提交。 */
    @GetMapping("/csrf") public Map<String, String> csrf(CsrfToken token) {
        return Map.of("headerName", token.getHeaderName(), "token", token.getToken());
    }
    /** 公开注册入口只创建普通账号，客户端不能选择角色或初始属性。 */
    @PostMapping("/register") public UserService.View register(@RequestBody Registration request) {
        return users.register(request.username(), request.password(), UserRole.USER);
    }
    /** 返回当前登录用户的公开信息，工作台据此展示账号与角色。 */
    @GetMapping("/me") public UserService.View me(Principal principal) { return users.view(users.current(principal.getName())); }
}
