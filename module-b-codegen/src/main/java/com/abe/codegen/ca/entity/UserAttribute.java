package com.abe.codegen.ca.entity;

import com.abe.codegen.policy.AttributeRules;
import jakarta.persistence.*;
import java.time.Instant;

/** 用户授权记录；授权人的管理员身份由后续业务服务校验。 */
@Entity
@Table(name = "user_attributes", uniqueConstraints = @UniqueConstraint(
        name = "uk_user_attributes_user_attribute", columnNames = {"user_id", "attribute"}))
public class UserAttribute {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(nullable = false, length = 64)
    private String attribute;

    @Column(name = "granted_by", nullable = false)
    private Long grantedBy;

    @Column(name = "granted_at", nullable = false, updatable = false, columnDefinition = "timestamp(6)")
    private Instant grantedAt;

    protected UserAttribute() { }

    public UserAttribute(Long userId, String attribute, Long grantedBy) {
        if (userId == null || userId <= 0 || grantedBy == null || grantedBy <= 0) {
            throw new IllegalArgumentException("用户和授权人必须是已持久化的用户");
        }
        AttributeRules.validateName(attribute);
        this.userId = userId;
        this.attribute = attribute;
        this.grantedBy = grantedBy;
        this.grantedAt = Instant.now();
    }

    public Long getId() { return id; }
    public Long getUserId() { return userId; }
    public String getAttribute() { return attribute; }
    public Long getGrantedBy() { return grantedBy; }
    public Instant getGrantedAt() { return grantedAt; }
}
