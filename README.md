# ABE Intelligent Platform

平台提供 ABE 知识问答、访问策略解析和 CP-ABE 演示。自然语言需求经网关解析为访问策略并创建待确认任务。用户登录工作台确认后，B 模块按数据库里的授权属性签发私钥，返回业务解密和 Docker 验证结果。

## 启动与演示

1. 按 [数据库准备说明](deploy/README.md) 配置 MySQL。新环境依次执行基础建表和属性申请建表脚本，已有 CA 库按说明补齐申请表。
2. 按 [CA 接入说明](docs/CA可信演示接入说明.md) 准备 BSW 依赖、CA 密钥、管理员和 Docker 镜像。
3. 按 [B/C 工作台交接与启动说明](docs/BC工作台交接与启动说明.md) 启动服务。在 `module-c-web/frontend` 执行 `npm ci` 和 `npm run dev`，访问 http://localhost:5173。
4. 需要知识问答和自然语言联动时，参阅 [团队本机部署与语料导入](docs/团队本机部署与语料导入.md) 配置 RAG，并启动 D、编排网关和 C 后端。

## 模块

| 模块 | 职责 |
| --- | --- |
| `module-a-rag/` | 知识检索、问答和访问策略解析 |
| `module-b-codegen/` | 账号、CA 属性授权、任务执行、Java 示例和 Docker 验证 |
| `module-c-web/` | 团队工作台和 C 后端，包含属性申请、审批和任务确认页面 |
| `module-d-integration/` | 集成服务，提供网关所需的 RAG 与策略解析接口 |
| `orchestrator/` | 编排问答、需求解析和待确认任务创建 |
| `harness-plugin/` | DeepSeek Harness 问答与任务创建工具 |
| `web/` | 独立的基础 CA 工作台，可直接输入访问策略 |

请将 API Key、数据库密码、环境文件和本机 CA 密钥留在本机。
