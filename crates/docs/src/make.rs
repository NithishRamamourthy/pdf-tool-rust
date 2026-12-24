//! PDFs from pictures, slides and TIFF files; TIFF and ZIP files from pages; and PDFs in other colours.
use crate::fonts::{Fonts, Kind, Store};
use crate::pack::Zip;
use crate::pdfout::{join, Book, Item, Meta, Page as Sheet, INK};
use crate::pics::{encode_jpeg, finish, mm, num, page_size, stamp, turn, Album, Pic, Raw, Spot};
use crate::tiffio::{self, Pixels, Tiff};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use og_core::*;
use serde::Deserialize;
use std::collections::BTreeMap;
use std::rc::Rc;

fn of(e: Error, name: &str) -> Error { Error { msg: if name.is_empty() { e.msg } else { format!("{name}: {}", e.msg) }, code: e.code } }
/// PDF pages can't be bigger than this (200 inches).
const MAX_SIDE: f32 = 14_400.0;
fn is_tiff(b: &[u8]) -> bool { b.starts_with(b"II*\0") || b.starts_with(b"MM\0*") || b.starts_with(b"II+\0") || b.starts_with(b"MM\0+") }

fn def_quality() -> f32 { 90.0 }
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Images { #[serde(default)] size: String, #[serde(default)] orient: String, #[serde(default, deserialize_with = "crate::layout::number")] margin: f32, #[serde(default)] fit: String, #[serde(default = "def_quality", deserialize_with = "crate::layout::number")] quality: f32, /** points per pixel, for pictures drawn bigger to stay sharp */ #[serde(default)] scales: Vec<Option<f32>>, /** a page size of its own, in points */ #[serde(default)] page: Option<(f32, f32)>, #[serde(default)] title: String, #[serde(default)] enc: String }
fn place(al: &mut Album, raw: Raw, iw: f32, ih: f32, p: &Images) {
    let m = mm(p.margin.clamp(0.0, 1000.0)); let fit = p.size == "fit" || (p.size.is_empty() && p.page.is_none()); let (mut w, mut h) = if let Some(s) = p.page { s } else if fit { (iw + 2.0 * m, ih + 2.0 * m) } else { page_size(&p.size) };
    if p.page.is_none() && !fit && (p.orient == "landscape" || (p.orient != "portrait" && iw > ih)) { (w, h) = (h, w); } let k0 = (MAX_SIDE / w.max(h)).min(1.0); (w, h) = (w * k0, h * k0); let m = (m * k0).min((w.min(h) - 10.0).max(0.0) / 2.0); let (bw, bh) = ((w - 2.0 * m).max(1.0), (h - 2.0 * m).max(1.0));
    let k = match p.fit.as_str() { "cover" => (bw / iw).max(bh / ih), "actual" => (bw / iw).min(bh / ih).min(1.0), _ => (bw / iw).min(bh / ih) }; let (pw, ph) = (iw * k, ih * k); let at = Spot { x: m + (bw - pw) / 2.0, y: m + (bh - ph) / 2.0, w: pw, h: ph };
    al.add(raw, (w, h), at, (p.fit == "cover").then_some(Spot { x: m, y: m, w: bw, h: bh }));
}
pub fn images_to_pdf(ctx: &Ctx, v: Value, files: Vec<Input>) -> Result<Reply> {
    let p: Images = params(v)?; if files.is_empty() { bail!("Add some images first."); } let n = files.len(); let mut al = Album::new(); let name = if n == 1 { files[0].stem() } else { "images".into() };
    for (i, f) in files.into_iter().enumerate() { ctx.check()?; ctx.progress(i as f32 / n as f32, if n > 1 { format!("Picture {} of {n}…", i + 1) } else { "Building the PDF…".into() }); let nm = f.name.clone(); let b = f.bytes()?; if is_tiff(&b) { tiff_pages(ctx, &b, &nm, &mut al, &p, true)?; continue; }
        let raw = Raw::load(&b, (b.starts_with(b"BM") || p.enc == "jpeg").then_some(p.quality.clamp(1.0, 100.0) as u8)).map_err(|e| of(e, &nm))?; let k = p.scales.get(i).copied().flatten().filter(|k| *k > 0.0).unwrap_or(0.75); let (w, h) = raw.size(); place(&mut al, raw, w * k, h * k, &p); }
    let pages = al.len(); ctx.progress(0.95, "Writing the PDF…"); Ok(Reply::file(OutFile::pdf(format!("{name}.pdf"), al.save(&p.title)?)).with(json!({ "pages": pages })))
}
fn tiff_pages(ctx: &Ctx, b: &[u8], name: &str, al: &mut Album, p: &Images, screen: bool) -> Result<()> {
    let t = Tiff::open(b).map_err(|e| of(e, name))?; let n = t.len();
    for i in 0..n { ctx.check()?; ctx.progress(i as f32 / n as f32, format!("Page {} of {n}…", i + 1)); let g = t.page(i).map_err(|e| of(e, &format!("{name}, page {}", i + 1)))?; let or = if screen { 96.0 } else { 72.0 }; let (dx, dy) = (if g.dpi.0 >= 1.0 { g.dpi.0 } else { or }, if g.dpi.1 >= 1.0 { g.dpi.1 } else { or }); let (mut w, mut h) = (g.w as f32 * 72.0 / dx, g.h as f32 * 72.0 / dy); if g.orient >= 5 { (w, h) = (h, w); } let big = g.w as u64 * g.h as u64 >= 4_000_000;
        let mut raw = match g.px { Pixels::Bits(d) if p.enc != "jpeg" => match tiffio::g4(&d, g.w, g.h) { Some(z) => Raw::g4(z, g.w, g.h), None => Raw::pixels(bits_image(&d, g.w, g.h), None)? }, Pixels::Bits(d) => Raw::pixels(bits_image(&d, g.w, g.h), Some(85))?, Pixels::Full(im) => Raw::pixels(im, if p.enc == "png" { None } else if p.enc == "jpeg" || g.lossy || big { Some(if g.lossy { 92 } else { 85 }) } else { None })? }; raw.orient = g.orient; place(al, raw, w, h, p); }
    Ok(())
}
fn bits_image(d: &[u8], w: u32, h: u32) -> image::DynamicImage { let s = (w as usize).div_ceil(8); let mut o = Vec::with_capacity(w as usize * h as usize); for r in d.chunks(s).take(h as usize) { for x in 0..w as usize { o.push(if r[x / 8] >> (7 - x % 8) & 1 == 1 { 0 } else { 255 }); } } image::GrayImage::from_raw(w, h, o).unwrap().into() }
pub fn tiff_to_pdf(ctx: &Ctx, v: Value, files: Vec<Input>) -> Result<Reply> {
    let p: Images = params(v)?; if files.is_empty() { bail!("Add a TIFF file first."); } let mut al = Album::new(); let name = if files.len() == 1 { files[0].stem() } else { "tiff-pages".into() };
    for f in files { let nm = f.name.clone(); let b = f.bytes()?; tiff_pages(ctx, &b, &nm, &mut al, &p, false)?; } let pages = al.len(); Ok(Reply::file(OutFile::pdf(format!("{name}.pdf"), al.save(&p.title)?)).with(json!({ "pages": pages })))
}

#[derive(Deserialize)]
struct Words { t: String, x: f32, y: f32, size: f32, #[serde(default)] w: f32 }
#[derive(Deserialize)]
struct Slides { w: f32, h: f32, #[serde(default)] title: String, #[serde(default)] texts: Vec<Vec<Words>> }
/// One picture per page, with its words underneath so they can be found and copied.
pub fn slides_to_pdf(ctx: &Ctx, v: Value, files: Vec<Input>) -> Result<Reply> {
    let p: Slides = params(v)?; if files.is_empty() { bail!("There are no slides."); } if !(1.0..=MAX_SIDE).contains(&p.w) || !(1.0..=MAX_SIDE).contains(&p.h) { bail!("That slide size can't be used."); } let store = Store::default(); let mut f = Fonts::new(&store, "sans", None)?; let mut book = Book { meta: Meta { title: p.title, author: String::new() }, ..Default::default() }; let n = files.len();
    for (i, x) in files.into_iter().enumerate() { ctx.check()?; ctx.progress(0.6 * i as f32 / n as f32, "Building the PDF…"); let mut s = Sheet::new(p.w, p.h);
        for t in p.texts.get(i).into_iter().flatten() { if t.t.trim().is_empty() || !(0.5..2000.0).contains(&t.size) { continue; } let mut runs = vec![]; let mut x = t.x; let sp = f.shape(Kind::Regular, " "); for (k, w) in t.t.split(' ').enumerate() { if k > 0 { join(&mut runs, &sp, x, t.y, t.size, INK); x += sp.w * t.size; } let g = f.shape(Kind::Regular, w); join(&mut runs, &g, x, t.y, t.size, INK); x += g.w * t.size; }
            let k = if t.w > 0.0 && x > t.x { t.w / (x - t.x) } else { 1.0 }; for r in &mut runs { if let Item::Text { x, glyphs, .. } = r { *x = t.x + (*x - t.x) * k; for g in glyphs { g.x_advance *= k; g.x_offset *= k; } } } s.items.append(&mut runs); }
        s.items.push(Item::Image { x: 0.0, y: 0.0, w: p.w, h: p.h, pic: Rc::new(Pic::load(&x.bytes()?)?) }); book.pages.push(s); }
    Ok(Reply::file(OutFile::pdf("slides.pdf", crate::pdfout::write(ctx, book, &f)?)).with(json!({ "pages": n })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToTiff { mode: String, #[serde(deserialize_with = "crate::layout::number")] dpi: f32, compress: bool, #[serde(default)] single: bool, name: String, #[serde(default)] pages: Vec<u32> }
pub fn pages_to_tiff(ctx: &Ctx, v: Value, files: Vec<Input>) -> Result<Reply> {
    let p: ToTiff = params(v)?; if files.is_empty() { bail!("No pages in that range."); } let mode = match p.mode.as_str() { "gray" => tiffio::Mode::Gray, "bw" => tiffio::Mode::Bw, "g4" => tiffio::Mode::G4, _ => tiffio::Mode::Rgb }; let n = files.len(); let dpi = p.dpi.clamp(1.0, 5000.0) as u32; let mut zip = Zip::new(); let mut all = tiffio::Writer::new(mode, p.compress, dpi, n);
    for (i, f) in files.into_iter().enumerate() { ctx.check()?; ctx.progress(i as f32 / n as f32, format!("Page {} of {n}…", i + 1)); let (im, _) = crate::pics::decode(&f.bytes()?)?; let im = tiffio::on_white(im); if p.single { let mut w = tiffio::Writer::new(mode, p.compress, dpi, 1); w.add(im)?; zip.add(&format!("{}-page{}.tif", p.name, p.pages.get(i).copied().unwrap_or(i as u32 + 1)), &w.done())?; } else { all.add(im)?; } }
    Ok(Reply::file(if p.single { OutFile::new(format!("{}.zip", p.name), "application/zip", zip.done()?) } else { OutFile::new(format!("{}.tif", p.name), "image/tiff", all.done()) }))
}

pub fn open(b: &[u8]) -> Result<Document> {
    let d = Document::load_mem(b).map_err(|e| if matches!(e, lopdf::Error::Decryption(_) | lopdf::Error::InvalidPassword) { Error::coded("password", "This PDF is password protected. Unlock it first with the Unlock PDF tool, then try again.") } else { Error::new("This PDF is damaged and can't be opened. Try the Repair PDF tool first.") })?;
    if d.is_encrypted() { return Err(Error::coded("password", "This PDF is password protected. Unlock it first with the Unlock PDF tool, then try again.")); } if d.page_iter().next().is_none() { bail!("No pages were found in this PDF. Try the Repair PDF tool first."); } Ok(d)
}
/// A page's own entry, or the one it inherits.
fn inherited(d: &Document, page: ObjectId, key: &[u8]) -> Option<Object> { let mut id = page; for _ in 0..60 { let p = d.get_dictionary(id).ok()?; if let Ok(v) = p.get(key) { return d.dereference(v).ok().map(|v| v.1.clone()); } id = p.get(b"Parent").ok()?.as_reference().ok()?; } None }
fn rect(d: &Document, o: Option<Object>) -> Option<[f32; 4]> { let a = o?; let v: Vec<f32> = a.as_array().ok()?.iter().filter_map(|x| d.dereference(x).ok().and_then(|x| x.1.as_float().ok())).map(|v| v as f32).collect(); if v.len() != 4 { return None; } let r = [v[0].min(v[2]), v[1].min(v[3]), v[0].max(v[2]), v[1].max(v[3])]; (r[2] - r[0] > 0.0 && r[3] - r[1] > 0.0).then_some(r) }
fn boxes(d: &Document, page: ObjectId) -> ([f32; 4], [f32; 4]) { let m = rect(d, inherited(d, page, b"MediaBox")).unwrap_or([0.0, 0.0, 612.0, 792.0]); let c = rect(d, inherited(d, page, b"CropBox")).map(|c| [c[0].max(m[0]), c[1].max(m[1]), c[2].min(m[2]), c[3].min(m[3])]).filter(|c| c[2] > c[0] && c[3] > c[1]).unwrap_or(m); (m, c) }

#[derive(Deserialize)]
struct Recolour { mode: String, pages: Vec<u32> }
/// Input 1 is the PDF; for every style but "invert", then one picture per page in `pages` (as seen, upright).
pub fn recolour(ctx: &Ctx, v: Value, files: Vec<Input>) -> Result<Reply> {
    let p: Recolour = params(v)?; let mut it = files.into_iter(); let f = it.next().ok_or("Add a PDF first.")?; let stem = f.stem(); let mut d = open(&f.bytes()?)?; let all: Vec<ObjectId> = d.page_iter().collect(); let n = p.pages.len(); if n == 0 { bail!("No pages in that range."); }
    let tail = match p.mode.as_str() { "invert" => "inverted", "dark" => "dark", "gray" => "greyscale", "sepia" => "sepia", "contrast" => "contrast", m => bail!("\"{m}\" is not a style this tool has.") };
    let gs = d.add_object(dictionary! { "Type" => "ExtGState", "BM" => "Difference", "ca" => 1, "CA" => 1 });
    for (i, no) in p.pages.iter().enumerate() {
        ctx.check()?; ctx.progress(i as f32 / n as f32, format!("Page {} of {n}…", i + 1)); let Some(&id) = (*no as usize).checked_sub(1).and_then(|k| all.get(k)) else { continue }; let (m, c) = boxes(&d, id); let form = as_form(&mut d, id, m)?; let mut xo = dictionary! { "OgPage" => form }; let mut res = Dictionary::new(); let paint = |r: [f32; 4]| format!("{} {} {} {} re f", num(r[0]), num(r[1]), num(r[2] - r[0]), num(r[3] - r[1])); let mut s = format!("q 1 g {} Q\nq /OgPage Do Q\n", paint(m));
        if p.mode == "invert" { res.set("ExtGState", dictionary! { "OgInv" => gs }); s += &format!("q /OgInv gs 1 g {} Q", paint(m)); }
        else { let pic = it.next().ok_or("A page picture is missing.")?.bytes()?; let (im, _) = crate::pics::decode(&pic)?; let (w, h, ch, px) = filter(tiffio::on_white(im), &p.mode); let raw = Raw::load(&encode_jpeg(&px, w, h, ch, 85)?, None)?; let img = raw.add_to(&mut d); xo.set("OgPic", img);
            let r = inherited(&d, id, b"Rotate").and_then(|r| r.as_i64().ok()).unwrap_or(0).rem_euclid(360); let t = turn(match r { 90 => 8, 180 => 3, 270 => 6, _ => 1 }); let (bw, bh) = (c[2] - c[0], c[3] - c[1]); s += &format!("q {} {} {} {} {} {} cm /OgPic Do Q", num(t[0] * bw), num(t[1] * bh), num(t[2] * bw), num(t[3] * bh), num(t[4] * bw + c[0]), num(t[5] * bh + c[1])); }
        res.set("XObject", xo); let body = d.add_object(Stream::new(dictionary! {}, s.into_bytes())); let pg = d.get_dictionary_mut(id).map_err(|_| "This PDF is damaged. Try the Repair PDF tool first.")?; pg.set("Contents", body); pg.set("Resources", res); pg.remove(b"StructParents"); pg.remove(b"Thumb");
    }
    if let Ok(c) = d.catalog_mut() { c.remove(b"StructTreeRoot"); c.remove(b"MarkInfo"); } d.prune_objects(); stamp(&mut d, None); Ok(Reply::file(OutFile::pdf(format!("{stem}-{tail}.pdf"), finish(&mut d)?)).with(json!({ "pages": all.len() })))
}
/// What a page draws, as one object that can be drawn on another page.
fn as_form(d: &mut Document, page: ObjectId, m: [f32; 4]) -> Result<ObjectId> {
    let res = match d.get_dictionary(page).ok().and_then(|p| p.get(b"Resources").ok()) { Some(r @ Object::Reference(_)) => r.clone(), _ => inherited(d, page, b"Resources").unwrap_or_else(|| Dictionary::new().into()) }; let group = d.get_dictionary(page).ok().and_then(|p| p.get(b"Group").ok()).cloned();
    let ids = d.get_page_contents(page); let mut s = match ids.as_slice() { [one] => d.get_object(*one).ok().and_then(|o| o.as_stream().ok()).cloned(), _ => None }.unwrap_or_else(|| Stream::new(Dictionary::new(), d.get_page_content(page)));
    s.dict.set("Type", "XObject"); s.dict.set("Subtype", "Form"); s.dict.set("FormType", 1); s.dict.set("BBox", m.map(|v| Object::Real(v.into())).to_vec()); s.dict.set("Resources", res); if let Some(g) = group { s.dict.set("Group", g); } Ok(d.add_object(s))
}
/// The same sums the screen filters use, on 8-bit colours.
fn filter(im: image::RgbImage, mode: &str) -> (u32, u32, u8, Vec<u8>) {
    let (w, h) = im.dimensions(); let px = im.into_raw(); let c = |v: f32| (v + 0.5).clamp(0.0, 255.0) as u8; let lum = |p: &[u8]| 0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32;
    if mode == "gray" || mode == "contrast" { let k = if mode == "gray" { 1.0 } else { 2.2 }; return (w, h, 1, px.chunks_exact(3).map(|p| c((lum(p) - 127.5) * k + 127.5)).collect()); }
    let m: [[f32; 3]; 3] = if mode == "sepia" { [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]] } else { [[-0.574, 1.430, 0.144], [0.426, 0.430, 0.144], [0.426, 1.430, -0.856]] }; let inv = mode == "dark";
    let out = px.chunks_exact(3).flat_map(|p| { let q = [0, 1, 2].map(|i| if inv { 255.0 - p[i] as f32 } else { p[i] as f32 }); m.map(|r| c(r[0] * q[0] + r[1] * q[1] + r[2] * q[2])) }).collect(); (w, h, 3, out)
}

#[derive(Deserialize)]
struct PagesZip { name: String, pages: Vec<u32>, #[serde(default)] names: Vec<String>, #[serde(default)] ext: String, #[serde(default)] texts: Vec<String> }
/// A ZIP of page pictures, with each page as a PDF (when the PDF comes after the pictures) and its text (when given).
pub fn pages_zip(ctx: &Ctx, v: Value, mut files: Vec<Input>) -> Result<Reply> {
    let p: PagesZip = params(v)?; let n = p.pages.len(); if files.len() < n { bail!("A page picture is missing."); } let src = if files.len() > n { Some(open(&files.pop().unwrap().bytes()?)?) } else { None }; let ids: Vec<ObjectId> = src.as_ref().map(|d| d.page_iter().collect()).unwrap_or_default(); let pad = p.pages.iter().max().unwrap_or(&1).to_string().len(); let mut z = Zip::new();
    for (i, (f, no)) in files.into_iter().zip(&p.pages).enumerate() { ctx.check()?; ctx.progress(i as f32 / n as f32, format!("Page {} of {n}…", i + 1)); let base = p.names.get(i).cloned().unwrap_or_else(|| format!("{}-page{no:0pad$}", p.name)); z.add(&format!("{base}.{}", if p.ext.is_empty() { "png" } else { &p.ext }), &f.bytes()?)?;
        if let Some(d) = &src { let id = *ids.get(*no as usize - 1).ok_or("That page is not in the PDF.")?; z.add(&format!("pdf/{base}.pdf"), &one_page(d, id)?)?; } if let Some(t) = p.texts.get(i) { z.add(&format!("text/{base}.txt"), t.as_bytes())?; } }
    Ok(Reply::file(OutFile::new(format!("{}.zip", p.name), "application/zip", z.done()?)))
}
/// A PDF with just this page, holding only what the page uses.
pub fn one_page(src: &Document, page: ObjectId) -> Result<Vec<u8>> {
    let mut pg = src.get_dictionary(page).map_err(|_| "This PDF is damaged. Try the Repair PDF tool first.")?.clone(); for k in [&b"Resources"[..], b"MediaBox", b"CropBox", b"Rotate"] { if !pg.has(k) { if let Some(v) = inherited(src, page, k) { pg.set(k.to_vec(), v); } } } for k in [&b"Parent"[..], b"StructParents", b"B", b"Thumb"] { pg.remove(k); }
    let mut d = Document::with_version(src.version.clone()); d.max_id = src.max_id; let mut objs: BTreeMap<ObjectId, Object> = BTreeMap::new(); let mut o = Object::Dictionary(pg); let mut todo = vec![]; fn refs(o: &mut Object, src: &Document, page: ObjectId, out: &mut Vec<ObjectId>, depth: usize) { if depth > 100 { return; } match o { Object::Reference(r) => { if *r != page && src.get_dictionary(*r).is_ok_and(|d| d.has_type(b"Page") || d.has_type(b"Pages") || d.has_type(b"Catalog")) { *o = Object::Null; } else { out.push(*r); } } Object::Array(a) => for x in a { refs(x, src, page, out, depth + 1); }, Object::Dictionary(d) => { d.remove(b"StructParent"); for (_, x) in d.iter_mut() { refs(x, src, page, out, depth + 1); } } Object::Stream(s) => for (_, x) in s.dict.iter_mut() { refs(x, src, page, out, depth + 1); }, _ => {} } }
    refs(&mut o, src, page, &mut todo, 0); objs.insert(page, o); while let Some(id) = todo.pop() { if objs.contains_key(&id) { continue; } let Ok(x) = src.get_object(id) else { continue }; let mut x = x.clone(); refs(&mut x, src, page, &mut todo, 0); objs.insert(id, x); }
    d.objects = objs; let tree = d.new_object_id(); if let Ok(p) = d.get_dictionary_mut(page) { p.set("Parent", tree); } d.objects.insert(tree, dictionary! { "Type" => "Pages", "Kids" => vec![page.into()], "Count" => 1 }.into()); let cat = d.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree }); d.trailer.set("Root", cat); stamp(&mut d, Some("")); finish(&mut d)
}
