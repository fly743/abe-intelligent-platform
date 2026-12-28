# B 模块加解密解耦与共享密文接口约定

状态：第一至五阶段代码已接入：共享存储、三类任务、独立源码与 Docker 执行、DSH 三工具及工作台共享区。新类型返回 javaSource，并在具备输入且尝试代码执行时返回 sandbox；无授权属性或仅恢复已提交的发布结果时 sandbox 为 null。前端要求显式确认任务，解密明文仅在当前登录会话内存中保留。第六阶段本机多账号 HTTP、持久化重启及 Docker 检查已通过（首轮 32 项、重启及补充检查 29 项断言）；DSH 模型选工具及 Chrome 页面交互仍待用户手工验收，不等于完整交互已经验收。

## 1. 第一版范围

实现文本加密并发布、公共共享密文列表、按当前登录账号独立解密、对应 Java 示例代码与 Docker 验证；保留原有完整加解密验证入口。

用户入口沿用当前方式：先在 DSH 与模型对话，由工具创建任务并返回工作台链接，再进入工作台查看并执行。共享区只负责展示和复制 ID；解密需求回到 DSH 提出。不新增绕过 DSH 的工作台加密、解密表单。保留已有会话创建 API 供兼容调用，不将其扩展为新的用户入口。

- 所有登录用户均可查看发布记录的名称、发布者、访问策略、ID 和创建时间。
- 加密者不需要具有满足解密策略的属性；解密使用后端查询到的真实授权属性。
- 名称和策略等展示信息公开，名称不得填写敏感内容。第一版只处理非敏感演示文本。
- 不做文件上传下载、私密分享、搜索、撤回、删除、改名、密钥轮换、长期用户私钥托管。
- 第一版每次解密按当前有效授权签发临时用户私钥；不向用户或模型交付私钥。
- 原有 `abe_codegen_verify` 仍是当前真实授权下的完整演示，不增加任意模拟属性参数。隔离的模拟模式后续另做。

## 2. 第一阶段核对的代码基础

本表记录拆分前的基线，后续阶段的实现状态见文首和第 7 节，不将基线描述当作当前全部能力。

| 当前实现 | 路径 | 后续处理 |
| --- | --- | --- |
| 加密、解密、密文导入导出已独立提供 | `module-b-codegen/src/main/java/com/abe/codegen/crypto/BswCryptoService.java` | 复用，不修改底层算法 |
| 任务为 30 分钟内存数据，同一次 execute 中加密、签发和解密；已执行任务绑定账号 | `module-b-codegen/src/main/java/com/abe/codegen/ca/CaTaskService.java` | 增加任务类型，持久化密文独立于临时任务 |
| 公钥与受保护主密钥可恢复，不自动重新初始化 | `module-b-codegen/src/main/java/com/abe/codegen/ca/CaKeyService.java` | 复用同一套业务参数 |
| 登录、CSRF、管理员与普通用户权限已经配置 | `module-b-codegen/src/main/java/com/abe/codegen/ca/CaSecurityConfiguration.java` | 新接口沿用 |
| 当前沙箱模板重新加密后解密，不读取后端那一份密文 | `module-b-codegen/src/main/java/com/abe/codegen/sandbox/CaExampleExecutor.java` | 增加独立模板，解密读取持久化的同一份密文 |
| 插件只创建任务并返回链接 | `harness-plugin/abe-codegen/src/index.ts` | 同一插件内新增两个工具 |
| C 使用 Session 和 CSRF 请求 B | `module-c-web/frontend/src/api/caApi.js`、`module-c-web/frontend/vite.config.js` | 新接口放在现有 `/api/ca` 代理下 |
| C 部分入口自动执行任务，与接入文档中的确认描述有差异 | `module-c-web/frontend/src/pages/HomePage.jsx` | 新流程统一显式确认；移除该任务流的自动执行 |
| C 已对部分字段脱敏，但不是原始自然语言文本的完整保密机制 | `RunStoreService.java`、`chatStore.js`、`status.js` | 新执行结果按白名单进入快照；明文使用临时页面状态 |
| 数据库使用 JPA、MySQL，`ddl-auto: validate`，不自动建表 | `module-b-codegen/src/main/resources/ca-database.yml` | 第二阶段提供增量建表 SQL，不能重跑已有初始化脚本 |

