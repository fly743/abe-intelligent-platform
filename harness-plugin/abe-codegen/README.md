# ABE CA 可信任务插件

保留工具名 `abe_codegen_verify`，其行为已改为创建待确认任务并返回工作台链接，不直接使用模型指定的属性执行。

调用链：DSH 澄清策略 → 插件调用 B 的 POST /internal/ca/tasks → 返回工作台链接 → 用户登录并确认 → CA 查询数据库授权属性并签发私钥 → 后端与 Docker 分别执行并展示结果。

参数仅有 requirement、policy、plaintext。不要向模型或工具传入密码、Session、私钥或敏感明文。不再提供 attributes 参数，也不要求用户在聊天中声明测试身份。

策略支持 ASCII 属性、AND、OR 和括号；混合条件需明确作用范围。DSH 应解释中文属性映射，不能将自然语言身份当成授权。不支持 NOT、任意门限、数值比较。

环境变量：

| 变量 | 默认值 |
| --- | --- |
| ABE_CODEGEN_BASE_URL | http://127.0.0.1:8081 |
| ABE_WORKBENCH_URL | http://localhost:5173 |

任务仅存于创建它的 B 服务内存，30 分钟到期，重启清空。插件和工作台的 CA 代理必须指向同一个 B 实例。链接只带随机任务标识，不携带身份凭据。

本轮已更新 src/index.ts 并重新构建 lib/index.js。使用现有脚本安装或链接插件后需要重启 Harness，让模型加载新的工具描述；目标 DSH 页面中的实际调用效果仍需联调，不以构建成功代替验证。

完整启动和演示流程见 [CA 接入说明](../../docs/CA可信演示接入说明.md)。
