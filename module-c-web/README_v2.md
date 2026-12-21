# C 模块 v2 改造说明（module-c-web）

> 直接覆盖你本地的 `abe-intelligent-platform/module-c-web` 即可：前端已按你的现版接口重写并完成构建，后端仅 `OrchestrationService.java` 与现版仓库保持一致（含 `requirement` 透传、有任务时不写公共历史）。

## 一、本次改动一句话

把原来 9 个导航、A/B 分开的页面，收拢为 **1 个侧边导航（6 项）+ 1 个唯一对话入口（联动工作台）+ 中间大结果区**，并修复：回答带星号、切页丢对话、A/B 不能同屏、B 不展示。

## 二、导航与页面

| 导航项 | 说明 |
| --- | --- |
| 联动工作台 | 唯一自然语言入口。自动区分「只调 A（问答/策略）」「只调 B（任务/执行）」「A+B+注册中心联动」，右侧同屏展示：问答内容、访问策略、生成代码、加解密流程（密钥生成→加密→授权判断→解密）、Docker 沙箱运行结果、任务编号/策略/明文、原始 JSON |
| 注册中心属性 | 页签 1「我的属性与申请」：当前授权属性 + 提交申请（有 PENDING 时禁止重复提交）+ 申请记录；管理员多出页签 2「属性申请审批」、页签 3「用户授权管理（授予/收回）」 |
| AB 对照测评 | 同一问题并发请求两台服务器，展示摘要、各自回答、导出 JSON 报告；模型只读展示，无切换按钮 |
| 集成测试分析 | 四类用例（功能/性能/安全/典型场景）状态与备注、健康检查自动勾功能用例、通过率统计、导出报告 |
| 系统状态监控 | 插件在线卡片（探测地址/HTTP/耗时/错误）、模型配置只读、四层请求链路、后端接口表 |
| 调用历史 | 列表 + 原始 JSON、刷新、清空 |

原来的问答页、代码生成页不再单独存在，能力全部并入联动工作台的右侧结果区。

## 三、修复点对照

1. **输出带星号**：新增 `components/ui.jsx` 中的 `Markdown` 轻量渲染（`**加粗**`、`` `行内代码` ``、```代码块```、`#` 标题、有序/无序列表、`>` 引用），并兜底清理残留 `**`；对话气泡与问答内容都用它渲染。
2. **切换页面回答丢失**：新增 `store/chatStore.js`（`useSyncExternalStore`），对话消息与最近一次联动结果提升到全局 store，并按用户名写入 `localStorage`，切页、刷新均可恢复；点「新对话」或「退出登录换账号」才会重置。
3. **B 不展示 / 不同时触发**：工作台同时解析并独立渲染 `data.qa`、`data.plan`、`data.codegen.task`、`data.codegen.error`、`data.stage === 'clarify'` 的 `questions`；存在 `task.id` 时自动调用 `caApi.execute(task.id)` 并把执行结果（`outcome / message / policy / attributes / recovered / sandbox / ciphertext / javaSource`）挂在同一屏；B 侧任何错误（`codegen.error`、执行异常、上游不可达）都会红条显示，不会被隐藏。若网关没有返回 `codegen`，页面会明确提示「本次未返回 B 插件结果」。（注：是否真的调度 B 由组员 8090 编排层决定，C 模块已把所有返回形态都展示出来。）
4. **追问**：`stage === 'clarify'` 时展示 `questions[]`，再次发送会把输入拼成 `原需求\n补充说明：xxx` 再调 `dispatch`。
5. **界面文案**：去掉了所有「老师要求」「对应实施方案第 X 项」等内部话术；不设模型切换入口；侧边栏底部和系统页均展示插件状态与说明。

## 四、目录结构（覆盖前看一眼）

