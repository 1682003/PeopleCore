param(
    [Parameter(Mandatory = $true)]
    [string]$BackupFile,

    [string]$Container = "peoplecore-postgres",
    [string]$Database = "peoplecore",
    [string]$User = "postgres"
)

$ErrorActionPreference = "Stop"

if (!(Test-Path $BackupFile)) {
    throw "Backup file not found: $BackupFile"
}

Write-Host "WARNING: Restore replaces objects/data in the target database." -ForegroundColor Red
Write-Host "Take a fresh backup before proceeding." -ForegroundColor Yellow

$confirmation = Read-Host "Type RESTORE to continue"

if ($confirmation -cne "RESTORE") {
    Write-Host "Restore cancelled."
    exit 0
}

$filename = [System.IO.Path]::GetFileName($BackupFile)
$containerFile = "/tmp/$filename"

docker cp $BackupFile "${Container}:$containerFile"

if ($LASTEXITCODE -ne 0) {
    throw "Could not copy backup to PostgreSQL container."
}

docker exec $Container pg_restore `
    -U $User `
    -d $Database `
    --clean `
    --if-exists `
    --no-owner `
    --no-privileges `
    $containerFile

if ($LASTEXITCODE -ne 0) {
    throw "Restore failed. Check PostgreSQL output."
}

docker exec $Container rm -f $containerFile

Write-Host "Restore command completed. Verify application data and migrations." -ForegroundColor Green
