# The ffmpeg program

Offgrid's audio and video tools use ffmpeg, a separate, well-known program. It is installed next to Offgrid as `ffmpeg.exe`. Offgrid starts it when a tool needs it, hands it the file, and shows how far it is. It never goes online: Offgrid only lets it open the file you chose and write the result.

## Which one

ffmpeg 9.0.2, the "essentials" build for 64-bit Windows by Gyan Doshi, one of the two Windows builds ffmpeg.org links to.

- Page: https://github.com/GyanD/codexffmpeg/releases/tag/9.0.2
- SHA-256 of the ZIP: `60F467265B1E312373DBCD92200C2618A74850F98D3D078E94296BB3FA2047BA` (as listed for this version in Microsoft's winget package list)

`scripts/get-ffmpeg.ps1` downloads exactly that file, checks it, and takes out only `ffmpeg.exe` and the licence. `ffprobe` and `ffplay` are not used.

Why this build: its versions stay available (the other builds linked from ffmpeg.org, by BtbN, are made daily and most are deleted again), it is made to be the small one, and it has everything the tools use:

| For | Encoders |
| --- | --- |
| MP4, MOV, MKV | x264 (H.264), x265 (HEVC), AAC |
| WebM | libvpx (VP8 and VP9), Opus, Vorbis |
| OGV | Theora, Vorbis |
| Sound | MP3 (LAME), AAC, Opus, Vorbis, FLAC, WAV |
| Pictures | GIF, JPEG, PNG |

## Licence, in plain words

This is not legal advice.

ffmpeg is free software. This build includes x264 and x265, which puts the whole `ffmpeg.exe` under the GNU General Public License (GPL), version 3.

**Using Offgrid yourself is fine.** The GPL puts no conditions on using a program, at home or at work, and what you make with it is yours.

**Sharing Offgrid with others** (sending someone the installer, or putting it on a website) means you are also passing on `ffmpeg.exe`. Then the GPL asks for three things:

1. Keep the licence text with it. The installer already includes it, as `licenses/FFMPEG-LICENSE.txt`.
2. Say that ffmpeg is in there and that it is under the GPL.
3. Offer the source code of that exact build: ffmpeg 9.0.2 and the libraries built into it (x264, x265 and the others listed on the build's page). For a download, a link to the source next to the installer is enough while that link works. Keeping your own copy of the source archives is safer.

Offgrid itself does not have to become GPL because of this. It runs ffmpeg as a separate program and does not contain any of its code. That is the usual reading, and it is why ffmpeg is a separate file instead of being built in.

HEVC, H.264 and AAC are also covered by patents in some countries. That matters for companies that sell software, not for using it yourself.

### If you would rather avoid the GPL

An LGPL build of ffmpeg leaves out x264 and x265. BtbN publishes those (names ending in `win64-lgpl`). The LGPL still asks you to keep the licence text and offer the source, but its terms are lighter. What would change:

- MP4, MOV and MKV would need another H.264 encoder, such as the one built into Windows (`h264_mf`). Quality at the same size is lower, and it differs between computers.
- Converting to HEVC would only work where the computer has its own HEVC encoder.
- Compressing to a target size would be less exact.

The commands in `ui/tools/video.js` and the list in `crates/media/src/guard.rs` would have to change with it.

## Moving to a newer version

Change `$Version` and `$Sha256` in `scripts/get-ffmpeg.ps1` (the SHA-256 is on the release page), run it with `-Force`, then run the media tests. The script stops if the new build lacks an encoder or filter the tools need. ffmpeg fixes security problems in how it reads damaged files, so it is worth doing now and then.
