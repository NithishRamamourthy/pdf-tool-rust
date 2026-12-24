# Gets the ffmpeg program that ships beside Offgrid on Windows: one exact version, checked before it is used.
#   powershell -ExecutionPolicy Bypass -File scripts\get-ffmpeg.ps1
# Puts ffmpeg.exe in src-tauri\binaries and its licence in src-tauri\licenses. Running it again does nothing unless -Force is given.
# To move to a newer version, change the three values below together (docs/ffmpeg.md says how).
param([switch]$Force)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # the progress bar makes downloads many times slower in Windows PowerShell

$Version = '9.0.2'
$Url     = "https://github.com/GyanD/codexffmpeg/releases/download/$Version/ffmpeg-$Version-essentials_build.zip"
$Sha256  = '60F467265B1E312373DBCD92200C2618A74850F98D3D078E94296BB3FA2047BA'

# What the screens and crates/media ask ffmpeg for. Checked at the end, so a different build can't quietly lose a tool.
$Encoders = 'libx264', 'libx265', 'libvpx', 'libvpx-vp9', 'libtheora', 'libmp3lame', 'libvorbis', 'libopus', 'aac', 'flac', 'pcm_s16le', 'pcm_f32le', 'gif', 'mjpeg', 'png'
$Filters  = 'scale', 'zscale', 'tonemap', 'fps', 'split', 'palettegen', 'paletteuse', 'crop', 'pad', 'setsar', 'settb', 'transpose', 'hflip', 'vflip', 'setpts', 'select', 'format', 'atempo', 'asetrate', 'aresample'

$Root    = Split-Path -Parent $PSScriptRoot
$Exe     = Join-Path $Root 'src-tauri\binaries\ffmpeg-x86_64-pc-windows-msvc.exe'
$Licence = Join-Path $Root 'src-tauri\licenses\FFMPEG-LICENSE.txt'
$Stamp   = Join-Path $Root 'src-tauri\binaries\ffmpeg-version.txt'
if (-not $Force -and (Test-Path $Exe) -and (Test-Path $Licence) -and (Test-Path $Stamp) -and ((Get-Content $Stamp -Raw).Trim() -eq "$Version $Sha256")) { Write-Host "ffmpeg $Version is already in place."; exit 0 }

[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$Work = Join-Path ([IO.Path]::GetTempPath()) ('offgrid-ffmpeg-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $Work | Out-Null
try {
    $Zip = Join-Path $Work 'ffmpeg.zip'
    Write-Host "Downloading ffmpeg $Version..."
    Invoke-WebRequest -Uri $Url -OutFile $Zip -UseBasicParsing
    $Got = (Get-FileHash -Path $Zip -Algorithm SHA256).Hash
    if ($Got -ne $Sha256) { throw "The download is not the file that was expected, so it was not used.`n  expected $Sha256`n  got      $Got" }

    # Only the program and the licence are taken out of the ZIP.
    New-Item -ItemType Directory -Force -Path (Split-Path $Exe), (Split-Path $Licence) | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $Archive = [IO.Compression.ZipFile]::OpenRead($Zip)
    try {
        $Program = @($Archive.Entries | Where-Object { $_.FullName -match '^[^/\\]+[/\\]bin[/\\]ffmpeg\.exe$' })
        $Text    = @($Archive.Entries | Where-Object { $_.FullName -match '^[^/\\]+[/\\]LICENSE(\.txt)?$' })
        if ($Program.Count -ne 1 -or $Text.Count -ne 1) { throw 'The ZIP does not hold one ffmpeg.exe and one LICENSE file. Its layout has changed; look at it and update this script.' }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($Program[0], (Join-Path $Work 'ffmpeg.exe'), $true)
        [IO.Compression.ZipFileExtensions]::ExtractToFile($Text[0], (Join-Path $Work 'LICENSE'), $true)
    } finally { $Archive.Dispose() }

    $New = Join-Path $Work 'ffmpeg.exe'
    $Have = (& $New -hide_banner -encoders | Out-String); if ($LASTEXITCODE -ne 0) { throw 'ffmpeg.exe did not start on this computer.' }
    $HaveFilters = (& $New -hide_banner -filters | Out-String)
    $Missing = @($Encoders | Where-Object { $Have -notmatch "(?m)^\s*[A-Z.]{6}\s+$([regex]::Escape($_))\s" }) + @($Filters | Where-Object { $HaveFilters -notmatch "(?m)^\s*[A-Z.]{2,3}\s+$([regex]::Escape($_))\s" })
    if ($Missing.Count) { throw "This ffmpeg build is missing: $($Missing -join ', ')" }

    $Intro = "Offgrid comes with a separate program, ffmpeg $Version (the `"essentials`" build by Gyan Doshi), which does its audio and video work.`r`nffmpeg is free software under the GNU General Public License, version 3. Its source code: https://github.com/FFmpeg/FFmpeg/tree/n$Version`r`nThe build it came from: https://github.com/GyanD/codexffmpeg/releases/tag/$Version`r`n`r`n"
    [IO.File]::WriteAllText($Licence, $Intro + [IO.File]::ReadAllText((Join-Path $Work 'LICENSE')))
    Move-Item -Force -Path $New -Destination $Exe
    Set-Content -Path $Stamp -Value "$Version $Sha256" -Encoding ascii
    Write-Host ("ffmpeg {0} is in place ({1:N0} MB)." -f $Version, ((Get-Item $Exe).Length / 1MB))
} finally { Remove-Item -Recurse -Force -Path $Work -ErrorAction SilentlyContinue }
