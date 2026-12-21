# harness-plugin-abe-workbench

ABE 智能开发平台 C 模块的 DeepSeek Harness 插件。

- 注册工具：`abe_workbench`
- 后端地址：`ABE_WORKBENCH_API_URL`，默认 `http://127.0.0.1:8088`
- 工作台地址：`ABE_WORKBENCH_URL`，默认 `http://localhost:5173`
- 工具行为：POST `{ "prompt": 用户问题, "plugin": "auto" }` 到 `/api/chat/dispatch`，整理问答回答、访问策略、代码生成任务、执行轨迹，并在末尾附工作台链接。

## 安装（沿用 abe-qa / abe-codegen 的方式）

1. 把本目录放到 `harness-plugin/abe-workbench/`
2. 用 harness 仓库的 esbuild 打包 `src/index.ts` -> `lib/index.js`（参考 harness-plugin/README.md 的命令）
3. Harness -> 设置 -> 插件 -> 添加插件 -> 选择本目录绝对路径
4. 在 `%USERPROFILE%\.dsh\profiles\web\cordis.patch.yml` 的 `- insert:` 列表中追加：

```yaml
    - id: abe-workbench
      name: 'harness-plugin-abe-workbench'
```

5. 重启 Harness（新进程 + 新页面），在对话里测试：

```
请调用 abe_workbench 回答：解释 CP-ABE 与传统对称加密、公钥加密的区别
```
