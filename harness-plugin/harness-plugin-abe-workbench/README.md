# harness-plugin-abe-workbench

ABE 智能开发平台的 DeepSeek Harness Web 展示插件。

- 注册工具：`abe_workbench`
- 后端地址：`ABE_WORKBENCH_API_URL`，默认 `http://127.0.0.1:8088`
- 工作台地址：`ABE_WORKBENCH_URL`，默认 `http://localhost:5173`
- 调用标识：请求头 `X-ABE-Plugin: abe-workbench`
- 工具行为：
  1. 未传 `runId`：POST `/api/chat/dispatch` 创建联动并获取 `runId`，返回 C 前端工作台链接 `?page=home&runId=...`；
  2. 传入前序插件创建的 `runId`：先 GET `/api/runs/{runId}` 校验快照存在，再只返回同一个 `runId` 的工作台链接，不重复调用问答或代码生成接口。
- 进入 C 前端工作台后，用户可以像之前一样继续输入需求、查看问答/策略/代码、确认执行任务和查看结果；页面入口仍受 Harness 插件启用状态控制。

## 多插件联动约定

1. 问答插件（`abe-qa`）或代码生成插件（`abe-codegen`）创建/复用一个 `runId`，并通过 `POST /api/runs/{runId}/events` 写入阶段结果；
2. Agent 在同一次 ReAct 流程中把该 `runId` 传给 `abe_workbench`；
3. `abe_workbench` 只返回 `http://localhost:5173/?page=home&runId=...`；
4. 用户点击链接后，React 载入 `GET /api/runs/{runId}` 的会话快照，并在 C 前端工作台内继续操作。

## 重新构建

```powershell
cd harness-plugin-abe-workbench
npx esbuild src/index.ts --format=esm --platform=node --target=node20 --outfile=lib/index.js
```

## 安装

1. 把本目录放到 `harness-plugin/abe-workbench/`（或团队约定的插件目录）。
2. 用上面的命令构建 `lib/index.js`（本交付包已经包含构建产物）。
3. Harness -> 设置 -> 插件 -> 添加插件 -> 选择本目录绝对路径，或按团队方式安装。
4. 确认 `%USERPROFILE%\.dsh\profiles\web\cordis.patch.yml` 中有：

```yaml
- insert:
    - id: abe-workbench
      name: 'harness-plugin-abe-workbench'
```

5. 重启 Harness，在对话里测试：

```text
请调用 abe_workbench 回答：解释 CP-ABE 与传统对称加密、公钥加密的区别
```

工具返回中应包含 `运行编号（runId）` 与 `?page=home&runId=...` 链接。

如果前序插件已经返回 `runId`，应调用：

```text
abe_workbench(question="...", runId="run-...")
```

此时插件只校验快照并返回链接，不会重复执行问答或代码生成。