## 3. 三个标识和三条流程

### 3.1 标识

- `taskId`：临时任务 UUID，30 分钟过期、重启失效，仅用于读取待确认任务和执行。
- `ciphertextId`：持久化业务 ID，采用 `CT-` 加完整随机 UUID，例如 `CT-550e8400-e29b-41d4-a716-446655440000`。C 展示时可以缩略，复制和工具输入必须使用完整值。
- `runId`：沿用 C 的对话运行编号，仅关联脱敏阶段摘要，不作为身份凭据或共享密文 ID。

不得互相替代；临时任务过期不影响已发布密文。不同用户读取同一密文时，各自创建解密任务，不复用发布者的任务。

### 3.2 加密发布

用户先在 DSH 描述名称、文本和策略 → Harness 工具创建 `ENCRYPT` 任务并返回工作台链接 → 登录进入工作台 → 查看公开范围提示、策略及名称 → 明确确认“加密并发布” → B 以执行账号绑定任务、执行加密并原子保存密文 → 返回 ID → 刷新共享列表。

第一版 `ENCRYPT` 就代表“加密并公开发布”，不额外提供未发布草稿状态。用户只说“加密”但未明确发布时，工具解释公开范围，执行前由工作台确认；访问链接、读取任务本身不能触发发布。

### 3.3 独立解密

登录用户浏览共享列表并复制 ID → 向 Harness 提出解密需求 → 创建 `DECRYPT` 任务 → 工作台确认“使用当前账号解密” → B 查询最新授权、读取持久化密文并签发临时私钥 → 返回明文或属性不满足提示。

解密时不再传入明文、访问策略或用户属性。公开展示的策略不作为最终授权结果；最终由实际密文和解密过程判断。ADMIN 角色不绕过 ABE 属性条件。

### 3.4 完整验证

原有调用省略任务类型时按 `VERIFY` 处理，仍使用当前真实授权属性完成演示，不保存为公共密文。现有算法与结果语义保留；C 的执行交互统一为显式确认。

## 4. 临时任务契约

### 4.1 创建接口

复用现有 `POST /internal/ca/tasks` 和 `POST /api/ca/tasks`，扩展请求结构。前者仍只允许本机插件创建，不能执行任务或声明身份；后者要求登录及 CSRF。

| 字段 | ENCRYPT | DECRYPT | VERIFY |
| --- | --- | --- | --- |
| `type` | `ENCRYPT` | `DECRYPT` | `VERIFY`；省略时默认此值 |
| `requirement` | 可选，最多 4096 个 Java 字符单元 | 同左 | 同左 |
| `name` | 必填，去除首尾空白后 1～100 个 Java 字符单元，不允许控制字符 | 不传 | 不传 |
| `policy` | 必填，最多 4096 个 Java 字符单元，沿用现有解析器 | 不传，从密文记录读取 | 必填，沿用现有解析器 |
| `plaintext` | 必填，UTF-8 为 1～4096 字节，不自动补 demo | 不传 | 沿用当前未提供时使用 demo 的规则及 4096 字节上限 |
| `ciphertextId` | 不传 | 必填，完整规范化 ID | 不传 |

`requirement` 未提供时存空字符串，只用于临时任务；不进入共享表。属性支持范围不变：ASCII 标识符、正向属性、AND、OR、括号，不新增 NOT、任意门限或数值比较。属性名仍遵循现有 `AttributeRules`。

不属于该类型的业务字段只允许省略或为 null；传入非 null 值返回 400。未知字段与任何 `userId`、`attributes`、`creator`、密钥或凭据字段拒绝接受。中文到属性标识符的映射由模型解释，不得自动增加真实授权。

