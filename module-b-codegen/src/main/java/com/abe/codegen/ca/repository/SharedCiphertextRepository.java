package com.abe.codegen.ca.repository;

import com.abe.codegen.ca.entity.SharedCiphertext;
import java.time.Instant;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SharedCiphertextRepository extends JpaRepository<SharedCiphertext, String> {
    /** 投影查询不加载密文字节、账号密码或用户属性。 */
    interface Metadata {
        String getCiphertextId();
        String getName();
        String getCreatorName();
        String getPolicy();
        Instant getCreatedAt();
    }

    @Query(value = """
            select c.id as ciphertextId, c.name as name, u.username as creatorName,
                   c.policy as policy, c.createdAt as createdAt
            from SharedCiphertext c join c.creator u
            order by c.createdAt desc, c.id desc
            """, countQuery = "select count(c) from SharedCiphertext c")
    Page<Metadata> findMetadata(Pageable pageable);

    @Query("""
            select c.id as ciphertextId, c.name as name, u.username as creatorName,
                   c.policy as policy, c.createdAt as createdAt
            from SharedCiphertext c join c.creator u where c.id = :id
            """)
    Optional<Metadata> findMetadataById(@Param("id") String id);

    Optional<SharedCiphertext> findBySourceTaskId(String sourceTaskId);
}
