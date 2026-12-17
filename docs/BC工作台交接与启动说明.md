# B/C 工作台交接与启动说明

## 团队新版 C 工作台

使用 `module-c-web/frontend` 下的 C 前端。开发时在该目录执行 `npm ci`（依赖尚未安装时）和 `npm run dev`，打开 `http://localhost:5173/`。它和旧 `web/` 工作台的默认端口相同，请只启动其中一个。B 服务使用 `scripts/ca.ps1 -Action Start` 启动在 8081，提供登录、授权和任务执行接口。

新版 C 在进入工作台前检查 B 会话。普通用户注册登录后可在“属性申请”填写所需属性和理由，查看审批状态。管理员使用同一登录页，在“用户授权”查看待审批申请，点击“批准并授权”或填写意见后拒绝。批准时 B 在同一事务中保存授权和审批结果，拒绝只更新申请。管理员也可直接手动授予属性。用户回到“代码生成验证”刷新授权属性，再提交演示需求或执行已有链接任务。DSH 跳转 URL 应指向选定的 C 工作台地址，保留 `?task=` 参数；登录后会进入任务页。

启用属性申请前，在已有 MySQL 业务库执行 [attribute-requests.sql](../deploy/mysql/attribute-requests.sql)，重新打包并启动 B。旧账号、已授权属性和 CA 密钥继续使用。

用户可填写中文业务属性。管理员在审批页编辑“实际下发的属性”，例如把“财务部、经理”改为策略中的 `department_finance,position_manager`。批准后申请记录分别显示用户原申请和实际下发的属性。已经审批的历史申请保持原结果；如需补授，可用“用户授权”下方的手动授予入口。

在新版 C 的“用户授权”选择用户后，可查看和逐项删除当前授权，也可手动添加属性。删除影响后续 CA 签发；已有结果的任务在属性变化后要求重新创建。已经返回的结果和已下载的内容不会回收。

Vite 将 `/api/auth/*`、`/api/ca/*` 转到 8081，其余 `/api/*` 转到 C 后端 8088。首页联动需要另启 C 后端、D 与网关，涉及模型调用。部署 C 静态构建时，入口反向代理应保留同样的路由，转发 Cookie、Set-Cookie 和 CSRF 请求头，且不得开放 B 的 `/internal/**`。直接访问 8088 托管静态文件时不会自动获得开发代理。

在“代码生成验证”页点击“提交并执行演示”。网关生成任务后，工作台调用 B 执行，实际策略和结果显示在对话中。需求有歧义时先补充信息。从首页或 DSH 打开的任务需在对话中点击“执行链接任务”。

根目录 `web/` 提供可直接输入访问策略的基础工作台，适用于只演示 CA 流程的场景。

## 职责与源码入口

| 部分 | 入口 | 职责 |
| --- | --- | --- |
| C 工作台 | `module-c-web/frontend/src/App.jsx` 与 `pages/` | 登录、属性申请与授权、任务确认及结果展示 |
| 自然语言页面 | `HomePage.jsx`、`CodeGenPage.jsx` | 调用编排链路，取得待确认任务 |
| 开发代理 | `module-c-web/frontend/vite.config.js` | `/api/auth`、`/api/ca` → B 8081，其余 `/api` → C 8088 |
| 网关 | `orchestrator/server.mjs` | D 解析/问答、B 内部创建任务，不签发用户私钥 |
| B 认证授权 | `ca/AuthController.java`、`CaSecurityConfiguration.java`、`UserService.java` | Session、CSRF、数据库用户及属性 |
| B 任务 | `ca/CaTaskService.java` | 限时任务、账号绑定、执行与缓存 |
| B 密钥/沙箱 | `ca/CaKeyService.java`、`sandbox/CaExampleExecutor.java` | 解锁持久化业务密钥；仅公钥及当前用户私钥进入沙箱 |

Java 路径均相对 `module-b-codegen/src/main/java/com/abe/codegen/`。

