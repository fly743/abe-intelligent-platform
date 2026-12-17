# 兼容旧启动命令，统一使用 CA 启动入口加载本地数据库配置与主密钥保护口令。
param([string]$JavaHome = $env:JAVA_HOME)
$ErrorActionPreference = 'Stop'
if ($JavaHome) {
    if (-not (Test-Path -LiteralPath (Join-Path $JavaHome 'bin/java.exe'))) { throw 'Invalid JavaHome' }
    $env:JAVA_HOME = $JavaHome
    $env:Path = "$JavaHome\bin;$env:Path"
}
& (Join-Path $PSScriptRoot 'ca.ps1') -Action Start
