//! Picture work: convert, resize, filter, combine, icons, scans and GIFs.
//!
//! The screens call `img.load` once to keep an opened picture here, then `img.run` with its id and a list of steps for each preview, and again for the saved file.
mod clean; mod dec; mod draw; mod enc; mod fx; mod gifs; mod pdf; mod scan; mod strip;
use draw::{cover, hex, rrect};
use image::RgbaImage;
use og_core::*;
use rayon::prelude::*;
use std::{borrow::Cow, collections::HashMap, io::Write, sync::{Arc, Mutex, OnceLock}};

pub const OPS: &[Op] = &[("img.info", info), ("img.load", load), ("img.drop", drop_held), ("img.run", run), ("img.place", place), ("img.split", split), ("img.icons", icons), ("img.pack", pack), ("img.gif", gif_make), ("img.gif_info", gif_info), ("img.gif_frames", gif_frames),
    ("img.cover", cover_part), ("img.inpaint", inpaint), ("img.signature", signature), ("img.diff", diff), ("img.scan_corners", scan_corners), ("img.scan_page", scan_page), ("img.scan_pdf", scan_pdf)];

// ---------- Pictures kept open between calls ----------
#[derive(Clone)] struct Held { img: Arc<RgbaImage>, fmt: &'static str, file: Option<Arc<Vec<u8>>>, turned: bool }
#[derive(Default)] struct Store { map: HashMap<String, (u64, Held)>, tick: u64 }
const KEEP_BYTES: usize = 900 << 20;
fn store() -> std::sync::MutexGuard<'static, Store> { static S: OnceLock<Mutex<Store>> = OnceLock::new(); S.get_or_init(Mutex::default).lock().unwrap_or_else(|e| e.into_inner()) }
fn size_of(h: &Held) -> usize { h.img.len() + h.file.as_ref().map_or(0, |f| f.len()) }
fn keep(id: String, h: Held) { let mut s = store(); s.tick += 1; let t = s.tick; s.map.insert(id, (t, h)); loop { let total: usize = s.map.values().map(|v| size_of(&v.1)).sum(); if total <= KEEP_BYTES || s.map.len() < 2 { break; } let old = s.map.iter().min_by_key(|v| v.1.0).map(|v| v.0.clone()).unwrap(); s.map.remove(&old); } }
fn held(id: &str) -> Result<Held> { let mut s = store(); s.tick += 1; let t = s.tick; let e = s.map.get_mut(id).ok_or_else(|| Error::coded("gone", id))?; e.0 = t; Ok(e.1.clone()) }
fn new_id() -> String { static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1); format!("p{}", N.fetch_add(1, std::sync::atomic::Ordering::Relaxed)) }
fn first(v: &mut Vec<Input>) -> Result<Input> { if v.is_empty() { bail!("Add an image first."); } Ok(v.remove(0)) }
fn raw(img: RgbaImage) -> OutFile { let n = format!("{}x{}", img.width(), img.height()); OutFile::new(n, "application/x-rgba", img.into_raw()) }

#[derive(serde::Deserialize)] struct Load { #[serde(default)] max: u32, view: Option<u32>, #[serde(default)] file: bool, id: Option<String> }
/// Open a picture and keep it. `max`: keep a copy this many px on its long side. `view`: also send back its pixels, at most this big (0 for all of it).
fn load(_: &Ctx, v: Value, mut i: Vec<Input>) -> Result<Reply> {
    let p: Load = params(v)?; let f = first(&mut i)?; let (pic, file) = if p.file && f.mime != "application/x-rgba" { let name = f.name.clone(); let b = f.bytes()?; (dec::decode_bytes(&name, &b)?, Some(Arc::new(b))) } else { (dec::decode(f)?, None) };
    let full = pic.img.dimensions(); let img = draw::fit_in(pic.img, p.max); let (w, h) = img.dimensions(); let id = p.id.unwrap_or_else(new_id); let img = Arc::new(img); keep(id.clone(), Held { img: img.clone(), fmt: pic.fmt, file, turned: pic.turned });
    let files = match p.view { Some(m) => vec![raw(draw::fit_in(Arc::unwrap_or_clone(img), m))], None => vec![] }; Ok(Reply::files(files).with(json!({ "id": id, "w": w, "h": h, "fullW": full.0, "fullH": full.1, "fmt": pic.fmt })))
}
fn drop_held(_: &Ctx, v: Value, _: Vec<Input>) -> Result<Reply> { let mut s = store(); match v.get("ids").and_then(Value::as_array) { Some(a) => for i in a { s.map.remove(i.as_str().unwrap_or("")); }, None => s.map.clear() } Ok(Reply::default()) }
fn info(_: &Ctx, _: Value, i: Vec<Input>) -> Result<Reply> { let r: Vec<Value> = i.into_par_iter().map(|f| match dec::info(f) { Ok(i) => json!(i), Err(e) => json!({ "error": e.msg, "code": e.code }) }).collect(); Ok(Reply::meta(json!(r))) }

