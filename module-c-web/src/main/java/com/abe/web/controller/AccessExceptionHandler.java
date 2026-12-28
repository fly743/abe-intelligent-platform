package com.abe.web.controller;

import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice
public class AccessExceptionHandler {
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> accessFailure(ResponseStatusException failure) {
        return ResponseEntity.status(failure.getStatusCode()).body(Map.of(
                "code", failure.getStatusCode().value(), "msg", failure.getReason() == null ? "请求被拒绝" : failure.getReason()));
    }
}
