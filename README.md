# ABE-project

本仓库用于协作开发 ABE Intelligent Platform，按项目实施任务分为知识问答、代码生成与验证、Web 展示、系统集成与测试四部分。任务推进顺序以 `docs/项目背景与任务记忆.md` 记录的项目实施方案图片为准；技术选型可按团队后续决定调整。

一句话链路：**用自然语言描述「谁能看什么」→ 解析成访问策略 → 检索理论依据 → 生成并验证可运行的 ABE 示例代码 → 在 Web 工作台展示全过程。**

知识检索模块的现状、内部接口、配置与后续工作见 [技术文档](docs/ABE知识检索模块技术文档.md)。团队成员首次配置与导入请参阅 [团队本机部署指南](docs/团队本机部署与语料导入.md)。答辩/演示流程见 [演示 Runbook](docs/演示Runbook.md)。

## 快速启动

各进程分别占一个 PowerShell 窗口，缺任何一个都会让链路降级（前端顶部的健康指示灯会变红）。

| 序 | 进程 | 端口 | 启动方式 |
| --- | --- | --- | --- |
| 1 | Qdrant（向量库） | 6333 | `docker compose -f deploy/docker-compose.yml up -d` |
| 2 | 集成服务（RAG + 需求解析） | 8080 | `mvn -pl module-d-integration spring-boot:run` |
| 3 | 代码生成服务 | 8081 | `.\scripts\start-codegen.ps1` |
| 4 | 编排网关 | 8090 | `cd orchestrator; node server.mjs` |
| 5 | Web 工作台 | 5173 | `cd web; npm run dev` |

首次配置、依赖安装与语料导入见 [团队本机部署与语料导入](docs/团队本机部署与语料导入.md)。之后只需按上表启动。

前端访问 http://localhost:5173 ，开发期 `/api` 由 Vite 代理到 8090。

### 环境变量

两个 key 都必须在**启动 8080 的同一个窗口**里设置，环境变量不跨窗口：

```powershell
$env:ABE_RAG_EMBEDDING_API_KEY = 'sk-...'   # 百炼 Embedding
$env:ABE_RAG_CHAT_API_KEY = 'sk-...'        # DeepSeek 对话
```

key 必须是纯 ASCII。写成占位符（如 `sk-你的key`）会让 JDK 拒绝构造请求头，表现为 `/ask` 返回 500 且日志出现 `invalid header value`。

## 常见坑

1. **改了任何 `module-*` 的 Java 代码，服务跑的还是旧包。** `mvn -pl module-d-integration spring-boot:run` 只重编 D，A/B/C 是从本地仓库 `~/.m2` 取的 jar。改完必须先安装再启动，否则新接口表现为 404：
   ```powershell
   mvn -pl module-a-rag -am install -DskipTests
   ```
2. **install 前必须先停 8080。** Windows 会锁定正在运行的 jar，覆盖安装会失败。
3. **8081 必须用 `scripts\start-codegen.ps1` 启动。** 直接用 `spring-boot:run` 会因相对路径拼成 `module-b-codegen\module-b-codegen\...`，服务能起但每次 verify 返回 `outcome=ENVIRONMENT_UNAVAILABLE`。
4. **环境变量不跨窗口。** 在 A 窗口设的 key，B 窗口读不到。
5. **网关探活里的 `codegen.status=404` 是正常现象。** 探活请求的是根路径，404 说明服务在线、只是该路径不存在，`reachable=true` 才是有效结论。

## 模块

- `module-a-rag/`：ABE 知识问答/RAG，含语料、检索、问答、需求→访问策略解析（`/internal/rag/extract-policy`）和 Harness 插件。
- `module-b-codegen/`：ABE 代码生成与验证，含策略解析、BSW 密码适配、Java 示例生成和 Docker 受控执行，另有独立服务（8081）供网关调用；说明见 [B 模块说明](module-b-codegen/README.md)。
- `module-c-web/`：Maven 模块骨架，Web 前端实际实现在 `web/`（Vite + React 18 + TypeScript）。
- `module-d-integration/`：系统入口与集成，Spring Boot 应用，依赖 A/B 模块。
- `orchestrator/`：Node 编排网关，串联「需求解析 → 知识问答 → 代码验证」并对外提供 `/api/orchestrate`。
- `harness-plugin/`：DeepSeek Harness 插件（问答、代码生成）。
- `deploy/`：Qdrant Docker Compose 配置。
- `docs/项目背景与任务记忆.md`：项目背景、实施顺序、报告分工参考与进度记录。

## 当前进度

| 模块 | 状态 |
| --- | --- |
| A 知识问答 | 检索 + 问答 + 引用校验 + 拒答；需求→策略解析已接入 |
| B 代码生成 | 策略解析 → 生成 `AbeExample.java` → Docker 编译执行 → 解密结果回传，四阶段全绿 |
| C Web 展示 | `web/` 三栏工作台可用：需求输入、知识依据与引用、策略与源码、执行状态 |
| D 系统集成 | 8080 集成服务 + 8090 编排网关，单次全链路约 4~6 秒 |
| 测试 | 链路手工冒烟通过；异常路径与自动化用例待补 |

## 协作约定

不要提交 API Key、数据库密码、`.env` 文件或本地数据库数据。技术选型和实现方案按团队最新决定更新。
