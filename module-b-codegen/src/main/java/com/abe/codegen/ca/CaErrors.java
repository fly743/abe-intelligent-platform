package com.abe.codegen.ca;

import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice(basePackages = "com.abe.codegen.ca")
public class CaErrors {
    @ExceptionHandler(SharedCiphertextException.class)
    ResponseEntity<?> sharedCiphertext(SharedCiphertextException e) {
        return ResponseEntity.status(e.status()).cacheControl(CacheControl.noStore()).body(Map.of(
                "errorCode", e.errorCode(), "failureStage", e.failureStage(), "message", e.getMessage()));
    }

    @ExceptionHandler(org.springframework.http.converter.HttpMessageNotReadableException.class)
    ResponseEntity<?> malformed() {
        return ResponseEntity.badRequest().cacheControl(CacheControl.noStore()).body(Map.of(
                "errorCode", "INVALID_INPUT", "failureStage", "VALIDATION",
                "message", "请求内容无效，请检查 JSON 格式、字段名称和字段类型后重新提交"));
    }

    @ExceptionHandler(InterruptedException.class)
    ResponseEntity<?> interrupted() {
        return ResponseEntity.status(503).cacheControl(CacheControl.noStore()).body(Map.of(
                "errorCode", "EXECUTION_INTERRUPTED", "failureStage", "EXECUTION",
                "message", "任务执行已中断，可在工作台重试原任务；已发布的记录不会重复创建"));
    }

    /** 将可预期的业务拒绝转换为可读提示，不返回异常堆栈。 */
    @ExceptionHandler(org.springframework.web.server.ResponseStatusException.class)
    ResponseEntity<?> status(org.springframework.web.server.ResponseStatusException e) {
        return ResponseEntity.status(e.getStatusCode()).body(Map.of("message", e.getReason() == null ? "请求被拒绝" : e.getReason()));
    }
    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<?> input(IllegalArgumentException e) { return ResponseEntity.badRequest().body(Map.of("message", e.getMessage())); }
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<?> conflict() { return ResponseEntity.status(409).body(Map.of("message", "记录已存在或关联数据无效")); }
    @ExceptionHandler(IllegalStateException.class)
    ResponseEntity<?> unavailable() { return ResponseEntity.status(503).body(Map.of("message", "CA 尚未就绪，请检查密钥初始化与本机配置")); }
}
