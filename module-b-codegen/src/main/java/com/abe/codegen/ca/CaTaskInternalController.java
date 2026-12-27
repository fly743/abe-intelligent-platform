package com.abe.codegen.ca;

import org.springframework.web.bind.annotation.*;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;

/** 本机插件只能创建待确认任务，不能代替用户登录、授权或执行。 */
@RestController
public class CaTaskInternalController {
    private final CaTaskService tasks;
    public CaTaskInternalController(CaTaskService tasks) { this.tasks = tasks; }
    @PostMapping("/internal/ca/tasks")
    public ResponseEntity<CaTaskService.View> create(@RequestBody CaTaskService.Input request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(tasks.create(request));
    }
}