## 本机日常启动

保留现有 `.env.local`、`secrets/ca`、`secrets/demo-access.properties`、`secrets/ca-validation-users.properties`，不打印凭据，不重复执行 InitAdmin/InitKeys。不删除 MySQL 数据或重建密钥。

1. 确认本机 MySQL 服务可用；打开 Docker Desktop 并等待 Linux 引擎就绪。Docker 引擎可连接不代表固定镜像、挂载和项目工件均准备完成，最终看任务返回的沙箱结果。
2. 如源码有变化需重新打包，在根目录运行（跳过测试）：

```powershell
Set-Location D:\abe-intelligent-platform
mvn -pl module-b-codegen,module-d-integration -am package "-Dmaven.test.skip=true"
```

3. 终端一从根目录启动 B：

```powershell
.\scripts\ca.ps1 -Action Start
```

4. 终端二启动 C 工作台：

```powershell
Set-Location .\module-c-web\frontend
# 仅首次安装或锁文件变化时执行 npm ci
npm run dev
```

使用 `http://localhost:5173`，不要混用 localhost 与 127.0.0.1，以免切换浏览器会话。B 默认 8081；若端口或地址变化，需同步修改代理和创建任务的插件/网关地址。B 恢复后可以刷新 C 页面重新载入任务。

使用根目录 `web/` 直接输入策略，或在 C 中打开已有任务链接，只需 MySQL、B、前端与 Docker，不依赖 D、Qdrant、网关或模型。后端的“接口可达”不代表密钥已解锁，密钥在首次业务请求时解锁；Docker 在任务执行后才显示实际结果。

需要由 C 创建自然语言任务时，从仓库根目录运行 `mvn -pl module-c-web spring-boot:run` 启动 8088，再按 [CA 接入说明](CA可信演示接入说明.md) 启动已有 Qdrant、`StartIntegration`（8080）和 `orchestrator/server.mjs`（8090）。网关使用当前终端环境变量，不自动加载 `.env.local`；默认本机地址无需另配。DSH 则沿用现有插件配置，确保任务创建到同一个 B 实例。

停止时在各服务终端 Ctrl+C；不停止或清空 MySQL、不删除密钥、不执行 Docker 全局清理。B 重启后原 Session 和任务均失效，需重新登录、重新创建任务。

## 基础演示顺序

原 `web/` 工作台采用“普通用户注册 → 管理员手动授予属性 → 用户刷新并执行”的基础流程。新版 C 在此基础上提供单独的属性申请和审批页面，普通注册仍不附带属性。

管理员应先核实用户身份，再选择目标用户，输入逗号分隔的属性，例如 `department_finance,position_manager`。属性必须与策略中的标识完全一致，区分大小写；后端按 `AttributeRules` 校验名称、重复和数量。授权是增量添加，不替换已有属性。策略内容或用户提出的需求不能作为自动授予属性的依据。

新用户可将用户名告知管理员；管理员刷新用户列表后即可选择。管理员使用自己的浏览器会话，用户保留当前任务等待授权；单机演示可用另一浏览器或隐私窗口，普通标签页会共享 Session。未执行且未过期的任务，授权后刷新属性即可继续；已有缓存结果的任务需重新创建。知识库问答插件无需 ABE 属性，页面中的授权提示仅针对加解密执行。

1. 管理员登录，刷新用户列表，为演示用户授予属性。账号角色 ADMIN 本身不提供 ABE 属性。属性区分大小写，采用策略中的同名标识。
2. 管理员退出，普通用户登录并刷新属性。需要注册时使用普通用户注册；注册后仍需管理员授权。已有演示用户直接复用，不重复创建。
3. 直接输入 `department_finance AND position_manager`，创建任务并核对策略、明文和到期时间。演示只用非敏感明文 `demo`。
4. 用户确认执行，查看真实授权属性、后端 outcome、恢复明文、业务密文、源码及 Docker 编译/运行/清理/outcome。属性不足的用户使用新任务演示拒绝。
5. DSH 场景先由插件返回 `?task=<id>` 链接，再在工作台登录、核对并确认。链接只创建任务，不自动执行。任务绑定后其他账号不能读取或执行。

