package com.abe.codegen.ca.entity;

import jakarta.persistence.*;
import java.sql.Types;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;

/** 持久化共享密文；只由服务层创建，不直接作为 HTTP 响应。 */
@Entity
@Table(name = "shared_ciphertexts",
        uniqueConstraints = @UniqueConstraint(name = "uk_shared_ciphertexts_task", columnNames = "source_task_id"),
        indexes = @Index(name = "ix_shared_ciphertexts_created", columnList = "created_at,id"))
public class SharedCiphertext {
    @Id
    @Column(length = 39, updatable = false)
    private String id;

    @Column(length = 100, nullable = false, updatable = false)
    private String name;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "creator_id", nullable = false, updatable = false)
    private User creator;

    @Column(nullable = false, updatable = false, columnDefinition = "text")
    private String policy;

    @Lob
    @Column(name = "ciphertext_data", nullable = false, updatable = false, columnDefinition = "mediumblob")
    private byte[] ciphertextData;

    @JdbcTypeCode(Types.BINARY)
    @Column(name = "system_fingerprint", length = 32, nullable = false, updatable = false, columnDefinition = "binary(32)")
    private byte[] systemFingerprint;

    @JdbcTypeCode(Types.CHAR)
    @Column(name = "source_task_id", length = 36, nullable = false, updatable = false, columnDefinition = "char(36)")
    private String sourceTaskId;

    @Column(name = "created_at", nullable = false, updatable = false, columnDefinition = "timestamp(6)")
    private Instant createdAt;

    protected SharedCiphertext() { }

    /** 参数由 SharedCiphertextService 校验；复制字节，避免调用方改写已保存内容。 */
    public SharedCiphertext(String sourceTaskId, User creator, String name, String policy,
                            byte[] ciphertextData, byte[] systemFingerprint) {
        this.id = "CT-" + UUID.randomUUID();
        this.sourceTaskId = sourceTaskId;
        this.creator = creator;
        this.name = name;
        this.policy = policy;
        this.ciphertextData = ciphertextData.clone();
        this.systemFingerprint = systemFingerprint.clone();
        this.createdAt = Instant.now();
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public Long getCreatorId() { return creator.getId(); }
    public String getPolicy() { return policy; }
    public byte[] getCiphertextData() { return ciphertextData.clone(); }
    public byte[] getSystemFingerprint() { return systemFingerprint.clone(); }
    public String getSourceTaskId() { return sourceTaskId; }
    public Instant getCreatedAt() { return createdAt; }
}
