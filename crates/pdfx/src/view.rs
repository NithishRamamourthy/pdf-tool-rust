//! Pages and embedded pictures as picture files.
use crate::pix::{self, Pic};
use crate::render::{each_page, page_count, Scale, Source};
use og_core::*;
use serde::Deserialize;
use std::io::Write;
use std::sync::Arc;

fn cut(p: Pic, crop: Option<[u32; 4]>, of: Option<[u32; 2]>) -> Pic {
    let Some([x, y, w, h]) = crop else { return p }; let k = |v: u32, a: u32, b: Option<u32>| match b { Some(b) if b > 0 && b != a => (v as f64 * a as f64 / b as f64).round() as u32, _ => v };
    let (pw, ph) = (p.w, p.h); let (ow, oh) = (of.map(|o| o[0]), of.map(|o| o[1])); p.crop(k(x, pw, ow), k(y, ph, oh), k(w, pw, ow), k(h, ph, oh))
}
fn ninety() -> f32 { 90.0 }
#[derive(Deserialize)] struct Shots { pages: Vec<usize>, #[serde(default)] dpi: f64, /** Pixels per point, instead of `dpi`. */ #[serde(default)] scale: f64, fmt: String, #[serde(default = "ninety")] quality: f32, name: String, #[serde(default)] password: Option<String>, /** Cut out of the picture, in pixels: x, y, w, h. */ #[serde(default)] crop: Option<[u32; 4]>, /** Size of the picture `crop` was measured on. */ #[serde(default)] of: Option<[u32; 2]>, #[serde(default)] zip: Option<String> }
/// Save pages (0-based) as pictures. `meta.need` lists the pages the screen should draw instead; with `zip` and nothing missing the pictures come as one ZIP.
pub fn render(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: Shots = params(p)?; if p.pages.is_empty() { bail!("No pages match that range."); } let src = Source::new(crate::info::one(inputs)?, p.password.as_deref()); let count = page_count(&src)?; if let Some(x) = p.pages.iter().find(|x| **x >= count) { bail!("The PDF has no page {}.", x + 1); }
    if !matches!(p.fmt.as_str(), "png" | "jpeg" | "webp") { bail!("{} is not a picture format this tool can save.", p.fmt); }
    let (scale, dpi) = if p.scale > 0.0 { (Scale::Times(p.scale), p.scale * 72.0) } else { (Scale::Dpi(p.dpi), p.dpi) }; let (fmt, q, crop, of) = (p.fmt.clone(), p.quality, p.crop, p.of); let dir = Arc::new(ctx.temp_dir()?); let d2 = dir.clone(); let asked = dpi;
    let r = each_page(ctx, &src, &p.pages, scale, "Page", move |i, s| { let real = s.scale * 72.0; let pic = cut(s.pic, crop, of); let b = pix::encode(&pic, &fmt, q, Some(real))?; let f = d2.path().join(i.to_string()); std::fs::write(&f, b)?; Ok((f, pic.w, pic.h, real < asked - 0.5)) })?;
    let digits = count.to_string().len(); let ext = pix::ext(&p.fmt); let mime = pix::mime(&p.fmt); let mut need = vec![]; let mut meta = vec![]; let mut files = vec![]; let mut smaller = 0;
    for (pg, r) in p.pages.iter().zip(r) { match r { Ok((f, w, h, less)) => { let name = format!("{}-{:0digits$}.{ext}", p.name, pg + 1); meta.push(json!({ "page": pg, "name": name, "w": w, "h": h })); smaller += less as usize; files.push((name, f)); } Err(why) => need.push(json!({ "page": pg, "why": why })) } }
    let m = json!({ "pages": meta, "need": need, "smaller": smaller });
    if let (Some(z), true, true) = (&p.zip, need.is_empty(), files.len() > 1) { return Ok(Reply::file(zip_files(ctx, z, files.into_iter())?).with(m)); }
    let mut out = vec![]; for (n, f) in files { let t = ctx.temp_file(ext); std::fs::rename(&f, &t)?; out.push(OutFile::temp(n, mime, t)); } Ok(Reply::files(out).with(m))
}
/// Pictures are already packed, so the ZIP only stores them.
fn zip_files(ctx: &Ctx, name: &str, files: impl Iterator<Item = (String, std::path::PathBuf)>) -> Result<OutFile> {
    let t = ctx.temp_file("zip"); let bad = |e: zip::result::ZipError| Error::new(format!("The ZIP could not be made ({e}).")); let mut z = zip::ZipWriter::new(std::io::BufWriter::new(std::fs::File::create(&t)?)); let o = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored).large_file(false); let mut used = std::collections::HashSet::new();
    for (n, f) in files { ctx.check()?; let mut name = n.clone(); let mut k = 1; while !used.insert(name.clone()) { k += 1; name = match n.rsplit_once('.') { Some((a, e)) => format!("{a} ({k}).{e}"), None => format!("{n} ({k})") }; } z.start_file(name, o).map_err(bad)?; std::io::copy(&mut std::fs::File::open(f)?, &mut z)?; } z.finish().map_err(bad)?.flush()?; Ok(OutFile::temp(name, "application/zip", t))
}
#[derive(Deserialize)] struct Zip { name: String }
/// Put files into one ZIP as they are.
pub fn zip(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> { let p: Zip = params(p)?; let dir = ctx.temp_dir()?; let mut v = vec![]; for (i, f) in inputs.into_iter().enumerate() { let t = dir.path().join(i.to_string()); f.write_to(&t)?; v.push((f.name, t)); } Ok(Reply::file(zip_files(ctx, &p.name, v.into_iter())?)) }

#[derive(Deserialize)] struct Enc { fmt: String, #[serde(default = "ninety")] quality: f32, w: u32, h: u32, name: String, #[serde(default)] dpi: Option<f64>, #[serde(default)] crop: Option<[u32; 4]>, #[serde(default)] of: Option<[u32; 2]> }
/// Pixels (RGBA) from the screen as a picture file.
pub fn encode(_: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> { let p: Enc = params(p)?; if p.w as u64 * p.h as u64 > pix::MAX_PIXELS * 2 { bail!("That picture is too big to save. Pick a lower resolution."); } let b = crate::info::one(inputs)?; let pic = Pic::from_rgba(p.w, p.h, &b)?; drop(b); let pic = cut(pic, p.crop, p.of); let out = pix::encode(&pic, &p.fmt, p.quality, p.dpi)?; Ok(Reply::file(OutFile::new(p.name, pix::mime(&p.fmt), out)).with(json!({ "w": pic.w, "h": pic.h }))) }

#[derive(Deserialize)] struct Pics { fmt: String, #[serde(default)] min: u32, #[serde(default = "ninety")] quality: f32, name: String, #[serde(default)] password: Option<String> }
struct Got { w: u32, h: u32, ch: u8, data: Vec<u8> }
/// Every picture placed on the pages, once per page. `meta.pics` has the page and size of each file; `need` lists pages the screen should look through instead.
pub fn pictures(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: Pics = params(p)?; let src = Source::new(crate::info::one(inputs)?, p.password.as_deref()); let count = page_count(&src)?; let digits = count.to_string().len(); let ext = pix::ext(&p.fmt); let mut files = vec![]; let mut meta = vec![]; let mut need = vec![];
    let pages: Vec<usize> = (0..count).collect(); let (fmt, q, min) = (p.fmt.clone(), p.quality, p.min); let dir = Arc::new(ctx.temp_dir()?); let d2 = dir.clone();
    let r = page_images(ctx, &src, &pages, min, move |page, k, g| { let b = pix::encode_raw(g.w, g.h, &g.data, g.ch, &fmt, q, None)?; let f = d2.path().join(format!("{page}-{k}")); std::fs::write(&f, b)?; Ok((f, g.w, g.h)) })?;
    for (pg, r) in r.into_iter().enumerate() { match r { Ok(v) => for (k, (f, w, h)) in v.into_iter().enumerate() { let n = format!("{}-p{:0digits$}-{}.{ext}", p.name, pg + 1, k + 1); let t = ctx.temp_file(ext); std::fs::rename(&f, &t)?; meta.push(json!({ "page": pg, "w": w, "h": h })); files.push(OutFile::temp(n, pix::mime(&p.fmt), t)); }, Err(why) => need.push(json!({ "page": pg, "why": why })) } }
    Ok(Reply::files(files).with(json!({ "pics": meta, "need": need, "count": count })))
}
type PageImages<T> = Vec<std::result::Result<Vec<T>, String>>;
fn page_images<T: Send + 'static>(ctx: &Ctx, src: &Source, pages: &[usize], min: u32, f: impl Fn(usize, usize, Got) -> Result<T> + Send + 'static) -> Result<PageImages<T>> {
    use hayro::hayro_interpret::{font::GlyphRun, *}; use hayro::kurbo::{Affine, BezPath, Rect}; use std::cell::Cell;
    struct Dev<'c> { seen: std::collections::HashSet<u128>, min: u32, each: &'c mut dyn FnMut(Got) }
    impl<'a> Device<'a> for Dev<'_> { fn draw_path(&mut self, _: &BezPath, _: DrawProps<'a>, _: &DrawMode) {} fn push_clip_path(&mut self, _: &ClipPath) {} fn push_transparency_group(&mut self, _: f32, _: Option<SoftMask<'a>>, _: BlendMode, _: bool, _: bool) {} fn draw_glyph_run(&mut self, _: &GlyphRun<'_, 'a>, _: DrawProps<'a>, _: &DrawMode) {} fn pop_clip(&mut self) {} fn pop_transparency_group(&mut self) {}
        fn draw_image(&mut self, im: Image<'a, '_>, _: ImageDrawProps<'a>) {
            if im.width().max(im.height()) < self.min || !self.seen.insert(im.cache_key()) { return; } if im.width() as u64 * im.height() as u64 > pix::MAX_PIXELS * 2 { return; }
            match im {
                // A one-colour stencil (how many scans are kept): black ink on white.
                Image::Stencil(s) => s.with_stencil(|l, _| { let data = l.data.iter().map(|a| 255 - a).collect(); (self.each)(Got { w: l.width, h: l.height, ch: 1, data }) }, None),
                Image::Raster(r) => r.with_rgba(|c, a| { let (w, h) = (c.width(), c.height()); let (rgb, ch) = match c { ImageData::Rgb(d) => (d.data, 3u8), ImageData::Luma(d) => (d.data, 1) };
                    match a.filter(|a| a.data.iter().any(|v| *v != 255)) { None => (self.each)(Got { w, h, ch, data: rgb }), Some(a) => { let mut o = Vec::with_capacity(w as usize * h as usize * 4); for y in 0..h as usize { let ay = y * a.height as usize / h as usize; for x in 0..w as usize { let i = (y * w as usize + x) * ch as usize; if ch == 3 { o.extend_from_slice(&rgb[i..i + 3]); } else { o.extend_from_slice(&[rgb[i]; 3]); } o.push(a.data[ay * a.width as usize + x * a.width as usize / w as usize]); } } (self.each)(Got { w, h, ch: 4, data: o }) } } }, None),
            } } }
    // One thread of its own: a damaged picture must not take the app with it.
    let (src, list) = (src.clone(), pages.to_vec()); let total = list.len(); let (tx, rx) = std::sync::mpsc::channel();
    std::thread::Builder::new().name("pictures".into()).stack_size(64 << 20).spawn(move || { let pdf = match src.open() { Ok(p) => p, Err(e) => { let _ = tx.send(Err(e)); return; } };
        for p in list { let bad: Arc<std::sync::Mutex<bool>> = Arc::default(); let err: Cell<Option<Error>> = Cell::new(None);
            let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| { let Some(page) = pdf.pages().get(p) else { return vec![] }; let mut out = vec![]; let mut each = |g: Got| match f(p, out.len(), g) { Ok(t) => out.push(t), Err(e) => err.set(Some(e)) }; let b2 = bad.clone(); let st = InterpreterSettings { warning_sink: Arc::new(move |w| if matches!(w, InterpreterWarning::ImageDecodeFailure) { *b2.lock().unwrap() = true }), ..Default::default() };
                let cache = InterpreterCache::new(); let mut c = Context::new(Affine::IDENTITY, Rect::new(-1e6, -1e6, 1e6, 1e6), &cache, page.xref(), st); let mut dev = Dev { seen: Default::default(), min, each: &mut each }; interpret_page(page, &mut c, &mut dev); drop(dev); out }));
            let msg = if let Some(e) = err.take() { Err(e) } else { Ok(match r { Ok(v) if !*bad.lock().unwrap() => Ok(v), Ok(_) => Err("a picture could not be read".to_string()), Err(_) => Err("the page could not be read".to_string()) }) }; if tx.send(msg).is_err() { return; } } })?;
    let mut out = vec![]; let mut last = std::time::Instant::now(); while out.len() < total { ctx.check()?; match rx.recv_timeout(std::time::Duration::from_millis(100)) { Ok(r) => { out.push(r?); last = std::time::Instant::now(); ctx.progress(out.len() as f32 / total as f32, format!("Page {} of {total}…", out.len())); } Err(std::sync::mpsc::RecvTimeoutError::Timeout) if last.elapsed().as_secs() < 120 => {} Err(_) => break } } while out.len() < total { out.push(Err("the page took too long to read".into())); } Ok(out)
}