示例：

```json
{
  "type": "ENCRYPT",
  "name": "实验报告",
  "policy": "teacher OR researcher",
  "plaintext": "本次实验的非敏感演示数据"
}
```

```json
{
  "type": "DECRYPT",
  "ciphertextId": "CT-550e8400-e29b-41d4-a716-446655440000"
}
```

### 4.2 读取与执行

- `GET /api/ca/tasks/{taskId}`：读取待确认信息，不执行。
- `POST /api/ca/tasks/{taskId}/execute`：携带当前会话 CSRF，绑定当前账号并执行。
- 不新增内部执行接口，不把 Session、账号密码或用户属性放入 Harness 参数、链接或源码。
- 内部创建的未领取任务仍按随机 ID 查找，只有非敏感演示数据；在 execute 中原子绑定首次执行账号，绑定后其他账号读取或执行均为 403。网页登录创建的任务直接绑定创建账号。
- 返回视图保留 `id`、`requirement`、`policy`、`plaintext`、`expiresAt`，新增 `type`、`name`、`ciphertextId`。不适用字段为 null；`plaintext` 统一仅返回 `[已脱敏]` 或 null，原文只在 B 临时任务内供执行使用。`DECRYPT` 的名称及策略从数据库补充。
- 明文和原始需求不会写入 URL。问答快照保留用户原始问题和实际回答；执行对象只提交允许的摘要字段。
- 按问答保留需求，视图 requirement 优先返回 DSH 工具提供的用户原始问题；旧调用未提供时才返回操作摘要。独立 plaintext 字段仍脱敏，任务完成后释放输入引用。

### 4.3 执行结果

保留当前结果字段 `outcome`、`message`、`policy`、`attributes`、`ciphertext`、`recovered`、`javaSource`、`sandbox`，新增 `type`、`ciphertextId`、`name`、`createdAt`。

- `outcome` 表示 B 后端业务结果：`SUCCESS` 或 `POLICY_NOT_SATISFIED`。基础设施失败使用下一节的 HTTP 错误，不伪装成成功。
- 新类型的 `ciphertext` 固定为 null，二进制不通过公共列表或执行 JSON 分发；旧 `VERIFY` 保留原字段行为。
- `ENCRYPT` 成功返回密文 ID、名称、发布时间，`recovered` 为 null；`attributes` 为空数组，不要求账号已有属性。
- `DECRYPT` 仅成功时返回 `recovered`；失败时为 null。`attributes` 是执行时查询的当前账号授权，不接受客户端覆盖。
- `VERIFY` 的 `ciphertextId`、`name`、`createdAt` 为 null，继续返回现有验证信息。
- `javaSource` 为模板生成源码；未生成时为 null，不得含明文或私钥常量。
- `sandbox` 沿用现有 `SandboxResult`，未开始时为 null；编译、执行、清理及 outcome 按原枚举报告。后端成功不代表 Docker 成功。
- 含执行结果的 B 响应设置 `Cache-Control: no-store`。解密明文仅保存在当前登录会话内存状态，不写 localStorage、运行快照、日志或验收证据。

## 5. 共享密文持久化与查询

### 5.1 拟新增表 `shared_ciphertexts`

| 列 | 拟定类型 | 约束/用途 |
| --- | --- | --- |
| `id` | VARCHAR(39) | 主键，CT- 加 UUID |
| `name` | VARCHAR(100) | 非空，公开名称 |
| `creator_id` | BIGINT | 非空，关联 users.id，来自执行会话 |
| `policy` | TEXT | 非空，经现有解析器校验的策略 |
| `ciphertext_data` | MEDIUMBLOB | 非空，保存现有 exportCiphertext 的完整二进制包 |
| `system_fingerprint` | BINARY(32) | 非空，使用现有 publicKeyFingerprint 能力计算 |
| `source_task_id` | CHAR(36) | 非空唯一，加密发布幂等标识 |
| `created_at` | TIMESTAMP(6) | 非空，UTC，由后端生成 |

