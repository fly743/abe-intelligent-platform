<#
.SYNOPSIS
    跑三个验收用例，验证 A/B 双插件编排行为（含 clarify 兜底问答）。

.DESCRIPTION
    为什么需要这个脚本：
    演示前要确认三件事——生成类需求能出代码、纯知识提问不会被策略解析拦死、
    无关提问会被拒答。手敲 Invoke-RestMethod 容易在中文字符编码上踩坑
    （Windows PowerShell 5.1 默认按 ANSI 发送 body，服务端收到乱码后
    需求解析会误判），所以这里统一转成 UTF-8 字节再发送。

.PARAMETER Gateway
    编排网关地址，默认 http://127.0.0.1:8090

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\smoke-orchestrate.ps1
#>
param(
    [string]$Gateway = 'http://127.0.0.1:8090'
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }

$cases = @(
    @{ name = '1. 纯知识提问（本次改动的关键用例）'; req = 'CP-ABE 和 KP-ABE 有什么区别' },
    @{ name = '2. 生成类需求';                     req = '帮我生成一个心内科医生才能解密的病人病历示例' },
    @{ name = '3. 无关提问';                       req = '今天天气怎么样' }
)

Write-Host '=== 健康检查 ===' -ForegroundColor Cyan
try {
    $h = Invoke-RestMethod "$Gateway/api/health" -TimeoutSec 10
    "rag     : $($h.rag.status)  points=$($h.rag.points)"
    "codegen : reachable=$($h.codegen.reachable)"
    "gateway : 可达"
} catch {
    Write-Host "健康检查失败：$($_.Exception.Message)" -ForegroundColor Red
    Write-Host '请先确认 8080 / 8081 / 8090 三个服务都在运行' -ForegroundColor Yellow
    exit 1
}

$summary = @()

foreach ($c in $cases) {
    Write-Host ''
    Write-Host "=== $($c.name) ===" -ForegroundColor Cyan
    Write-Host "输入: $($c.req)" -ForegroundColor DarkGray

    $body = @{ requirement = $c.req } | ConvertTo-Json -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($body)
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try {
        $r = Invoke-RestMethod "$Gateway/api/orchestrate" -Method Post `
            -ContentType 'application/json; charset=utf-8' `
            -Body $bytes -TimeoutSec 180
        $sw.Stop()

        $qaText =
            if ($null -eq $r.qa) { '未返回' }
            elseif ($r.qa.error) { "报错 - $($r.qa.error)" }
            elseif ($r.qa.refused) { '拒答' }
            else { "作答（引用 $($r.qa.citations.Count) 条）" }

        $codeText =
            if ($null -eq $r.codegen) { '未返回' }
            elseif ($r.codegen.error) { "报错 - $($r.codegen.error)" }
            else { "$($r.codegen.execution.outcome) / $($r.codegen.execution.message)" }

        "stage    : $($r.stage)"
        "policy   : $($r.plan.policy)"
        "问答     : $qaText"
        "代码     : $codeText"
        if ($r.questions) { "追问     : " + ($r.questions -join ' / ') }
        if ($r.qa -and -not $r.qa.error -and -not $r.qa.refused) {
            $ans = [string]$r.qa.answer
            if ($ans.Length -gt 120) { $ans = $ans.Substring(0, 120) + '...' }
            "答案摘要 : $ans"
        }
        "耗时     : $([math]::Round($sw.Elapsed.TotalSeconds, 1))s"

        $summary += [pscustomobject]@{
            用例     = $c.name
            stage    = $r.stage
            有问答   = ($null -ne $r.qa)
            有代码   = ($null -ne $r.codegen)
            耗时s    = [math]::Round($sw.Elapsed.TotalSeconds, 1)
        }
    } catch {
        $sw.Stop()
        Write-Host "调用失败：$($_.Exception.Message)" -ForegroundColor Red
        $summary += [pscustomobject]@{
            用例 = $c.name; stage = 'ERROR'; 有问答 = $false; 有代码 = $false; 耗时s = [math]::Round($sw.Elapsed.TotalSeconds, 1)
        }
    }
}

Write-Host ''
Write-Host '=== 汇总 ===' -ForegroundColor Green
$summary | Format-Table -AutoSize | Out-String | Write-Host
