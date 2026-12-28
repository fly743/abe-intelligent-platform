package com.abe.codegen.ca;

import com.abe.codegen.ca.entity.SharedCiphertext;
import com.abe.codegen.crypto.BswCryptoService;
import com.abe.codegen.policy.PolicyParser;
import com.abe.codegen.sandbox.CaExampleExecutor;
import com.abe.codegen.sandbox.SandboxResult;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** DSH 创建的短期任务：30 分钟过期、最多 1000 条、重启清空；共享密文另行持久化。 */
@Service
public class CaTaskService {
    public enum Type { ENCRYPT, DECRYPT, VERIFY }

    public record Input(String requirement, String policy, String plaintext,
                        Type type, String name, String ciphertextId) {
        /** 保留已有 Java 调用方式；省略 type 的请求仍走真实授权下的完整验证。 */
        public Input(String requirement, String policy, String plaintext) {
            this(requirement, policy, plaintext, null, null, null);
        }
    }
    public record View(String id, String requirement, String policy, String plaintext, Instant expiresAt,
                       Type type, String name, String ciphertextId) { }
    public record Result(String outcome, String message, String policy, List<String> attributes,
                         String ciphertext, String recovered, String javaSource, SandboxResult sandbox,
                         Type type, String ciphertextId, String name, Instant createdAt) { }

    private static final class Task {
        final View view;
        String plaintext;
        Long owner;
        Result result;
        Task(View view, String plaintext, Long owner) {
            this.view = view; this.plaintext = plaintext; this.owner = owner;
        }
    }
    private final Map<String, Task> tasks = new HashMap<>();
    private final UserService users;
    private final CaKeyService keys;
    private final CaExampleExecutor examples;
    private final SharedCiphertextService shared;

    public CaTaskService(UserService users, CaKeyService keys, CaExampleExecutor examples, SharedCiphertextService shared) {
        this.users = users; this.keys = keys; this.examples = examples; this.shared = shared;
    }

    /** 本机 DSH 插件创建任务，不签发私钥、不执行操作、不接受模型声明的身份。 */
    public View create(Input input) { return createTask(input, null); }

    /** 保留已有会话接口的兼容性，创建时即绑定当前账号；不新增工作台直接创建任务的界面。 */
    public View create(Input input, String username) {
        return createTask(input, users.current(username).getId());
    }

    private View createTask(Input input, Long owner) {
        if (input == null) throw invalid("任务内容为空，请回到 DSH 描述需要加密、解密或验证的内容");
        Type type = input.type() == null ? Type.VERIFY : input.type();
        if (input.requirement() != null && input.requirement().length() > 4096) {
            throw invalid("需求说明不能超过 4096 字符，请在 DSH 中精简描述后重试");
        }
        String policy;
        String name = null;
        String ciphertextId = null;
        String plaintext = null;
        String summary;
        switch (type) {
            case ENCRYPT -> {
                if (input.ciphertextId() != null) throw invalid("加密发布不需要已有密文 ID，请重新描述加密需求");
                name = SharedCiphertextService.normalizeName(input.name());
                policy = validatePolicy(input.policy());
                plaintext = validatePlaintext(input.plaintext(), false);
                summary = "加密并发布：" + name;
            }
            case DECRYPT -> {
                if (input.policy() != null || input.plaintext() != null || input.name() != null) {
                    throw invalid("解密只需提供共享密文 ID，无需再次填写策略、名称或明文");
                }
                var record = shared.detail(input.ciphertextId());
                policy = record.policy();
                name = record.name();
                ciphertextId = record.ciphertextId();
                summary = "解密共享密文：" + name + "（" + ciphertextId + "）";
            }
            case VERIFY -> {
                if (input.name() != null || input.ciphertextId() != null) {
                    throw invalid("完整验证不接收共享名称或密文 ID；要解密已有记录，请在 DSH 中明确提出解密需求");
                }
                policy = validatePolicy(input.policy());
                plaintext = validatePlaintext(input.plaintext(), true);
                summary = "按访问策略执行完整加解密验证";
            }
            default -> throw invalid("不支持该任务类型，请回到 DSH 重新描述需求");
        }
        // 保留工具传入的真实需求；单独的明文字段仍使用脱敏标记。
        var view = new View(UUID.randomUUID().toString(),
                input.requirement() == null || input.requirement().isBlank() ? summary : input.requirement(), policy,
                plaintext == null ? null : "[已脱敏]", Instant.now().plusSeconds(1800), type, name, ciphertextId);
        synchronized (this) {
            Instant now = Instant.now();
            tasks.values().removeIf(t -> !t.view.expiresAt().isAfter(now));
            if (tasks.size() >= 1000) {
                throw error(HttpStatus.TOO_MANY_REQUESTS, "TASK_QUEUE_FULL", "TASK",
                        "待处理任务已满，请稍后从 DSH 重试；已有共享密文不受影响");
            }
            tasks.put(view.id(), new Task(view, plaintext, owner));
        }
        return view;
    }

