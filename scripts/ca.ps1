# 本机交互入口：加载配置、固定密钥目录；口令不经命令行参数传递。
param([ValidateSet('Start', 'StartIntegration', 'InitAdmin', 'InitKeys')][string]$Action = 'Start')
$ErrorActionPreference = 'Stop'
$caRepo = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $caRepo
. (Join-Path $PSScriptRoot 'import-abe-env.ps1')
if (-not $env:ABE_CA_KEY_DIR) { $env:ABE_CA_KEY_DIR = Join-Path $caRepo 'secrets/ca' }
$caJar = Join-Path $caRepo 'module-b-codegen/target/module-b-codegen-1.0-SNAPSHOT-exec.jar'
if ($Action -eq 'StartIntegration') { $caJar = Join-Path $caRepo 'module-d-integration/target/module-d-integration-1.0-SNAPSHOT.jar' }
if (-not (Test-Path -LiteralPath $caJar)) { throw 'Build first: mvn -pl module-b-codegen,module-d-integration -am package "-Dmaven.test.skip=true"' }
switch ($Action) {
    'InitAdmin' { & java -jar $caJar --spring.main.web-application-type=none --spring.profiles.active=ca-admin-init }
    'InitKeys' { & java -jar $caJar --spring.main.web-application-type=none --spring.profiles.active=ca-key-init }
    default {
        # 保护口令仅用于解锁后端主密钥；不等同于 MySQL 密码或管理员密码。
        if ($Action -eq 'Start' -and -not $env:ABE_CA_KEY_PASSWORD) {
            $caSecret = Read-Host 'CA key password' -AsSecureString
            $caCredential = New-Object System.Net.NetworkCredential('', $caSecret)
            $env:ABE_CA_KEY_PASSWORD = $caCredential.Password
        }
        & java -jar $caJar
    }
}
if ($LASTEXITCODE -ne 0) { throw 'CA command failed; inspect the error above.' }
