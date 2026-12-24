# Building Offgrid

The app is made for Windows 10 and 11 (64-bit). It also runs on Linux, for development only.

## The Windows installer

The easy way is GitHub: **Actions > Windows > Run workflow**. It builds the installer, installs it on a clean Windows machine, starts it and tests it there. It never runs by itself. Choose `smoke` for about 45 tools or `full` for all of them, and tick `release` to publish the installer as a release of this repository. A release is only published when every test before it passed. Raise `version` in the root `Cargo.toml` first.

On your own Windows PC you need [Rust](https://rustup.rs) with the Visual Studio C++ build tools, and Node:

```powershell
./scripts/get-ffmpeg.ps1                    # puts ffmpeg in src-tauri/binaries
node src-tauri/tools/third-party.mjs        # writes the licence notices
npx @tauri-apps/cli@2.13.1 build            # installer in target/release/bundle/nsis
```

The installer needs no administrator rights: the app goes into the user's own folder. It is not signed, so Windows SmartScreen may warn the first time. Windows 11 and up-to-date Windows 10 have WebView2, which draws the screens. On a PC without it the installer fetches it from Microsoft, which is the only time the internet is needed. To install offline on such a PC, install Microsoft's "Evergreen Standalone" WebView2 first, or set `webviewInstallMode` to `offlineInstaller` in `src-tauri/tauri.conf.json` (about 130 MB more).

## Development on Linux

```bash
sudo apt install libwebkit2gtk-4.1-dev xvfb webkit2gtk-driver ffmpeg
cargo run -p offgrid                        # the app; uses $OFFGRID_FFMPEG or the ffmpeg on the PATH
cargo run -p offgrid --no-default-features  # only the window, no tools: quick to build
cargo run -p testbridge                     # the screens in a normal browser, for the tests
```

The screens are packed into the program, so build again after changing `ui/`. The test bridge reads `ui/` live.

## Tests

| What | How |
| --- | --- |
| The Rust crates | `cargo test -p og-<area>` |
| Every tool, in Chromium | `cargo run -p testbridge`, then `node tests/functional.mjs` |
| The same, under the app's own security policy | start the bridge with `OFFGRID_CSP=1` |
| The real window on Linux | `cargo install tauri-driver`, then `xvfb-run -a node tests/e2e/linux.mjs target/debug/offgrid` |
| The installed app on Windows | the Windows workflow (`tests/e2e/windows.mjs` and `tests/functional.mjs` with `CDP=`) |

`tests/e2e/smoke.txt` lists the tools of the smoke run. `tests/e2e/known-failures.json` (`"suite/id": "why"`) lists tests that can't pass in an app window; anything else that fails stops a release.

## How the window is locked down

- The page can call one command, `native_call`. Nothing else is allowed in `src-tauri/capabilities/main.json`, and `build.rs` tells Tauri that it is the only one.
- The Content-Security-Policy in `tauri.conf.json` lets the page load only its own files. Nothing can be fetched from the internet by a page, and script inside a document someone opens does not run.
- The playground runs people's own code, so its frame is a page of its own (`src-tauri/src/sandbox.html`, served as `sandbox.localhost`) with looser rules, no network and no way to reach the app.
- Links open in the usual web browser. The window itself never leaves the app.
- Camera, microphone, clipboard and notifications are allowed without a second question, because only a button in a tool starts them. Location is refused.

## Files on the computer

| What | Where on Windows |
| --- | --- |
| Program, ffmpeg and licences | `%LOCALAPPDATA%\Offgrid` |
| Settings | `%APPDATA%\com.nithishramamourthy.offgrid\settings.json` |
| Pinned tools, drafts and window storage | `%LOCALAPPDATA%\com.nithishramamourthy.offgrid\EBWebView` |
| Temporary files | `%LOCALAPPDATA%\com.nithishramamourthy.offgrid\work`, one folder for each running copy, removed on exit. What a crash leaves goes at the next start |

## Icon and licences

`python3 src-tauri/tools/make-icons.py` draws the icons. `node src-tauri/tools/third-party.mjs` lists every crate and library with its licence text, and stops on a licence that can't be shipped (GPL, LGPL, AGPL). ffmpeg is a separate program next to the app with its own licence, `src-tauri/licenses/FFMPEG-LICENSE.txt`.

## Worth doing later

- `ui/vendor/xlsx.full.min.js` is SheetJS 0.18.5, the last version on npm. It has published advisories about spreadsheets made to attack it (CVE-2023-30533 and CVE-2024-22363). It runs only when a spreadsheet is opened, in a page that can't reach the internet. Newer versions come from sheetjs.com: replace the file with one of those.
- The installer isn't signed. A code-signing certificate would stop the SmartScreen warning.
