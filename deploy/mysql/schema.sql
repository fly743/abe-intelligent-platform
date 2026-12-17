-- 在目标业务数据库中手动执行；不创建账号，不包含默认用户或密码。
-- 首次建表使用。重复执行应报错，避免掩盖已有表结构与脚本不一致。
CREATE TABLE users (
    id BIGINT NOT NULL AUTO_INCREMENT,
    username VARCHAR(64) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(16) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_users_username UNIQUE (username),
    CONSTRAINT ck_users_role CHECK (role IN ('ADMIN', 'USER'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

CREATE TABLE user_attributes (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    attribute VARCHAR(64) NOT NULL,
    granted_by BIGINT NOT NULL,
    granted_at TIMESTAMP(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_user_attributes_user_attribute UNIQUE (user_id, attribute),
    CONSTRAINT fk_user_attributes_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT fk_user_attributes_granted_by FOREIGN KEY (granted_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
