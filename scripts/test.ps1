# Runs the backend test suite.
Set-Location (Join-Path $PSScriptRoot "..\backend")
..\.venv\Scripts\python.exe -m pytest -q
exit $LASTEXITCODE
