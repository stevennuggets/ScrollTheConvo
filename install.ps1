# ScrollTheConvo installer for Windows (PowerShell).
#   irm https://raw.githubusercontent.com/stevennuggets/ScrollTheConvo/main/install.ps1 | iex
# Options are passed to install.mjs: --dir <Vencord folder>, --yes
$ErrorActionPreference = "Stop"

foreach ($cmd in "git", "node") {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
        Write-Host "Please install $cmd first (git: https://git-scm.com, Node.js 18+: https://nodejs.org)" -ForegroundColor Red
        exit 1
    }
}

# Run the local copy when started from a checkout, otherwise download it
$script = if ($PSScriptRoot) { Join-Path $PSScriptRoot "install.mjs" } else { $null }
if (-not $script -or -not (Test-Path $script)) {
    $script = Join-Path ([IO.Path]::GetTempPath()) "scrolltheconvo-install.mjs"
    Invoke-WebRequest -UseBasicParsing "https://raw.githubusercontent.com/stevennuggets/ScrollTheConvo/main/install.mjs" -OutFile $script
}

node $script @args
exit $LASTEXITCODE
