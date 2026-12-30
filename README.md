# Offgrid

One offline desktop app for Windows with 579 tools for PDFs, images, audio, video, files, data, code, text, design and business. Your files stay on your PC: there is no upload, no account and no local server. It is built with Rust and [Tauri](https://tauri.app).

## What's in it

| Category | Tools | For example |
|---|---|---|
| PDF | 86 | Merge, split, compress, sign, redact, encrypt, convert to and from Word, Excel and PowerPoint |
| Images | 83 | Photo editor, resize, convert, compress, remove metadata, batch work |
| Media | 35 | Trim, convert and compress video, extract or join audio, record the screen |
| Files | 15 | ZIP, checksums, duplicate finder, batch rename, encrypt a file |
| Data | 35 | CSV and JSON studios, cleaning, charts, converting |
| Developer | 83 | Regex, diff, JWT, encoders, SQL, YAML and XML formatters, an HTTP client |
| Text | 62 | Markdown and LaTeX maths editors, counters, case and line tools |
| Design | 36 | Colours, gradients, CSS generators, SVG, favicons |
| Security | 16 | Password, key and 2FA code generators, text encryption |
| Business | 23 | Invoices, receipts, quotes, expense reports, margins |
| Social and utilities | 105 | Calculators, converters, clocks, post tools |

[docs/TOOLS.md](docs/TOOLS.md) lists every one.

## Get it

You need Windows 10 or 11 (64-bit). Download `Offgrid_<version>_x64-setup.exe` from the [latest release](https://github.com/NithishRamamourthy/pdf-tool-rust/releases/latest) and run it. It installs for your user only, so it needs no administrator rights. The installer isn't signed, so Windows SmartScreen may show "Windows protected your PC": choose **More info**, then **Run anyway**.

Results are saved to your Downloads folder. To pick another folder, or to be asked each time, open **Settings** (the sliders button at the top right).

## What runs where

- **Rust** does the file work: reading, changing and writing PDFs, images, archives, encrypted files, Office files, hashes and keys.
- **ffmpeg**, a separate program that comes with the app, does the audio and video work. Rust starts it and checks what it is asked to do.
- **The screens** are HTML, CSS and JavaScript, shown by WebView2, which is part of Windows. On-screen previews, drawing tools, calculators and text and code tools run there. pdf.js draws PDF pages on the screen and SheetJS reads Excel files.

[docs/TOOLS.md](docs/TOOLS.md) says where each tool's work happens. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the parts fit together.

## What needs a network

Everything works offline except three tools that connect to another computer by nature. They are labelled in the app.

- **HTTP Client** sends the request you write.
- **P2P Share** and **Collaborative Whiteboard** connect two computers directly. They ask public STUN servers (Google, Cloudflare) for a route when there is one, and also work on the same local network without the internet.

## Left out for now

These need a speech or text-recognition model, so they are not in this version. [docs/LEFT-OUT.md](docs/LEFT-OUT.md) says what it takes to bring them back.

- **OCR (Searchable PDF)**
- **Audio to PDF** (speech to text)
- **Save as audio (WAV)** in **PDF to Audio**. Reading aloud with the voices on your computer is still there.

## Limits worth knowing

- **Word, PowerPoint and Excel to PDF** rebuild the layout from the file, so complex documents can look different from Office.
- **PDF to Word** keeps the text and pictures, but tables become plain lines.
- **Background removal** suits plain backgrounds. It has no AI model.
- **RAR** archives can't be opened.
- **LaTeX Editor** typesets maths and simple markup. It is not a full TeX engine.

## Software by others

The installer includes [ffmpeg](https://ffmpeg.org) 9.0.2, unchanged, as a separate program under the GNU GPL version 3. It is the [essentials build by Gyan Doshi](https://github.com/GyanD/codexffmpeg/releases/tag/9.0.2). If you pass the installer on, the GPL asks you to offer ffmpeg's source code and licence text too: [docs/ffmpeg.md](docs/ffmpeg.md) explains this in plain words.

The other libraries and their licences are listed in `licenses` in the install folder.

## Build and test

See [docs/BUILDING.md](docs/BUILDING.md).

## Licence

[MIT](LICENSE). ffmpeg and the libraries keep their own licences, as [above](#software-by-others).
