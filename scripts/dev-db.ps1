# Local PostgreSQL without Docker, kept in .local/ on port 5433.  Usage: dev-db.ps1 start | stop
param([ValidateSet('start','stop')][string]$Action = 'start')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$data = Join-Path $root '.local\pgdata'

if ($Action -eq 'stop') { pg_ctl -D $data -w stop; exit $LASTEXITCODE }

$fresh = -not (Test-Path (Join-Path $data 'PG_VERSION'))
if ($fresh) {
    initdb -D $data -U postgres -A trust -E UTF8 | Out-Null
    if ($LASTEXITCODE) { throw 'initdb failed' }
}
# Not piped on purpose: on Windows the server inherits the pipe and the script would hang.
$p = Start-Process pg_ctl -ArgumentList "-D `"$data`" -o `"-p 5433 -h 127.0.0.1`" -l `"$data.log`" -w start" -WindowStyle Hidden -PassThru
$null = $p.Handle
$p.WaitForExit()
if ($p.ExitCode) { throw "PostgreSQL did not start, see $data.log" }
if ($fresh) { createdb -h 127.0.0.1 -p 5433 -U postgres medicore }
Write-Host 'PostgreSQL is running on 127.0.0.1:5433'
