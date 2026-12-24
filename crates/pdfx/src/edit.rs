//! Saving what was changed on the pages: text, shapes, pictures and notes, redaction, and rebuilding pages as pictures.
use crate::doc::*;
use crate::pix::{self, Pic};
use crate::render::{each_page, Scale, Source};
use crate::text::{Fonts, Kind};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use og_core::*;
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

#[derive(Clone, Copy)]
pub struct Rgb(pub f64, pub f64, pub f64);
impl Rgb {
    pub fn parse(s: &str) -> Rgb { let v = u32::from_str_radix(s.trim_start_matches('#').get(..6).unwrap_or("0"), 16).unwrap_or(0); Rgb((v >> 16 & 255) as f64 / 255.0, (v >> 8 & 255) as f64 / 255.0, (v & 255) as f64 / 255.0) }
    pub fn fill(self) -> String { format!("{} {} {} rg ", n(self.0), n(self.1), n(self.2)) }
    pub fn stroke(self) -> String { format!("{} {} {} RG ", n(self.0), n(self.1), n(self.2)) }
}
/// Drawing on one page, in an upright frame: points from the bottom left of the page as shown, y up.
pub struct Layer { pub ops: String, x: Dictionary, gs: Dictionary, pub w: f64, pub h: f64 }
impl Layer {
    pub fn new(w: f64, h: f64) -> Self { Layer { ops: String::new(), x: Dictionary::new(), gs: Dictionary::new(), w, h } }
    pub fn rect_fill(&mut self, x: f64, y: f64, w: f64, h: f64, c: Rgb) { self.ops.push_str(&format!("{}{} {} {} {} re f\n", c.fill(), n(x), n(y), n(w), n(h))); }
    pub fn line(&mut self, a: (f64, f64), b: (f64, f64), width: f64, c: Rgb) { self.ops.push_str(&format!("{}{} w 1 J 1 j {} {} m {} {} l S\n", c.stroke(), n(width), n(a.0), n(a.1), n(b.0), n(b.1))); }
    pub fn state(&mut self, key: &str, d: Dictionary) { self.gs.set(key, d); self.ops.push_str(&format!("/{key} gs ")); }
    pub fn text(&mut self, d: &mut Document, f: &mut Fonts, kind: Kind, s: &str, x: f64, y: f64, size: f64, c: Rgb) -> f64 { let (o, w) = f.line(d, kind, s, size); if !o.is_empty() { self.ops.push_str(&format!("BT {}1 0 0 1 {} {} Tm {o}ET\n", c.fill(), n(x), n(y))); } w }
    pub fn image(&mut self, id: ObjectId, x: f64, y: f64, w: f64, h: f64) { let k = format!("Im{}", id.0); self.x.set(k.as_str(), id); self.ops.push_str(&format!("q {} 0 0 {} {} {} cm /{k} Do Q\n", n(w), n(h), n(x), n(y))); }
    pub fn is_empty(&self) -> bool { self.ops.is_empty() }
    pub fn put(self, d: &mut Document, page: ObjectId, f: &Fonts, m: M) -> Result<()> {
        let mut res = Dictionary::new(); let fr = f.resources(); if !fr.is_empty() { res.set("Font", fr); } if !self.x.is_empty() { res.set("XObject", self.x); } if !self.gs.is_empty() { res.set("ExtGState", self.gs); }
        let s = Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => reals(&[0.0, 0.0, self.w, self.h]), "Resources" => res }, self.ops.into_bytes()); let id = d.add_object(s); stamp(d, page, id, m)
    }
}
/// A picture from the screen as an image object: JPG bytes are kept as they are (without their hidden details), others are stored without loss.
pub fn add_image(d: &mut Document, b: &[u8]) -> Result<(ObjectId, u32, u32)> {
    if b.starts_with(&[0xFF, 0xD8]) { if let Some((w, h, comps)) = jpeg_size(b) { if crate::privacy::orientation(b) <= 1 && (comps == 1 || comps == 3) { let clean = crate::privacy::strip_jpeg(b).unwrap_or_else(|| b.to_vec()); return Ok((d.add_object(jpeg_xobject(clean, w, h, comps)), w, h)); } } }
    let im = pix::decode(b)?; let im = match crate::privacy::orientation(b) { 1 => im, o => { let mut x = image::DynamicImage::ImageRgba8(im); if let Some(o) = image::metadata::Orientation::from_exif(o) { x.apply_orientation(o); } x.into_rgba8() } };
    let (w, h) = im.dimensions(); let (mut rgb, mut a) = (Vec::with_capacity((w * h * 3) as usize), Vec::with_capacity((w * h) as usize)); for p in im.pixels() { rgb.extend_from_slice(&p.0[..3]); a.push(p.0[3]); }
    let base = |cs: &str| dictionary! { "Type" => "XObject", "Subtype" => "Image", "Width" => w as i64, "Height" => h as i64, "BitsPerComponent" => 8, "ColorSpace" => name(cs) };
    let mut s = Stream::new(base("DeviceRGB"), rgb); let _ = s.compress(); if a.iter().any(|v| *v != 255) { let mut m = Stream::new(base("DeviceGray"), a); let _ = m.compress(); let m = d.add_object(m); s.dict.set("SMask", m); }
    Ok((d.add_object(s), w, h))
}
pub fn jpeg_size(b: &[u8]) -> Option<(u32, u32, u8)> { let mut i = 2; while i + 9 < b.len() { if b[i] != 0xFF { return None; } let m = b[i + 1]; if m == 0xFF { i += 1; continue; } if matches!(m, 0xC0..=0xCF) && !matches!(m, 0xC4 | 0xC8 | 0xCC) { return Some(((b[i + 7] as u32) << 8 | b[i + 8] as u32, (b[i + 5] as u32) << 8 | b[i + 6] as u32, b[i + 9])); } i += 2 + ((b[i + 2] as usize) << 8 | b[i + 3] as usize); } None }

