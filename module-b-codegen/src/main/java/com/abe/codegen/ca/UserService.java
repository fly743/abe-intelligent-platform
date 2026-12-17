package com.abe.codegen.ca;

import com.abe.codegen.ca.entity.*;
import com.abe.codegen.ca.repository.*;
import com.abe.codegen.policy.AttributeRules;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

@Service
public class UserService {
    private final UserRepository users;
    private final UserAttributeRepository attributes;
    private final PasswordEncoder encoder;
    public UserService(UserRepository users, UserAttributeRepository attributes, PasswordEncoder encoder) {
        this.users = users; this.attributes = attributes; this.encoder = encoder;
    }
    public record View(Long id, String username, UserRole role) { }
    public View view(User u) { return new View(u.getId(), u.getUsername(), u.getRole()); }
    /** 根据已认证用户名查询业务用户，供后续获取用户 ID、角色与授权属性。 */
    public User current(String username) {
        return users.findByUsername(username).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }
    /** 创建用户：校验账号密码、检查重名、保存 BCrypt 哈希，并返回不含密码的用户信息。
     * 普通注册固定为 USER；ADMIN 仅由本地初始化命令创建。 */
    @Transactional
    public View register(String username, String password, UserRole role) {
        if (username == null || !username.matches("[A-Za-z0-9_][A-Za-z0-9_.-]{2,63}")) {
            throw new IllegalArgumentException("用户名须为 3 至 64 位字母、数字、下划线、点或连字符");
        }
        if (password == null || password.length() < 8 || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new IllegalArgumentException("密码至少 8 个字符，UTF-8 编码不超过 72 字节");
        }
        if (users.existsByUsername(username)) throw new ResponseStatusException(HttpStatus.CONFLICT, "用户名已存在");
        return view(users.saveAndFlush(new User(username, encoder.encode(password), role)));
    }
    /** 查询数据库中已经由管理员授予的属性，作为私钥签发的唯一属性来源。 */
    public List<String> attributes(Long id) {
        return attributes.findByUserIdOrderByAttributeAsc(id).stream().map(UserAttribute::getAttribute).toList();
    }
    /** 提供管理员用户列表，只返回 ID、用户名和角色。 */
    public List<View> list() { return users.findAll().stream().map(this::view).toList(); }
    /** 为目标用户增量授予属性，重复授权不重复插入。
     * 锁定目标用户记录，使同一用户的并发授权串行执行，保证总量不超过 64 个。 */
    @Transactional
    public void grant(String admin, Long userId, List<String> names) {
        User actor = current(admin);
        if (actor.getRole() != UserRole.ADMIN) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        List<String> valid = AttributeRules.validateAttributes(names);
        User target = users.findForUpdate(userId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "用户不存在"));
        var existing = attributes(target.getId());
        long added = valid.stream().filter(a -> !existing.contains(a)).count();
        if (existing.size() + added > AttributeRules.MAX_ATTRIBUTES) throw new IllegalArgumentException("每个用户最多授权 64 个属性");
        for (String name : valid) if (!existing.contains(name)) attributes.save(new UserAttribute(target.getId(), name, actor.getId()));
    }

    /** 管理员查看目标用户当前有效的属性。 */
    public List<String> grantedAttributes(Long userId) {
        if (!users.existsById(userId)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "用户不存在");
        return attributes(userId);
    }

    /** 删除一项已有授权，与针对同一用户的添加操作共用用户记录锁。 */
    @Transactional
    public List<String> revoke(String admin, Long userId, String name) {
        if (current(admin).getRole() != UserRole.ADMIN) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        AttributeRules.validateName(name);
        var target = users.findForUpdate(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "用户不存在"));
        attributes.deleteByUserIdAndAttribute(target.getId(), name);
        return attributes(target.getId());
    }
}
