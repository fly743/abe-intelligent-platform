# D - 系统集成与测试

启动前按 [数据库准备说明](../deploy/README.md) 准备 MySQL、执行建表脚本并设置连接环境变量。D 复用 B 模块的数据库配置、CA 实体及 Repository；JPA 仅校验表结构，不自动建表。