fn black() -> String { "#000000".into() } fn one() -> f64 { 1.0 } fn four() -> f64 { 14.0 }
/// One change, in the units of the screen: points from the top left of the page.
#[derive(Deserialize)]
pub struct Item { #[serde(rename = "type")] kind: String, page: usize, #[serde(default)] x: f64, #[serde(default)] y: f64, #[serde(default)] w: f64, #[serde(default)] h: f64, #[serde(default = "four")] size: f64, #[serde(default = "one")] width: f64, #[serde(default = "black")] color: String, #[serde(default)] font: String, #[serde(default)] text: String, #[serde(default)] pts: Vec<(f64, f64)>, #[serde(default)] img: Option<usize> }
#[derive(Deserialize)]
struct Edit { items: Vec<Item>, #[serde(default = "one")] zoom: f64, /** Pages drawn as they are shown (turned), or as they were written. */ #[serde(default)] unturned: bool }

/// Settings: `items`, `zoom`. Inputs: the PDF, then the pictures the items point at with `img` (0 is the first picture).
pub fn edit(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: Edit = params(p)?; let mut it = inputs.into_iter(); let src = it.next().ok_or_else(|| Error::new("Add a PDF first."))?.bytes()?; let mut d = open(&src)?; drop(src); let ids = page_ids(&d);
    let mut imgs = vec![]; for i in it { ctx.check()?; imgs.push(add_image(&mut d, &i.bytes()?)?.0); }
    let zoom = if p.zoom > 0.0 { p.zoom } else { 1.0 }; let mut fonts = Fonts::default(); let mut layers: BTreeMap<usize, Layer> = BTreeMap::new(); let total = p.items.len();
    for (k, i) in p.items.iter().enumerate() {
        ctx.check()?; ctx.progress(k as f32 / total as f32, "Saving…"); let Some(pid) = ids.get(i.page).copied() else { bail!("The PDF has no page {}.", i.page + 1) }; let b = page_box(&d, pid); let (pw, ph) = b.size(!p.unturned); let l = layers.entry(i.page).or_insert_with(|| Layer::new(pw, ph));
        if ![i.x, i.y, i.w, i.h, i.size, i.width].iter().all(|v| v.is_finite() && v.abs() < 1e6) { bail!("One of the changes has a size that makes no sense. Remove it and try again."); }
        let c = Rgb::parse(&i.color); let up = |y: f64| ph - y; let (x0, x1) = (i.x.min(i.x + i.w), i.x.max(i.x + i.w)); let (top, bot) = (i.y.min(i.y + i.h), i.y.max(i.y + i.h)); let (bw, bh) = (x1 - x0, bot - top); let lw = i.width.clamp(0.05, 200.0);
        match i.kind.as_str() {
            "text" | "date" => for (n, s) in i.text.split('\n').enumerate() { l.text(&mut d, &mut fonts, Kind::parse(&i.font), s, i.x, up(i.y + i.size * (0.95 + n as f64 * 1.25)), i.size, c); },
            // Edit PDF Text: a new box, and a line written again over its old place (x to w, baseline y)
            "box" => for (n, s) in i.text.split('\n').enumerate() { l.text(&mut d, &mut fonts, Kind::parse(&i.font), s, i.x + 3.0, up(i.y + i.size * (1.05 + n as f64 * 1.2)), i.size, c); },
            "retype" => { let pad = i.size * 0.12; l.rect_fill(i.x - pad, up(i.y + i.size * 0.28), i.w + pad * 2.0, i.size * 1.14, Rgb(1.0, 1.0, 1.0)); if !i.text.trim().is_empty() { l.text(&mut d, &mut fonts, Kind::parse(&i.font), &i.text, i.x, up(i.y), i.size, c); } }
            "note" => { let m = b.frame(!p.unturned); let r = bbox_of(m, [i.x, up(i.y) - 20.0, i.x + 20.0, up(i.y)]); let a = d.add_object(dictionary! { "Type" => "Annot", "Subtype" => "Text", "Rect" => reals(&r), "Contents" => text_obj(&i.text), "Name" => "Comment", "C" => reals(&[1.0, 0.9, 0.3]), "T" => text_obj("Offgrid"), "Open" => false, "P" => pid, "M" => now() });
                let mut list = annot_refs(&d, pid); list.push(a.into()); d.get_dictionary_mut(pid).e()?.set("Annots", list); }
            "highlight" => { l.ops.push_str("q "); l.state("Hi", dictionary! { "Type" => "ExtGState", "ca" => real(0.4), "BM" => "Multiply" }); l.rect_fill(x0, up(bot), bw, bh, c); l.ops.push_str("Q\n"); }
            "underline" => l.line((i.x, up(i.y + i.h)), (i.x + i.w, up(i.y + i.h)), lw, c),
            "strike" => l.line((i.x, up(i.y + i.h / 2.0)), (i.x + i.w, up(i.y + i.h / 2.0)), lw, c),
            "whiteout" => l.rect_fill(x0, up(bot), bw, bh, Rgb(1.0, 1.0, 1.0)),
            "rect" => l.ops.push_str(&format!("{}{} w 0 J 0 j {} {} {} {} re S\n", c.stroke(), n(lw), n(x0), n(up(bot)), n(bw), n(bh))),
            "ellipse" => { let (cx, cy, rx, ry) = (x0 + bw / 2.0, up(bot) + bh / 2.0, bw / 2.0, bh / 2.0); l.ops.push_str(&format!("{}{} w {}S\n", c.stroke(), n(lw), oval(cx, cy, rx, ry))); }
            "line" | "arrow" => { let (a, e) = ((i.x, up(i.y)), (i.x + i.w, up(i.y + i.h))); l.line(a, e, lw, c); if i.kind == "arrow" { let t = i.h.atan2(i.w); let s = (10.0 + i.width * 3.0) / zoom; for q in [t - 0.45, t + 0.45] { l.line(e, (i.x + i.w - s * q.cos(), up(i.y + i.h - s * q.sin())), lw, c); } } }
            "ink" => if i.pts.len() > 1 { let mut o = format!("{}{} w 1 J 1 j ", c.stroke(), n(lw)); for (k, (x, y)) in i.pts.iter().enumerate() { o.push_str(&format!("{} {} {} ", n(*x), n(up(*y)), if k == 0 { "m" } else { "l" })); } o.push_str("S\n"); l.ops.push_str(&o); },
            "image" | "sign" => { let id = i.img.and_then(|k| imgs.get(k)).copied().ok_or_else(|| Error::new("A picture is missing. Place it again and save."))?; l.image(id, x0, up(bot), bw, bh); }
            "check" | "cross" => { let s = |x: f64, y: f64| (i.x + x * i.w, up(i.y + y * i.h)); let w = (i.w / 8.0).max(1.5); if i.kind == "check" { l.line(s(0.15, 0.55), s(0.4, 0.82), w, c); l.line(s(0.4, 0.82), s(0.88, 0.18), w, c); } else { l.line(s(0.18, 0.18), s(0.82, 0.82), w, c); l.line(s(0.82, 0.18), s(0.18, 0.82), w, c); } }
            k => bail!("This version cannot save a \"{k}\" change."),
        }
    }
    for (p2, l) in layers { if !l.is_empty() { let m = page_box(&d, ids[p2]).frame(!p.unturned); l.put(&mut d, ids[p2], &fonts, m)?; } }
    let missing: String = fonts.missing.iter().collect(); fonts.finish(&mut d)?; Ok(Reply::file(OutFile::pdf("edited.pdf", save(&mut d)?)).with(json!({ "missing": missing })))
}
pub fn oval(cx: f64, cy: f64, rx: f64, ry: f64) -> String { let k = 0.5522847498; let (kx, ky) = (rx * k, ry * k); let p = |v: &[f64], o: &str| format!("{} {o} ", v.iter().map(|x| n(*x)).collect::<Vec<_>>().join(" ")); p(&[cx + rx, cy], "m") + &p(&[cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry], "c") + &p(&[cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy], "c") + &p(&[cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry], "c") + &p(&[cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy], "c") + "h " }

/* ---------- pages rebuilt as pictures ---------- */
/// Turn pages into nothing but a picture, in place, so links and bookmarks to them still work. Their old content, comments and form boxes go.
pub fn replace_with_pictures(d: &mut Document, pics: BTreeMap<usize, (Vec<u8>, u32, u32, u8)>) -> Result<()> {
    let ids = page_ids(d); let mut gone: HashSet<ObjectId> = HashSet::new();
    for (i, (jpg, w, h, comps)) in pics {
        let Some(id) = ids.get(i).copied() else { bail!("The PDF has no page {}.", i + 1) }; let (pw, ph) = page_box(d, id).size(true); gone.extend(annot_refs(d, id).iter().filter_map(|a| a.as_reference().ok()));
        let im = d.add_object(jpeg_xobject(jpg, w, h, comps)); let c = d.add_object(Stream::new(Dictionary::new(), format!("q {} 0 0 {} 0 0 cm /Im0 Do Q", n(pw), n(ph)).into_bytes()));
        let parent = d.get_dictionary(id).e()?.get(b"Parent").cloned(); let mut p = dictionary! { "Type" => "Page", "MediaBox" => reals(&[0.0, 0.0, pw, ph]), "CropBox" => reals(&[0.0, 0.0, pw, ph]), "Rotate" => 0, "Resources" => dictionary! { "XObject" => dictionary! { "Im0" => im } }, "Contents" => c }; if let Ok(x) = parent { p.set("Parent", x); } d.objects.insert(id, Object::Dictionary(p));
    }
    // Pop-ups and replies hang off the comments that went.
    drop_widgets(d, &gone); forget(d, &gone); for id in &gone { d.objects.remove(id); } drop_structure(d); Ok(())
}
/// The JPGs for `pages`, drawn here; pages this can't draw well are listed instead. `given`: pictures the screen already drew (page → RGBA picture file).
pub fn page_pictures(ctx: &Ctx, src: &Source, pages: &[usize], scale: Scale, quality: f32, boxes: HashMap<usize, Vec<[f64; 4]>>, given: HashMap<usize, Vec<u8>>, what: &str) -> Result<std::result::Result<BTreeMap<usize, (Vec<u8>, u32, u32, u8)>, Vec<usize>>> {
    let done = move |mut pic: Pic, (sx, sy): (f64, f64), page: usize| -> Result<(Vec<u8>, u32, u32, u8)> { for b in boxes.get(&page).into_iter().flatten() { pic.black_box(b[0] * sx, b[1] * sy, b[2] * sx, b[3] * sy); } let j = pix::encode(&pic, "jpeg", quality, None)?; let c = jpeg_size(&j).map(|x| x.2).unwrap_or(3); Ok((j, pic.w, pic.h, c)) };
    let done = std::sync::Arc::new(done); let mut out = BTreeMap::new(); let pdf = src.open()?;
    for (p, b) in &given { ctx.check()?; let im = pix::decode(b)?; let (w, h) = im.dimensions(); let (pw, ph) = pdf.pages().get(*p).map(crate::render::shown_size).unwrap_or((w as f64, h as f64)); out.insert(*p, done(Pic::from_rgba(w, h, im.as_raw())?, (w as f64 / pw, h as f64 / ph), *p)?); }
    drop(pdf); let rest: Vec<usize> = pages.iter().copied().filter(|p| !given.contains_key(p)).collect(); let r2 = rest.clone(); let d2 = done.clone();
    let made = each_page(ctx, src, &rest, scale, what, move |i, s| d2(s.pic, (s.sx, s.sy), r2[i]))?; let mut need = vec![];
    for (p, r) in rest.into_iter().zip(made) { match r { Ok(j) => { out.insert(p, j); } Err(_) => need.push(p) } }
    Ok(if need.is_empty() { Ok(out) } else { Err(need) })
}
#[derive(Deserialize)] struct Mark { page: usize, x: f64, y: f64, w: f64, h: f64 }
#[derive(Deserialize)] struct Redact { #[serde(default)] marks: Vec<Mark>, #[serde(default)] pages: Vec<usize>, #[serde(default)] all: bool, dpi: f64, #[serde(default)] quality: Option<f32>, /** Page numbers of the pictures the screen sends along. */ #[serde(default)] given: Vec<usize>, #[serde(default)] keep_details: bool }
/// Settings: `marks` (boxes in points from the top left), `pages` to rebuild without boxes, `all`, `dpi`. When a page can't be drawn well here the answer is `{ need: [pages] }` and no file; the screen calls again with those pictures.
pub fn redact(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: Redact = params(p)?; let mut it = inputs.into_iter(); let b = it.next().ok_or_else(|| Error::new("Add a PDF first."))?.bytes()?; let mut d = open(&b)?; let count = page_ids(&d).len();
    let mut given = HashMap::new(); for (k, i) in p.given.iter().zip(it) { given.insert(*k, i.bytes()?); }
    let mut boxes: HashMap<usize, Vec<[f64; 4]>> = HashMap::new(); for m in &p.marks { if ![m.x, m.y, m.w, m.h].iter().all(|v| v.is_finite()) { bail!("One of the boxes has a size that makes no sense. Remove it and try again."); } boxes.entry(m.page).or_default().push([m.x, m.y, m.w, m.h]); }
    let targets: BTreeSet<usize> = if p.all { (0..count).collect() } else { boxes.keys().copied().chain(p.pages.iter().copied()).collect() }; if targets.is_empty() { bail!("Mark something to redact first."); } if let Some(x) = targets.iter().find(|x| **x >= count) { bail!("The PDF has no page {}.", x + 1); }
    let t: Vec<usize> = targets.iter().copied().collect(); let pics = match page_pictures(ctx, &Source::new(b, None), &t, Scale::Dpi(p.dpi.clamp(50.0, 600.0)), p.quality.unwrap_or(88.0), boxes, given, "Redacting page")? { Ok(x) => x, Err(need) => return Ok(Reply::meta(json!({ "need": need }))) };
    replace_with_pictures(&mut d, pics)?;
    // What else can give the hidden words away.
    if !p.keep_details { crate::info::strip_details(&mut d); }
    if t.len() == count { if let Ok(c) = d.catalog_mut() { for k in ["Outlines", "Names", "AcroForm", "AF", "Dests", "Threads"] { c.remove(k.as_bytes()); } } }
    let mut left = vec![]; let c = d.catalog().e()?; if get_dict(&d, c, "Outlines").is_some_and(|o| o.has(b"First")) { left.push("bookmarks"); } if get_dict(&d, c, "Names").is_some_and(|n| n.has(b"EmbeddedFiles")) || c.has(b"AF") { left.push("attached files"); }
    let left = json!(left); Ok(Reply::file(OutFile::pdf("redacted.pdf", save(&mut d)?)).with(json!({ "pages": t.len(), "left": left })))
}
