# B/C 工作台交接与启动说明

## 团队新版 C 工作台

使用 `module-c-web/frontend` 下的 C 前端。开发时在该目录执行 `npm ci`（依赖尚未安装时）和 `npm run dev`，打开 `http://localhost:5173/`。B 服务使用 `scripts/ca.ps1 -Action Start` 启动在 8081，提供登录、授权和任务执行接口。

新版 C 在进入工作台前检查 B 会话。普通用户注册登录后可在“属性申请”填写所需属性和理由，查看审批状态。管理员使用同一登录页，在“用户授权”查看待审批申请，点击“批准并授权”或填写意见后拒绝。批准时 B 在同一事务中保存授权和审批结果，拒绝只更新申请。管理员也可直接手动授予属性。用户回到“代码生成验证”刷新授权属性，再提交演示需求或执行已有链接任务。DSH 跳转 URL 应指向选定的 C 工作台地址，保留 `?task=` 参数；登录后会进入任务页。

启用属性申请前，在已有 MySQL 业务库执行 [attribute-requests.sql](../deploy/mysql/attribute-requests.sql)，重新打包并启动 B。旧账号、已授权属性和 CA 密钥继续使用。

用户可填写中文业务属性。管理员在审批页编辑“实际下发的属性”，例如把“财务部、经理”改为策略中的 `department_finance,position_manager`。批准后申请记录分别显示用户原申请和实际下发的属性。已经审批的历史申请保持原结果；如需补授，可用“用户授权”下方的手动授予入口。

在新版 C 的“用户授权”选择用户后，可查看和逐项删除当前授权，也可手动添加属性。删除影响后续 CA 签发；独立解密会在属性变化后废弃旧缓存并使用当前授权重新解密，完整验证任务则要求重新创建。已经看到的明文不会回收。

Vite 将 `/api/auth/*`、`/api/ca/*` 转到 8081，其余 `/api/*` 转到 C 后端 8088。首页联动需要另启 C 后端、D 与网关，涉及模型调用。部署 C 静态构建时，入口反向代理应保留同样的路由，转发 Cookie、Set-Cookie 和 CSRF 请求头，且不得开放 B 的 `/internal/**`。直接访问 8088 托管静态文件时不会自动获得开发代理。

任务从 DSH 对话开始：模型调用 abe_encrypt、abe_decrypt 或 abe_codegen_verify，用户点击返回链接进入工作台，核对类型后点击“确认：加密并发布”“确认：使用当前账号解密”或完整验证按钮。工作台继续对话创建的新任务同样需要明确确认，不再自动执行。

共享密文区为左侧导航中的独立页面，展示名称、发布者、策略、时间与完整密文 ID。工作台发布成功后提供“前往共享密文区查看”入口，进入该页时重新读取最新记录。复制 ID 后回到 DSH 说“帮我解密这个 ID”，不需要再次提供明文或策略；复制失败时可以直接选中记录中的 ID 输入框手动复制。属性不足时结果面板提供“前往申请属性”，获批后返回原未过期任务重试。解密文本在当前登录会话内存中保留，同账号切换导航页面后仍可查看；退出、切换账号、切换任务或刷新后不会从历史恢复。刷新保留上次执行状态，重新点击获取原文。

首次启用共享区需执行 `scripts/ca.ps1 -Action InitSharedCiphertexts`（已有账号与授权保留）。更新插件后在根目录运行 `node scripts/build-abe-task-plugins.mjs <现有Harness目录>`；前端运行 `npm run build`，更新对应本地插件后重启 Harness，并使用新构建重启 B/C/D 和网关。不要重复初始化 CA 密钥或重建知识库。完整跨账号与 Docker 联调结果须另行确认，构建通过不等于联调通过。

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

在 C 中打开已有任务链接，只需 MySQL、B、前端与 Docker，不依赖 D、Qdrant、网关或模型。后端的“接口可达”不代表密钥已解锁，密钥在首次业务请求时解锁；Docker 在任务执行后才显示实际结果。

