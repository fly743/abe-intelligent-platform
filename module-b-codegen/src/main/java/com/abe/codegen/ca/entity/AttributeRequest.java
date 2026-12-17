package com.abe.codegen.ca.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.List;

@Entity
@Table(name = "attribute_requests")
public class AttributeRequest {
    public enum Status { PENDING, APPROVED, REJECTED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "user_id", nullable = false, updatable = false)
    private Long userId;
    @Column(name = "requested_attributes", length = 4159, nullable = false, updatable = false)
    private String requestedAttributes;
    @Column(name = "granted_attributes", length = 4159)
    private String grantedAttributes;
    @Column(length = 500, nullable = false, updatable = false)
    private String reason;
    @Enumerated(EnumType.STRING)
    @Column(length = 16, nullable = false)
    private Status status;
    @Column(name = "created_at", nullable = false, updatable = false, columnDefinition = "timestamp(6)")
    private Instant createdAt;
    @Column(name = "reviewed_by")
    private Long reviewedBy;
    @Column(name = "reviewed_at", columnDefinition = "timestamp(6)")
    private Instant reviewedAt;
    @Column(name = "review_note", length = 500)
    private String reviewNote;

    protected AttributeRequest() { }

    public AttributeRequest(Long userId, List<String> attributes, String reason) {
        this.userId = userId;
        this.requestedAttributes = String.join(",", attributes);
        this.reason = reason;
        this.status = Status.PENDING;
        this.createdAt = Instant.now();
    }

    /** 记录管理员的决定及处理时间。调用方负责校验状态和授权。 */
    public void review(Status decision, Long reviewer, String note, List<String> granted) {
        status = decision;
        reviewedBy = reviewer;
        reviewedAt = Instant.now();
        reviewNote = note;
        grantedAttributes = decision == Status.APPROVED ? String.join(",", granted) : null;
    }

    public Long getId() { return id; }
    public Long getUserId() { return userId; }
    public List<String> attributes() { return List.of(requestedAttributes.split(",")); }
    /** 旧版批准始终授予原申请属性，兼容尚未写入新字段的历史记录。 */
    public List<String> grantedAttributes() {
        if (status != Status.APPROVED) return List.of();
        return grantedAttributes == null ? attributes() : List.of(grantedAttributes.split(","));
    }
    public String getReason() { return reason; }
    public Status getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getReviewedAt() { return reviewedAt; }
    public String getReviewNote() { return reviewNote; }
}
