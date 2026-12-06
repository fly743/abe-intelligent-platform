# 演示 Runbook

面向课程验收与答辩的 3 分钟演示脚本。目标是让评委在 3 分钟内看懂：

> 用一句话描述「谁能看什么」，系统自动给出访问策略、理论依据，以及一段真正编译执行通过的 ABE 代码。

---

## 一、演示前检查（2 分钟）

### 1. 五个进程都在

| 进程 | 端口 | 检查 |
| --- | --- | --- |
| Qdrant | 6333 | `docker ps` 能看到 qdrant |
| 集成服务 | 8080 | 窗口有 `Started AbeServiceApplication` |
| 代码生成 | 8081 | 窗口有 `Started CodegenApplication` |
| 编排网关 | 8090 | 窗口有 `ABE orchestrator listening` |
| Web 工作台 | 5173 | `npm run dev` 在跑 |

### 2. 一条命令确认后端

```powershell
curl.exe -sS http://127.0.0.1:8090/api/health
```

期望：

```json
{"gateway":"UP","rag":{"status":"UP","points":106},"codegen":{"reachable":true,"status":404}}
```

> `codegen.status=404` 是**正常**的：探活打的是根路径，404 恰好说明服务在线。`reachable=true` 才是结论。

### 3. 三个绿灯

浏览器打开 http://localhost:5173 ，右上角「知识库 / 代码生成 / 网关」三个点都是绿色。有一个是红的就先修，别硬演。

---

## 二、演示流程

### 开场（15 秒）

一句话交代问题：

> "属性基加密的难点不在算法，在于**把业务语言翻译成访问策略**，还要验证这个策略真的能加密、能解密。我们这个系统把这条链路做成了端到端。"

### 第 1 幕：输入需求（20 秒）

- 点左侧第一个示例「心内科医生解密病历」
- 点「运行全链路」

说：

> "我只需要描述业务语义——谁、在什么科室、有什么角色——不需要写任何策略语法。"

### 第 2 幕：策略生成（30 秒）

③ 栏出现策略和属性：

```
dept_cardio AND role_doctor
[dept_cardio] [role_doctor]
```

说：

> "系统把它翻译成了 CP-ABE 的访问策略。关键是**这不是模型随便编的**：后端会做硬校验——括号必须匹配、嵌套不超过 32 层、每个属性必须是合法标识符、测试用户的属性必须是策略属性的子集。任何一条不过，就退化成追问，而不是把非法策略丢给下游。"

### 第 3 幕：知识依据（40 秒）

② 栏显示答案 + 引用卡片。

说：

> "中间这一栏是知识库给出的理论依据，每句结论后面带 [n] 编号。往下看引用卡片——论文标题、章节、相似度都能对上。答案里的每个编号都会反查真实片段，超出范围就记为无效引用。"

补充一句（重要）：

> "如果知识库里没有，系统会拒答，而不是编造。"（可在提问环节现场演示）

### 第 4 幕：代码与执行（60 秒）

③ 栏下方四行状态：

```
● 编译  SUCCESS
● 执行  SUCCESS
● 结论  SUCCESS
● 清理  SUCCESS
授权解密成功
```

说：

> "到这里还没有结束——它真的生成了 Java 源码（点 `AbeExample.java` 标签可以看到完整代码），在 Docker 里编译、运行、验证解密成功，最后销毁执行环境。四行状态分别对应四个阶段，任何一步失败都会变色并说明原因。"

如果有时间，滚动源码指出：

> "这段是策略串解析，这段是 BSW 2007 的 CP-ABE 加解密调用，最后一行输出解密后的明文。"

### 收尾（10 秒）

> "全链路大约 4 到 6 秒：策略解析 0.8 秒，问答和代码验证并行执行，所以总耗时不是两者相加。"

---

## 三、异常路径演示（提问环节备用）

三句话分别对应三个方向，评委常问「出错怎么办」。

### 1. 需求太模糊 → 追问

输入：`帮我加密一下`

预期 `stage=clarify`，左栏出现追问列表，不会瞎生成一个策略。

要说的是：**宁可追问也不猜**。

### 2. 属性不足 → 解密失败

网关默认给全属性（演示成功路径）。要演示拒绝，直接打 B 服务：

```powershell
$body = @{ policy = 'dept_cardio AND role_doctor'; attributes = @('role_doctor'); plaintext = 'demo' } | ConvertTo-Json
$r = Invoke-RestMethod -Uri 'http://127.0.0.1:8081/internal/codegen/verify' -Method Post `
  -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 180