新增 `(created_at, id)` 索引用于稳定倒序分页。密文记录一经发布不修改策略和内容；重新加密产生新记录。第一版不保存原始需求、明文、用户私钥或主密钥。创建者名称查询 users.username，不返回账号密码哈希或整个实体。

第二阶段提供独立增量 SQL，并同步首次部署脚本；对已有库只执行新增表脚本，不清空用户或授权。JPA 的扫描范围需与当前 `CaPersistenceConfiguration` 一致。

### 5.2 新增查询接口

| 方法与路径 | 用途 | 权限 |
| --- | --- | --- |
| `GET /api/ca/ciphertexts?page=0&size=20` | 公开元数据分页列表 | 已登录 |
| `GET /api/ca/ciphertexts/{ciphertextId}` | 单条公开元数据 | 已登录 |

分页 page 从 0 开始，size 为 1～50，默认 20；无效参数为 400。排序固定 `created_at DESC, id DESC`，第一版使用普通分页，新增数据后允许刷新回首页。

响应保持 B 现有直接 JSON 风格，不套 C 的 `code/data` 外层：

```json
{
  "items": [
    {
      "ciphertextId": "CT-550e8400-e29b-41d4-a716-446655440000",
      "name": "实验报告",
      "creatorName": "user_a",
      "policy": "teacher OR researcher",
      "createdAt": "2026-12-27T08:00:00Z"
    }
  ],
  "page": 0,
  "size": 20,
  "totalElements": 1,
  "totalPages": 1
}
```

详情返回 items 中的同型对象。列表/详情不返回密文字节、原始需求、明文、授权属性、用户 ID、source_task_id 或指纹。界面不提前断言用户一定能解密，实际点击确认后再判断。

## 6. 错误、幂等与执行边界

### 6.1 新流程的错误响应

错误 JSON 至少包含 `errorCode`、`message`、`failureStage`；沿用 caApi 保留 HTTP 状态的行为，不把基础设施失败包装为 HTTP 200。安全过滤器的现有 401/403 响应只有 message 时，C 仍按 HTTP 状态处理。

| HTTP/结果 | errorCode / outcome | 场景 |
| --- | --- | --- |
| 400 | `INVALID_INPUT` | 缺字段、超长、非法策略/类型/分页/ID |
| 401 | `UNAUTHENTICATED` | 未登录或会话失效 |
| 403 | `FORBIDDEN` | 任务归属冲突、CSRF 失败；根据 message 区分 |
| 404 | `TASK_NOT_FOUND` | 临时任务不存在或过期，统一响应 |
| 404 | `CIPHERTEXT_NOT_FOUND` | 合法格式 ID 对应记录不存在 |
| 409 | `ATTRIBUTES_CHANGED` | 完整验证的缓存与最新属性不一致，需从 DSH 新建任务；独立解密自动废弃旧缓存并按最新属性重新执行 |
| 409 | `KEY_SYSTEM_MISMATCH` | 当前 CA 参数不能读取该密文，不自动重新初始化 |
| 503 | `CA_UNAVAILABLE` | CA 未初始化或不能恢复 |
| 503 | `STORAGE_UNAVAILABLE` | 共享记录读取或保存失败 |
| 500 | `EXECUTION_FAILED` | 其他后端处理错误，响应不含内部堆栈或敏感数据 |
| 500 | `CIPHERTEXT_INVALID` | 持久化密文无法通过现有导入校验；由维护者检查，不提示用户盲目申请属性 |
| 503 | `EXECUTION_INTERRUPTED` | 执行被中断，可重试原任务，不重复发布 |
| 429 | `TASK_QUEUE_FULL` | 临时任务容量已满，稍后从 DSH 重试 |
| 200 | `POLICY_NOT_SATISFIED` | 已完成业务判断，当前属性不满足；recovered 为 null |

