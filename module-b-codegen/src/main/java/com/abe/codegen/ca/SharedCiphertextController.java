package com.abe.codegen.ca;

import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/** 共享区只公开元数据；身份验证沿用 /api/ca 的 Session 权限。 */
@RestController
@RequestMapping("/api/ca/ciphertexts")
public class SharedCiphertextController {
    private final SharedCiphertextService service;

    public SharedCiphertextController(SharedCiphertextService service) { this.service = service; }

    @GetMapping
    public SharedCiphertextService.Listing list(@RequestParam(defaultValue = "0") int page,
                                                @RequestParam(defaultValue = "20") int size) {
        return service.list(page, size);
    }

    @GetMapping("/{ciphertextId}")
    public SharedCiphertextService.View detail(@PathVariable String ciphertextId) {
        return service.detail(ciphertextId);
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<?> invalidPage() {
        return ResponseEntity.badRequest().body(Map.of("errorCode", "INVALID_INPUT", "failureStage", "VALIDATION",
                "message", "分页参数须为整数：page 从 0 开始，size 为 1 至 50；请刷新共享区后重试"));
    }
}