// ---------- One picture, a list of steps, one file ----------
#[derive(serde::Deserialize)] #[serde(tag = "do", rename_all = "lowercase")]
enum Step {
    Resize { mode: String, pct: Option<f64>, w: Option<f64>, h: Option<f64>, long: Option<f64>, fit: Option<String>, #[serde(default)] upscale: bool, bg: Option<String> },
    Rotate { #[serde(default)] deg: f64, #[serde(default)] fh: bool, #[serde(default)] fv: bool, bg: Option<String> },
    Ratio { a: f64, b: f64, pos: String },
    /// Crop, then scale so the long side is `long` (0: leave it).
    Crop { x: f64, y: f64, w: f64, h: f64, #[serde(default)] long: f64 },
    Border { style: String, size: f64, color: String, color2: String, bg: String, #[serde(default)] radius: f64 },
    Rounded { pct: f64, bg: Option<String> },
    Circle { pos: String, #[serde(default)] ring: f64, #[serde(rename = "ringColor")] ring_color: String, #[serde(default)] size: u32 },
    Ellipse { ring: Option<String> },
    /// Put picture number `input` at each place.
    Stamp { input: usize, at: Vec<(f64, f64)> },
    Fx { list: Vec<(String, Value)>, amount: Option<f64> },
    Cover { rects: Vec<clean::Rect> },
    Bg(clean::Bg),
}
#[derive(serde::Deserialize, Default)] #[serde(default)]
struct Out { fmt: String, /** with fmt "keep": the kinds that stay as they are, and what the others become */ keep: Vec<String>, other: String, /** the kind of a picture the page had to open itself */ src: String, q: f64, bg: Option<String>, /** bytes */ target: Option<usize>, small: bool, /** take hidden data out without saving the picture again, when nothing else changes */ strip: bool, /** px: send back plain pixels, at most this big, instead of a file */ view: Option<u32>, /** keep the result open under this id (at most `view` px) for more steps later */ hold: Option<String> }
#[derive(serde::Deserialize)] struct Run { id: Option<String>, #[serde(default)] steps: Vec<Step>, out: Out }

fn run(ctx: &Ctx, v: Value, mut i: Vec<Input>) -> Result<Reply> {
    let p: Run = params(v)?; ctx.progress(0.02, "Opening the picture"); let o = &p.out;
    let h = match &p.id { Some(id) => held(id)?, None => { let f = first(&mut i)?; let name = f.name.clone(); let (pic, file) = if f.mime == "application/x-rgba" { (dec::decode(f)?, None) } else { let b = f.bytes()?; if o.strip && p.steps.is_empty() && o.fmt == "keep" { if let Some(r) = clean_copy(&name, &b)? { return Ok(r); } } (dec::decode_bytes(&name, &b)?, Some(Arc::new(b))) }; Held { img: Arc::new(pic.img), fmt: pic.fmt, file, turned: pic.turned } } };
    if let (true, Some(b)) = (o.strip && p.steps.is_empty() && o.fmt == "keep", &h.file) { if let Some(r) = clean_copy("", b)? { return Ok(r); } }
    let src = if h.fmt.is_empty() { o.src.as_str() } else { h.fmt }; let fmt = if o.fmt == "keep" { if o.keep.iter().any(|k| k == src) { src } else { &o.other } } else { &o.fmt }.to_string();
    let (iw, ih) = h.img.dimensions(); let extra: Vec<RgbaImage> = i.into_iter().map(|f| dec::decode(f).map(|p| p.img)).collect::<Result<_>>()?; ctx.progress(0.15, "Working on the picture");
    let file = h.file.clone(); let (fmt0, turned) = (h.fmt, h.turned); let mut img = Arc::unwrap_or_clone(h.img); let mut same = true; for s in &p.steps { ctx.check()?; let was = img.dimensions(); let trivial = matches!(s, Step::Resize { .. }); img = step(ctx, img, s, &extra)?; same &= trivial && was == img.dimensions(); }
    let (w, hh) = img.dimensions(); let mut meta = json!({ "w": w, "h": hh, "inW": iw, "inH": ih, "fmt": fmt }); ctx.check()?;
    if let Some(m) = o.view { let img = draw::fit_in(img, m); if let Some(id) = &o.hold { keep(id.clone(), Held { img: Arc::new(img.clone()), fmt: fmt0, file: None, turned }); } return Ok(Reply::file(raw(img)).with(meta)); }
    if let Some(c) = o.bg.as_deref() { draw::flatten_in(&mut img, hex(c)); } ctx.progress(0.3, "Saving");
    let mut data = match o.target { Some(t) => { let (b, ok) = enc::to_target(ctx, &img, &fmt, t)?; meta["missed"] = json!(!ok); b } None => enc::encode(&img, &fmt, o.q, o.small)? };
    // Compressing must never make a file bigger: then the original, without its hidden data, is better.
    if o.small && same && !turned && fmt == fmt0 { if let Some(c) = file.and_then(|b| strip::strip(&b, fmt0)).filter(|c| c.len() <= data.len()) { data = c; meta["kept"] = json!(true); meta["missed"] = json!(o.target.is_some_and(|t| data.len() > t)); } }
    Ok(Reply::file(OutFile::new(format!("picture.{}", enc::ext(&fmt)), enc::mime(&fmt), data)).with(meta))
}
/// The same picture without its hidden data, byte for byte, unless it has to be turned upright first.
fn clean_copy(name: &str, b: &[u8]) -> Result<Option<Reply>> { let i = dec::info(Input::mem(name, b.to_vec()))?; if i.turned { return Ok(None); } Ok(strip::strip(b, i.fmt).map(|d| Reply::file(OutFile::new(format!("picture.{}", enc::ext(i.fmt)), enc::mime(i.fmt), d)).with(json!({ "w": i.w, "h": i.h, "inW": i.w, "inH": i.h, "fmt": i.fmt, "lossless": true })))) }

fn step(ctx: &Ctx, mut img: RgbaImage, s: &Step, extra: &[RgbaImage]) -> Result<RgbaImage> {
    let (iw, ih) = (img.width() as f64, img.height() as f64); let c = |s: &Option<String>| s.as_deref().map(hex);
    Ok(match s {
        Step::Resize { mode, pct, w, h, long, fit, upscale, bg } => {
            let need = |v: &Option<f64>, what: &str| v.filter(|v| *v >= 1.0).ok_or_else(|| Error::new(format!("Type a {what} of 1 or more first."))); let (mut tw, mut th, mut fit) = (iw, ih, fit.as_deref().unwrap_or("contain"));
            match mode.as_str() { "percent" => { let k = need(pct, "percentage")? / 100.0; tw *= k; th *= k; fit = "stretch"; } "width" => { tw = need(w, "width")?; th = ih * tw / iw; fit = "stretch"; } "height" => { th = need(h, "height")?; tw = iw * th / ih; fit = "stretch"; } "long" => { let k = need(long, "size")? / iw.max(ih); tw *= k; th *= k; fit = "stretch"; } "fit" => { let k = (need(w, "width")? / iw).min(need(h, "height")? / ih); tw *= k; th *= k; fit = "stretch"; } _ => { tw = need(w, "width")?; th = need(h, "height")?; } }
            if !upscale && mode != "exact" && (tw > iw || th > ih) { return Ok(img); } let (tw, th) = (tw.round().max(1.0), th.round().max(1.0)); dec::check_size(tw, th)?; let (nw, nh) = (tw as u32, th as u32);
            match fit { "stretch" => draw::resize(&img, nw, nh), "cover" => { let k = (tw / iw).max(th / ih); let (pw, ph) = (tw / k, th / k); draw::resize_part(&img, (iw - pw) / 2.0, (ih - ph) / 2.0, pw, ph, nw, nh) }
                _ => { let k = (tw / iw).min(th / ih); let (dw, dh) = ((iw * k).round().max(1.0), (ih * k).round().max(1.0)); let t = draw::resize(&img, dw as u32, dh as u32); let mut o = draw::filled(nw, nh, c(bg)); draw::put(&mut o, &t, ((tw - dw) / 2.0).round() as i64, ((th - dh) / 2.0).round() as i64); o } } }
        Step::Rotate { deg, fh, fv, bg } => draw::rotate(img, *deg, *fh, *fv, c(bg))?,
        Step::Ratio { a, b, pos } => { let r = a / b; if !(r.is_finite() && r > 0.0) { bail!("Type a ratio like 5:4."); } let (mut w, mut h) = (iw, ih); if w / h > r { w = (h * r).round().max(1.0); } else { h = (w / r).round().max(1.0); } let (x, y) = draw::place(pos, iw, ih, w, h, 0.0); image::imageops::crop(&mut img, x.round() as u32, y.round() as u32, w as u32, h as u32).to_image() }
        Step::Crop { x, y, w, h, long } => { let k = if *long >= 1.0 { long / w.max(*h) } else { 1.0 }; let (nw, nh) = ((w * k).round().max(1.0), (h * k).round().max(1.0)); dec::check_size(nw, nh)?; draw::resize_part(&img, *x, *y, *w, *h, nw as u32, nh as u32) }
        Step::Border { style, size, color, color2, bg, radius } => {
            let b = (iw.min(ih) * size / 100.0).round(); let bottom = if style == "polaroid" { b * 4.0 } else { b }; let sh = if style == "shadow" { (b * 1.2).round() } else { 0.0 }; let (w, h) = (iw + b * 2.0 + sh * 2.0, ih + b + bottom + sh * 2.0); dec::check_size(w, h)?; let (nw, nh) = (w as u32, h as u32); let mut o = draw::filled(nw, nh, (style == "shadow").then(|| hex(bg)));
            let (sf, wf, hf, r) = (sh as f32, (w - sh * 2.0) as f32, (h - sh * 2.0) as f32, *radius as f32); let boxed = move |x: f32, y: f32| cover(rrect(x, y, sf, sf, wf, hf, r));
            if sh > 0.0 { let mut m = RgbaImage::new(nw, nh); let dy = sf / 3.0; draw::paint(&mut m, [0, 0, 0], |x, y| boxed(x, y - dy) * 0.35); let m = draw::blur(&m, sh / 2.0); draw::put(&mut o, &m, 0, 0); }
            draw::paint(&mut o, hex(color), boxed); let ir = (radius - b).max(0.0) as f32; if ir > 0.0 { let (a, d) = (iw as f32, ih as f32); draw::mask(&mut img, |x, y| cover(rrect(x, y, 0.0, 0.0, a, d, ir))); } draw::put(&mut o, &img, (sh + b) as i64, (sh + b) as i64);
            if style == "double" { let (lw, hb) = ((b / 5.0).max(1.0) as f32, b as f32 / 2.0); draw::paint(&mut o, hex(color2), move |x, y| cover(rrect(x, y, sf + hb, sf + hb, wf - hb * 2.0, hf - hb * 2.0, r).abs() - lw / 2.0)); } o }
        Step::Rounded { pct, bg } => { let (w, h) = (iw as f32, ih as f32); let r = (iw.min(ih) * pct / 200.0) as f32; draw::mask(&mut img, |x, y| cover(rrect(x, y, 0.0, 0.0, w, h, r))); if let Some(b) = c(bg) { draw::flatten_in(&mut img, b); } img }
        Step::Circle { pos, ring, ring_color, size } => { let d = iw.min(ih); let (x, y) = draw::place(pos, iw, ih, d, d, 0.0); let mut o = image::imageops::crop(&mut img, x.round() as u32, y.round() as u32, d as u32, d as u32).to_image(); if *size > 0 { let k = *size as f64 / d; o = draw::resize(&o, *size, *size); rings(&mut o, ring * k, ring_color); } else { rings(&mut o, *ring, ring_color); } o }
        Step::Ellipse { ring } => { let lw = if ring.is_some() { (iw / 40.0).max(2.0) } else { 0.0 }; rings(&mut img, lw, ring.as_deref().unwrap_or("#fff")); img }
        Step::Stamp { input, at } => { let t = extra.get(*input).ok_or("The mark did not arrive.")?; for (n, (x, y)) in at.iter().enumerate() { if n % 64 == 0 { ctx.check()?; } draw::put(&mut img, t, x.round() as i64, y.round() as i64); } img }
        Step::Fx { list, amount } => fx::run(ctx, img, list, amount.unwrap_or(1.0))?,
        Step::Cover { rects } => { let parts: Vec<_> = rects.par_iter().map(|r| clean::cover(&img, r)).collect(); for (p, x, y) in parts.into_iter().flatten() { image::imageops::replace(&mut img, &p, x, y); } img }
        Step::Bg(b) => { clean::remove_bg(&mut img, b); img }
    })
}
/// Cut to a circle (or ellipse), with a ring just inside its edge.
fn rings(img: &mut RgbaImage, ring: f64, color: &str) { let (w, h, r) = (img.width() as f32, img.height() as f32, ring as f32); if r > 0.0 { draw::paint(img, hex(color), |x, y| cover(-draw::ellipse(x, y, w, h) - r)); } draw::mask(img, |x, y| cover(draw::ellipse(x, y, w, h))); }

// ---------- Many pictures on one sheet ----------
#[derive(serde::Deserialize)] struct Item { id: Option<String>, input: Option<usize>, x: f64, y: f64, w: f64, h: f64 }
#[derive(serde::Deserialize)] struct Place { w: f64, h: f64, bg: Option<String>, items: Vec<Item>, /** which input is drawn over the whole sheet */ over: Option<usize>, #[serde(default)] pdf: bool, #[serde(default)] out: Out }
fn place(ctx: &Ctx, v: Value, i: Vec<Input>) -> Result<Reply> {
    let p: Place = params(v)?; let (w, h) = (p.w.round().max(1.0), p.h.round().max(1.0)); dec::check_size(w, h)?; let k = match p.out.view { Some(m) if m > 0 && w.max(h) > m as f64 => m as f64 / w.max(h), _ => 1.0 };
    let mut sheet = draw::filled((w * k).round().max(1.0) as u32, (h * k).round().max(1.0) as u32, p.bg.as_deref().map(hex)); let files: Vec<Mutex<Option<Input>>> = i.into_iter().map(|f| Mutex::new(Some(f))).collect(); let n = p.items.len();
    let get = |it: &Item| -> Result<Arc<RgbaImage>> { if let Some(id) = &it.id { return Ok(held(id)?.img); } match it.input.and_then(|i| files.get(i)) { Some(m) => Ok(Arc::new(dec::decode(m.lock().unwrap().take().ok_or("A picture was used twice.")?)?.img)), None => Err("A picture did not arrive.".into()) } };
    for (c, some) in p.items.chunks(4).enumerate() { ctx.check()?; ctx.progress(0.9 * (c * 4) as f32 / n as f32, format!("Picture {} of {n}", c * 4 + 1)); // a few at a time, so big pictures don't all sit in memory
        let done: Vec<(RgbaImage, i64, i64)> = some.par_iter().map(|it| { let (x0, y0, x1, y1) = ((it.x * k).round(), (it.y * k).round(), ((it.x + it.w) * k).round(), ((it.y + it.h) * k).round()); let img = get(it)?; Ok((draw::resize(&img, (x1 - x0).max(1.0) as u32, (y1 - y0).max(1.0) as u32), x0 as i64, y0 as i64)) }).collect::<Result<_>>()?;
        for (t, x, y) in &done { draw::put(&mut sheet, t, *x, *y); } }
    if let Some(m) = p.over.and_then(|i| files.get(i)) { if let Some(f) = m.lock().unwrap().take() { let o = dec::decode(f)?.img; let o = if k < 1.0 { draw::resize(&o, sheet.width(), sheet.height()) } else { o }; draw::put(&mut sheet, &o, 0, 0); } }
    let meta = json!({ "w": w, "h": h, "fmt": p.out.fmt }); if p.out.view.is_some() { return Ok(Reply::file(raw(sheet)).with(meta)); } ctx.progress(0.92, "Saving");
    if p.pdf { let sheet = draw::flatten(&sheet, [255, 255, 255]); let pw = 595.0; let ph = pw * h / w; let d = pdf::write(vec![pdf::Page { w: pw, h: ph, at: [0.0, 0.0, pw, ph], iw: sheet.width(), ih: sheet.height(), gray: false, data: pdf::Data::Rgb(enc::strip_alpha(&sheet)) }]); return Ok(Reply::file(OutFile::pdf("sheet.pdf", d)).with(meta)); }
    Ok(Reply::file(OutFile::new(format!("sheet.{}", enc::ext(&p.out.fmt)), enc::mime(&p.out.fmt), enc::encode(&sheet, &p.out.fmt, p.out.q, false)?)).with(meta))
}
fn zip_of(files: Vec<(String, Vec<u8>)>) -> Result<Vec<u8>> {
    let bad = |e: zip::result::ZipError| Error::new(format!("The ZIP could not be made: {e}")); let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new())); let mut used = std::collections::HashSet::new();
    for (name, d) in files { let mut n = name.clone(); let mut i = 1; while !used.insert(n.clone()) { n = match name.rsplit_once('.') { Some((a, e)) => format!("{a} ({i}).{e}"), None => format!("{name} ({i})") }; i += 1; } let packed = !dec::sniff(&d).is_empty() && dec::sniff(&d) != "bmp"; let o = zip::write::SimpleFileOptions::default().compression_method(if packed { zip::CompressionMethod::Stored } else { zip::CompressionMethod::Deflated }).large_file(d.len() > 0xffff_0000); z.start_file(n, o).map_err(bad)?; z.write_all(&d)?; } Ok(z.finish().map_err(bad)?.into_inner())
}
fn zipped(name: &str, files: Vec<(String, Vec<u8>)>) -> Result<Reply> { let n = files.len(); Ok(Reply::file(OutFile::new(name, "application/zip", zip_of(files)?)).with(json!({ "count": n }))) }

#[derive(serde::Deserialize)] struct Split { id: Option<String>, rows: u32, cols: u32, base: String, out: Out }
fn split(ctx: &Ctx, v: Value, mut i: Vec<Input>) -> Result<Reply> {
    let p: Split = params(v)?; let img = match &p.id { Some(id) => held(id)?.img, None => Arc::new(dec::decode(first(&mut i)?)?.img) }; let (w, h) = img.dimensions(); let (rows, cols) = (p.rows.clamp(1, 20), p.cols.clamp(1, 20)); if cols > w || rows > h { bail!("The picture is too small to cut into that many pieces."); } let at = |n: u32, of: u32, side: u32| (n as f64 * side as f64 / of as f64).round() as u32;
    let done = std::sync::atomic::AtomicU32::new(0); let files = (0..rows * cols).into_par_iter().map(|n| { ctx.check()?; let (r, c) = (n / cols, n % cols); let (x, y) = (at(c, cols, w), at(r, rows, h)); let t = image::imageops::crop_imm(&*img, x, y, at(c + 1, cols, w) - x, at(r + 1, rows, h) - y).to_image(); let b = enc::encode(&t, &p.out.fmt, p.out.q, false)?; ctx.progress(done.fetch_add(1, std::sync::atomic::Ordering::Relaxed) as f32 / (rows * cols) as f32, "Saving the pieces"); Ok((format!("{}-r{}-c{}.{}", p.base, r + 1, c + 1, enc::ext(&p.out.fmt)), b)) }).collect::<Result<Vec<_>>>()?;
    zipped("pieces.zip", files)
}

// ---------- Icons ----------
#[derive(serde::Deserialize)] #[serde(default)] struct Icon { size: u32, pad: f64, bg: Option<String>, radius: f64, fit: String, circle: bool, /** place it in the middle of a square this big */ outer: u32 }
impl Default for Icon { fn default() -> Self { Icon { size: 16, pad: 0.0, bg: None, radius: 0.0, fit: "contain".into(), circle: false, outer: 0 } } }
#[derive(serde::Deserialize)] struct IconFile { name: String, icons: Vec<Icon> }
#[derive(serde::Deserialize)] struct Text { name: String, text: String }
#[derive(serde::Deserialize)] struct Icons { id: Option<String>, files: Vec<IconFile>, #[serde(default)] texts: Vec<Text>, zip: Option<String> }
fn icons(ctx: &Ctx, v: Value, mut i: Vec<Input>) -> Result<Reply> {
    let p: Icons = params(v)?; let img = match &p.id { Some(id) => held(id)?.img, None => Arc::new(dec::decode(first(&mut i)?)?.img) };
    let one = |c: &Icon| { let size = c.size.clamp(1, 4096); let o = draw::square(&img, &draw::Square { size, pad: c.pad, bg: c.bg.as_deref().map(hex), radius: c.radius, cover: c.fit == "cover", circle: c.circle }); if c.outer > size { let mut b = RgbaImage::new(c.outer, c.outer); let at = ((c.outer - size) / 2) as i64; draw::put(&mut b, &o, at, at); b } else { o } };
    let mut files = p.files.par_iter().map(|f| { ctx.check()?; let pics: Vec<RgbaImage> = f.icons.par_iter().map(one).collect(); Ok((f.name.clone(), if f.name.ends_with(".ico") { enc::ico(&pics)? } else { enc::encode(&pics[0], "png", 1.0, false)? })) }).collect::<Result<Vec<_>>>()?;
    files.extend(p.texts.into_iter().map(|t| (t.name, t.text.into_bytes()))); match &p.zip { Some(z) => zipped(z, files), None => Ok(Reply::files(files.into_iter().map(|(n, d)| { let m = enc::mime(if n.ends_with(".ico") { "ico" } else { "png" }); OutFile::new(n, m, d) }).collect())) }
}
#[derive(serde::Deserialize)] struct PackFile { name: String, from: Vec<usize>, #[serde(default)] fmt: String, #[serde(default)] q: f64 }
#[derive(serde::Deserialize)] struct Pack { files: Vec<PackFile>, #[serde(default)] texts: Vec<Text>, zip: Option<String> }
/// Pictures the page drew, saved as files: one picture each, or several in an ICO.
fn pack(ctx: &Ctx, v: Value, i: Vec<Input>) -> Result<Reply> {
    let p: Pack = params(v)?; let pics: Vec<RgbaImage> = i.into_par_iter().map(|f| dec::decode(f).map(|p| p.img)).collect::<Result<_>>()?;
    let mut files = p.files.par_iter().map(|f| { ctx.check()?; let g: Vec<&RgbaImage> = f.from.iter().map(|i| pics.get(*i).ok_or("A picture did not arrive.")).collect::<Result<_, _>>()?; let fmt = if f.fmt.is_empty() { "png" } else { &f.fmt }; Ok((f.name.clone(), fmt.to_string(), if fmt == "ico" { enc::ico(&g.into_iter().cloned().collect::<Vec<_>>())? } else { enc::encode(g.first().ok_or("A picture did not arrive.")?, fmt, f.q, false)? })) }).collect::<Result<Vec<_>>>()?;
    files.extend(p.texts.into_iter().map(|t| (t.name, "txt".into(), t.text.into_bytes()))); match &p.zip { Some(z) => zipped(z, files.into_iter().map(|(n, _, d)| (n, d)).collect()), None => Ok(Reply::files(files.into_iter().map(|(n, f, d)| OutFile::new(n, enc::mime(&f), d)).collect())) }
}

// ---------- GIFs ----------
#[derive(serde::Deserialize)] struct Gif { ids: Option<Vec<String>>, w: u32, h: u32, fit: String, bg: String, delay: f64, #[serde(rename = "loop")] times: i32, colors: usize, #[serde(default)] boom: bool }
fn gif_make(ctx: &Ctx, v: Value, i: Vec<Input>) -> Result<Reply> {
    let p: Gif = params(v)?; if p.w > 4096 || p.h > 4096 { bail!("A GIF this big would be slow to open. Choose a width under 4096 px."); } let (w, h) = (p.w.max(1), p.h.max(1)); let bg = (p.bg != "transparent").then(|| hex(&p.bg));
    let src: Vec<Arc<RgbaImage>> = match &p.ids { Some(l) => l.iter().map(|i| held(i).map(|h| h.img)).collect::<Result<_>>()?, None => i.into_iter().map(|f| dec::decode(f).map(|p| Arc::new(p.img))).collect::<Result<_>>()? }; if src.is_empty() { bail!("Add images first."); } ctx.progress(0.1, "Fitting the frames");
    let mut fr: Vec<Arc<RgbaImage>> = src.par_iter().map(|s| { ctx.check()?; let (iw, ih) = (s.width() as f64, s.height() as f64); let (kx, ky) = (w as f64 / iw, h as f64 / ih); Ok(Arc::new(match p.fit.as_str() { "stretch" => { let mut t = draw::resize(s, w, h); if let Some(b) = bg { draw::flatten_in(&mut t, b); } t } f => { let mut o = draw::filled(w, h, bg); if f == "cover" { let k = kx.max(ky); let (pw, ph) = (w as f64 / k, h as f64 / k); let t = draw::resize_part(s, (iw - pw) / 2.0, (ih - ph) / 2.0, pw, ph, w, h); draw::put(&mut o, &t, 0, 0); } else { let k = kx.min(ky); let (dw, dh) = ((iw * k).round().max(1.0), (ih * k).round().max(1.0)); let t = draw::resize(s, dw as u32, dh as u32); draw::put(&mut o, &t, ((w as f64 - dw) / 2.0).round() as i64, ((h as f64 - dh) / 2.0).round() as i64); } o } })) }).collect::<Result<_>>()?;
    if p.boom && fr.len() > 2 { let back: Vec<_> = fr[1..fr.len() - 1].iter().rev().cloned().collect(); fr.extend(back); } ctx.progress(0.4, "Choosing colours"); let frames: Vec<gifs::Frame> = fr.iter().map(|f| gifs::Frame { img: Cow::Borrowed(&**f), delay: p.delay.clamp(20.0, 600_000.0) as u32 }).collect();
    let n = frames.len(); Ok(Reply::file(OutFile::new("animation.gif", "image/gif", gifs::write(&frames, p.times, p.colors, true)?)).with(json!({ "frames": n, "w": w, "h": h })))
}
/// Size, timing and small pictures of the first 120 frames.
fn gif_info(ctx: &Ctx, _: Value, mut i: Vec<Input>) -> Result<Reply> { let b = first(&mut i)?.bytes()?; let mut delays = vec![]; let mut files = vec![]; let f = gifs::read(&b, |n, img, ms| { ctx.check()?; delays.push(ms); if n < 120 { files.push(raw(draw::fit_in(img.clone(), 130))); } Ok(true) })?; Ok(Reply::files(files).with(json!({ "w": f.w, "h": f.h, "delays": delays, "cut": f.cut }))) }
#[derive(serde::Deserialize)] struct Frames { #[serde(default)] every: usize, only: Option<usize>, base: String, out: Out }
fn gif_frames(ctx: &Ctx, v: Value, mut i: Vec<Input>) -> Result<Reply> {
    let p: Frames = params(v)?; let b = first(&mut i)?.bytes()?; let every = p.every.max(1); let ext = enc::ext(&p.out.fmt); let name = |n: usize| format!("{}-{:03}.{ext}", p.base, n + 1); let mut files = vec![];
    gifs::read(&b, |n, img, _| { ctx.check()?; if p.only.map_or(n % every == 0, |o| o == n) { ctx.progress(0.5, format!("Frame {}", n + 1)); files.push((name(n), enc::encode(img, &p.out.fmt, p.out.q, false)?)); } Ok(p.only != Some(n)) })?;
    if p.only.is_some() { let (n, d) = files.pop().ok_or("That frame is not in the GIF.")?; return Ok(Reply::file(OutFile::new(n, enc::mime(&p.out.fmt), d))); } zipped("frames.zip", files)
}

// ---------- Hide, fill, lift, compare ----------
#[derive(serde::Deserialize)] struct Cover { id: String, rect: clean::Rect }
/// One covered area on its own, for the preview.
fn cover_part(_: &Ctx, v: Value, _: Vec<Input>) -> Result<Reply> { let p: Cover = params(v)?; let h = held(&p.id)?; Ok(match clean::cover(&h.img, &p.rect) { Some((i, x, y)) => Reply::file(raw(i)).with(json!({ "x": x, "y": y })), None => Reply::default() }) }
#[derive(serde::Deserialize)] struct Fill { id: String, x: usize, y: usize, w: usize, h: usize }
/// Fill the painted part. The input is one byte per pixel of the x, y, w, h box (1 = fill). The kept picture changes too.
fn inpaint(_: &Ctx, v: Value, mut i: Vec<Input>) -> Result<Reply> {
    let p: Fill = params(v)?; let m = first(&mut i)?.bytes()?; let mut h = held(&p.id)?; let (iw, ih) = (h.img.width() as usize, h.img.height() as usize); if m.len() != p.w * p.h || p.x + p.w > iw || p.y + p.h > ih || m.is_empty() { bail!("The painted area did not arrive in one piece."); }
    let (x0, y0) = (p.x.saturating_sub(2), p.y.saturating_sub(2)); let (w, hh) = ((p.x + p.w + 2).min(iw) - x0, (p.y + p.h + 2).min(ih) - y0); let mut part = image::imageops::crop_imm(&*h.img, x0 as u32, y0 as u32, w as u32, hh as u32).to_image(); let mut mask = vec![0u8; w * hh]; for y in 0..p.h { let o = (y + p.y - y0) * w + p.x - x0; mask[o..o + p.w].copy_from_slice(&m[y * p.w..(y + 1) * p.w]); }
    clean::inpaint(part.as_flat_samples_mut().samples, &mask, w, hh); let img = Arc::make_mut(&mut h.img); image::imageops::replace(img, &part, x0 as i64, y0 as i64); h.file = None; keep(p.id, h); Ok(Reply::file(raw(part)).with(json!({ "x": x0, "y": y0 })))
}
fn signature(_: &Ctx, v: Value, _: Vec<Input>) -> Result<Reply> { let id = v["id"].as_str().unwrap_or("").to_string(); let p: clean::Sign = params(v)?; let (img, th) = clean::signature(&held(&id)?.img, &p); Ok(Reply::file(OutFile::new("signature.png", "image/png", enc::encode(&img, "png", 1.0, false)?)).with(json!({ "th": th, "w": img.width(), "h": img.height() }))) }
#[derive(serde::Deserialize)] struct Diff { a: String, b: String, thr: u32 }
/// Pink where two pictures differ. Different sizes are stretched to the larger one.
fn diff(_: &Ctx, v: Value, _: Vec<Input>) -> Result<Reply> {
    let p: Diff = params(v)?; let (a, b) = (held(&p.a)?.img, held(&p.b)?.img); let (w, h) = (a.width().max(b.width()), a.height().max(b.height())); let (a, b) = (draw::resize(&a, w, h), draw::resize(&b, w, h)); let mut o = RgbaImage::new(w, h);
    let n: usize = o.par_chunks_exact_mut(4).zip(a.par_chunks_exact(4)).zip(b.par_chunks_exact(4)).map(|((d, a), b)| { let s: u32 = a.iter().zip(b).map(|(x, y)| x.abs_diff(*y) as u32).sum(); d[3] = 255; if s > p.thr { d[0] = 255; d[1] = 0; d[2] = 80; 1 } else { let g = draw::u8c((a[0] as f64 * 0.3 + a[1] as f64 * 0.59 + a[2] as f64 * 0.11) * 0.35 + 160.0); d[..3].fill(g); 0 } }).sum(); Ok(Reply::file(raw(o)).with(json!({ "changed": n as f64 / (w as f64 * h as f64) })))
}

// ---------- Scans ----------
fn scan_corners(_: &Ctx, v: Value, _: Vec<Input>) -> Result<Reply> { Ok(Reply::meta(json!(scan::corners(&held(v["id"].as_str().unwrap_or(""))?.img)))) }
#[derive(serde::Deserialize)] struct ScanPage { id: String, corners: [[f64; 2]; 4], #[serde(default)] rot: f64, #[serde(default)] aspect: f64, mode: String }
impl ScanPage { fn make(&self) -> Result<RgbaImage> { let h = held(&self.id)?; let mut o = scan::warp(&h.img, &self.corners, self.aspect); scan::enhance(&mut o, &self.mode); draw::rotate(o, self.rot, false, false, None) } }
fn scan_page(_: &Ctx, v: Value, _: Vec<Input>) -> Result<Reply> { let p: ScanPage = params(v)?; let o = p.make()?; let (w, h) = o.dimensions(); Ok(Reply::file(OutFile::new("page.jpg", "image/jpeg", enc::encode(&draw::fit_in(o, 1000), "jpeg", 0.8, false)?)).with(json!({ "w": w, "h": h }))) }
#[derive(serde::Deserialize)] struct ScanPdf { pages: Vec<ScanPage>, /** page size in points, or none for the size of the scan */ size: Option<[f64; 2]>, q: f64 }
fn scan_pdf(ctx: &Ctx, v: Value, _: Vec<Input>) -> Result<Reply> {
    let p: ScanPdf = params(v)?; let mut out = vec![]; let n = p.pages.len(); if n == 0 { bail!("Add a page first."); }
    for (i, s) in p.pages.iter().enumerate() { ctx.check()?; ctx.progress(i as f32 / n as f32, format!("Page {} of {n}", i + 1)); let o = s.make()?; let (iw, ih) = (o.width() as f64, o.height() as f64); let [w, h] = match p.size { None => [iw * 72.0 / 200.0, ih * 72.0 / 200.0], Some([a, b]) if iw > ih => [b, a], Some(z) => z }; let k = (w / iw).min(h / ih); let (dw, dh) = (iw * k, ih * k); let gray = o.par_chunks_exact(4).all(|p| p[0] == p[1] && p[1] == p[2]); out.push(pdf::Page { w, h, at: [(w - dw) / 2.0, (h - dh) / 2.0, dw, dh], iw: o.width(), ih: o.height(), gray, data: pdf::Data::Jpeg(enc::encode(&o, "jpeg", p.q, false)?) }); }
    Ok(Reply::file(OutFile::pdf("scan.pdf", pdf::write(out))).with(json!({ "pages": n })))
}
#[cfg(test)] mod tests;
