package com.abe.codegen.ca;

import com.abe.codegen.ca.entity.SharedCiphertext;
import com.abe.codegen.ca.repository.SharedCiphertextRepository;
import com.abe.codegen.ca.repository.SharedCiphertextRepository.Metadata;
import com.abe.codegen.ca.repository.UserRepository;
import com.abe.codegen.policy.PolicyParser;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class SharedCiphertextService {
    private static final Pattern UUID_FORMAT = Pattern.compile(
            "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");
    private final SharedCiphertextRepository ciphertexts;
    private final UserRepository users;
    private final TransactionTemplate write;
    private final TransactionTemplate read;

    public SharedCiphertextService(SharedCiphertextRepository ciphertexts, UserRepository users,
                                   PlatformTransactionManager transactions) {
        this.ciphertexts = ciphertexts;
        this.users = users;
        this.write = new TransactionTemplate(transactions);
        this.write.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.read = new TransactionTemplate(transactions);
        this.read.setReadOnly(true);
        this.read.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    public record View(String ciphertextId, String name, String creatorName, String policy, Instant createdAt) { }
    public record Listing(List<View> items, int page, int size, long totalElements, int totalPages) { }

    /** 公共查询只返回元数据，不访问 CA 密钥，不要求用户拥有属性。 */
    public Listing list(int page, int size) {
        if (page < 0 || size < 1 || size > 50 || (long) page * size > Integer.MAX_VALUE) {
            throw invalid("分页参数无效，请从第 1 页开始，每页选择 1 至 50 条记录");
        }
        try {
            var result = ciphertexts.findMetadata(PageRequest.of(page, size));
            return new Listing(result.stream().map(SharedCiphertextService::view).toList(),
                    page, size, result.getTotalElements(), result.getTotalPages());
        } catch (DataAccessException | TransactionException e) { throw storageUnavailable(); }
    }

    public View detail(String id) {
        String normalized = normalizeId(id);
        try {
            return ciphertexts.findMetadataById(normalized).map(SharedCiphertextService::view)
                    .orElseThrow(SharedCiphertextService::notFound);
        } catch (DataAccessException | TransactionException e) { throw storageUnavailable(); }
    }

    /** 供下一阶段可信加密流程调用；不作为外部接收任意密文的接口。 */
    public View publish(String sourceTaskId, Long creatorId, String name, String policy,
                        byte[] ciphertextData, byte[] systemFingerprint) {
        String taskId = normalizeUuid(sourceTaskId, "任务编号无效，请重新创建加密任务");
        String title = normalizeName(name);
        if (creatorId == null || creatorId <= 0) throw invalid("发布账号无效，请重新登录后再试");
        if (policy == null || policy.length() > 4096) throw invalid("请提供不超过 4096 字符的访问策略");
        try { new PolicyParser().parse(policy); }
        catch (IllegalArgumentException e) { throw invalid("访问策略无效，请明确使用属性、AND、OR 和括号组合条件"); }
        if (ciphertextData == null || ciphertextData.length == 0 || ciphertextData.length > 16_777_215
                || systemFingerprint == null || systemFingerprint.length != 32) {
            throw invalid("加密结果不完整或超过存储上限，请重新创建加密任务");
        }
        try {
            return write.execute(status -> {
                var existing = ciphertexts.findBySourceTaskId(taskId);
                if (existing.isPresent()) return publishedView(existing.get(), creatorId);
                var creator = users.findById(creatorId).orElseThrow(() -> new SharedCiphertextException(
                        HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED", "AUTHORIZATION", "账号已失效，请重新登录"));
                var saved = ciphertexts.saveAndFlush(new SharedCiphertext(taskId, creator, title, policy,
                        ciphertextData, systemFingerprint));
                return new View(saved.getId(), saved.getName(), creator.getUsername(), saved.getPolicy(), saved.getCreatedAt());
            });
        } catch (DataIntegrityViolationException e) {
            // 唯一约束可能由同任务的并发请求触发；待原事务回滚后，读取已提交的原发布结果。
            return findPublished(taskId, creatorId).orElseThrow(SharedCiphertextService::storageUnavailable);
        } catch (DataAccessException | TransactionException e) { throw storageUnavailable(); }
    }

    /** 响应丢失后可恢复同一任务的发布结果；不能借任务编号读取其他用户的私有任务结果。 */
    public Optional<View> findPublished(String sourceTaskId, Long creatorId) {
        String taskId = normalizeUuid(sourceTaskId, "任务编号无效，请重新创建加密任务");
        try {
            return read.execute(status -> ciphertexts.findBySourceTaskId(taskId)
                    .map(record -> publishedView(record, creatorId)));
        } catch (DataAccessException | TransactionException e) { throw storageUnavailable(); }
    }

    /** 仅供后端独立解密读取，不将实体或二进制包直接返回给浏览器。 */
    public SharedCiphertext loadForDecryption(String id) {
        String normalized = normalizeId(id);
        try { return ciphertexts.findById(normalized).orElseThrow(SharedCiphertextService::notFound); }
        catch (DataAccessException | TransactionException e) { throw storageUnavailable(); }
    }

    private View publishedView(SharedCiphertext record, Long creatorId) {
        if (!record.getCreatorId().equals(creatorId)) {
            throw new SharedCiphertextException(HttpStatus.FORBIDDEN, "FORBIDDEN", "TASK", "该加密任务已由其他账号执行，请创建自己的任务");
        }
        // 通过投影查询发布者名称，避免在事务外初始化 User 懒加载对象。
        return ciphertexts.findMetadataById(record.getId()).map(SharedCiphertextService::view)
                .orElseThrow(SharedCiphertextService::notFound);
    }

    private static View view(Metadata item) {
        return new View(item.getCiphertextId(), item.getName(), item.getCreatorName(), item.getPolicy(), item.getCreatedAt());
    }

    static String normalizeName(String name) {
        String title = name == null ? "" : name.strip();
        if (title.isEmpty() || title.length() > 100 || title.codePoints().anyMatch(Character::isISOControl)) {
            throw invalid("请填写 1 至 100 字符的公开名称，且不要包含控制字符或敏感内容");
        }
        return title;
    }

    private static String normalizeId(String id) {
        if (id == null || !id.strip().startsWith("CT-")) throw invalid("密文编号无效，请从共享密文区复制完整 ID（CT- 开头）");
        return "CT-" + normalizeUuid(id.strip().substring(3), "密文编号不完整，请从共享密文区重新复制完整 ID");
    }

    private static String normalizeUuid(String value, String message) {
        if (value == null || !UUID_FORMAT.matcher(value.strip()).matches()) throw invalid(message);
        return UUID.fromString(value.strip()).toString();
    }

    private static SharedCiphertextException invalid(String message) {
        return new SharedCiphertextException(HttpStatus.BAD_REQUEST, "INVALID_INPUT", "VALIDATION", message);
    }

    private static SharedCiphertextException notFound() {
        return new SharedCiphertextException(HttpStatus.NOT_FOUND, "CIPHERTEXT_NOT_FOUND", "STORAGE",
                "未找到这条共享密文，请刷新共享区并重新复制 ID；未完成发布的任务不会出现在共享区");
    }

    private static SharedCiphertextException storageUnavailable() {
        return new SharedCiphertextException(HttpStatus.SERVICE_UNAVAILABLE, "STORAGE_UNAVAILABLE", "STORAGE",
                "共享密文存储暂不可用，请稍后重试；若持续失败，请维护者检查数据库连接及 shared-ciphertexts.sql 是否已执行");
    }
}
