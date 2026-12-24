# How the app is put together

```
ui/             the screens: plain HTML, CSS and JavaScript modules, no build step
  defs/         the tool list, one file per category
  tools/        one module per kind of screen, loaded when opened: export default mount(root, { tool, cfg, files })
  assets/js/    shared code. native.js is the only way to reach Rust
  vendor/       bundled JavaScript libraries and fonts
crates/core     the shape of an operation (Input, Reply, Ctx, Error)
crates/<area>   the operations: pdf, pdfx, docs, img, files, media. Each exports `pub const OPS: &[Op]`
crates/engine   takes one binary frame from the screens, runs the operation, answers with one frame. Also saving, settings, spooling big files
src-tauri       the desktop window. Thin: one command, native_call, that hands frames to the engine
crates/testbridge   tests only, never shipped: the same screens and engine over HTTP
tests/          browser tests from both source projects (og, fb) and new ones (app)
```

There is no local server in the app. Screens are bundled in the program, and `native_call` goes over Tauri's own channel.

## Calling Rust from a screen

```js
import { call, callBlob, callMeta } from '../assets/js/native.js';
const { meta, files } = await call('pdf.merge', { blank: true }, [fileA, { name: 'b.pdf', data: bytes }], { onProgress: (p, msg) => bar.set(p), signal });
download(files[0].blob, files[0].name);      // ui.js: saves to the Downloads folder and says where
```

An operation is `fn(&Ctx, Value, Vec<Input>) -> Result<Reply>`, named `<area>.<verb>`. Its errors are shown to the person as they are, so they are plain sentences.

## What runs where

File work (reading, changing and writing PDFs, pictures, archives, audio and video) runs in Rust. Drawing the screens, live previews, text tools, calculators and code tools stay in JavaScript.
