$ErrorActionPreference = "Stop"

Write-Host "`n===== PEOPLECORE DATABASE BACKUP =====" -ForegroundColor Cyan

# Find PostgreSQL container
$containerId = docker compose ps -q postgres

if (!$containerId) {
    throw "PostgreSQL container is not running."
}

# Read actual PostgreSQL environment (password is never displayed)
$containerInfo = docker inspect $containerId | ConvertFrom-Json
$containerEnv = @{}

foreach ($item in $containerInfo[0].Config.Env) {
    $parts = $item -split "=", 2
    if ($parts.Count -eq 2) {
        $containerEnv[$parts[0]] = $parts[1]
    }
}

$dbUser = $containerEnv["POSTGRES_USER"]
$dbName = $containerEnv["POSTGRES_DB"]

if ([string]::IsNullOrWhiteSpace($dbUser)) {
    throw "POSTGRES_USER not found in container configuration."
}

if ([string]::IsNullOrWhiteSpace($dbName)) {
    throw "POSTGRES_DB not found in container configuration."
}

Write-Host "Database user: $dbUser"
Write-Host "Database name: $dbName"

# Create backup directory
$backupDirectory = Join-Path (Get-Location) "backups"
New-Item -ItemType Directory -Force -Path $backupDirectory | Out-Null

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$filename = "peoplecore-$timestamp.dump"
$containerPath = "/tmp/$filename"
$backupFile = Join-Path $backupDirectory $filename

# Run pg_dump inside the actual database container
docker exec $containerId pg_dump `
    -U $dbUser `
    -d $dbName `
    -Fc `
    -f $containerPath

if ($LASTEXITCODE -ne 0) {
    throw "pg_dump failed."
}

# Copy backup to Windows
docker cp "${containerId}:$containerPath" $backupFile

if ($LASTEXITCODE -ne 0) {
    throw "Could not copy backup to Windows."
}

docker exec $containerId rm -f $containerPath

if (!(Test-Path $backupFile)) {
    throw "Backup file was not created."
}

$file = Get-Item $backupFile

if ($file.Length -le 0) {
    throw "Backup file is empty."
}

Write-Host "`nBACKUP SUCCESSFUL" -ForegroundColor Green
Write-Host "File: $($file.FullName)"
Write-Host "Size: $([math]::Round($file.Length / 1MB, 2)) MB"