无授权属性的独立解密也归为 `POLICY_NOT_SATISFIED`，不生成空属性私钥，未执行的沙箱为 null。加密无需读取属性。`failureStage` 新流程采用 `VALIDATION`、`TASK`、`AUTHORIZATION`、`KEY`、`STORAGE`、`EXECUTION` 中适用值；既有接口不在本阶段批量重构。

### 6.2 幂等与授权时效

- 同一加密任务串行绑定、执行，通过 source_task_id 唯一约束保证重复请求最多发布一条。若提交成功后响应丢失，重试查询原记录并返回同一 ID。
- 不在数据库事务内等待 Docker；先完成后端加密及事务提交，再执行代码验证。若数据库不可用，不宣称发布成功。
- 同一任务已有发布记录时，不重新加密、不重复插入；即使 Docker 失败，也不回滚已经发布的记录，页面分别提示“发布成功”和“沙箱验证失败/未完成”。不因普通重试自动重复运行已有沙箱结果。
- 在调用独立沙箱前缓存后端业务结果。沙箱前置检查中断、容器中断和执行异常作为 sandbox 状态返回，不覆盖业务 outcome；已知清理结果直接报告，未知清理结果标为失败并提示维护者检查 Docker。
- 若只从数据库恢复已提交的发布结果，不再运行加密代码：返回同一密文 ID 和生成源码，sandbox 为 null，表示本次没有新的沙箱结果；不能据此显示“代码运行成功”。
- 每次返回缓存的解密结果前重新读取当前授权；独立解密属性已变更时废弃旧缓存，直接使用同一任务按最新属性重算，便于用户获批后重试，也防止撤权后返回旧明文。完整验证已释放输入明文，属性变化时要求从 DSH 新建任务。单次执行按签发时的授权快照判断。
- 属性撤销仅影响后续在线签发/解密请求，不能收回用户已经看到的明文，也不宣称实现了密码学层面的旧私钥撤销。
- 首次执行失败后任务仍绑定首次执行账号，其他账号不能接管；过期后可重新创建解密任务。
- 数据库保存记录及已有私钥不依赖浏览器生命周期；已发布密文的解密必须使用原体系，CA 恢复失败时拒绝服务。

## 7. Java 生成代码和沙箱约定

B 后端产生并保存的密文是业务上的唯一记录。第一版选择“后端先完成业务操作，沙箱验证生成源码”，不将沙箱运行作为发布事务的一部分。

- `ENCRYPT`：生成只依赖公钥、策略和运行时明文输入的加密代码；沙箱独立生成示例密文，仅证明该代码执行情况，不替换已发布密文，不要求两次随机加密的结果相同。
- `DECRYPT`：生成读取公钥、当前账号临时私钥及密文包的解密代码；沙箱输入必须是数据库保存的同一份 ciphertext_data，禁止重新加密明文后冒充独立解密。
- `VERIFY`：保留现有完整演示模板和可信授权方式。
- 主密钥不进入沙箱；用户私钥通过现有有界输入管道交付，执行后尽力清理内存。源码及容器参数不包含密钥和明文。
- 独立解密沙箱只输出状态，不把恢复明文写入 stdout、stderr 或日志。页面明文来自 B 的当前账号响应。
- 独立加密使用完整状态行 ENCRYPTION_SUCCESS，解密和完整验证使用 DECRYPTION_SUCCESS；必须同时匹配退出码和对应操作的完整标记，不将加密代码误判为解密成功。
- 输入沿用有界长度前缀协议和总计 1 MiB 上限。独立加密传入公钥与至多 4096 字节明文；独立解密传入公钥、获签私钥和数据库密文包，不传入明文。用户私钥字节和管道输入在返回时尽力清理。
- 保留现有禁网、资源限制、超时和清理状态，不增加任意源码执行能力。

## 8. Harness、调度与 C 工作台约定

### 8.1 Harness

仍在现有 abe-codegen 插件中注册工具，不新增部署单元：