    /** 不存在与过期统一返回 404，提示从 DSH 重新创建任务，不要求重新发布密文。 */
    private synchronized Task get(String id) {
        Task task = tasks.get(id);
        if (task == null || !task.view.expiresAt().isAfter(Instant.now())) {
            tasks.remove(id);
            throw taskNotFound();
        }
        return task;
    }

    private void checkOwner(Task task, Long userId) {
        if (task.owner != null && !task.owner.equals(userId)) {
            throw error(HttpStatus.FORBIDDEN, "FORBIDDEN", "TASK",
                    "该任务已由其他账号领取，请回到 DSH 为当前账号创建新任务；解密可继续使用同一密文 ID");
        }
    }

    public View view(String id, String username) {
        var task = get(id);
        synchronized (task) {
            if (!task.view.expiresAt().isAfter(Instant.now())) throw taskNotFound();
            checkOwner(task, users.current(username).getId());
            return task.view;
        }
    }

    /** 同任务串行执行；身份只来自当前 Session，真实属性只来自数据库。 */
    public Result execute(String id, String username) throws InterruptedException {
        var task = get(id);
        synchronized (task) {
            try {
                if (!task.view.expiresAt().isAfter(Instant.now())) throw taskNotFound();
                var user = users.current(username);
                checkOwner(task, user.getId());
                // 首次尝试即绑定账号；环境或权限失败后仍可由原账号重试，其他账号不能接管。
                task.owner = user.getId();
                if (task.view.type() == Type.ENCRYPT) {
                    if (task.result == null) task.result = encrypt(task, user.getId());
                } else {
                    List<String> attributes = List.copyOf(users.attributes(user.getId()));
                    if (task.result != null && !task.result.attributes().equals(attributes)) {
                        if (task.view.type() == Type.DECRYPT) {
                            // 已有密文不依赖原始输入；授权变化后丢弃旧结果，原链接即可重新解密。
                            task.result = null;
                        } else {
                            throw error(HttpStatus.CONFLICT, "ATTRIBUTES_CHANGED", "AUTHORIZATION",
                                    "当前授权属性已变更，请回到 DSH 创建新的完整验证任务后重试");
                        }
                    }
                    if (task.result == null) {
                        task.result = task.view.type() == Type.DECRYPT
                                ? decrypt(task, attributes) : verify(task, attributes);
                    }
                }
                // 已完成任务不再需要输入明文，缩短原始文本在内存中的存留。
                task.plaintext = null;
                return task.result;
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw e;
            } catch (DataAccessException e) {
                throw error(HttpStatus.SERVICE_UNAVAILABLE, "STORAGE_UNAVAILABLE", "AUTHORIZATION",
                        "暂时无法读取当前账号或授权信息，请稍后在工作台重试原任务");
            } catch (GeneralSecurityException e) {
                throw error(HttpStatus.INTERNAL_SERVER_ERROR, "EXECUTION_FAILED", "EXECUTION",
                        "加解密未能完成，请稍后重试；若持续失败，请维护者检查密文完整性和 CA 配置");
            } catch (SharedCiphertextException e) {
                throw e;
            } catch (org.springframework.web.server.ResponseStatusException e) {
                throw e;
            } catch (Exception e) {
                throw error(HttpStatus.INTERNAL_SERVER_ERROR, "EXECUTION_FAILED", "EXECUTION",
                        "任务未能完成，请在工作台重试原任务；已发布的记录不会重复创建");
            }
        }
    }