需要由 C 创建自然语言任务时，从仓库根目录运行 `mvn -pl module-c-web spring-boot:run` 启动 8088，再按 [CA 接入说明](CA可信演示接入说明.md) 启动已有 Qdrant、`StartIntegration`（8080）和 `orchestrator/server.mjs`（8090）。网关使用当前终端环境变量，不自动加载 `.env.local`；默认本机地址无需另配。DSH 则沿用现有插件配置，确保任务创建到同一个 B 实例。

停止时在各服务终端 Ctrl+C；不停止或清空 MySQL、不删除密钥、不执行 Docker 全局清理。B 重启后原 Session 和任务均失效，需重新登录、重新创建任务。

## 基础演示顺序

C 工作台采用“普通用户注册 → 管理员手动授予属性 → 用户刷新并执行”的基础流程，并在此基础上提供单独的属性申请和审批页面，普通注册仍不附带属性。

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

旧版验收产物已从工作区清理；本轮验证范围以本文第六阶段说明和可复现的检查脚本为准，不将历史结论作为当前页面已验证的依据。

## 第六阶段接口联调与 Chrome 手工检查

已实际完成本机 HTTP 与 Docker 检查：无属性用户发布、独立会话跨账号解密、空属性/不匹配属性拒绝、重复发布防护、任务归属、授权变更后同任务重试、重启后共享密文保留，以及请求不得伪造属性。独立加密与独立解密的 Docker 编译、运行和清理均已确认；未执行 DSH 模型选工具或浏览器页面测试，不能据此宣布完整交互验收通过。

复现脚本为 `module-b-codegen/scripts/check-shared-ciphertext-http.py`：默认运行首轮检查，服务重启后使用 `--phase restart`。脚本复用现有管理员配置，使用三个独立测试账号与随机测试属性；只修改这些测试账号的授权，不输出凭据或明文。测试状态仅保存在被忽略的 `secrets/shared-ciphertext-check.json`，结果在被忽略的 outputs 下；不要提交这些文件。测试会保留一条非敏感共享样本供检查。

浏览器使用 Chrome，由用户手动操作：

1. 更新本地 abe-codegen、abe-workbench 插件并重启 DSH。先与模型说“打开工作台”，由返回链接进入 `http://localhost:5173`，不要混用 127.0.0.1 的浏览器地址。
2. 在 DSH 说“加密文本‘演示研究数据’，名称为研究报告，只允许 researcher 解密，并发布到共享区”。确认模型调用 abe_encrypt，点击任务链接后应先等待确认；点击加密发布后应出现密文 ID、代码、沙箱结果。点击“前往共享密文区查看”或左侧同名导航，独立页面应加载最新记录。只使用非敏感演示文本。
3. 复制该记录完整 ID，在 Chrome 的另一个独立个人资料或无痕会话登录另一个账号，再从 DSH 发起该 ID 的解密。普通标签页共享 Cookie；同一无痕会话中的多个窗口也可能共享会话，不能当作独立身份。
4. 无 researcher 属性时应拒绝；通过管理员审批获得同名 ASCII 属性后，返回原未过期任务重试应成功。明文只在当前结果面板显示；刷新、退出或切换任务后不应从历史恢复。过期任务从 DSH 为同一个密文 ID 重建，无需再次发布。
5. 检查复制权限被浏览器拒绝时可手动选中 ID；检查分页、刷新、空列表和失败重试。分别查看业务结果和 Docker 状态，不把“任务创建成功”当作“代码运行成功”。

Chrome 设置只作为本项目后续手工检查约定；自动检查脚本不驱动浏览器、不访问浏览器个人资料、不调用模型 API。

### 问答保留调整

历史与工作台左侧保留真实用户问题和系统实际回答，不再根据“加密、解密”等关键词把整条对话改成统一摘要。混合请求保留知识回答，同时展示实际创建的任务信息；任务执行后左侧补充后端结果、密文 ID 和代码验证状态。刷新或切换页面可恢复已有对话，账号之间继续隔离。

