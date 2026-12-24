//! Finding and removing hidden personal data, checking that blacked-out words are gone, and marking copies so a leaked one can be traced.
use crate::doc::*;
use crate::edit::{Layer, Rgb};
use crate::render::{each_page, Scale, Source};
use crate::text::{Fonts, Kind};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId};
use og_core::*;
use serde::Deserialize;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::{Arc, Mutex};

/* ---------- photos ---------- */
/// A JPG without its EXIF, XMP, IPTC and comments. The colour profile stays. None when there is nothing to remove.
pub fn strip_jpeg(b: &[u8]) -> Option<Vec<u8>> {
    if !b.starts_with(&[0xFF, 0xD8]) { return None; } let mut out = vec![0xFF, 0xD8]; let mut i = 2; let mut changed = false;
    while i + 4 <= b.len() && b[i] == 0xFF { let m = b[i + 1]; if m == 0xDA { break; } if m == 0xFF { i += 1; continue; } let len = (b[i + 2] as usize) << 8 | b[i + 3] as usize; if len < 2 { return None; } let end = (i + 2 + len).min(b.len()); if matches!(m, 0xE1 | 0xED | 0xFE) { changed = true; } else { out.extend_from_slice(&b[i..end]); } i = end; }
    if !changed { return None; } out.extend_from_slice(&b[i..]); Some(out)
}
fn exif_of(b: &[u8]) -> Option<exif::Exif> { std::panic::catch_unwind(|| { let mut r = exif::Reader::new(); r.continue_on_error(true); match r.read_from_container(&mut std::io::Cursor::new(b)) { Ok(e) => Some(e), Err(e) => e.distill_partial_result(|_| {}).ok() } }).ok().flatten() }
pub fn orientation(b: &[u8]) -> u8 { exif_of(b).and_then(|e| e.get_field(exif::Tag::Orientation, exif::In::PRIMARY).and_then(|f| f.value.get_uint(0))).filter(|v| (1..=8).contains(v)).unwrap_or(1) as u8 }
struct Photo { gps: bool, bits: Vec<String> }
fn photo(b: &[u8]) -> Option<Photo> {
    let e = exif_of(b); let has = strip_jpeg(b).is_some(); let mut p = Photo { gps: false, bits: vec![] };
    if let Some(e) = &e { use exif::{In, Tag, Value as V}; let f = |t| e.get_field(t, In::PRIMARY); let s = |t| f(t).and_then(|f| match &f.value { V::Ascii(v) => v.first().map(|v| lossy(v).trim_matches(['\0', ' ']).to_string()), _ => None }).filter(|s| !s.is_empty());
        let deg = |t, r, neg: &str| f(t).and_then(|f| match &f.value { V::Rational(v) if !v.is_empty() => Some(v.iter().take(3).zip([1.0, 60.0, 3600.0]).map(|(x, k)| if x.denom == 0 { 0.0 } else { x.to_f64() / k }).sum::<f64>()), _ => None }).map(|v| if s(r).is_some_and(|x| x.starts_with(neg)) { -v } else { v });
        if let (Some(a), Some(o)) = (deg(Tag::GPSLatitude, Tag::GPSLatitudeRef, "S"), deg(Tag::GPSLongitude, Tag::GPSLongitudeRef, "W")) { p.gps = true; p.bits.push(format!("location {a:.4}, {o:.4}")); }
        let cam = [s(Tag::Make), s(Tag::Model)].into_iter().flatten().collect::<Vec<_>>().join(" "); if !cam.is_empty() { p.bits.push(format!("camera {cam}")); } if f(Tag::DateTimeOriginal).is_some() || f(Tag::DateTime).is_some() { p.bits.push("date taken".into()); } if s(Tag::Artist).is_some() || s(Tag::Copyright).is_some() { p.bits.push("photographer".into()); } }
    if has || p.gps { Some(p) } else { None }
}
/// Pictures kept as plain JPG files inside the PDF.
fn jpgs(d: &Document) -> Vec<ObjectId> { d.objects.iter().filter_map(|(id, o)| match o { Object::Stream(s) if get_name(d, &s.dict, "Subtype") == "Image" => { let f = s.filters().ok()?; (f == [&b"DCTDecode"[..]]).then_some(*id) } _ => None }).collect() }

