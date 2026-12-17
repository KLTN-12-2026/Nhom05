# Copy to a NEW local folder. Originals and existing backups are never replaced.
[CmdletBinding()]
param(
    [string]$Source = (Join-Path $PSScriptRoot '..\uploads'),
    [string]$Destination = (Join-Path $PSScriptRoot ('..\.local-demo\uploads-' + (Get-Date -Format 'yyyyMMdd-HHmmss')))
)
$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath $Source).FullName.TrimEnd('\','/')
$target = [IO.Path]::GetFullPath($Destination).TrimEnd('\','/')
if ((Test-Path -LiteralPath $target) -or
    $target.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose a new destination outside the source folder.'
}
$entries = @(Get-ChildItem -LiteralPath $root -Recurse -Force)
if ($entries | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) {
    throw 'Check symbolic links before copying uploads.'
}
$files = @($entries | Where-Object { !$_.PSIsContainer })
if (!$files.Count) { throw 'No files in source folder.' }
$null = New-Item -Path $target -ItemType Directory
foreach ($file in $files) {
    $destFile = Join-Path $target ($file.FullName.Substring($root.Length + 1))
    $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destFile))
    [IO.File]::Copy($file.FullName, $destFile, $false)
    if ((Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash -ne
        (Get-FileHash -LiteralPath $destFile -Algorithm SHA256).Hash) {
        throw "Checksum mismatch. Do not switch storage to $target."
    }
}
"Verified $($files.Count) files with SHA-256 in $target"
