package com.abe.codegen.ca.repository;

import com.abe.codegen.ca.entity.AttributeRequest;
import com.abe.codegen.ca.entity.AttributeRequest.Status;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AttributeRequestRepository extends JpaRepository<AttributeRequest, Long> {
    List<AttributeRequest> findTop50ByUserIdOrderByIdDesc(Long userId);
    List<AttributeRequest> findTop50ByStatusOrderByIdAsc(Status status);
    boolean existsByUserIdAndStatus(Long userId, Status status);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from AttributeRequest r where r.id = :id")
    Optional<AttributeRequest> findForUpdate(@Param("id") Long id);
}
