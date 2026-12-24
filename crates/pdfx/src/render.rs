//! Drawing PDF pages to pixels with hayro. A page it is not sure about is reported as doubtful, so the screen can draw it with pdf.js instead.
use crate::pix::{Pic, MAX_PIXELS};
use hayro::hayro_interpret::font::FontQuery;
use hayro::hayro_interpret::{InterpreterSettings, InterpreterWarning};
use hayro::hayro_syntax::object::{Array, Dict, Name, Object};
use hayro::hayro_syntax::page::Page;
use hayro::hayro_syntax::Pdf;
use hayro::kurbo::Affine;
use hayro::vello_cpu;
use og_core::*;
use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

/// The file and its password, shared by the drawing threads.
#[derive(Clone)]
pub struct Source { pub data: Arc<Vec<u8>>, pub password: String }
impl Source {
    pub fn new(data: Vec<u8>, password: Option<&str>) -> Self { Source { data: Arc::new(data), password: password.unwrap_or_default().to_string() } }
    pub fn open(&self) -> Result<Pdf> {
        Pdf::new_with_password(self.data.clone(), &self.password).map_err(|e| match e {
            hayro::hayro_syntax::LoadPdfError::Decryption(_) => Error::coded("password", "This PDF is password protected. Unlock it first with the Unlock PDF tool, then try again."),
            _ => Error::new("This PDF could not be read. It may be damaged; try the Repair PDF tool first."),
        })
    }
}
/// UserUnit: how many points one unit of the page is.
pub fn user_unit(p: &Page) -> f64 { p.raw().get::<f32>(b"UserUnit".as_slice()).map(|v| v as f64).filter(|v| *v > 0.0 && v.is_finite()).unwrap_or(1.0) }
/// Size of the page as it is shown, in points.
pub fn shown_size(p: &Page) -> (f64, f64) { let (w, h) = p.render_dimensions(); let u = user_unit(p); (w as f64 * u, h as f64 * u) }

#[derive(Clone, Copy)]
pub enum Scale { Dpi(f64), Times(f64) }
impl Scale {
    /// Pixels per point for a page of this size, kept within limits.
    pub fn for_page(self, w: f64, h: f64) -> f64 {
        let s = match self { Scale::Dpi(d) => d / 72.0, Scale::Times(t) => t }; let s = if s.is_finite() { s.clamp(0.01, 60.0) } else { 1.0 };
        let side = 16_000.0 / w.max(h).max(1.0); let area = (MAX_PIXELS as f64 / (w * h).max(1.0)).sqrt(); s.min(side).min(area)
    }
}
/// `sx`, `sy`: pixels per point. The page fills the picture exactly, so they can differ by a fraction of a pixel over the page.
pub struct Shot { pub pic: Pic, pub scale: f64, pub sx: f64, pub sy: f64 }

