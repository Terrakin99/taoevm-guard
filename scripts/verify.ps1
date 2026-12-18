$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
  npm --workspace @taoevm-guard/core run test:unit | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "core unit tests failed" }
  npm --workspace @taoevm-guard/cli run test | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "cli tests failed" }
  npm --workspace @taoevm-guard/web run build | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "web build failed" }
  Write-Output "VERIFY OK"
} finally {
  Pop-Location
}
