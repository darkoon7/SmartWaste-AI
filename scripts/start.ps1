# Starts the backend, which also serves the built interfaces. Mode read from config\settings.json. Ctrl+C stops it.
# -Camera 0 uses the PC webcam for this run only, without editing config\settings.json.
param([string]$Camera)
$ErrorActionPreference = "Stop"
if ($Camera) { $env:SMARTWASTE_CAMERA = $Camera; Write-Host "Camera:     $Camera (this run only)" }
Set-Location (Join-Path $PSScriptRoot "..\backend")
if (-not (Test-Path ..\.venv\Scripts\python.exe)) { throw "Run .\scripts\setup.ps1 first." }
if (-not (Test-Path ..\frontend\dist\index.html)) { Write-Warning "Interfaces not built: run .\scripts\setup.ps1 (API only for now)." }
Write-Host "Dashboard:  http://127.0.0.1:8000/"
Write-Host "Kiosk:      http://127.0.0.1:8000/#/kiosk"
Write-Host "API docs:   http://127.0.0.1:8000/docs   (Ctrl+C to stop)"
..\.venv\Scripts\python.exe -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000
