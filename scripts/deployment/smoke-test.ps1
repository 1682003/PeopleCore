$ErrorActionPreference = "Continue"

$checks = @(
    @{ Name = "Frontend"; Url = "http://localhost:3203" },
    @{ Name = "Workspace"; Url = "http://localhost:3203/workspace" },
    @{ Name = "API Health"; Url = "http://localhost:4203/health" },
    @{ Name = "Payroll"; Url = "http://localhost:28001/health" },
    @{ Name = "Analytics"; Url = "http://localhost:28002/health" }
)

$passed = 0
$failed = 0

foreach ($check in $checks) {
    try {
        $r = Invoke-WebRequest -Uri $check.Url -UseBasicParsing -TimeoutSec 15

        if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400) {
            Write-Host "[PASS] $($check.Name): HTTP $($r.StatusCode)" -ForegroundColor Green
            $passed++
        } else {
            Write-Host "[FAIL] $($check.Name): HTTP $($r.StatusCode)" -ForegroundColor Red
            $failed++
        }
    }
    catch {
        Write-Host "[FAIL] $($check.Name): $($_.Exception.Message)" -ForegroundColor Red
        $failed++
    }
}

Write-Host "`nSmoke Tests: $passed passed, $failed failed"

if ($failed -gt 0) {
    exit 1
}