# Runs the backend and frontend test suites.
Set-Location (Join-Path $PSScriptRoot "..\backend")
..\.venv\Scripts\python.exe -m pytest -q
$backend = $LASTEXITCODE
Set-Location ..\frontend
npx vitest run
if ($backend) { exit $backend }
exit $LASTEXITCODE
