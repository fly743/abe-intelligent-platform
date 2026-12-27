package com.abe.codegen.ca;

import org.springframework.http.HttpStatus;

/** 新共享业务的可读错误；异常消息不包含明文、密钥或底层 SQL。 */
public class SharedCiphertextException extends RuntimeException {
    private final HttpStatus status;
    private final String errorCode;
    private final String failureStage;

    public SharedCiphertextException(HttpStatus status, String errorCode, String failureStage, String message) {
        super(message);
        this.status = status;
        this.errorCode = errorCode;
        this.failureStage = failureStage;
    }

    public HttpStatus status() { return status; }
    public String errorCode() { return errorCode; }
    public String failureStage() { return failureStage; }
}