"$($r.execution.compilation) / $($r.execution.outcome) / $($r.execution.message)"
```

实测输出：

```
SUCCESS / POLICY_NOT_SATISFIED / 用户属性不满足访问策略，请检查属性和策略表达式
```

要点：**源码照样生成成功、编译成功，只是解密被策略拒绝**——这恰好证明策略真正生效，不是摆设。

> 不要用 `curl.exe --data-binary '{"policy":"..."}'`：JSON 里的空格会被 PowerShell 拆成多个参数（`AND` 被当成主机名）。要用 curl 就先写文件，再 `--data-binary "@$env:TEMP\req.json"`。

### 3. 知识库没覆盖 → 拒答

```powershell
$q = [uri]::EscapeDataString('今天天气怎么样')
$r = Invoke-RestMethod -Uri "http://127.0.0.1:8080/internal/rag/ask?q=$q&topK=5" -Method Post -TimeoutSec 180
$r.refused      # True
$r.citations    # 0
```

实测 `refused=true`、`citations=0`，答案固定以「根据现有资料无法确定」开头。

注意：拒答 ≠ 检索为空。这里检索可能返回了几条不相关的片段，但模型判定不足以作答——所以 `refused` 与 `retrievedCount` 要分开看，前者是结论，后者是召回情况。

---

## 四、可能被问到的问题

**Q：策略解析是规则写的还是大模型？**
A：模型生成 + 后端硬校验。模型负责语义映射（心内科 → `dept_cardio`），后端负责语法与一致性校验（括号、嵌套深度、属性子集、标识符规则）。模型输出解析失败会自动重试一次，仍失败就转成追问。规则只做校验，不做生成——纯规则写不出任意中文表述。

**Q：怎么保证模型不编造引用？**
A：三层。提示词约束「只能依据编号片段作答」；答案里的 `[n]` 会反查检索结果，越界记为无效引用；证据不足时要求输出固定拒答句，前端以黄色标出。

**Q：生成的代码真的能跑吗，还是只是贴一段文本？**
A：真的跑。B 服务把源码写进临时目录，在固定 JDK 镜像的 Docker 容器里编译、运行，回传四阶段状态和输出。镜像未准备时会降级为 `ENVIRONMENT_UNAVAILABLE`——源码照样生成，只是没执行，这是设计好的降级而不是崩溃。

**Q：为什么总耗时只要 4 秒多？**
A：问答和代码验证都只依赖策略、互不依赖，网关用 `Promise.allSettled` 并行执行；串行大概要 8~10 秒。

**Q：四个模块怎么集成的？**
A：只通过 HTTP 契约集成，不共享进程。A 和 B 各自是独立 Spring Boot 服务（8080/8081），网关（8090）编排，前端（5173）只对接网关。任何一块都能单独替换或单测。

**Q：为什么前端不直接连 Java 服务？**
A：需求解析原本隐含在 Harness 的模型调用里，前端直连时没人做这一步。现在把它显式化成 `/internal/rag/extract-policy`，并由网关统一承担编排、并行和降级逻辑，前端只面对一个地址。

---

## 五、演示失败兜底

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 503 + `key 含非 ASCII` | key 是占位符或带中文 | 在启动 8080 的窗口重设真实 key 后重启 |
| ③ 栏提示 `代码生成服务不可用：fetch failed` | 8081 没起 | `.\scripts\start-codegen.ps1` |
| ② 栏 `refused=true` 但问题很常规 | 知识库未导入 | `curl -X POST http://127.0.0.1:8080/internal/rag/ingest?recreate=true`（需开启入库开关） |
| 改了代码但接口 404 | 跑的是旧 jar | 停 8080 → `mvn -pl module-a-rag -am install -DskipTests` → 重启 |
| 三个灯全红 | 网关没起 | `cd orchestrator; node server.mjs` |

---

## 六、时间分配建议

| 版本 | 内容 | 时长 |
| --- | --- | --- |
| 完整版 | 开场 + 四幕 + 收尾 | 3 分钟 |
| 压缩版 | 开场 + 第 1/2/4 幕（跳过知识依据） | 2 分钟 |
| 极简版 | 直接运行 → 指出策略、四行 SUCCESS、总耗时 | 1 分钟 |

异常路径放提问环节，不要在主动演示里占时间——它们更适合作为「被追问时的加分项」。
