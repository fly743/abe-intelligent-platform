-- 可在已有 CA 数据库单独执行。请先选中业务数据库。
CREATE TABLE IF NOT EXISTS attribute_requests (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    requested_attributes VARCHAR(4159) NOT NULL,
    granted_attributes VARCHAR(4159) NULL,
    reason VARCHAR(500) NOT NULL,
    status VARCHAR(16) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    reviewed_by BIGINT NULL,
    reviewed_at TIMESTAMP(6) NULL,
    review_note VARCHAR(500) NULL,
    PRIMARY KEY (id),
    INDEX ix_attribute_requests_user (user_id, id),
    INDEX ix_attribute_requests_status (status, id),
    CONSTRAINT ck_attribute_requests_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    CONSTRAINT fk_attribute_requests_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT fk_attribute_requests_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

-- 升级已安装申请功能的数据库，保留原申请和审批结果。
SET @abe_request_upgrade = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'attribute_requests'
              AND column_name = 'granted_attributes'),
    'DO 0',
    'ALTER TABLE attribute_requests ADD COLUMN granted_attributes VARCHAR(4159) NULL AFTER requested_attributes'
);
PREPARE abe_request_upgrade FROM @abe_request_upgrade;
EXECUTE abe_request_upgrade;
DEALLOCATE PREPARE abe_request_upgrade;
