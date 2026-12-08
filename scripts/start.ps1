# Starts the backend (mode read from config\settings.json). Ctrl+C stops it.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..\backend")
if (-not (Test-Path ..\.venv\Scripts\python.exe)) { throw "Run .\scripts\setup.ps1 first." }
Write-Host "SmartWaste AI API: http://127.0.0.1:8000/docs  (Ctrl+C to stop)"
..\.venv\Scripts\python.exe -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000
