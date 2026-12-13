param([ValidateRange(1024,65535)][int]$Port = 4173)

$ErrorActionPreference = 'Stop'
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$localRuntimeDirectory = Join-Path $PSScriptRoot '.tools'
$nodeRuntime = if ($nodeCommand) { $nodeCommand.Source } elseif (Test-Path -LiteralPath $localRuntimeDirectory) {
    Get-ChildItem -LiteralPath $localRuntimeDirectory -Filter node.exe -File -Recurse | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $nodeRuntime) { throw 'Node.js 22 or newer is required. Install Node.js, then run this script again.' }

if (-not $env:EHR_POSTGRES_URL) {
    & $nodeRuntime (Join-Path $PSScriptRoot 'scripts\postgres-local.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL could not start.' }
}

Write-Host "Open http://127.0.0.1:$Port in your browser. Press Ctrl+C to stop."
& $nodeRuntime (Join-Path $PSScriptRoot 'scripts\dev.mjs') --port $Port