同一任务会缓存首次结果。授权变更后，尚未执行的任务可以刷新属性后继续，已执行的任务需重新创建。

## C 对接契约

均为同源 JSON；登录是表单编码。浏览器管理 HttpOnly Session Cookie；不存储密码、Cookie、私钥到 localStorage。每次写请求先 `GET /api/auth/csrf`，读取 `headerName`、`token` 并作为请求头提交；登录后下次写操作重新取 token。

| 接口 | 请求/响应要点 |
| --- | --- |
| `GET /api/auth/me` | 当前用户 `{id, username, role}`，未登录 401 |
| `POST /api/auth/register` | `{username,password}`，固定普通用户，无初始属性 |
| `POST /api/auth/login` | 表单 `username,password`；成功后刷新用户及属性 |
| `POST /api/auth/logout` | 注销会话，清理当前页面账号和结果 |
| `GET /api/ca/attributes/me` | 数据库授权的字符串数组 |
| `GET /api/ca/admin/users` | 管理员读取用户列表 |
| `POST /api/ca/admin/attributes/grant` | 管理员提交 `{userId,attributes: string[]}` |
| `POST /api/ca/tasks` | `{requirement,policy,plaintext}`，返回 `{id,requirement,policy,plaintext,expiresAt}` |
| `GET /api/ca/tasks/{id}` | 登录后载入任务，不执行 |
| `POST /api/ca/tasks/{id}/execute` | 空 JSON 对象，身份取 Session，属性取数据库 |

执行响应：`outcome,message,policy,attributes,ciphertext,recovered,javaSource,sandbox`。`sandbox` 包含 `compilation,execution,outcome,cleanup,message`。后端 `SUCCESS` 与 `POLICY_NOT_SATISFIED` 分别表示成功、策略拒绝；网络或 HTTP 异常不生成虚假业务结果。沙箱阶段 `NOT_RUN` 为未执行，清理 `NOT_NEEDED` 为无需清理；`ENVIRONMENT_UNAVAILABLE` 不是通过。后端成功与 Docker 失败可以同时出现。

内部 `/internal/ca/tasks` 仅供本机插件/网关创建任务，不能经公网反向代理开放。前端不得提交 attributes、userId、role 作为任务授权。生产部署需提供与 Vite 等效的同源代理，静态构建本身不提供接口。

## 常见提示与处理

| 情况 | 处理 |
| --- | --- |
| B 连接失败、代理 502/504 | 启动 B，检查 8081 及代理，再点击重连；不重新初始化密钥 |
| 401 未登录/Session 到期 | 重新登录；服务重启后的任务需重新创建 |
| 无属性 | 联系管理员授予，用户刷新属性 |
| 403 | 查看返回消息；可能是任务已被他人领取、管理员权限不足或 CSRF 无效，不一律当作属性不足 |
| 404 任务不存在/已过期 | 30 分钟到期或 B 重启均可能导致，回到入口新建任务 |
| CA 503 未就绪 | 检查本机配置、密钥目录和解锁口令；保留密钥，不自动 Setup |
| 策略拒绝 | 确认真实属性和策略，补授后新建任务 |
| Docker 环境不可用 | 检查 Linux 引擎、固定镜像、本地依赖及挂载；已有业务结果仍可查看 |
| 网关未连接 | 不影响直接策略 CA 演示；需要模型链路时再启动 D/Qdrant/网关 |

## 验证边界

2026-12-08 历史实测：46 项接口/重启检查及真实 DSH→工作台→CA→Docker 联调通过，详见 [CA 验收记录](../outputs/CA验收记录.md)。这不代表本轮页面变更已经验证。
