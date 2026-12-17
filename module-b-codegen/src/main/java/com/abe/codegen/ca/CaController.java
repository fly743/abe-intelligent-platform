package com.abe.codegen.ca;

import java.security.Principal;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/ca")
public class CaController {
    private final UserService users;
    private final CaTaskService tasks;
    private final CaKeyService keys;
    public CaController(UserService users, CaTaskService tasks, CaKeyService keys) { this.users = users; this.tasks = tasks; this.keys = keys; }
    public record Grant(Long userId, List<String> attributes) { }
    public record Revoke(Long userId, String attribute) { }
    /** 查询当前登录用户已获授权的属性，忽略任何客户端身份声明。 */
    @GetMapping("/attributes/me") public List<String> attributes(Principal p) { return users.attributes(users.current(p.getName()).getId()); }
    @GetMapping("/admin/users") public List<UserService.View> list() { return users.list(); }
    @GetMapping("/admin/users/{id}/attributes") public List<String> grantedAttributes(@PathVariable Long id) {
        return users.grantedAttributes(id);
    }
    /** 管理员给选定用户授予属性；具体校验与事务处理交给 UserService。 */
    @PostMapping("/admin/attributes/grant") public Map<String, String> grant(Principal p, @RequestBody Grant request) {
        if (request.userId() == null) throw new IllegalArgumentException("请选择用户");
        users.grant(p.getName(), request.userId(), request.attributes()); return Map.of("message", "授权成功");
    }
    /** 撤掉指定属性，返回用户更新后的有效属性。 */
    @PostMapping("/admin/attributes/revoke") public List<String> revoke(Principal p, @RequestBody Revoke request) {
        if (request.userId() == null) throw new IllegalArgumentException("请选择用户");
        return users.revoke(p.getName(), request.userId(), request.attribute());
    }
    /** 工作台直接输入策略时创建待确认任务。 */
    @PostMapping("/tasks") public CaTaskService.View create(@RequestBody CaTaskService.Input request) { return tasks.create(request); }
    @GetMapping("/tasks/{id}") public CaTaskService.View view(@PathVariable String id, Principal p) { return tasks.view(id, p.getName()); }
    /** 确认执行任务，身份来自 Session，属性来自数据库。 */
    @PostMapping("/tasks/{id}/execute") public CaTaskService.Result execute(@PathVariable String id, Principal p) throws Exception {
        return tasks.execute(id, p.getName());
    }
    @GetMapping("/public-key") public Map<String, String> publicKey() {
        return Map.of("publicKey", Base64.getEncoder().encodeToString(keys.crypto().exportPublicKey()));
    }
}