密码、API Key、私钥等凭据继续脱敏，实际恢复的明文仍只放在当前登录会话内存中；左侧也可在对应执行回复下临时展示它，不写入聊天缓存。旧版本已替换或丢弃的问题/回答无法自动找回，需要重新提问。部署此调整需更新 B、C、网关与 B 插件，并重启相关服务和 DSH；只刷新前端不足以修复旧后端的历史写入。


### 历史隔离与会话延续修正

历史查询、清空和运行详情由 C 后端转发 ABESESSION 到 B 的 `/api/auth/me` 验证身份，使用数据库用户 ID 校验归属，不信任前端传入的 userId。普通用户和管理员默认都只能查看自己的问答。C 需要能访问 B，认证地址复用 `ABE_CODEGEN_BASE_URL`，默认 http://127.0.0.1:8081；验证失败时不放行。

DSH 未登录工作台，创建的运行入口使用随机 UUID；首次登录打开链接时绑定账号，之后其他账号及匿名插件不能读取或追加。未绑定记录不出现在任何公共列表，请勿转发尚未绑定的入口链接。共享密文列表仍公开密文说明，不公开个人问答。

工作台内继续提问复用同一 runId，后端保留按顺序的提问、回答及脱敏执行回执。旧链接刷新可恢复该会话后续记录；历史页也提供对应会话入口。旧任务失效不会阻止阅读本人问答及继续提问。聊天缓存改用当前标签页 sessionStorage，退出/切换账号时清除；旧版 localStorage 对话及无归属公共测试证据不再读取。集成测试证据和备注按账号分别保存，自动证据不保存原始需求。

验证：先 `mvn -pl module-c-web -am compile -DskipTests`，再 `python module-c-web/scripts/check-history-isolation.py`（须已有 C 可执行 jar，使用随机端口及本地模拟认证/编排，不调用模型）；浏览器存储回归为 `node module-c-web/scripts/check-chat-isolation.mjs`。部署需构建前端、打包并重启 C，更新工作台插件并重启 DSH；本次无需数据库迁移。C 重启会清空内存问答记录，共享密文数据库不受影响，旧版已丢弃或无归属的记录不能自动恢复。


### 自然表达加密发布解析

工作台中的加密发布改为先调用 A 的 `POST /internal/rag/extract-encryption`，由模型提取公开名称、用户原始文本和访问策略，再检查缺项并创建 B 待确认任务。不再要求固定的“加密文本+引号”写法；“描述是今日天气”也可作为公开名称。前端已有的补充说明会一并交给模型，只追问仍缺少的字段。文本和名称必须能逐字对应用户原话，发布模式不再填入默认 demo，也不采用模型推测的用户授权。发布前仍需用户确认。

普通加密请求现在默认创建“加密并发布”任务，不再要求出现“发布、共享、名称”等关键词，也不追问是否发布。例如“帮我加密123456，名字是测试，只有学生能解密”应进入独立加密发布解析；字段齐全后返回待确认任务。用户明确要求不发布或生成/运行完整验证代码时，继续走原有不发布的完整验证流程，该流程还会尝试解密；知识问答和已有密文解密不受默认发布规则影响。此次默认行为调整只需更新并重启 8090 网关，重建 abe-codegen 插件后重启 DSH，不需要修改数据库、重建向量库或重新打包 A/B/C/D。

首次部署专用解析接口时，需打包 A 依赖并更新 8080 的 D 集成服务，再重启 8090 网关；已经部署该接口的环境，本次默认发布调整只按上一段更新网关和 DSH 即可。原 `/extract-policy`、普通问答、独立解密和完整验证接口保持兼容，不修改检索语料和数据库，不重建向量库。定向验证可使用模拟模型响应：`mvn -pl module-a-rag -am test "-Dtest=EncryptionExtractionTest,RagInternalControllerAccessTest" "-Dsurefire.failIfNoSpecifiedTests=false"`；网关回归为 `node --test orchestrator/encryption-flow.test.mjs`。这些命令不调用真实付费模型；本次默认发布调整未重新运行测试，实际自然语言理解效果由用户在页面手动确认。
