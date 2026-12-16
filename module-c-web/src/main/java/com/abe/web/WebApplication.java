package com.abe.web;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * C 模块启动类。
 * 启动后：
 * 1. 后端接口：http://localhost:8088/api/system/status
 * 2. 前端开发服务器：http://localhost:5173
 * 3. 打包后可直接访问：http://localhost:8088
 */
@SpringBootApplication
public class WebApplication {

    public static void main(String[] args) {
        SpringApplication.run(WebApplication.class, args);
    }
}
