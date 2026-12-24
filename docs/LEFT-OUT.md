# Tools left out of this version

They were left out because each needs a recognition model or language data. The code is still in the foliobench repository.

| Tool | Where it was | What it needs |
| --- | --- | --- |
| OCR (Searchable PDF), `ocr-pdf` | foliobench `tools/ocr.js` | Tesseract with a language file for each language, as a bundled program or library |
| Audio to PDF, `audio-to-pdf` | foliobench `tools/transcribe.js` | A Whisper speech-to-text model, for example through whisper.cpp |
| PDF to Audio, "Save as audio (WAV)" only | foliobench `tools/smart.js` | A text-to-speech voice model. Reading aloud with the computer's own voices is in the app |

offgrid-tools had no speech or OCR tools, so nothing was dropped from it.

To bring one back: add an operation to a crate in `crates/`, copy the screen into `ui/tools/`, call the operation through `ui/assets/js/native.js`, and add the tool to `ui/defs/pdf.js`.