    private Result encrypt(Task task, Long creatorId) throws Exception {
        // 先恢复已提交的结果，处理事务成功但上次响应丢失的情况；无需再次解锁 CA 或加密。
        var published = shared.findPublished(task.view.id(), creatorId);
        if (published.isPresent()) return publishedResult(task, published.get());
        var crypto = crypto();
        byte[] plain = task.plaintext.getBytes(StandardCharsets.UTF_8);
        try {
            var encrypted = crypto.encrypt(new PolicyParser().parse(task.view.policy()), plain);
            var record = shared.publish(task.view.id(), creatorId, task.view.name(), task.view.policy(),
                    crypto.exportCiphertext(encrypted), BswCryptoService.publicKeyFingerprint(crypto.exportPublicKey()));
            // 发布事务已经提交，先保留业务结果；沙箱异常不能回滚记录或诱发重复发布。
            task.result = publishedResult(task, record);
            task.plaintext = null;
            return withExample(task.result, examples.executeEncryption(task.view.policy(), crypto, plain));
        } finally { Arrays.fill(plain, (byte) 0); }
    }

    private Result publishedResult(Task task, SharedCiphertextService.View record) {
        return new Result("SUCCESS", "加密并发布成功，可使用密文 ID 发起独立解密", task.view.policy(), List.of(),
                null, null, examples.encryptionSource(task.view.policy()), null,
                Type.ENCRYPT, record.ciphertextId(), record.name(), record.createdAt());
    }

    private Result decrypt(Task task, List<String> attributes) throws GeneralSecurityException {
        SharedCiphertext record = shared.loadForDecryption(task.view.ciphertextId());
        if (attributes.isEmpty()) {
            return decryptionResult(task, record, attributes, "POLICY_NOT_SATISFIED",
                    "当前账号尚无授权属性，请先申请所需属性，获批后可在此任务重试；任务过期后再从 DSH 发起解密", null);
        }
        var crypto = crypto();
        if (!MessageDigest.isEqual(record.getSystemFingerprint(), BswCryptoService.publicKeyFingerprint(crypto.exportPublicKey()))) {
            throw error(HttpStatus.CONFLICT, "KEY_SYSTEM_MISMATCH", "KEY",
                    "这条密文属于另一套 CA 参数，请维护者恢复对应参数；不要重新初始化或要求用户重复加密");
        }
        byte[] ciphertext = record.getCiphertextData();
        try {
            BswCryptoService.EncryptedData encrypted;
            try { encrypted = crypto.importCiphertext(ciphertext); }
            catch (IllegalArgumentException e) {
                throw error(HttpStatus.INTERNAL_SERVER_ERROR, "CIPHERTEXT_INVALID", "EXECUTION",
                        "共享密文数据校验失败，请联系维护者检查记录完整性；无需修改当前账号属性");
            }
            var key = crypto.generateKey(attributes);
            Result business;
            try {
                byte[] recovered = crypto.decrypt(key, encrypted);
                try {
                    business = decryptionResult(task, record, attributes, "SUCCESS", "已使用当前账号的真实授权属性成功解密",
                            new String(recovered, StandardCharsets.UTF_8));
                } finally { Arrays.fill(recovered, (byte) 0); }
            } catch (BswCryptoService.PolicyNotSatisfiedException e) {
                business = decryptionResult(task, record, attributes, "POLICY_NOT_SATISFIED",
                        "当前账号的授权属性不满足访问策略，请先申请所需属性，获批后可在此任务重试；无需重新发布密文", null);
            }
            task.result = business;
            // 同一份数据库密文和同一把 CA 获签私钥进入沙箱，不重新生成密文。
            return withExample(business, examples.executeDecryption(crypto, key, ciphertext));
        } finally { Arrays.fill(ciphertext, (byte) 0); }
    }

