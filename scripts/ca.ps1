# 本机交互入口：加载配置、固定密钥目录；口令不经命令行参数传递。
param([ValidateSet('Start', 'StartIntegration', 'InitAdmin', 'InitKeys', 'InitSharedCiphertexts')][string]$Action = 'Start')
$ErrorActionPreference = 'Stop'
$caRepo = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $caRepo
. (Join-Path $PSScriptRoot 'import-abe-env.ps1')
if ($Action -eq 'InitSharedCiphertexts') {
    # 独立执行增量 SQL，不要求先构建新 JAR，也不触碰账号和授权数据。
    $caMysql = Get-Command mysql -ErrorAction SilentlyContinue
    if (-not $caMysql) { throw 'mysql client not found. Run deploy/mysql/shared-ciphertexts.sql in your existing database client.' }
    $caDbHost = if ($env:ABE_DB_HOST) { $env:ABE_DB_HOST } else { '127.0.0.1' }
    $caDbPort = if ($env:ABE_DB_PORT) { $env:ABE_DB_PORT } else { '3306' }
    $caDbUser = if ($env:ABE_DB_USER) { $env:ABE_DB_USER } else { 'abe_app' }
    $caDbName = if ($env:ABE_DB_NAME) { $env:ABE_DB_NAME } else { 'abe_platform' }
    $caSql = [IO.File]::ReadAllText((Join-Path $caRepo 'deploy/mysql/shared-ciphertexts.sql'))
    $caMysqlArgs = @('--protocol=TCP', '--connect-timeout=10', "--host=$caDbHost", "--port=$caDbPort", "--user=$caDbUser",
        "--database=$caDbName", '--default-character-set=utf8mb4', "--execute=SET SESSION lock_wait_timeout = 10; $caSql")
    $caPreviousMysqlPassword = [Environment]::GetEnvironmentVariable('MYSQL_PWD', 'Process')
    try {
        # 密码不放入命令行或临时文件；只在子进程运行期间映射现有数据库环境配置。
        if ($env:ABE_DB_PASSWORD) {
            [Environment]::SetEnvironmentVariable('MYSQL_PWD', $env:ABE_DB_PASSWORD, 'Process')
        } else {
            [Environment]::SetEnvironmentVariable('MYSQL_PWD', $null, 'Process')
            Write-Host 'Enter the MySQL account password (not the CA key password).'
            $caMysqlArgs += '--password'
        }
        & $caMysql.Source @caMysqlArgs
        if ($LASTEXITCODE -ne 0) {
            throw 'Shared ciphertext table preparation failed. Check MySQL is running, connection settings, the users table and CREATE permission; existing records were not deleted.'
        }
        Write-Host 'Shared ciphertext table is ready. Existing accounts and grants are preserved. Rebuild and restart B/D to load the new entity.'
    } finally {
        [Environment]::SetEnvironmentVariable('MYSQL_PWD', $caPreviousMysqlPassword, 'Process')
        $caPreviousMysqlPassword = $null
    }
    return
}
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