| 工具 | 参数 | 行为 |
| --- | --- | --- |
| `abe_encrypt` | requirement、name、policy、plaintext | 创建 ENCRYPT 任务并返回工作台链接 |
| `abe_decrypt` | requirement、ciphertextId | 创建 DECRYPT 任务并返回工作台链接 |
| `abe_codegen_verify` | 保留现有 requirement、policy、plaintext | 创建 VERIFY 任务并返回工作台链接 |

工具不接收 run-time 身份或私钥，不声称任务已执行。保留 `?task=<taskId>` 链接格式；可继续关联原 runId，但只有 B execute 响应决定实际业务结果。

### 8.2 工作台调度

`orchestrator/server.mjs` 当前创建的是原有完整验证任务；后续在现有 DSH 对话链路内扩展意图路由，不增加独立的工作台任务发起入口：

- “加密并发布”整理名称、明文和策略，创建 ENCRYPT。
- “解密 CT-...”只整理完整 ID，创建 DECRYPT，不要求再次给出策略。
- “验证加解密代码/完整演示”走 VERIFY。
- 意图或策略分组不明确时澄清，不能把解密需求退化成重新加密再验证。
- C 的编排转发与结果展示同步透传 type，未知类型不默认执行；不改变 A 知识问答的边界。

### 8.3 C 交互

- 共享区展示名称、发布者、策略、时间、完整 ID 的复制操作，以及刷新、分页、加载中、空列表和失败状态。
- 第一版不添加列表解密按钮，用户复制 ID 后通过对话创建解密任务。
- 执行按钮随类型分别显示“加密并发布”“使用当前账号解密”“执行完整验证”。
- 移除该任务流的入口自动执行和对话返回后的自动执行；必须由用户点击确认，按钮执行期间禁用。
- 加密确认区明确说明元数据对所有登录用户公开；发布成功刷新列表并展示同一 ciphertextId。
- 所有名称、策略、消息按普通文本渲染，不作为 HTML 插入。
- 解密明文使用独立的登录会话内存状态；同账号切换导航页面时保留，新建对话、换任务、退出登录、会话失效、切换账号时清空。刷新后只恢复上次执行摘要，原文需重新获取，不从持久化缓存恢复明文。
- 运行快照及聊天历史保留真实问题、实际回答、追问与任务回执；不得仅凭加密相关关键词将整条问答替换为摘要。执行对象仍只上传 type、taskId、ciphertextId、状态等允许字段，不上传恢复明文或私钥。
- C 后端保留原始提问与实际返回的问答结果，继续对凭据及 plaintext/recovered 独立字段脱敏；运行事件中的 execution 由后端再次限定字段。前端按账号和运行编号保存真实对话及澄清输入，刷新或切换页面后恢复对话；恢复明文仅从当前登录会话内存展示，不写入聊天记录。旧版已经丢弃的原文无法凭摘要恢复。
- 工作台展示插件支持传入 B 返回的 taskId，只生成原任务链接，不再次发起调度；这避免模型在多工具联动时重复创建加密任务。
- 身份隔离不能依赖前端隐藏。任务读取与执行由 B 检查归属，解密结果不通过 C 的通用 runId API 提供。
- 同源 Session 和 CSRF 沿用 caApi；开发/部署中的 `/api/auth`、`/api/ca` 必须指向创建任务的同一个 B 实例。

## 9. 后续阶段与交付边界

| 阶段 | 主要改动位置 | 完成标准 |
| --- | --- | --- |
| 2：持久化与查询 | B ca/entity、ca/repository、新增查询服务/控制器；deploy/mysql 增量 SQL | 表结构、持久化服务和登录查询接口就绪；跨账号查询与重启场景到第 6 阶段联调 |
| 3：业务解耦 | CaTaskService、CaController、CaTaskInternalController、必要异常映射 | ENCRYPT / DECRYPT / VERIFY 三种任务的执行、归属和幂等逻辑完成 |
| 4：生成与沙箱 | CaExampleExecutor、必要的固定模板执行适配 | 分别生成加密/解密代码；解密沙箱读取同一份持久化密文 |
| 5：插件及工作台 | harness-plugin/abe-codegen/src/index.ts、orchestrator/server.mjs、C 编排转发、caApi.js、HomePage.jsx、共享区组件、历史脱敏相关代码 | 工具和对话正确选型，显式执行、共享列表及临时明文展示接通；重建对应插件和前端产物 |
| 6：联调验证 | 受影响 B、C、Harness 调用链 | 按下面清单实际验证并记录结果 |

