$ErrorActionPreference = "Continue"

$checks = @(
    @{ Name = "Frontend"; Url = "http://127.0.0.1:3203" },
    @{ Name = "Workspace"; Url = "http://127.0.0.1:3203/workspace" },
    @{ Name = "API Health"; Url = "http://127.0.0.1:4203/health" },
    @{ Name = "Payroll"; Url = "http://127.0.0.1:28001/health" },
    @{ Name = "Analytics"; Url = "http://127.0.0.1:28002/health" }
)

$passed = 0
$failed = 0

foreach ($check in $checks) {
    $success = $false
    $lastError = ""

    for ($attempt = 1; $attempt -le 5; $attempt++) {
        try {
            $r = Invoke-WebRequest -Uri $check.Url -UseBasicParsing -TimeoutSec 10

            if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400) {
                Write-Host "[PASS] $($check.Name): HTTP $($r.StatusCode), attempt $attempt" -ForegroundColor Green
                $success = $true
                break
            }
        }
        catch {
            $lastError = $_.Exception.Message
            Start-Sleep -Seconds 3
        }
    }

    if ($success) {
        $passed++
    }
    else {
        Write-Host "[FAIL] $($check.Name): $lastError" -ForegroundColor Red
        $failed++
    }
}

Write-Host "`nSmoke Tests: $passed passed, $failed failed"

if ($failed -gt 0) {
    exit 1
}