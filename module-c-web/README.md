
## 一、本次修改重点

1. `application.properties`
   - C 后端固定使用 `8088`，避免和 D/A 的 `8080`、B 的 `8081`、编排网关的 `8090` 冲突。
   - 新增统一网关配置：`plugin.gateway.url=http://localhost:8090`。
   - C 后端不再分别直连 A/B 的业务接口。

2. `HealthService.java`
   - 不再分别探测 `8080`、`8081`。
   - 统一请求 `GET http://localhost:8090/api/health`。
   - 从网关返回的 `gateway / rag / codegen` 状态转换成前端插件卡片。

3. `OrchestrationService.java`
   - 首页联动统一调用 `POST http://localhost:8090/api/orchestrate`。
   - 单独问答调用 `POST http://localhost:8090/api/qa`。
   - 策略解析调用 `POST http://localhost:8090/api/extract`。
   - 代码生成验证调用 `POST http://localhost:8090/api/codegen`。
   - 删除 C 后端直连 A/B 的兜底调度，避免链路混乱。

4. `AbeController.java`
   - 前端 `/api/qa/ask`、`/api/qa/extract-policy`、`/api/codegen/verify` 均改为调用 `OrchestrationService`，再由 C 后端转发到 8090 网关。

5. 前端页面
   - `vite.config.js` 保持代理到 C 后端 `8088`。
   - 系统状态页和 AB 测评页文案、默认地址已改为 8090 网关口径。
   - 前端源码已重新构建到 `src/main/resources/static`，方便直接由 SpringBoot 托管。

## 三、启动顺序

每个服务单独开一个 PowerShell 窗口，顺序不要乱。

### 1. Qdrant

```powershell
cd E:\APP\git\anzhuang\Git\abe-intelligent-platform\deploy
docker compose up -d
```

### 2. A / module-d-integration（8080）

在同一个 PowerShell 窗口设置 Key 后启动：

```powershell
cd E:\APP\git\anzhuang\Git\abe-intelligent-platform
$env:JAVA_HOME="E:\APP\jdk17\anzhuang"
$env:ABE_RAG_EMBEDDING_API_KEY="你的Embedding Key"
$env:ABE_RAG_CHAT_API_KEY="你的对话模型 Key"
$env:ABE_RAG_INGEST_ENABLED="false"
$env:ABE_RAG_ALLOW_RECREATE="false"
mvn -pl module-d-integration spring-boot:run
```

看到 `Tomcat started on port 8080` 后再启动下一个服务。

### 3. B / module-b-codegen（8081）

```powershell
cd E:\APP\git\anzhuang\Git\abe-intelligent-platform
mvn -pl module-b-codegen spring-boot:run
```

### 4. Node 编排网关（8090）

```powershell
cd E:\APP\git\anzhuang\Git\abe-intelligent-platform\orchestrator
node server.mjs
```

启动后先访问：

```text
http://localhost:8090/api/health
```

应能看到 `gateway`、`rag`、`codegen` 状态。

### 5. C 模块 SpringBoot 后端（8088）

```powershell
cd E:\APP\git\anzhuang\Git\abe-intelligent-platform\module-c-web
mvn clean compile
mvn spring-boot:run
```

健康检查：

```text
http://localhost:8088/api/system/status
```

### 6. C 模块 React 前端（5173）

```powershell
cd E:\APP\git\anzhuang\Git\abe-intelligent-platform\module-c-web\frontend
npm install
npm run dev
```

浏览器打开：

```text
http://localhost:5173
```

## 四、链路说明

```text
浏览器 React 5173
  -> Vite /api 代理
  -> C 模块 SpringBoot 8088
  -> Node 编排网关 8090
  -> A / module-d-integration 8080
  -> B / module-b-codegen 8081
```

注册中心目前没有被组员的 `orchestrator/server.mjs` 接管，因此 C 模块默认保留 `abe.registry.enabled=false`。等注册中心真实接口或 8090 网关增加 `/registry` 路由后，再单独接入。

## 五、当前未完成/待对接：
1. 暂未接入 注册中心：缺少统一获取、校验、管理用户属性的逻辑；用户属性统一签发能力待对接。
2. orchestrator 编排网关暂未补齐注册中心转发路由，因此自动多插件联动（自然语言输入后自动调度 A/B 插件）功能暂时关闭。
3. 暂未接入模型切换逻辑（要求可切换不同大模型，对比效果）。
4. 集成对照测试（双服务器 AB 测评）流程预留，待全部插件就绪后开展。

## 六、协作对接约定：
 
1. 注册中心开发：可以在本项目基础上新增注册中心客户端逻辑，统一拉取用户属性、服务实例列表；修改 orchestrator 调用逻辑。
2. 后续网关补齐之后，再把“手动选择插件”改成网关自动调度流程。
3. 配置文件里服务地址统一放在  application.properties ，不要硬编码 IP。
4. 提交规范：新增功能写  feat: ，修复 bug 写  fix: ，文档更新写  docs: 。
 
测试说明：
现阶段仅支持 A、B 插件单体独立测试：
- 分别启动 A、B，使用 Postman / curl 直接调用各自业务接口验证能力；
- C 模块健康探测只校验服务端口连通存活，不等于业务接口可用；
- 全链路多插件联动集成测试，等待注册中心 + orchestrator 网关开发完成后执行。
 