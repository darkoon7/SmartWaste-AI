# Builds the dataset if missing, then trains and evaluates. Extra args go to ai\train.py (e.g. -- --epochs 3).
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
if (-not (Test-Path ai\datasets\smartwaste\train)) {
    .\.venv\Scripts\python.exe ai\prepare_dataset.py
    if ($LASTEXITCODE) { throw "dataset build failed" }
}
.\.venv\Scripts\python.exe ai\train.py @args
exit $LASTEXITCODE