/* ---------- scanner ---------- */
fn is_js(d: &Document, a: Option<&Dictionary>) -> bool { a.is_some_and(|a| get_name(d, a, "S") == "JavaScript") }
fn host(u: &str) -> Option<String> { let r = u.split_once("://")?.1; let h = r.split(['/', '?', '#']).next()?.rsplit('@').next()?; (!h.is_empty()).then(|| h.to_lowercase()) }
/// A field that holds an answer.
fn answered(d: &Document, f: &Dictionary) -> bool { match get_name(d, f, "FT").as_str() { "Tx" | "Ch" => match get(d, f, "V") { Some(Object::Array(a)) => !a.is_empty(), Some(Object::Stream(s)) => !s.content.is_empty(), Some(o) => text(o).is_some_and(|t| !t.is_empty()), None => false }, "Btn" if get_num(d, f, "Ff").unwrap_or(0.0) as i64 & (1 << 16) == 0 => { let v = get_name(d, f, "V"); !v.is_empty() && v != "Off" } _ => false } }
fn s_if(n: usize) -> &'static str { if n == 1 { "" } else { "s" } }

/// What the PDF gives away: `[{ lvl, title, detail, fix, created? }]`. The screen adds what it finds in the text.
pub fn scan(ctx: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> {
    let b = crate::info::one(inputs)?; let d = open(&b)?; let c = d.catalog().e()?; let mut out: Vec<Value> = vec![]; let mut add = |lvl: &str, title: &str, detail: String, fix: Option<&str>| out.push(json!({ "lvl": lvl, "title": title, "detail": detail, "fix": fix }));
    let i = crate::info::details(&d); let mut parts = vec![]; for (k, t) in [("title", "Title"), ("author", "Author"), ("subject", "Subject"), ("keywords", "Keywords"), ("creator", "Creator"), ("producer", "Producer")] { let v = i[k].as_str().unwrap_or("").trim(); if !v.is_empty() { parts.push(format!("{t}: {v}")); } }
    // details of its own that some programs add
    if let Some(x) = crate::info::info_dict(&d) { for (k, v) in x.iter() { if !matches!(&k[..], b"Title" | b"Author" | b"Subject" | b"Keywords" | b"Creator" | b"Producer" | b"CreationDate" | b"ModDate" | b"Trapped") { if let Some(t) = text(look(&d, v)).filter(|t| !t.trim().is_empty()) { parts.push(format!("{}: {}", lossy(k), t.chars().take(80).collect::<String>())); } } } }
    let created = i["created"].as_str().map(String::from); if !parts.is_empty() || created.is_some() { let lvl = if parts.iter().any(|p| p.starts_with("Author")) { "high" } else { "medium" }; add(lvl, "Document details", parts.join(" · "), Some("info")); }
    let xmp = d.objects.values().filter(|o| matches!(o, Object::Stream(s) if s.dict.has_type(b"Metadata"))).count(); if xmp > 0 || get(&d, c, "Metadata").is_some() { add("medium", "Hidden XMP metadata", "An extra block of details (author, software, edit history) stored inside the file.".into(), Some("xmp")); }
    let names = get_dict(&d, c, "Names"); let mut js = 0; if names.is_some_and(|n| n.has(b"JavaScript")) { js += 1; } if is_js(&d, get_dict(&d, c, "OpenAction")) { js += 1; } if c.has(b"AA") { js += 1; }
    let (mut authors, mut hosts) = (BTreeSet::new(), BTreeSet::new()); let (mut comments, mut clips) = (0, 0);
    for p in d.page_iter() { ctx.check()?; if d.get_dictionary(p).e()?.has(b"AA") { js += 1; }
        for r in annot_refs(&d, p) { let Some(a) = dict_of(look(&d, &r)) else { continue }; let sub = get_name(&d, a, "Subtype"); let act = get_dict(&d, a, "A"); if is_js(&d, act) || a.has(b"AA") && sub != "Widget" { js += 1; } if sub == "FileAttachment" { clips += 1; }
            if sub == "Link" { if let Some(h) = act.and_then(|x| get_text(&d, x, "URI")).and_then(|u| host(&u)) { hosts.insert(h); } }
            if !matches!(sub.as_str(), "Link" | "Widget" | "Popup" | "") { comments += 1; if let Some(t) = get_text(&d, a, "T").filter(|t| !t.is_empty()) { authors.insert(t); } } } }
    let fs = fields(&d); for f in &fs { if f.dict.has(b"AA") || f.widgets.iter().any(|w| dict_of(look(&d, w)).is_some_and(|w| w.has(b"AA"))) { js += 1; } }
    if js > 0 { add("high", "JavaScript or automatic actions", format!("{js} place{} where code can run when the file opens or is clicked.", s_if(js)), Some("js")); }
    let mut files: Vec<String> = names.and_then(|n| get_dict(&d, n, "EmbeddedFiles")).map(|t| name_tree(&d, t).into_iter().map(|(k, v)| dict_of(look(&d, &v)).and_then(|f| get_text(&d, f, "UF").or_else(|| get_text(&d, f, "F"))).unwrap_or(k)).collect()).unwrap_or_default(); if files.is_empty() { files = get_arr(&d, c, "AF").into_iter().flatten().filter_map(|o| dict_of(look(&d, o)).and_then(|f| get_text(&d, f, "UF").or_else(|| get_text(&d, f, "F")))).collect(); }
    if !files.is_empty() || clips > 0 { add("high", "Attached files", files.join(", ") + &if clips > 0 { format!("{}{clips} attachment note{}", if files.is_empty() { "" } else { " and " }, s_if(clips)) } else { String::new() } + " travel inside this PDF.", Some("files")); }
    if comments > 0 { add(if authors.is_empty() { "low" } else { "medium" }, "Comments and markup", format!("{comments} comment{}{}.", s_if(comments), if authors.is_empty() { String::new() } else { format!(", written by {}", authors.into_iter().collect::<Vec<_>>().join(", ")) }), Some("comments")); }
    if !hosts.is_empty() { add("low", "Web links", format!("Links to {}. Opening them can tell those sites the file was read.", hosts.into_iter().collect::<Vec<_>>().join(", ")), None); }
    let filled: Vec<&str> = fs.iter().filter(|f| answered(&d, &f.dict)).map(|f| &f.name[..]).collect(); if !filled.is_empty() { add("medium", "Filled-in form", format!("{} form field{} hold answers ({}).", filled.len(), s_if(filled.len()), filled[..filled.len().min(4)].join(", ")), Some("form")); }
    if c.has(b"OCProperties") { add("medium", "Layers", "The file has layers, and some may be switched off so their content is hidden from view.".into(), None); }
    let ph: Vec<Photo> = jpgs(&d).into_iter().filter_map(|id| photo(&d.get_object(id).ok()?.as_stream().ok()?.content)).collect(); if !ph.is_empty() { let mut bits: Vec<&str> = vec![]; for b in ph.iter().flat_map(|p| &p.bits) { if !bits.contains(&&b[..]) { bits.push(b); } } add(if ph.iter().any(|p| p.gps) { "high" } else { "medium" }, "Photo details", format!("{} picture{} {} hidden photo data{}.", ph.len(), s_if(ph.len()), if ph.len() == 1 { "carries" } else { "carry" }, if bits.is_empty() { String::new() } else { format!(": {}", bits.join(", ")) }), Some("photos")); }
    let v = crate::info::saves(&b); if v > 1 && !(v == 2 && b[..b.len().min(4096)].windows(11).any(|w| w == b"/Linearized")) { add("medium", "Older versions inside", format!("The file was saved over itself {} time{}, so earlier versions of the content may still be inside.", v - 1, s_if(v - 1)), Some("revisions")); }
    if let (Some(x), Some(t)) = (out.iter_mut().find(|x| x["fix"] == "info"), created) { x["created"] = json!(t); } Ok(Reply::meta(json!(out)))
}
#[derive(Deserialize)] struct Clean { on: Vec<String> }
/// Settings: `on`, the `fix` names to remove. A fresh save writes one version and leaves out anything no longer used.
pub fn clean(_: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: Clean = params(p)?; let on = |k: &str| p.on.iter().any(|x| x == k); let mut d = open(&crate::info::one(inputs)?)?; let mut done: Vec<String> = vec![];
    if on("info") { d.trailer.remove(b"Info"); d.trailer.remove(b"ID"); done.push("document details".into()); }
    if on("xmp") { crate::info::strip_xmp(&mut d); done.push("XMP metadata".into()); }
    if on("js") { strip_scripts(&mut d); done.push("JavaScript".into()); }
    if on("files") { let names = get_dict(&d, d.catalog().e()?, "Names").cloned(); if let Some(mut n) = names { n.remove(b"EmbeddedFiles"); let c = d.catalog_mut().e()?; if n.is_empty() { c.remove(b"Names"); } else { c.set("Names", n); } } for o in d.objects.values_mut() { match o { Object::Dictionary(x) => { x.remove(b"AF"); } Object::Stream(s) => { s.dict.remove(b"AF"); } _ => {} } } }
    if on("files") || on("comments") {
        for p in page_ids(&d) { let list = annot_refs(&d, p); let keep: Vec<Object> = list.iter().filter(|r| { let sub = dict_of(look(&d, r)).map(|a| get_name(&d, a, "Subtype")).unwrap_or_default(); !(on("files") && sub == "FileAttachment" || on("comments") && !sub.is_empty() && !matches!(sub.as_str(), "Link" | "Widget" | "FileAttachment")) }).cloned().collect(); if keep.len() != list.len() { let pg = d.get_dictionary_mut(p).e()?; if keep.is_empty() { pg.remove(b"Annots"); } else { pg.set("Annots", keep); } } }
        if on("files") { done.push("attached files".into()); } if on("comments") { done.push("comments".into()); } }
    if on("form") { let mut n = 0; for f in fields(&d) { let ft = get_name(&d, &f.dict, "FT"); if !matches!(ft.as_str(), "Tx" | "Ch" | "Btn") || get_num(&d, &f.dict, "Ff").unwrap_or(0.0) as i64 & (1 << 16) != 0 && ft == "Btn" { continue; } n += answered(&d, &f.dict) as usize;
            let mut ids: Vec<ObjectId> = f.widgets.iter().filter_map(|w| w.as_reference().ok()).collect(); ids.extend(f.id);
            // a parent can hold the value for its children
            let mut up = f.id; let mut seen = HashSet::new(); while let Some(i) = up { if !seen.insert(i) { break; } ids.push(i); up = d.get_dictionary(i).ok().and_then(|x| x.get(b"Parent").ok()).and_then(|o| o.as_reference().ok()); }
            for i in ids { if let Ok(x) = d.get_dictionary_mut(i) { for k in [&b"V"[..], b"RV", b"DV", b"I"] { x.remove(k); } if ft == "Btn" { if x.has(b"AS") { x.set("AS", "Off"); } } else { x.remove(b"AP"); } } } }
        if n > 0 { if let Some(mut f) = acroform(&d).cloned() { f.remove(b"XFA"); f.set("NeedAppearances", true); set_acroform(&mut d, Some(f)); } done.push("form answers".into()); } }
    if on("photos") { let mut n = 0; for id in jpgs(&d) { if let Ok(Object::Stream(s)) = d.get_object_mut(id) { if let Some(b) = strip_jpeg(&s.content) { s.set_content(b); n += 1; } } } if n > 0 { done.push(format!("photo data from {n} picture{}", s_if(n))); } }
    if on("revisions") { done.push("older versions".into()); } Ok(Reply::file(OutFile::pdf("clean.pdf", save(&mut d)?)).with(json!({ "done": done })))
}

/* ---------- redaction checker ---------- */
#[derive(Clone)] struct Bit { s: String, x: f64, y: f64, w: f64, h: f64 }
#[derive(Deserialize)] struct It { s: String, x: f64, y: f64, w: f64, h: f64 }
#[derive(Deserialize)] struct Check { /** The words the screen read, page by page: boxes in points from the top left of the page as shown. */ #[serde(default)] items: Vec<Vec<It>> }
/// What the picture shows where a word should be.
fn hidden(p: &crate::pix::Pic, sc: f64, b: &Bit) -> Option<&'static str> {
    let x0 = (b.x * sc).round().max(0.0) as i64 + 1; let y0 = (b.y * sc).round().max(0.0) as i64 + 1; let w = ((b.w * sc).round() as i64 - 2).min(p.w as i64 - x0); let h = ((b.h * sc).round() as i64 - 2).min(p.h as i64 - y0); if w < 2 || h < 2 { return None; }
    let (mut dark, mut light, mut tot) = (0u64, 0u64, 0u64); let (mut lo, mut hi) = ([255u8; 3], [0u8; 3]);
    for y in y0..y0 + h { let o = (y as usize * p.w as usize + x0 as usize) * 3; for q in p.rgb[o..o + w as usize * 3].chunks_exact(3) { let v = (q[0] as u32 + q[1] as u32 + q[2] as u32) / 3; tot += 1; dark += (v < 40) as u64; light += (v > 245) as u64; for i in 0..3 { lo[i] = lo[i].min(q[i]); hi[i] = hi[i].max(q[i]); } } }
    if dark as f64 / tot as f64 > 0.97 { Some("black") } else if light as f64 / tot as f64 > 0.995 { Some("white") } else if (0..3).all(|i| hi[i] - lo[i] <= 4) { Some("box") } else { None }
}
/// Answers `[{ page, hits: [{ str, kind, x, y, w, h }] }]` for the pages with covered words, plus `need`: pages the screen should check itself.
pub fn redcheck(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: Check = params(p)?; let src = Source::new(crate::info::one(inputs)?, None); let count = crate::render::page_count(&src)?; let list: Vec<usize> = (0..count).collect(); let items = Arc::new(p.items); let s2 = src.clone(); let texts = Arc::new(Mutex::new(HashMap::<std::thread::ThreadId, Arc<hayro::hayro_syntax::Pdf>>::new()));
    let r = each_page(ctx, &src, &list, Scale::Times(3.0), "Checking page", move |i, shot| {
        let pdf = { let mut m = texts.lock().unwrap(); match m.get(&std::thread::current().id()) { Some(p) => p.clone(), None => { let p = Arc::new(s2.open()?); m.insert(std::thread::current().id(), p.clone()); p } } };
        let mut hits: Vec<(Bit, &'static str)> = vec![];
        // letter by letter, so a box over half a line is found too
        for w in glyph_words(&pdf, i) { let had = hits.len(); let mut run: Option<(Bit, &'static str)> = None; for g in &w { match hidden(&shot.pic, shot.scale, g).filter(|k| *k != "white") { Some(k) => match &mut run { Some((r, k2)) if *k2 == k => { r.s.push_str(&g.s); r.w = g.x + g.w - r.x; } _ => { hits.extend(run.take()); run = Some((g.clone(), k)); } }, None => hits.extend(run.take()) } } hits.extend(run);
            // white on white is judged by the word: a full stop alone is mostly paper
            if hits.len() == had { let (x, y) = (w.iter().map(|g| g.x).fold(f64::MAX, f64::min), w.iter().map(|g| g.y).fold(f64::MAX, f64::min)); let b = Bit { s: w.iter().map(|g| &g.s[..]).collect(), x, y, w: w.iter().map(|g| g.x + g.w).fold(f64::MIN, f64::max) - x, h: w.iter().map(|g| g.y + g.h).fold(f64::MIN, f64::max) - y }; if hidden(&shot.pic, shot.scale, &b) == Some("white") { hits.push((b, "white")); } } }
        for t in items.get(i).into_iter().flatten() { let s = t.s.trim(); if s.is_empty() { continue; } let b = Bit { s: s.into(), x: t.x, y: t.y, w: t.w, h: t.h }; if hits.iter().any(|(h, _)| h.x < b.x + b.w && h.x + h.w > b.x && h.y < b.y + b.h && h.y + h.h > b.y) { continue; } if let Some(k) = hidden(&shot.pic, shot.scale, &b) { hits.push((b, k)); } }
        let mut out: Vec<(Bit, &'static str)> = vec![]; hits.sort_by(|a, b| ((a.0.y / 3.0).round(), a.0.x).partial_cmp(&((b.0.y / 3.0).round(), b.0.x)).unwrap_or(std::cmp::Ordering::Equal));
        for (b, k) in hits { match out.last_mut() { Some((l, k2)) if *k2 == k && (l.y - b.y).abs() < 3.0 && b.x - (l.x + l.w) < b.h * 3.0 && b.x >= l.x => { if b.x - (l.x + l.w) > b.h * 0.15 { l.s.push(' '); } l.s.push_str(&b.s); l.w = b.x + b.w - l.x; } _ => out.push((b, k)) } }
        Ok(out.into_iter().filter(|(b, _)| b.s.chars().any(char::is_alphanumeric)).map(|(b, k)| json!({ "str": b.s, "kind": k, "box": { "x": b.x, "y": b.y, "w": b.w, "h": b.h } })).collect::<Vec<_>>())
    })?;
    let mut pages = vec![]; let mut need = vec![]; for (i, r) in r.into_iter().enumerate() { match r { Ok(h) if h.is_empty() => {} Ok(h) => pages.push(json!({ "page": i, "hits": h })), Err(_) => need.push(i) } } Ok(Reply::meta(json!({ "count": count, "pages": pages, "need": need })))
}
/// Every shown letter with its place (points from the top left, page as shown), in words.
fn glyph_words(pdf: &hayro::hayro_syntax::Pdf, page: usize) -> Vec<Vec<Bit>> {
    use hayro::hayro_interpret::{font::{Glyph, GlyphRun}, *}; use hayro::kurbo::{Affine, BezPath, Point, Rect};
    struct T { out: Vec<Vec<Bit>>, cur: Vec<Bit> }
    impl<'a> Device<'a> for T { fn draw_path(&mut self, _: &BezPath, _: DrawProps<'a>, _: &DrawMode) {} fn push_clip_path(&mut self, _: &ClipPath) {} fn push_transparency_group(&mut self, _: f32, _: Option<SoftMask<'a>>, _: BlendMode, _: bool, _: bool) {} fn draw_image(&mut self, _: Image<'a, '_>, _: ImageDrawProps<'a>) {} fn pop_clip(&mut self) {} fn pop_transparency_group(&mut self) {}
        fn draw_glyph_run(&mut self, r: &GlyphRun<'_, 'a>, p: DrawProps<'a>, _: &DrawMode) { for g in r.glyphs() { let s = match g.as_unicode() { Some(u) => match u { hayro_cmap::BfString::Char(c) => c.to_string(), hayro_cmap::BfString::String(s) => s.to_string() }, None => String::new() };
            let adv = match &**g { Glyph::Outline(o) => o.advance_width(), Glyph::Type3(o) => o.advance_width() }.unwrap_or(500.0) as f64; let t: Affine = p.transform * g.transform(); let c = [Point::new(0.0, -50.0), Point::new(adv, -50.0), Point::new(0.0, 700.0), Point::new(adv, 700.0)].map(|q| t * q); let (x0, x1) = (c.iter().map(|p| p.x).fold(f64::MAX, f64::min), c.iter().map(|p| p.x).fold(f64::MIN, f64::max)); let (y0, y1) = (c.iter().map(|p| p.y).fold(f64::MAX, f64::min), c.iter().map(|p| p.y).fold(f64::MIN, f64::max));
            if s.trim().is_empty() || self.cur.last().is_some_and(|l| (l.y - y0).abs() > 3.0 || x0 - (l.x + l.w) > (y1 - y0) * 0.4 || x0 < l.x - 1.0) { if !self.cur.is_empty() { self.out.push(std::mem::take(&mut self.cur)); } } if s.trim().is_empty() { continue; } self.cur.push(Bit { s, x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); } } }
    let Some(p) = pdf.pages().get(page) else { return vec![] }; let cache = InterpreterCache::new(); let (w, h) = crate::render::shown_size(p); let t = Affine::scale(crate::render::user_unit(p)) * crate::render::hayro_to_affine(p); let mut c = Context::new(t, Rect::new(0.0, 0.0, w, h), &cache, p.xref(), InterpreterSettings::default()); let mut dev = T { out: vec![], cur: vec![] }; interpret_page(p, &mut c, &mut dev); if !dev.cur.is_empty() { dev.out.push(dev.cur); } dev.out
}

/* ---------- fingerprint ---------- */
// The mark is Foliobench's, unchanged, so copies marked there can be traced here and the other way round:
// "FBMARK:" and eight hex digits as invisible 2 pt text, a row of near-white 2 pt squares (8 sync bits, then the code), and FolioMark in the document details.
const SYNC: [u8; 8] = [1, 0, 1, 1, 0, 0, 1, 0]; const DOT: f64 = 2.0; const DX: f64 = 20.0; const DY: f64 = 6.0;
#[derive(Deserialize)] struct Copy_ { code: String, name: String }
#[derive(Deserialize)] struct Copies { copies: Vec<Copy_> }
pub fn mark(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: Copies = params(p)?; let b = crate::info::one(inputs)?; let mut out = vec![]; let total = p.copies.len(); let base = open(&b)?; drop(b);
    for (i, c) in p.copies.iter().enumerate() { ctx.check()?; ctx.progress(i as f32 / total as f32, format!("Marking copy {} of {total}…", i + 1)); let v = u32::from_str_radix(&c.code, 16).ok().filter(|_| c.code.len() == 8).ok_or_else(|| Error::new("The code for a copy is not valid."))?; let mut d = base.clone(); let mut fonts = Fonts::default(); let ids = page_ids(&d);
        for p in ids { let b = page_box(&d, p); let (w, h) = b.size(false); let u = b.unit; let mut l = Layer::new(w, h); l.state("Inv", dictionary! { "Type" => "ExtGState", "ca" => 0, "CA" => 0 }); l.ops.insert_str(0, "q "); l.text(&mut d, &mut fonts, Kind::Sans, &format!("FBMARK:{:08x}", v), 4.0 * u, 2.0 * u, 2.0 * u, Rgb(1.0, 1.0, 1.0)); l.ops.push_str("Q\n");
            if b.rot == 0 { let g = Rgb(250.0 / 255.0, 250.0 / 255.0, 250.0 / 255.0); for i in 0..40 { let bit = if i < 8 { SYNC[i] } else { (v >> (39 - i) & 1) as u8 }; if bit == 1 { l.rect_fill((DX + i as f64 * DOT) * u, DY * u, DOT * u, DOT * u, g); } } } l.put(&mut d, p, &fonts, b.frame(false))?; }
        fonts.finish(&mut d)?; let mut info = crate::info::info_dict(&d).cloned().unwrap_or_default(); info.set("FolioMark", Object::string_literal(c.code.clone())); let id = d.add_object(info); d.trailer.set("Info", id); out.push(OutFile::pdf(c.name.clone(), save(&mut d)?)); }
    Ok(Reply::files(out))
}
fn is_code(s: &str) -> bool { s.len() == 8 && s.bytes().all(|b| b.is_ascii_hexdigit()) }
/// Answers `[{ code, how }]`, the surest first.
pub fn trace(ctx: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> {
    let b = crate::info::one(inputs)?; let mut out: Vec<Value> = vec![]; let src = Source::new(b.clone(), None); let n = crate::render::page_count(&src)?; let pdf = src.open()?;
    for p in 0..n.min(500) { ctx.check()?; ctx.progress(p as f32 / n as f32, "Looking for a mark…"); let all: String = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| glyph_words(&pdf, p))).unwrap_or_default().into_iter().flatten().map(|b| b.s).collect(); if let Some(c) = all.to_ascii_uppercase().find("FBMARK:").and_then(|i| all.get(i + 7..i + 15)).filter(|c| is_code(c)) { out.push(json!({ "code": c.to_lowercase(), "how": "hidden text" })); break; } }
    drop(pdf);
    if out.is_empty() { let list: Vec<usize> = (0..n.min(5)).collect(); let r = each_page(ctx, &src, &list, Scale::Times(4.0), "Looking at page", |_, s| { let k = s.scale; let mut v = 0u64; for i in 0..40 { let x = ((DX + i as f64 * DOT + DOT / 2.0) * k).round() as usize; let y = s.pic.h as i64 - ((DY + DOT / 2.0) * k).round() as i64; if x >= s.pic.w as usize || y < 0 { return Ok(None); } let q = s.pic.rgb[(y as usize * s.pic.w as usize + x) * 3]; v = v << 1 | (q < 254 && q > 230) as u64; } let sync = SYNC.iter().fold(0u64, |a, b| a << 1 | *b as u64); Ok((v >> 32 == sync).then(|| format!("{:08x}", v as u32))) })?;
        if let Some(c) = r.into_iter().flatten().flatten().next() { out.push(json!({ "code": c, "how": "dot pattern" })); } }
    if let Ok(d) = open(&b) { if let Some(c) = crate::info::info_dict(&d).and_then(|i| get_text(&d, i, "FolioMark")).filter(|c| is_code(c)) { out.push(json!({ "code": c.to_lowercase(), "how": "file details" })); } } Ok(Reply::meta(json!(out)))
}
