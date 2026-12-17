package com.abe.codegen.ca;

import com.abe.codegen.crypto.BswCryptoService;
import com.abe.codegen.policy.PolicyParser;
import com.abe.codegen.sandbox.CaExampleExecutor;
import com.abe.codegen.sandbox.SandboxResult;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** 短期演示任务：30 分钟过期、最多 1000 条、重启清空，不保存密钥。 */
@Service
public class CaTaskService {
    public record Input(String requirement, String policy, String plaintext) { }
    public record View(String id, String requirement, String policy, String plaintext, Instant expiresAt) { }
    public record Result(String outcome, String message, String policy, List<String> attributes,
                         String ciphertext, String recovered, String javaSource, SandboxResult sandbox) { }
    private static final class Task {
        final View view;
        final String plaintext;
        Long owner;
        Result result;
        Task(View view, String plaintext) { this.view = view; this.plaintext = plaintext; }
    }
    private final Map<String, Task> tasks = new HashMap<>();
    private final UserService users;
    private final CaKeyService keys;
    private final CaExampleExecutor examples;
    public CaTaskService(UserService users, CaKeyService keys, CaExampleExecutor examples) {
        this.users = users; this.keys = keys; this.examples = examples;
    }
    /** 校验访问策略并创建限时待确认任务，供 DSH 链接和工作台两种入口共用。
     * 此时只记录需求，不签发私钥，也不把自然语言身份当成授权。 */
    public synchronized View create(Input input) {
        new PolicyParser().parse(input.policy());
        String requirement = input.requirement() == null ? "" : input.requirement();
        String plaintext = input.plaintext() == null ? "demo" : input.plaintext();
        if (requirement.length() > 4096 || plaintext.getBytes(StandardCharsets.UTF_8).length > 4096) {
            throw new IllegalArgumentException("演示需求及明文不能超过 4096 字符/字节，请勿提交敏感数据");
        }
        tasks.values().removeIf(t -> t.view.expiresAt().isBefore(Instant.now()));
        if (tasks.size() >= 1000) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "任务队列已满");
        var view = new View(UUID.randomUUID().toString(), requirement, input.policy(), plaintext, Instant.now().plusSeconds(1800));
        tasks.put(view.id(), new Task(view, plaintext));
        return view;
    }
    /** 按随机标识查找未过期任务；不存在和过期统一返回 404。 */
    private synchronized Task get(String id) {
        Task task = tasks.get(id);
        if (task == null || task.view.expiresAt().isBefore(Instant.now())) {
            tasks.remove(id);
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "任务不存在或已过期，请重新创建");
        }
        return task;
    }
    private void checkOwner(Task task, Long userId) {
        if (task.owner != null && !task.owner.equals(userId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "任务已由其他用户领取");
    }
    /** 登录后读取待确认任务；已领取任务只能由原用户查看。 */
    public View view(String id, String username) {
        var task = get(id);
        synchronized (task) { checkOwner(task, users.current(username).getId()); return task.view; }
    }
    /** 以当前登录用户确认任务，查询真实属性并调用 CA 完成签发、加密和解密。
     * 同一任务串行执行并缓存结果，避免重复点击导致重复计算或被其他账号领取。 */
    public Result execute(String id, String username) throws Exception {
        var task = get(id);
        synchronized (task) {
            var user = users.current(username);
            checkOwner(task, user.getId());
            List<String> attributes = users.attributes(user.getId());
            if (task.result != null) {
                if (!task.result.attributes().equals(attributes)) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "授权属性已变更，请重新创建任务");
                }
                return task.result;
            }
            if (attributes.isEmpty()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "尚未获得属性授权，请联系管理员");
            var crypto = keys.crypto();
            task.owner = user.getId();
            byte[] plain = task.plaintext.getBytes(StandardCharsets.UTF_8);
            try {
                var encrypted = crypto.encrypt(new PolicyParser().parse(task.view.policy()), plain);
                String ciphertext = Base64.getEncoder().encodeToString(crypto.exportCiphertext(encrypted));
                // 签发属性仅来自数据库，绝不接受请求中的 attributes 或 userId。
                var key = crypto.generateKey(attributes);
                var example = examples.execute(task.view.policy(), crypto, key, plain);
                try {
                    byte[] recovered = crypto.decrypt(key, encrypted);
                    try {
                        task.result = new Result("SUCCESS", "CA 已按授权属性签发私钥，解密成功", task.view.policy(), attributes,
                                ciphertext, new String(recovered, StandardCharsets.UTF_8), example.source(), example.sandbox());
                    } finally { Arrays.fill(recovered, (byte) 0); }
                } catch (BswCryptoService.PolicyNotSatisfiedException e) {
                    task.result = new Result("POLICY_NOT_SATISFIED", "当前 CA 授权属性不满足访问策略，解密被拒绝", task.view.policy(),
                            attributes, ciphertext, null, example.source(), example.sandbox());
                }
                return task.result;
            } finally { Arrays.fill(plain, (byte) 0); }
        }
    }
}
