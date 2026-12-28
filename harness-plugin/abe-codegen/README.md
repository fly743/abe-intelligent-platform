# ABE 加密发布、独立解密与完整验证插件

用户先在 DSH 与模型对话，模型创建任务后返回工作台链接；登录工作台确认执行，插件不接收凭据、用户属性或密钥。

| 工具 | 输入 | 用途 |
| --- | --- | --- |
| abe_encrypt | name、policy、plaintext，可选 requirement | 创建独立加密并公开发布任务，不自动补演示文本 |
| abe_decrypt | ciphertextId，可选 requirement | 解密已有共享密文，不要求再次提供明文或策略 |
| abe_codegen_verify | requirement、policy、plaintext | 保留真实授权下的完整验证，不发布共享记录 |

策略支持 ASCII 属性、AND、OR 和括号；模型需解释中文属性映射，不能将用户自述身份当作授权。不支持 NOT、数值比较或任意门限。

加密者无需具备解密属性；解密按当前登录账号的真实授权签发临时私钥。管理员角色不绕过访问策略。名称、发布者、策略及密文 ID 对所有登录用户公开，勿在名称或说明中放入敏感内容。演示文本最多 4096 UTF-8 字节，不使用真实敏感数据。

共享区为空时正常提示暂无记录；发布成功后刷新。用户复制完整 CT-UUID ID，回到 DSH 说“帮我解密这个 ID”。属性获批后可重试同一个未过期解密任务；任务过期后让 DSH 为同一密文重新创建任务，不需要重新发布。

如果 B 工具已经返回任务链接，直接使用原链接；若模型继续调用 abe_workbench，传入同一 taskId，避免重复创建任务。插件只报告已创建任务，不能将其描述为已完成加密或解密。

环境变量：ABE_CODEGEN_BASE_URL 默认 http://127.0.0.1:8081；ABE_WORKBENCH_URL 默认 http://localhost:5173。插件、工作台 CA 代理必须指向同一 B 实例。临时任务 30 分钟到期、重启清空；共享密文存于 MySQL，独立于任务过期。

## 构建和更新

复用现有 Harness SDK，不下载依赖，也不修改 Harness 配置：

```powershell
node scripts/build-abe-task-plugins.mjs D:\ABE-Project\deepseek-harness
```

从项目根目录执行，目录参数按实际 Harness 工程位置调整；同时重建 abe-codegen 和 abe-workbench 的 lib/index.js。产物与源码一同提交。更新现有本地插件包/链接后重启 Harness，使模型加载三个工具及新版描述。

工作台前端在 module-c-web/frontend 执行 npm run build。B、C 服务需使用新构建并重启，共享表准备及服务配置见 [数据库说明](../../deploy/README.md)、[CA 接入说明](../../docs/CA可信演示接入说明.md)。先完成建表和后端升级，再使用新工具，避免旧服务拒绝新字段。

构建成功仅说明代码和产物已生成，不能替代实际 DSH、跨账号解密及 Docker 联调；不要将模型额度不足或当前执行环境访问受限解释为算法失败。
