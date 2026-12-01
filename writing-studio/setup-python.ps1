[CmdletBinding()]
param(
    [string]$Python = ""
)

$ErrorActionPreference = "Stop"
$root = [IO.Path]::GetFullPath($PSScriptRoot)
$runtimeRequirements = Join-Path $root "webnovel-writer\scripts\requirements.txt"
$targetVenv = Join-Path $root ".venv"
$previousVenv = Join-Path $root ".venv.previous"
$wheelhouse = Join-Path $root ".venv.bootstrap"
$minimumPython = [Version]"3.10"

function Remove-ProjectPath([string]$Path, [string]$ExpectedName) {
    $fullPath = [IO.Path]::GetFullPath($Path)
    $expectedPath = [IO.Path]::GetFullPath((Join-Path $root $ExpectedName))
    if (-not $fullPath.Equals($expectedPath, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to remove an unexpected path: $fullPath"
    }
    if (-not (Test-Path -LiteralPath $fullPath)) { return }
    $item = Get-Item -LiteralPath $fullPath -Force
    # PowerShell 5.1's -Recurse descends into junctions and would delete the link
    # target's contents, so unlink a reparse point instead of recursing into it.
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq [IO.FileAttributes]::ReparsePoint) {
        [IO.Directory]::Delete($fullPath, $false)
        return
    }
    Remove-Item -LiteralPath $fullPath -Recurse -Force
}

$candidates = if ($Python) {
    @([pscustomobject]@{ Command = $Python; Args = @() })
} else {
    @(
        [pscustomobject]@{ Command = "py"; Args = @("-3.12") },
        [pscustomobject]@{ Command = "py"; Args = @("-3.11") },
        [pscustomobject]@{ Command = "py"; Args = @("-3.10") },
        [pscustomobject]@{ Command = "python3.12"; Args = @() },
        [pscustomobject]@{ Command = "python3.11"; Args = @() },
        [pscustomobject]@{ Command = "python3.10"; Args = @() },
        [pscustomobject]@{ Command = "python"; Args = @() }
    )
}

$selected = $null
# A candidate that merely writes to stderr must not be treated as unusable, so
# the probe loop reads $LASTEXITCODE instead of trapping native error records.
$probePreference = $ErrorActionPreference
$ErrorActionPreference = "Continue"
foreach ($candidate in $candidates) {
    try {
        $probeJson = & $candidate.Command @($candidate.Args) -c "import json, sys; print(json.dumps({'version': '.'.join(map(str, sys.version_info[:3])), 'base_executable': sys._base_executable}))" 2>$null
        if ($LASTEXITCODE -ne 0) { continue }

        $probe = $probeJson | ConvertFrom-Json
        $baseExecutable = [IO.Path]::GetFullPath([string]$probe.base_executable)
        if ([Version]$probe.version -ge $minimumPython -and (Test-Path -LiteralPath $baseExecutable -PathType Leaf)) {
            $selected = [pscustomobject]@{ Command = $baseExecutable; Args = @() }
            break
        }
    } catch {
        continue
    }
}
$ErrorActionPreference = $probePreference

if ($null -eq $selected) {
    throw "Python $minimumPython+ is required. Pass its executable path with -Python."
}

Remove-ProjectPath $wheelhouse ".venv.bootstrap"
Remove-ProjectPath $previousVenv ".venv.previous"
New-Item -ItemType Directory -Path $wheelhouse | Out-Null
$restorePreviousVenv = $false
$replacementStarted = $false
$provisioningSucceeded = $false
try {
    & $selected.Command @($selected.Args) -m pip download --disable-pip-version-check --only-binary=:all: --no-deps --dest $wheelhouse -r $runtimeRequirements
    if ($LASTEXITCODE -ne 0) { throw "Failed to download the locked runtime dependencies." }

    # A venv records absolute paths and cannot be moved after creation, so the
    # replacement is built at the final path while the working one is kept aside
    # and restored if any check below fails.
    if (Test-Path -LiteralPath $targetVenv) {
        Move-Item -LiteralPath $targetVenv -Destination $previousVenv
        $restorePreviousVenv = $true
    }

    $replacementStarted = $true
    & $selected.Command @($selected.Args) -m venv $targetVenv
    if ($LASTEXITCODE -ne 0) { throw "Failed to create the project virtual environment." }

    $projectPython = Join-Path $targetVenv "Scripts\python.exe"
    & $projectPython -m pip install --disable-pip-version-check --no-index --find-links $wheelhouse --no-deps -r $runtimeRequirements
    if ($LASTEXITCODE -ne 0) { throw "Failed to install the locked runtime dependencies." }

    & $projectPython -m pip check
    if ($LASTEXITCODE -ne 0) { throw "The runtime dependency check failed." }

    & $projectPython -c "import sys, ssl, aiohttp, filelock, pydantic; assert sys.version_info >= (3, 10); print(sys.version.split()[0]); print(ssl.OPENSSL_VERSION)"
    if ($LASTEXITCODE -ne 0) { throw "The runtime import check failed." }

    $projectPip = Join-Path $targetVenv "Scripts\pip.exe"
    & $projectPip --version
    if ($LASTEXITCODE -ne 0) { throw "The virtual environment launcher check failed." }

    $provisioningSucceeded = $true
    $restorePreviousVenv = $false
} finally {
    if ($replacementStarted -and -not $provisioningSucceeded -and (Test-Path -LiteralPath $targetVenv)) {
        Remove-ProjectPath $targetVenv ".venv"
    }
    if ($restorePreviousVenv) {
        Move-Item -LiteralPath $previousVenv -Destination $targetVenv
        Write-Warning "Runtime provisioning failed; the previous .venv was restored."
    }
    Remove-ProjectPath $wheelhouse ".venv.bootstrap"
    Remove-ProjectPath $previousVenv ".venv.previous"
}

Write-Host "WritingStudio Python runtime ready:"
& $projectPython -c "import sys, ssl; print(sys.executable); print(sys.version.split()[0]); print(ssl.OPENSSL_VERSION)"
