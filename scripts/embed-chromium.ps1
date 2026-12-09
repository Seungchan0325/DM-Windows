<#
.SYNOPSIS
    Embeds a Windows Chromium archive (zip) into resources/chromium for bundling with InstagramDM.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/embed-chromium.ps1 -ZipPath C:\path\to\ungoogled-chromium-win64.zip
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$ZipPath,

    [string]$Destination = (Join-Path $PSScriptRoot "..\resources\chromium")
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) {
    throw "Archive not found: $ZipPath"
}

$temp = Join-Path ([System.IO.Path]::GetTempPath()) ("instagramdm-chromium-" + [System.Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $temp | Out-Null

try {
    Write-Host "Extracting $ZipPath..."
    Expand-Archive -LiteralPath $ZipPath -DestinationPath $temp -Force

    $chromeExe = Get-ChildItem -Path $temp -Filter "chrome.exe" -Recurse | Select-Object -First 1
    if (-not $chromeExe) {
        $chromeExe = Get-ChildItem -Path $temp -Filter "chromium.exe" -Recurse | Select-Object -First 1
    }
    if (-not $chromeExe) {
        throw "Could not find chrome.exe or chromium.exe inside archive."
    }

    $sourceRoot = $chromeExe.Directory.FullName
    if (Test-Path -LiteralPath $Destination) {
        Remove-Item -LiteralPath $Destination -Recurse -Force
    }
    New-Item -ItemType Directory -Path $Destination -Force | Out-Null
    Copy-Item -Path (Join-Path $sourceRoot "*") -Destination $Destination -Recurse -Force

    Write-Host "Embedded Chromium into $Destination ($($chromeExe.Name))"
}
finally {
    if (Test-Path -LiteralPath $temp) {
        Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
    }
}
