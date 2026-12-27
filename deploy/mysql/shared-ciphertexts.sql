-- 新环境和已有 CA 数据库均可执行；请先选中业务数据库并确保 users 表已存在。
-- 只补建共享密文表，不清空账号、授权或已有密文；同一脚本可重复执行。
-- IF NOT EXISTS 不会修复同名但结构不同的表；结构仍由 JPA validate 检查。
CREATE TABLE IF NOT EXISTS shared_ciphertexts (
    id VARCHAR(39) NOT NULL,
    name VARCHAR(100) NOT NULL,
    creator_id BIGINT NOT NULL,
    policy TEXT NOT NULL,
    ciphertext_data MEDIUMBLOB NOT NULL,
    system_fingerprint BINARY(32) NOT NULL,
    source_task_id CHAR(36) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_shared_ciphertexts_task UNIQUE (source_task_id),
    INDEX ix_shared_ciphertexts_created (created_at, id),
    CONSTRAINT fk_shared_ciphertexts_creator FOREIGN KEY (creator_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
