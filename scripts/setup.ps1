# Creates .venv (Python 3.12) and installs backend dependencies. Touches nothing outside the project.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
if (-not (Test-Path .venv\Scripts\python.exe)) {
    py -3.12 -m venv .venv
    if ($LASTEXITCODE) { throw "Python 3.12 not found (py -3.12). Install it from python.org." }
}
.\.venv\Scripts\python.exe -m pip install --upgrade pip -q
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt -r ai\requirements.txt -q
if ($LASTEXITCODE) { throw "pip install failed" }
Push-Location frontend
npm install --no-fund --no-audit
if ($LASTEXITCODE) { throw "npm install failed (Node.js 20+ required)" }
npm run build
if ($LASTEXITCODE) { throw "frontend build failed" }
Pop-Location
Write-Host "Setup OK. Next: .\scripts\test.ps1 then .\scripts\start.ps1"