type Doubts = Arc<Mutex<BTreeSet<String>>>;
fn settings(doubts: &Doubts) -> InterpreterSettings {
    let mut s = InterpreterSettings::default(); let base = s.font_resolver.clone(); let d = doubts.clone();
    s.font_resolver = Arc::new(move |q| { if let FontQuery::Fallback(f) = q {
            let name = f.post_script_name.clone().or_else(|| f.font_name.clone()).unwrap_or_default();
            if f.character_collection.is_some() || name.to_ascii_lowercase().contains("dings") { d.lock().unwrap().insert(format!("the font {name} is not in the file")); } }
        base(q) });
    let d = doubts.clone();
    s.warning_sink = Arc::new(move |w| { d.lock().unwrap().insert(match w { InterpreterWarning::UnsupportedFont => "a font could not be read", InterpreterWarning::ImageDecodeFailure => "a picture could not be read", InterpreterWarning::UnresolvedAnnotationAppearance => "a comment could not be drawn", _ => "part of the page could not be drawn" }.into()); });
    s
}
/// Comments and form answers with no drawing of their own. pdf.js makes one up; hayro leaves them out.
fn undrawn_annots(p: &Page) -> bool {
    let Some(a) = p.raw().get::<Array<'_>>(b"Annots".as_slice()) else { return false };
    let r = a.iter::<Dict<'_>>().any(|d| {
        if d.get::<Dict<'_>>(b"AP".as_slice()).is_some() || d.get::<u32>(b"F".as_slice()).unwrap_or(0) & 0b100010 != 0 { return false; }
        let Some(st) = d.get::<Name<'_>>(b"Subtype".as_slice()) else { return false };
        matches!(st.as_str(), "Highlight" | "Underline" | "Squiggly" | "StrikeOut" | "Square" | "Circle" | "Line" | "PolyLine" | "Polygon" | "Ink" | "FreeText")
            || (st.as_str() == "Widget" && (d.get::<Object<'_>>(b"V".as_slice()).is_some() || d.get::<Dict<'_>>(b"Parent".as_slice()).is_some_and(|p| p.get::<Object<'_>>(b"V".as_slice()).is_some())))
    }); r
}
/// The transform from page units to pixels of a picture `w` by `h`, page drawn turned as it is shown (or not turned at all).
fn draw<'a>(page: &'a Page<'a>, cache: &hayro::RenderCache<'a>, scale: Scale) -> Result<(Shot, BTreeSet<String>)> {
    let doubts: Doubts = Arc::default(); let (pw, ph) = shown_size(page); let s = scale.for_page(pw, ph);
    let (w, h) = ((pw * s - 1e-6).ceil().max(1.0), (ph * s - 1e-6).ceil().max(1.0)); if w > 65_000.0 || h > 65_000.0 { bail!("The page is too big to draw."); }
    let mut ctx = vello_cpu::RenderContext::new(w as u16, h as u16);
    let t = Affine::scale_non_uniform(w / pw * user_unit(page), h / ph * user_unit(page)) * hayro_to_affine(page);
    hayro::render_into(page, cache, &settings(&doubts), &hayro::RenderSettings { hinting: false, ..Default::default() }, &mut ctx, t); ctx.flush();
    let mut px = vello_cpu::Pixmap::new(w as u16, h as u16);
    ctx.render_with(&mut px, &mut vello_cpu::Resources::default(), vello_cpu::RasterizerSettings { target_init: vello_cpu::TargetInit::Clear(vello_cpu::color::palette::css::WHITE), ..Default::default() }); drop(ctx);
    let mut rgb = Vec::with_capacity(w as usize * h as usize * 3); for p in px.data() { rgb.extend_from_slice(&[p.r, p.g, p.b]); }
    if undrawn_annots(page) { doubts.lock().unwrap().insert("a comment or form answer has no drawing of its own".into()); }
    let d = std::mem::take(&mut *doubts.lock().unwrap()); Ok((Shot { pic: Pic::new(w as u32, h as u32, rgb)?, scale: s, sx: w / pw, sy: h / ph }, d))
}
pub fn hayro_to_affine(page: &Page) -> Affine { use hayro::hayro_interpret::TransformExt; page.initial_transform(true).to_kurbo() }

/// Longest a single page may take before the screen is asked to draw it instead.
const PAGE_TIME: Duration = Duration::from_secs(120);