```
module-c-web/
├─ .gitignore
├─ pom.xml
├─ README_v2.md
├─ frontend/
│  ├─ .env.development           # 新增：VITE_API_BASE=/api
│  ├─ index.html
│  ├─ package.json / package-lock.json
│  ├─ vite.config.js             # 端口 5173；/api/auth、/api/ca → 8081；其余 /api → 8088；build → ../src/main/resources/static
│  └─ src/
│     ├─ main.jsx
│     ├─ App.jsx                 # 登录态检查、6 项导航、15s 刷新状态、URL ?page= 记忆当前页
│     ├─ index.css               # 在原版基础上追加 v2 样式（Markdown、联动结果、加解密流程、双栏登录页等）
│     ├─ api/abeApi.js           # 原方法全保留 + extractAnswer/extractQa/extractSourceCode
│     ├─ api/caApi.js            # 与现版一致（Session + CSRF，401 派发 abe-session-expired）
│     ├─ store/chatStore.js      # 新增：跨页面/刷新保留对话与最近一次结果
│     ├─ components/ui.jsx       # 原组件 + Markdown
│     ├─ components/Sidebar.jsx  # 左侧导航 + 插件状态迷你列表
│     ├─ components/TopBar.jsx   # 标题 + 在线状态 + 刷新（不再展示模型）
│     └─ pages/
│        ├─ HomePage.jsx         # 联动工作台（合并原 HomePage + CodeGenPage）
│        ├─ RegistryPage.jsx     # 合并原 AttributeRequestsPage + AttributeReviewPage + RegistryPage
│        ├─ BenchmarkPage.jsx
│        ├─ IntegrationPage.jsx
│        ├─ SystemPage.jsx
│        ├─ HistoryPage.jsx
│        └─ AuthPage.jsx
└─ src/
   ├─ main/java/com/abe/web/...  # 与现版仓库一致；OrchestrationService 含 requirement 透传、待确认任务不进历史
   └─ main/resources/
      ├─ application.properties  # 端口 8088、网关 8090、模型 gpt-4o-mini 等；仅把注释里「老师要求」改为项目统一表述
      └─ static/                 # 已用 npm run build 生成的产物，启动 C 后端即可直接访问
```

原仓库里被删掉的旧文件（如果你本地还有）：`pages/QaPage.jsx`、`pages/CodeGenPage.jsx`、`pages/AttributeRequestsPage.jsx`、`pages/RegistryPage.jsx`（旧）、`pages/ChatPage.jsx` 等，请删除，避免残留引用；本包 `src/` 与 `frontend/src/` 不含它们。

## 五、覆盖与启动

1. 备份后，用本包 `module-c-web` 覆盖 `abe-intelligent-platform/module-c-web`（`node_modules` 不用拷，已排除）。
2. 确认 `frontend/node_modules` 仍在（或在该目录执行一次 `npm install`）。
3. 依次启动：Qdrant → D/A(8080) → B(8081) → 8090 编排网关 → C 后端 `mvn spring-boot:run`（8088）。
4. 打开 `http://localhost:5173`（开发）或 `http://localhost:8088`（用已构建的 static）。
5. 若改前端后要更新 8088 托管版本：在 `frontend` 目录执行 `npm run build`。

## 六、联调自检建议

- 登录后工作台左下「我的授权属性」应能列出属性；若显示属性服务不可用，说明 8081 或 Vite 代理 `/api/auth`、`/api/ca` 未通。
- 发「解释 CP-ABE 与传统加密的区别」→ 右侧应出现 A 插件问答；发「生成 student AND xidian 的加密代码并运行」→ 应出现 A 策略 + B 任务 + 自动执行结果。
- 若只出现 A、没有 B：先看右侧「完整原始返回」里的 `gatewayResponse`，若其中没有 `codegen` 字段，问题在 8090 编排网关的意图路由（组员侧）；C 模块已保证只要网关返回就会展示。
- 若执行结果 `outcome` 非 `SUCCESS`，看 `message` 与「本次真实属性」是否满足任务策略，可在「注册中心属性」申请对应属性由管理员审批。