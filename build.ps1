param([switch]$DebugBuild)
$ErrorActionPreference = 'Stop'
$toolchainBin = Join-Path $env:USERPROFILE '.rustup/toolchains/stable-x86_64-pc-windows-msvc/bin'
if (-not (Get-Command cargo.exe -ErrorAction SilentlyContinue) -and (Test-Path "$toolchainBin/cargo.exe")) {
    $env:Path = "$toolchainBin;$env:Path"
}
Push-Location $PSScriptRoot
try {
    $argsList = @('build', '--locked', '--manifest-path', 'src-tauri/Cargo.toml')
    $profile = 'debug'
    if (-not $DebugBuild) { $argsList += '--release'; $profile = 'release' }
    cargo.exe @argsList
    if ($LASTEXITCODE -ne 0) { throw 'Rust build failed.' }
    Copy-Item "src-tauri/target/$profile/easyarch.exe" 'EasyArch.exe' -Force
    Write-Output "Built $PSScriptRoot/EasyArch.exe"
} finally {
    Pop-Location
}
