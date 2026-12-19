<#
  Build the Skip to ZIP extension zip on Windows (no Python needed).
  Right-click > Run with PowerShell, or from a terminal:

      powershell -ExecutionPolicy Bypass -File tools\package.ps1

  Output: dist\skip-to-zip-extension-vX.Y.Z.zip  (+ SHA256 printed)
  NOTE: tools\package.py is the fully tested packager; this is the no-Python equivalent.
#>
param(
  [string]$SourceDir = (Join-Path $PSScriptRoot "..\extension"),
  [string]$OutDir    = (Join-Path $PSScriptRoot "..\dist")
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$SourceDir = (Resolve-Path $SourceDir).Path
$manifestPath = Join-Path $SourceDir "manifest.json"
if (-not (Test-Path $manifestPath)) { throw "Missing manifest.json in $SourceDir" }
$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
foreach ($req in @("manifest_version", "name", "version")) {
  if (-not $manifest.$req) { throw "manifest.json is missing '$req'" }
}
$required = @("manifest.json", "background.js", "content.js", "popup.html", "popup.css", "popup.js",
              "data\zips.json", "icons\icon16.png", "icons\icon32.png", "icons\icon48.png", "icons\icon128.png")
foreach ($f in $required) {
  if (-not (Test-Path (Join-Path $SourceDir $f))) { throw "Missing required file: $f" }
}
# The data file must parse and be non-trivial.
$zips = Get-Content (Join-Path $SourceDir "data\zips.json") -Raw | ConvertFrom-Json
if (($zips.PSObject.Properties | Measure-Object).Count -lt 30000) { throw "data\zips.json has too few ZIPs" }

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$OutDir  = (Resolve-Path $OutDir).Path
$zipPath = Join-Path $OutDir ("skip-to-zip-extension-v{0}.zip" -f $manifest.version)
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

# Build the zip by hand so entry names use forward slashes (Compress-Archive in
# Windows PowerShell 5.1 writes backslashes, which Chrome's store rejects).
$zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  Get-ChildItem -Path $SourceDir -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($SourceDir.Length + 1).Replace("\", "/")
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal)
  }
} finally { $zip.Dispose() }

$hash = (Get-FileHash $zipPath -Algorithm SHA256).Hash
Write-Host "Built:  $zipPath"
Write-Host "SHA256: $hash"