/// Draw the pages (0-based) and hand each picture to `f` on the drawing thread. The answers come back in order; `Err(why)` marks a page that could not be drawn well.
/// Runs on threads of its own, so a page that never finishes or overflows can be given up on.
pub fn each_page<T: Send + 'static>(ctx: &Ctx, src: &Source, pages: &[usize], scale: Scale, what: &str, f: impl Fn(usize, Shot) -> Result<T> + Send + Sync + 'static) -> Result<Vec<std::result::Result<T, String>>> {
    let total = pages.len(); if total == 0 { return Ok(vec![]); }
    let big = matches!(scale, Scale::Dpi(d) if d > 300.0); let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2);
    let n = cores.min(if big { 2 } else { 4 }).min(total).max(1);
    let next = Arc::new(AtomicUsize::new(0)); let stop = Arc::new(AtomicBool::new(false)); let f = Arc::new(f); let list: Arc<Vec<usize>> = Arc::new(pages.to_vec());
    struct Stop(Arc<AtomicBool>); impl Drop for Stop { fn drop(&mut self) { self.0.store(true, Ordering::Relaxed) } } let _stop = Stop(stop.clone());
    let (tx, rx) = mpsc::channel::<(usize, std::result::Result<Result<T>, String>)>();
    for _ in 0..n {
        let (tx, next, stop, f, list, src) = (tx.clone(), next.clone(), stop.clone(), f.clone(), list.clone(), src.clone());
        std::thread::Builder::new().name("draw".into()).stack_size(64 << 20).spawn(move || {
            let fail = |why: String| loop { let i = next.fetch_add(1, Ordering::Relaxed); if i >= list.len() || stop.load(Ordering::Relaxed) { break; } let _ = tx.send((i, Err(why.clone()))); };
            let pdf = match std::panic::catch_unwind(|| src.open()) { Ok(Ok(p)) => p, Ok(Err(e)) => return fail(e.msg), Err(_) => return fail("the file could not be read".into()) };
            let mut cache = hayro::RenderCache::new();
            loop {
                let i = next.fetch_add(1, Ordering::Relaxed); if i >= list.len() || stop.load(Ordering::Relaxed) { break; }
                let Some(page) = pdf.pages().get(list[i]) else { let _ = tx.send((i, Err("the page could not be found".into()))); continue };
                let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| draw(page, &cache, scale)));
                let out = match r { Ok(Ok((shot, d))) if d.is_empty() => std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| f(i, shot))).map_err(|_| "the page tripped the drawing step".to_string()),
                    Ok(Ok((_, d))) => Err(d.into_iter().collect::<Vec<_>>().join(", ")), Ok(Err(e)) => Err(e.msg), Err(_) => { cache = hayro::RenderCache::new(); Err("the page tripped the drawing step".into()) } };
                if tx.send((i, out)).is_err() { break; }
            }
        }).map_err(|e| Error::new(format!("The drawing step could not start ({e}).")))?;
    }
    drop(tx);
    let mut out: Vec<Option<std::result::Result<T, String>>> = (0..total).map(|_| None).collect(); let mut done = 0; let mut last = Instant::now(); ctx.progress(0.0, format!("{what} 1 of {total}…"));
    while done < total {
        ctx.check()?;
        match rx.recv_timeout(Duration::from_millis(100)) {
            Ok((i, r)) => { out[i] = Some(match r { Ok(Ok(v)) => Ok(v), Ok(Err(e)) => return Err(e), Err(why) => Err(why) }); done += 1; last = Instant::now(); ctx.progress(done as f32 / total as f32, format!("{what} {done} of {total}…")); }
            Err(mpsc::RecvTimeoutError::Timeout) => if last.elapsed() > PAGE_TIME { break; },
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    Ok(out.into_iter().map(|o| o.unwrap_or_else(|| Err("the page took too long to draw".into()))).collect())
}
pub fn page_count(src: &Source) -> Result<usize> { let p = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| src.open().map(|p| p.pages().len()))).map_err(|_| Error::new("This PDF could not be read. It may be damaged; try the Repair PDF tool first."))??; if p == 0 { bail!("This PDF has no pages that can be read. Try the Repair PDF tool first."); } Ok(p) }

#[cfg(test)]
mod tests {
    use super::*;
    /// Not a check: writes PNGs of every fixture page to OUT for comparing with pdftoppm.
    #[test] #[ignore] fn dump() {
        let out = std::env::var("OUT").unwrap_or("/tmp/hayro".into()); let dpi: f64 = std::env::var("DPI").ok().and_then(|d| d.parse().ok()).unwrap_or(100.0); std::fs::create_dir_all(&out).unwrap(); let ctx = Ctx::test();
        let dirs = std::env::var("DIRS").unwrap_or(format!("{0}/../../tests/og/fixtures:{0}/../../tests/fb/fixtures", env!("CARGO_MANIFEST_DIR")));
        for d in dirs.split(':') { let mut v: Vec<_> = std::fs::read_dir(d).unwrap().filter_map(|e| Some(e.ok()?.path())).filter(|p| p.extension().is_some_and(|e| e == "pdf")).collect(); v.sort();
            for p in v { let tag = format!("{}-{}", if d.contains("/og/") { "og" } else if d.contains("/fb/") { "fb" } else { "x" }, p.file_stem().unwrap().to_string_lossy()); let s = Source::new(std::fs::read(&p).unwrap(), Some("secret"));
                let n = match page_count(&s) { Ok(n) => n, Err(e) => { println!("{tag}: {e}"); continue } }; let o = out.clone(); let t2 = tag.clone(); let t0 = Instant::now();
                let r = each_page(&ctx, &s, &(0..n).collect::<Vec<_>>(), Scale::Dpi(dpi), "Page", move |i, s| { std::fs::write(format!("{o}/{t2}-{}.png", i + 1), crate::pix::encode(&s.pic, "png", 90.0, None)?)?; Ok(()) }).unwrap();
                println!("{tag}: {n} pages {:?} doubts {:?}", t0.elapsed(), r.iter().enumerate().filter_map(|(i, r)| r.as_ref().err().map(|e| (i + 1, e.clone()))).collect::<Vec<_>>()); } }
    }
}
