package com.abe.codegen.ca;

import org.springframework.web.bind.annotation.*;

/** 本机插件只能创建待确认任务，不能代替用户登录、授权或执行。 */
@RestController
public class CaTaskInternalController {
    private final CaTaskService tasks;
    public CaTaskInternalController(CaTaskService tasks) { this.tasks = tasks; }
    @PostMapping("/internal/ca/tasks")
    public CaTaskService.View create(@RequestBody CaTaskService.Input request) { return tasks.create(request); }
}
