package com.abe.codegen.ca.repository;

import com.abe.codegen.ca.entity.UserAttribute;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserAttributeRepository extends JpaRepository<UserAttribute, Long> {
    List<UserAttribute> findByUserIdOrderByAttributeAsc(Long userId);
    boolean existsByUserIdAndAttribute(Long userId, String attribute);
    void deleteByUserIdAndAttribute(Long userId, String attribute);
    long countByUserId(Long userId);
}