B、C 由同一开发者实现，仍以本文接口为边界，避免页面直接访问数据库或通过内部接口伪造身份。每阶段只做必要改动，不夹带无关重构，不重建 A 的知识库，不批量调用模型 API。

## 10. 计划中的验收清单（尚未执行）

1. A 没有研究人员属性，仍可成功发布 teacher OR researcher 的演示密文。
2. B 被授予 researcher 属性，从共享区发现记录，使用自己的解密任务恢复原文。
3. C 不满足策略或没有属性时不能取得明文；ADMIN 没有相应属性也不能绕过策略。
4. 重复点击、重复请求及提交后响应丢失均只产生一条共享记录。
5. 临时任务过期或 B 重启后，旧记录仍在；重新创建解密任务可恢复原文，前提是数据库与原 CA 参数正常。
6. 未登录、CSRF 错误、其他账号领取的任务、记录不存在等情况按约定失败。
7. 授权变更后旧解密任务不返回旧明文缓存，而是按最新属性重新解密；获批后同一未过期任务可重试成功，撤权后同一任务不再返回原明文。单次请求的授权快照语义明确。
8. Docker 不可用、编译/执行失败、超时或清理失败时，业务结果与沙箱结果分别显示，不重复发布。
9. 独立解密模板读取的确实是数据库保存的密文，不是本次执行新加密的样本。
10. 列表、详情、runId 快照、localStorage、日志、源码和跨账号页面均不含原始明文、恢复明文或私钥；仅当前登录执行者的即时响应和临时界面可展示解密文本。
11. 老参数调用仍创建 VERIFY，原有完整验证及 A 的知识问答不被新路由破坏。

第一阶段完成定义：形成上述可实施约定并核对代码入口；后续阶段才新增接口、表及执行逻辑。本阶段的源码阅读不能替代运行验证。


### 历史隔离与会话延续修正

历史查询、清空和运行详情由 C 后端转发 ABESESSION 到 B 的 `/api/auth/me` 验证身份，使用数据库用户 ID 校验归属，不信任前端传入的 userId。普通用户和管理员默认都只能查看自己的问答。C 需要能访问 B，认证地址复用 `ABE_CODEGEN_BASE_URL`，默认 http://127.0.0.1:8081；验证失败时不放行。

DSH 未登录工作台，创建的运行入口使用随机 UUID；首次登录打开链接时绑定账号，之后其他账号及匿名插件不能读取或追加。未绑定记录不出现在任何公共列表，请勿转发尚未绑定的入口链接。共享密文列表仍公开密文说明，不公开个人问答。

工作台内继续提问复用同一 runId，后端保留按顺序的提问、回答及脱敏执行回执。旧链接刷新可恢复该会话后续记录；历史页也提供对应会话入口。旧任务失效不会阻止阅读本人问答及继续提问。聊天缓存改用当前标签页 sessionStorage，退出/切换账号时清除；旧版 localStorage 对话及无归属公共测试证据不再读取。集成测试证据和备注按账号分别保存，自动证据不保存原始需求。

验证：先 `mvn -pl module-c-web -am compile -DskipTests`，再 `python module-c-web/scripts/check-history-isolation.py`（须已有 C 可执行 jar，使用随机端口及本地模拟认证/编排，不调用模型）；浏览器存储回归为 `node module-c-web/scripts/check-chat-isolation.mjs`。部署需构建前端、打包并重启 C，更新工作台插件并重启 DSH；本次无需数据库迁移。C 重启会清空内存问答记录，共享密文数据库不受影响，旧版已丢弃或无归属的记录不能自动恢复。
