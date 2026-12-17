# 仅加载项目允许的配置键，不执行文件内容，也不打印凭据。
param([string]$ConfigPath = (Join-Path (Split-Path -Parent $PSScriptRoot) '.env.local'))
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $ConfigPath)) { throw '.env.local not found' }
foreach ($caEnvLine in [IO.File]::ReadAllLines($ConfigPath)) {
    if ($caEnvLine -match '^\s*((?:ABE_|QDRANT_)[A-Z0-9_]+)=(.*)$') {
        [Environment]::SetEnvironmentVariable($matches[1], $matches[2], 'Process')
    }
}