    private Result decryptionResult(Task task, SharedCiphertext record, List<String> attributes,
                                    String outcome, String message, String recovered) {
        return new Result(outcome, message, task.view.policy(), attributes, null, recovered, examples.decryptionSource(), null,
                Type.DECRYPT, record.getId(), record.getName(), record.getCreatedAt());
    }

    private Result withExample(Result business, CaExampleExecutor.Result example) {
        return new Result(business.outcome(), business.message(), business.policy(), business.attributes(),
                business.ciphertext(), business.recovered(), example.source(), example.sandbox(),
                business.type(), business.ciphertextId(), business.name(), business.createdAt());
    }

    /** 保留已有可信完整验证，不改变其重新加密并回读的演示含义。 */
    private Result verify(Task task, List<String> attributes) throws Exception {
        if (attributes.isEmpty()) {
            throw error(HttpStatus.FORBIDDEN, "FORBIDDEN", "AUTHORIZATION",
                    "当前账号尚无授权属性，请先在属性申请中提交申请，获批后重试此验证任务");
        }
        var crypto = crypto();
        byte[] plain = task.plaintext.getBytes(StandardCharsets.UTF_8);
        try {
            var encrypted = crypto.encrypt(new PolicyParser().parse(task.view.policy()), plain);
            String ciphertext = Base64.getEncoder().encodeToString(crypto.exportCiphertext(encrypted));
            var key = crypto.generateKey(attributes);
            var example = examples.execute(task.view.policy(), crypto, key, plain);
            try {
                byte[] recovered = crypto.decrypt(key, encrypted);
                try {
                    return new Result("SUCCESS", "CA 已按授权属性签发私钥，解密成功", task.view.policy(), attributes,
                            ciphertext, new String(recovered, StandardCharsets.UTF_8), example.source(), example.sandbox(),
                            Type.VERIFY, null, null, null);
                } finally { Arrays.fill(recovered, (byte) 0); }
            } catch (BswCryptoService.PolicyNotSatisfiedException e) {
                return new Result("POLICY_NOT_SATISFIED", "当前 CA 授权属性不满足访问策略，解密被拒绝", task.view.policy(),
                        attributes, ciphertext, null, example.source(), example.sandbox(), Type.VERIFY, null, null, null);
            }
        } finally { Arrays.fill(plain, (byte) 0); }
    }

    private BswCryptoService crypto() {
        try { return keys.crypto(); }
        catch (IllegalStateException e) {
            throw error(HttpStatus.SERVICE_UNAVAILABLE, "CA_UNAVAILABLE", "KEY",
                    "CA 暂不可用，请维护者检查既有密钥文件及解锁配置后重试；不要重新初始化 CA");
        }
    }

    private static String validatePolicy(String policy) {
        if (policy == null || policy.length() > 4096) throw invalid("请在 DSH 中明确提供不超过 4096 字符的访问条件");
        try { new PolicyParser().parse(policy); }
        catch (IllegalArgumentException e) {
            throw invalid("访问策略无效，请在 DSH 中明确使用 AND、OR 和括号说明属性之间的关系");
        }
        return policy.strip();
    }

    private static String validatePlaintext(String value, boolean allowDefault) {
        String plaintext = value == null && allowDefault ? "demo" : value;
        if (plaintext == null || plaintext.length() > 4096 || (!allowDefault && plaintext.isEmpty())
                || plaintext.getBytes(StandardCharsets.UTF_8).length > 4096) {
            throw invalid("请在 DSH 中提供 1 至 4096 UTF-8 字节的非敏感演示文本；中文通常占多个字节");
        }
        return plaintext;
    }

    private static SharedCiphertextException invalid(String message) {
        return error(HttpStatus.BAD_REQUEST, "INVALID_INPUT", "VALIDATION", message);
    }

    private static SharedCiphertextException taskNotFound() {
        return error(HttpStatus.NOT_FOUND, "TASK_NOT_FOUND", "TASK",
                "任务不存在或已过期，请回到 DSH 重新发起需求；已发布的密文仍可用原密文 ID 解密");
    }

    private static SharedCiphertextException error(HttpStatus status, String code, String stage, String message) {
        return new SharedCiphertextException(status, code, stage, message);
    }
}
