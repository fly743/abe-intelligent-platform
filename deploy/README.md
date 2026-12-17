# 本地依赖与 CA 数据库准备

默认复用本机 MySQL。CA 登录、授权和可信执行的使用方式见 [CA 接入说明](../docs/CA可信演示接入说明.md)。

## 1. 使用已有 MySQL

本机已检查到 MySQL 8.0.44 客户端，MySQL80 服务监听 3306。脚本要求 MySQL 8.0.17 及以上版本，其他成员应先核对服务端版本。

用自己的数据库客户端连接本机 MySQL，先检查是否已有 abe_platform，不覆盖既有业务数据。不存在时执行：

```sql
CREATE DATABASE abe_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
USE abe_platform;
```

选中目标数据库，新环境先执行 [schema.sql](mysql/schema.sql)，再执行 [attribute-requests.sql](mysql/attribute-requests.sql)。已有 CA 数据库只需执行第二个脚本，再重新打包并重启 B 或 D。第二个脚本可重复执行，按需创建申请表或补齐实际下发属性列。MySQL DDL 不保证整个文件原子执行，中途失败需先检查已创建的表和列。

`users` 和 `user_attributes` 存储账号及已授予属性，`attribute_requests` 记录申请和审批状态。用户名和属性名区分大小写，属性最长 64 字符，与现有密码层规则一致。外键阻止引用不存在的用户，联合唯一约束阻止重复授权。脚本不包含默认用户、管理员或密码。

建库建表可使用已有管理账号，应用日常连接建议使用仅获项目库权限的专用账号。MySQL 账号与 users 表中的 ADMIN/USER 无关。不要重置现有密码或修改其他项目库。

## 2. Java 连接配置

在启动 Java 的同一 PowerShell 窗口或 IDE 运行配置中设置：

| 环境变量 | 默认值 / 要求 |
| --- | --- |
| ABE_DB_HOST | 127.0.0.1 |
| ABE_DB_PORT | 3306 |
| ABE_DB_NAME | abe_platform |
| ABE_DB_USER | abe_app，按实际账号设置 |
| ABE_DB_PASSWORD | 必填，使用 MySQL 账号的实际密码 |

PowerShell 可交互输入密码，避免写入命令历史：

```powershell
$caDbCredential = Get-Credential -Message '输入本机 MySQL 账号及密码'
$env:ABE_DB_USER = $caDbCredential.UserName
$env:ABE_DB_PASSWORD = $caDbCredential.GetNetworkCredential().Password
```

协作时也可将上述键值放入根目录 `.env.local`（每行 KEY=value，不加引号）。该文件被 Git 忽略，不要输出、提交或分享。Java 不会自动读取 `.env.local` 或 Compose 的 `.env`，仍需将值导入 Java 启动进程的环境。

B 独立服务及 D 集成服务均导入 B 模块的 ca-database.yml，显式扫描 CA 实体和 Repository。启动前必须完成 MySQL 启动、手动建表和连接配置。原有代码验证接口契约保持不变，但服务启动新增数据库前置条件。

JPA 使用 ddl-auto=validate，只检查映射，不创建或修改表；SQL 自动初始化被禁用，时间按 UTC 处理。注册流程使用 BCrypt 哈希与 USER 默认角色；授权服务校验管理员身份、每用户最多 64 个属性并对目标用户加锁。

数据库驱动不默认启用 allowPublicKeyRetrieval=true。出现认证或 TLS 错误时，先检查服务端 TLS 和账号配置，不直接放宽认证设置。远程部署需要可信 TLS 配置。

## 3. 可选：没有本机 MySQL 时使用 Docker

已有本机 MySQL 的成员跳过此节。deploy/.env 的容器密码不能用于本机已有 MySQL。

复制 deploy/.env.example 为 deploy/.env，设置两个不同的强密码，再执行：

```powershell
docker compose --env-file deploy/.env -f deploy/docker-compose.mysql.yml up -d mysql
docker compose --env-file deploy/.env -f deploy/docker-compose.mysql.yml ps mysql
```

默认端口为 3306，已占用时修改 ABE_DB_PORT 并同步 Java 配置。等待 healthy 后手动执行建表脚本。账号和数据库仅在空数据卷首次初始化时创建，修改环境文件不会更改已有密码。

日常停止服务不使用 down -v，该参数会删除数据卷。原有 Qdrant 仍用 docker compose -f deploy/docker-compose.yml up -d qdrant，无需 MySQL 容器凭据。
