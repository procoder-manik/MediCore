# Creates a throwaway PostgreSQL cluster, loads the migrations, runs the checks, then removes it.
# Needs initdb, pg_ctl and psql (PostgreSQL 15+) on PATH.
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:TEMP ("medicore-pg-" + [guid]::NewGuid().ToString('N'))
$port = 54329

initdb -D $data -U postgres -A trust -E UTF8 | Out-Null
if ($LASTEXITCODE) { throw 'initdb failed' }
try {
    # Not piped on purpose: on Windows the server inherits the pipe and the script would hang.
    $start = Start-Process pg_ctl -ArgumentList "-D `"$data`" -o `"-p $port`" -l `"$data.log`" -w start" -WindowStyle Hidden -PassThru
    $null = $start.Handle
    $start.WaitForExit()
    if ($start.ExitCode) { throw "server did not start, see $data.log" }
    foreach ($m in Get-ChildItem "$PSScriptRoot\migrations" -Directory | Sort-Object Name) {
        psql -h 127.0.0.1 -p $port -U postgres -d postgres -q -v ON_ERROR_STOP=1 -f (Join-Path $m.FullName 'migration.sql')
        if ($LASTEXITCODE) { throw "migration $($m.Name) failed" }
    }
    psql -h 127.0.0.1 -p $port -U postgres -d postgres -q -o NUL -f "$PSScriptRoot\tests\security.sql"
    if ($LASTEXITCODE) { throw 'security checks failed' }
}
finally {
    pg_ctl -D $data -w stop 2>$null | Out-Null
    Remove-Item -Recurse -Force $data, "$data.log" -ErrorAction SilentlyContinue
}
