# Offgrid

One offline desktop app for Windows with 579 tools for PDFs, images, audio, video, files, data, code, text, design and business. It joins two earlier projects, [offgrid-tools](https://github.com/NithishRamamourthy/offgrid-tools) and [foliobench](https://github.com/NithishRamamourthy/foliobench), in a single window built with Rust and [Tauri](https://tauri.app). There is no browser tab, no Node and no local server.

## Get it

Download `Offgrid_<version>_x64-setup.exe` from this repository's **Releases** page and run it. It installs for your user only, so it needs no administrator rights. The installer isn't signed, so Windows SmartScreen may show "Windows protected your PC": choose **More info**, then **Run anyway**.

Results are saved to your Downloads folder. To pick another folder, or to be asked each time, open **Settings** (the sliders button at the top right).

## What runs where

- **Rust** does the file work: reading, changing and writing PDFs, images, archives, encrypted files, Office files, hashes and keys.
- **ffmpeg**, a separate program that comes with the app, does the audio and video work. Rust starts it and checks what it is asked to do.
- **The screens** are the ones from the two projects (HTML, CSS and JavaScript), shown by WebView2, which is part of Windows. On-screen previews, drawing tools, calculators and text and code tools run there. pdf.js draws PDF pages on the screen and SheetJS reads Excel files.

[docs/TOOLS.md](docs/TOOLS.md) lists every tool and where its work happens. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the parts fit together.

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

## Sharing the app

Using it yourself has no conditions. The ffmpeg program inside the installer is under the GNU GPL version 3, so if you give the installer to anyone else you must also offer them ffmpeg's source code and licence text. [docs/ffmpeg.md](docs/ffmpeg.md) explains this in plain words, with the option of a build that has easier terms. The other libraries and their licences are listed in `licenses` in the install folder.

## Build and test

See [docs/BUILDING.md](docs/BUILDING.md).
