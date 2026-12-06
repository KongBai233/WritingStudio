[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet('start', 'open', 'launch', 'stop', 'restart', 'status', 'logs', 'url', 'help')]
    [string]$Command = 'start'
)

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($PSScriptRoot)
$port = if ($env:WRITING_STUDIO_PORT) { $env:WRITING_STUDIO_PORT } else { '8664' }
$hostName = if ($env:WRITING_STUDIO_HOST) { $env:WRITING_STUDIO_HOST } else { '127.0.0.1' }
$url = "http://127.0.0.1:$port"
$pidFile = Join-Path $env:TEMP 'hermes-writing-studio.pid'
$logFile = Join-Path $env:TEMP 'hermes-writing-studio.log'
  $errorLogFile = Join-Path $env:TEMP 'hermes-writing-studio.err.log'

function Get-StoredPid {
    if (-not (Test-Path -LiteralPath $pidFile)) { return $null }
    $value = (Get-Content -LiteralPath $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ([int]::TryParse($value, [ref]([int]0))) { return [int]$value }
    return $null
}

function Test-RunningPid([int]$ProcessId) {
    try {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction Stop
        if (-not $process -or $process.Name -ine 'node.exe') { return $false }
        $arguments = @([regex]::Matches($process.CommandLine, '"[^"]*"|\S+') | ForEach-Object { $_.Value.Trim('"') })
        if ($arguments.Count -ne 3 -or $arguments[1] -ne '--env-file-if-exists=.env') { return $false }
        return $arguments[2] -ieq (Join-Path $root 'server.mjs')
    } catch {
        return $false
    }
}

function Start-Studio {
    $existing = Get-StoredPid
    if ($existing -and (Test-RunningPid $existing)) {
        Write-Output "Hermes Writing Studio already running: $url"
        return
    }

    $node = Get-Command node -ErrorAction SilentlyContinue
    if (-not $node) { throw 'Node.js 23+ was not found. Install it before running writing-studio.cmd start.' }

    $env:WRITING_STUDIO_PORT = $port
    $env:WRITING_STUDIO_HOST = $hostName
    $process = Start-Process -FilePath $node.Source -ArgumentList @(
        '--env-file-if-exists=.env',
        ('"' + (Join-Path $root 'server.mjs') + '"')
    ) -WorkingDirectory $root -RedirectStandardOutput $logFile -RedirectStandardError $errorLogFile -WindowStyle Hidden -PassThru
    try {
        $deadline = [DateTime]::UtcNow.AddSeconds(15)
        $ready = $false
        while ([DateTime]::UtcNow -lt $deadline) {
            $process.Refresh()
            if ($process.HasExited) { throw 'The server exited before becoming ready.' }
            $listener = Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue |
                Where-Object { $_.OwningProcess -eq $process.Id }
            $process.Refresh()
            if ($listener -and -not $process.HasExited) { $ready = $true; break }
            Start-Sleep -Milliseconds 200
        }
        if (-not $ready) { throw 'Timed out waiting for the server to listen.' }
    } catch {
        $failure = $_.Exception.Message
        $process.Refresh()
        if (-not $process.HasExited) { $process.Kill(); $process.WaitForExit() }
        Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
        $detail = if (Test-Path -LiteralPath $errorLogFile) { Get-Content -LiteralPath $errorLogFile -Raw } else { '' }
        throw "Writing Studio startup failed: $failure`n$detail"
    }
    Set-Content -LiteralPath $pidFile -Value $process.Id -Encoding ascii
    Write-Output "Hermes Writing Studio started: $url"
    Write-Output "PID: $($process.Id)"
    Write-Output "Log: $logFile"
}

function Stop-Studio {
    $stopped = $false
    $existing = Get-StoredPid
    if ($existing -and (Test-RunningPid $existing)) {
        Stop-Process -Id $existing -Force -ErrorAction SilentlyContinue
        $stopped = $true
    }
    Get-NetTCPConnection -LocalPort ([int]$port) -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique |
        ForEach-Object {
            if (Test-RunningPid $_) {
                Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue
                $stopped = $true
            }
        }
    Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
    if ($stopped) { Write-Output 'Stopped' } else { Write-Output 'Not running' }
}

switch ($Command) {
    'start' { Start-Studio }
    { $_ -in @('open', 'launch') } {
        Start-Studio
        Start-Process $url
    }
    'stop' { Stop-Studio }
    'restart' {
        Stop-Studio | Out-Null
        Start-Sleep -Seconds 1
        Start-Studio
    }
    'status' {
        $existing = Get-StoredPid
        if ($existing -and (Test-RunningPid $existing)) {
            Write-Output "running PID $existing $url"
        } else {
            Write-Output 'not running'
        }
    }
    'logs' {
        if (Test-Path -LiteralPath $logFile) {
            Get-Content -LiteralPath $logFile -Tail 100
        }
    }
    'url' { Write-Output $url }
    'help' {
        Write-Output 'Usage: writing-studio.cmd {start|open|launch|stop|restart|status|logs|url}'
    }
}

