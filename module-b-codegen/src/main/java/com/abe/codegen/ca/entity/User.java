package com.abe.codegen.ca.entity;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.Objects;

/** 仅保存密码哈希；不直接作为 HTTP 响应返回。 */
@Entity
@Table(name = "users", uniqueConstraints = @UniqueConstraint(name = "uk_users_username", columnNames = "username"))
public class User {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 64)
    private String username;

    @Column(name = "password_hash", nullable = false, length = 255)
    private String passwordHash;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16, columnDefinition = "varchar(16)")
    private UserRole role;

    @Column(name = "created_at", nullable = false, updatable = false, columnDefinition = "timestamp(6)")
    private Instant createdAt;

    protected User() { }

    public User(String username, String passwordHash, UserRole role) {
        if (username == null || username.isBlank() || username.length() > 64) {
            throw new IllegalArgumentException("用户名须为 1 至 64 个字符且不能为空白");
        }
        if (passwordHash == null || passwordHash.isBlank() || passwordHash.length() > 255) {
            throw new IllegalArgumentException("密码哈希不能为空且不能超过 255 个字符");
        }
        this.username = username;
        this.passwordHash = passwordHash;
        this.role = Objects.requireNonNull(role, "role");
        this.createdAt = Instant.now();
    }

    public Long getId() { return id; }
    public String getUsername() { return username; }
    public String getPasswordHash() { return passwordHash; }
    public UserRole getRole() { return role; }
    public Instant getCreatedAt() { return createdAt; }
}
