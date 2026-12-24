//! Opening PDFs, and small helpers for walking them. Everything else in this crate works on a [`Pdf`]:
//! a document whose page tree has been checked and whose pages carry their own attributes.
use crate::salvage;
use lopdf::{Dictionary, Document, Error as LErr, LoadOptions, Object, ObjectId, Stream};
use og_core::{Error, Result};
use std::collections::HashSet;

pub type Id = ObjectId;
/// The most a single stream may unpack to. Guards against files built to fill the memory.
pub const MAX_STREAM: usize = 1 << 30;
pub const LOCKED: &str = "This PDF is password protected. Unlock it first with the Unlock PDF tool, then try again.";
pub const WRONG: &str = "That password is not right for this PDF.";
/// What to say when a password did not open the file: "wrong" only if one was typed.
pub fn no_entry(password: Option<&str>) -> Error { Error::coded("password", if password.is_some_and(|p| !p.is_empty()) { WRONG } else { "This PDF needs its password to open." }) }

/// A document with its pages listed in order. Attributes that pages inherit are copied onto each page.
pub struct Pdf { pub doc: Document, pub pages: Vec<Id>, pub was_encrypted: bool, /** streams mended while opening a damaged file */ pub fixed: usize }

pub fn name(n: &str) -> Object { Object::Name(n.as_bytes().to_vec()) }
pub fn real(v: f64) -> Object { let r = (v * 10000.0).round() / 10000.0; if r == r.trunc() && r.abs() < 1e9 { Object::Integer(r as i64) } else { Object::Real(r) } }
pub fn rect(b: [f64; 4]) -> Object { Object::Array(b.iter().map(|v| real(*v)).collect()) }
/// Follow references until something that is not one.
pub fn deref<'a>(doc: &'a Document, mut o: &'a Object) -> &'a Object {
    for _ in 0..32 { match o { Object::Reference(id) => match doc.objects.get(id) { Some(n) => o = n, None => return &Object::Null }, _ => return o } } &Object::Null
}
pub fn get<'a>(doc: &'a Document, d: &'a Dictionary, k: &[u8]) -> &'a Object { d.get(k).map(|o| deref(doc, o)).unwrap_or(&Object::Null) }
pub fn as_dict(o: &Object) -> Option<&Dictionary> { match o { Object::Dictionary(d) => Some(d), Object::Stream(s) => Some(&s.dict), _ => None } }
pub fn get_dict<'a>(doc: &'a Document, d: &'a Dictionary, k: &[u8]) -> Option<&'a Dictionary> { as_dict(get(doc, d, k)) }
pub fn get_num(doc: &Document, d: &Dictionary, k: &[u8]) -> Option<f64> { num(get(doc, d, k)) }
pub fn num(o: &Object) -> Option<f64> { match o { Object::Integer(i) => Some(*i as f64), Object::Real(r) if r.is_finite() => Some(*r), _ => None } }
pub fn get_name<'a>(doc: &'a Document, d: &'a Dictionary, k: &[u8]) -> Option<&'a [u8]> { get(doc, d, k).as_name().ok() }
pub fn dict_of(doc: &Document, id: Id) -> Option<&Dictionary> { doc.objects.get(&id).and_then(as_dict) }
pub fn dict_mut(doc: &mut Document, id: Id) -> Option<&mut Dictionary> { match doc.objects.get_mut(&id) { Some(Object::Dictionary(d)) => Some(d), Some(Object::Stream(s)) => Some(&mut s.dict), _ => None } }
pub fn catalog_id(doc: &Document) -> Option<Id> { doc.trailer.get(b"Root").ok()?.as_reference().ok().filter(|id| dict_of(doc, *id).is_some()) }
pub fn catalog(doc: &Document) -> Dictionary { catalog_id(doc).and_then(|id| dict_of(doc, id)).cloned().unwrap_or_default() }
pub fn add(doc: &mut Document, o: impl Into<Object>) -> Id { doc.add_object(o.into()) }
pub fn is_type(d: &Dictionary, t: &[u8]) -> bool { matches!(d.get(b"Type"), Ok(Object::Name(n)) if n == t) }
/// Four numbers as a box with its corners the right way round.
pub fn get_box(doc: &Document, d: &Dictionary, k: &[u8]) -> Option<[f64; 4]> {
    let a = get(doc, d, k).as_array().ok()?; if a.len() < 4 { return None; } let v: Vec<f64> = a.iter().take(4).filter_map(|o| num(deref(doc, o))).collect(); if v.len() < 4 { return None; }
    let b = [v[0].min(v[2]), v[1].min(v[3]), v[0].max(v[2]), v[1].max(v[3])]; (b[2] - b[0] > 0.01 && b[3] - b[1] > 0.01).then_some(b)
}
/// A stream's content, unpacked. None when it cannot be read.
pub fn plain(s: &Stream) -> Option<Vec<u8>> { s.get_plain_content_with_limit(MAX_STREAM).ok() }
/// All of a page's content, joined the way a reader joins it.
pub fn content(doc: &Document, page: Id) -> Option<Vec<u8>> {
    let d = dict_of(doc, page)?; let mut out = vec![];
    for s in content_ids(doc, d) { out.extend(plain(doc.objects.get(&s)?.as_stream().ok()?)?); out.push(b'\n'); } Some(out)
}
/// The streams a page's content is made of. References that lead nowhere are left out.
pub fn content_ids(doc: &Document, page: &Dictionary) -> Vec<Id> {
    let is_stream = |id: &Id| matches!(doc.objects.get(id), Some(Object::Stream(_)));
    match page.get(b"Contents") { Ok(Object::Reference(id)) => match doc.objects.get(id) { Some(Object::Array(a)) => a.iter().filter_map(|o| o.as_reference().ok()).filter(is_stream).collect(), Some(Object::Stream(_)) => vec![*id], _ => vec![] }, Ok(Object::Array(a)) => a.iter().filter_map(|o| o.as_reference().ok()).filter(is_stream).collect(), _ => vec![] }
}

/// Open a PDF for changing. Files with a password are refused with code "password": they must be unlocked first.
pub fn open(bytes: &[u8]) -> Result<Pdf> { let p = open_with(bytes, None)?; if p.was_encrypted { return Err(Error::coded("password", LOCKED)); } Ok(p) }
/// Open a PDF, with a password if it needs one.
pub fn open_with(bytes: &[u8], password: Option<&str>) -> Result<Pdf> {
    looks_like_pdf(bytes)?;
    let opts = LoadOptions { password: password.map(String::from), max_decompressed_size: Some(MAX_STREAM), ..Default::default() };
    match Document::load_mem_with_options(bytes, opts) {
        Ok(doc) if !doc.trailer.has(b"Encrypt") => { let was = doc.was_encrypted(); let mut doc = doc; if !was { salvage::fill_missing(&mut doc, bytes); } let mut p = Pdf { doc, pages: vec![], was_encrypted: was, fixed: 0 }; p.settle(); if !p.pages.is_empty() { if p.doc.xref_recovery.is_some() { p.fixed = crate::repair::mend(&mut p); } return Ok(p); } }
        // An encryption dictionary written straight into the trailer is not something lopdf opens; the salvage reader is.
        Ok(doc) if matches!(doc.trailer.get(b"Encrypt"), Ok(Object::Reference(_))) => return Err(locked(&doc, password)),
        Err(LErr::InvalidPassword) => { let direct = salvage::trailer_has_direct_encrypt(bytes); if !direct { return Err(no_entry(password)); } }
        _ => {}
    }
    salvage::recover(bytes, password).map(|mut r| { r.pdf.fixed = crate::repair::mend(&mut r.pdf); r.pdf })
}
fn locked(doc: &Document, password: Option<&str>) -> Error {
    let odd = dict_of(doc, doc.trailer.get(b"Encrypt").and_then(Object::as_reference).unwrap_or((0, 0))).map(|d| get_name(doc, d, b"Filter").is_some_and(|f| f != b"Standard")).unwrap_or(false);
    if odd { Error::coded("unsupported", "This PDF is locked by a certificate or a rights management system, not by a password, so it can only be opened in the program it was made for.") } else { no_entry(password) }
}
pub fn looks_like_pdf(bytes: &[u8]) -> Result<()> {
    if bytes.is_empty() { return Err(Error::new("This file is empty (0 bytes).")); }
    if memchr::memmem::find(bytes, b"%PDF").is_none() { return Err(Error::new("This file does not look like a PDF. It may be a different kind of file, or only partly downloaded.")); } Ok(())
}

impl Pdf {
    /// Walk the page tree, list the pages and give each page its inherited attributes.
    pub fn settle(&mut self) {
        self.pages.clear(); let Some(root) = catalog_id(&self.doc).and_then(|c| dict_of(&self.doc, c)).and_then(|c| c.get(b"Pages").ok()).and_then(|o| o.as_reference().ok()) else { return };
        let mut on_path = HashSet::new(); let mut used = HashSet::new(); self.walk(root, Dictionary::new(), &mut on_path, &mut used, 0, &mut 0);
    }
    fn walk(&mut self, id: Id, mut inh: Dictionary, path: &mut HashSet<Id>, used: &mut HashSet<Id>, depth: usize, steps: &mut usize) {
        // A tree can be built to branch without end; no real one has this many nodes.
        *steps += 1; if *steps > 2_000_000 || self.pages.len() > 500_000 || depth > 64 || !path.insert(id) { return; }
        const KEYS: [&[u8]; 4] = [b"Resources", b"MediaBox", b"CropBox", b"Rotate"];
        let node = match dict_of(&self.doc, id) { Some(d) => d.clone(), None => { path.remove(&id); return; } };
        if let (Object::Array(kids), false) = (get(&self.doc, &node, b"Kids").clone(), is_type(&node, b"Page")) {
            for k in KEYS { if let Ok(v) = node.get(k) { let v = v.clone(); let v = if let Object::Dictionary(d) = v { Object::Reference(add(&mut self.doc, d)) } else { v }; inh.set(k, v); } }
            for kid in kids { match kid { Object::Reference(k) => self.walk(k, inh.clone(), path, used, depth + 1, steps), Object::Dictionary(d) => { let k = add(&mut self.doc, d); self.walk(k, inh.clone(), path, used, depth + 1, steps); } _ => {} } }
        } else if !is_type(&node, b"Pages") && !is_type(&node, b"Catalog") {
            // The same page listed twice becomes two pages, so that each can be changed alone.
            let id2 = if used.insert(id) { id } else { add(&mut self.doc, node.clone()) }; let d = dict_mut(&mut self.doc, id2).unwrap();
            for k in KEYS { if !d.has(k) || matches!(d.get(k), Ok(Object::Null)) { if let Ok(v) = inh.get(k) { d.set(k, v.clone()); } } }
            d.set("Type", name("Page")); if !d.has(b"Resources") { d.set("Resources", Dictionary::new()); } 
            if dict_of(&self.doc, id2).and_then(|d| get_box(&self.doc, d, b"MediaBox")).is_none() { dict_mut(&mut self.doc, id2).unwrap().set("MediaBox", rect([0.0, 0.0, 612.0, 792.0])); }
            self.pages.push(id2);
        }
        path.remove(&id);
    }
    pub fn len(&self) -> usize { self.pages.len() }
    pub fn is_empty(&self) -> bool { self.pages.is_empty() }
    pub fn page(&self, i: usize) -> &Dictionary { dict_of(&self.doc, self.pages[i]).unwrap() }
    pub fn page_mut(&mut self, i: usize) -> &mut Dictionary { dict_mut(&mut self.doc, self.pages[i]).unwrap() }
    pub fn geo(&self, i: usize) -> Geo { Geo::of(&self.doc, self.page(i)) }
    /// Write a fresh, balanced page tree for the pages as they are listed now.
    pub fn plant(&mut self) {
        let mut level: Vec<(Id, i64)> = self.pages.iter().map(|p| (*p, 1)).collect(); let doc = &mut self.doc;
        loop {
            let groups: Vec<Vec<(Id, i64)>> = if level.is_empty() { vec![vec![]] } else { level.chunks(32).map(|c| c.to_vec()).collect() };
            let mut next = vec![];
            for g in groups { let n: i64 = g.iter().map(|x| x.1).sum(); let mut d = Dictionary::new(); d.set("Type", name("Pages")); d.set("Kids", g.iter().map(|x| Object::Reference(x.0)).collect::<Vec<_>>()); d.set("Count", n); let id = add(doc, d); for (k, _) in g { if let Some(kd) = dict_mut(doc, k) { kd.set("Parent", id); } } next.push((id, n)); }
            level = next; if level.len() == 1 { break; }
        }
        let cat = match catalog_id(doc) { Some(c) => c, None => { let mut d = Dictionary::new(); d.set("Type", name("Catalog")); let c = add(doc, d); doc.trailer.set("Root", c); c } };
        let c = dict_mut(doc, cat).unwrap(); c.set("Type", name("Catalog")); c.set("Pages", level[0].0);
    }
}

/// `[a b c d e f]` as in PDF: x' = a x + c y + e, y' = b x + d y + f.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mat(pub [f64; 6]);
impl Mat {
    pub const ID: Mat = Mat([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
    pub fn shift(x: f64, y: f64) -> Mat { Mat([1.0, 0.0, 0.0, 1.0, x, y]) }
    pub fn scale(x: f64, y: f64) -> Mat { Mat([x, 0.0, 0.0, y, 0.0, 0.0]) }
    pub fn turn(deg: f64) -> Mat { let (s, c) = deg.to_radians().sin_cos(); Mat([c, s, -s, c, 0.0, 0.0]) }
    /// Do `self` first, then `next`.
    pub fn then(self, next: Mat) -> Mat { let (m, n) = (self.0, next.0); Mat([m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]) }
    pub fn at(self, x: f64, y: f64) -> (f64, f64) { let m = self.0; (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]) }
    pub fn inverse(self) -> Mat { let m = self.0; let d = m[0] * m[3] - m[1] * m[2]; if d.abs() < 1e-12 { return Mat::ID; } let (a, b, c, e) = (m[3] / d, -m[1] / d, -m[2] / d, m[0] / d); Mat([a, b, c, e, -(m[4] * a + m[5] * c), -(m[4] * b + m[5] * e)]) }
    /// The box round a box after the move.
    pub fn on_box(self, b: [f64; 4]) -> [f64; 4] { let p = [self.at(b[0], b[1]), self.at(b[2], b[1]), self.at(b[0], b[3]), self.at(b[2], b[3])]; let f = |g: fn(f64, f64) -> f64, i: usize| p.iter().map(|q| if i == 0 { q.0 } else { q.1 }).reduce(g).unwrap(); [f(f64::min, 0), f(f64::min, 1), f(f64::max, 0), f(f64::max, 1)] }
    pub fn cm(self) -> String { format!("{} cm\n", self.nums()) }
    pub fn nums(self) -> String { self.0.iter().map(|v| fmt(*v)).collect::<Vec<_>>().join(" ") }
    pub fn obj(self) -> Object { Object::Array(self.0.iter().map(|v| Object::Real((*v * 1e6).round() / 1e6)).collect()) }
}
/// A number for a content stream: short, never with an exponent.
pub fn fmt(v: f64) -> String { let v = if v.is_finite() { v } else { 0.0 }; let s = format!("{v:.5}"); let s = s.trim_end_matches('0').trim_end_matches('.'); if s == "-0" || s.is_empty() { "0".into() } else { s.into() } }

/// What a page looks like from outside: its boxes, its rotation, and how the page as seen maps to page space.
#[derive(Clone, Copy, Debug)]
pub struct Geo { pub media: [f64; 4], pub crop: [f64; 4], pub rot: i64, pub unit: f64 }
impl Geo {
    pub fn of(doc: &Document, d: &Dictionary) -> Geo {
        let media = get_box(doc, d, b"MediaBox").unwrap_or([0.0, 0.0, 612.0, 792.0]); let c = get_box(doc, d, b"CropBox").unwrap_or(media);
        let i = [c[0].max(media[0]), c[1].max(media[1]), c[2].min(media[2]), c[3].min(media[3])]; let crop = if i[2] - i[0] > 0.01 && i[3] - i[1] > 0.01 { i } else { media };
        let rot = get_num(doc, d, b"Rotate").map(|r| ((r / 90.0).round() as i64 * 90).rem_euclid(360)).unwrap_or(0); let unit = get_num(doc, d, b"UserUnit").filter(|u| *u > 0.0 && *u <= 75000.0).unwrap_or(1.0);
        Geo { media, crop, rot, unit }
    }
    /// Width and height as the page is seen, in page units (multiply by `unit` for points).
    pub fn seen(&self) -> (f64, f64) { let (w, h) = (self.crop[2] - self.crop[0], self.crop[3] - self.crop[1]); if self.rot % 180 == 0 { (w, h) } else { (h, w) } }
    /// Width and height as seen, in points.
    pub fn points(&self) -> (f64, f64) { let (w, h) = self.seen(); (w * self.unit, h * self.unit) }
    /// From the page as seen (0,0 at its bottom left, upright) to page space.
    pub fn view(&self) -> Mat { let [x0, y0, x1, y1] = self.crop; Mat(match self.rot { 90 => [0.0, 1.0, -1.0, 0.0, x1, y0], 180 => [-1.0, 0.0, 0.0, -1.0, x1, y1], 270 => [0.0, -1.0, 1.0, 0.0, x0, y1], _ => [1.0, 0.0, 0.0, 1.0, x0, y0] }) }
}

/// The settings a screen sends. Numbers may arrive as text, and empty number boxes as null.
pub struct P(pub og_core::Value);
impl P {
    pub fn num(&self, k: &str) -> Option<f64> { match &self.0[k] { og_core::Value::Number(n) => n.as_f64(), og_core::Value::String(s) => s.trim().parse().ok(), _ => None }.filter(|v| v.is_finite()) }
    pub fn or(&self, k: &str, d: f64) -> f64 { self.num(k).unwrap_or(d) }
    pub fn str(&self, k: &str) -> &str { self.0[k].as_str().unwrap_or("") }
    pub fn on(&self, k: &str) -> bool { self.0[k].as_bool().unwrap_or(false) }
}
pub fn mm(v: f64) -> f64 { v * 72.0 / 25.4 }

/// "1-3, 5, 8-" as page positions from 0, in the order given. "odd", "even", "last" and "all" also work.
pub fn ranges(s: &str, total: usize) -> Result<Vec<usize>> {
    let s = s.trim().to_lowercase(); if s.is_empty() || s == "all" { return Ok((0..total).collect()); } let mut out = vec![];
    // Spaces round a dash belong to the range: "1 - 3".
    let mut t = s.replace(['\u{2013}', '\u{2014}', '\u{2212}'], "-"); while t.contains(" -") || t.contains("- ") { t = t.replace(" -", "-").replace("- ", "-"); }
    for part in t.split(|c: char| c == ',' || c == ';' || c.is_whitespace()).filter(|p| !p.is_empty()) {
        match part { "all" => out.extend(0..total), "odd" => out.extend((0..total).step_by(2)), "even" => out.extend((1..total).step_by(2)), _ => {
            let p = part.replace("last", &total.to_string()).replace("end", &total.to_string()); let bad = || Error::new(format!("\"{part}\" is not a page or range. Use something like 1-3, 5, 8-last."));
            let n = |x: &str, d: usize| -> Result<usize> { if x.is_empty() { Ok(d) } else if x.bytes().all(|b| b.is_ascii_digit()) { Ok(x.parse().unwrap_or(usize::MAX)) } else { Err(bad()) } };
            if let Some((a, b)) = p.split_once('-') { let (a, b) = (n(a, 1)?, n(b, total)?); if total == 0 { continue; } let (lo, hi) = (a.min(b).max(1), a.max(b).min(total)); if lo > hi { continue; } if a <= b { out.extend(lo - 1..hi) } else { out.extend((lo - 1..hi).rev()) } }
            else { let i = n(&p, 0)?; if i >= 1 && i <= total { out.push(i - 1) } }
        } }
    }
    if out.len() > 1_000_000 { return Err(Error::new("That would make more than a million pages.")); } Ok(out)
}
/// The other way round, for file names: [0,1,2,4] is "1-3, 5".
pub fn show_ranges(idx: &[usize]) -> String { let mut v = idx.to_vec(); v.sort_unstable(); v.dedup(); let mut out: Vec<String> = vec![]; let mut i = 0; while i < v.len() { let mut j = i; while j + 1 < v.len() && v[j + 1] == v[j] + 1 { j += 1; } out.push(if j > i { format!("{}-{}", v[i] + 1, v[j] + 1) } else { (v[i] + 1).to_string() }); i = j + 1; } out.join(", ") }

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn page_ranges() {
        let r = |s| ranges(s, 10).unwrap(); assert_eq!(r("1-3, 5"), [0, 1, 2, 4]); assert_eq!(r("8-last"), [7, 8, 9]); assert_eq!(r("8-"), [7, 8, 9]); assert_eq!(r("-2"), [0, 1]); assert_eq!(r("3-1"), [2, 1, 0]); assert_eq!(r("odd"), [0, 2, 4, 6, 8]); assert_eq!(r("last"), [9]); assert_eq!(r("1 - 3"), [0, 1, 2]); assert_eq!(r("99"), Vec::<usize>::new()); assert_eq!(r("9-99999999999999999999999"), [8, 9]); assert_eq!(r("").len(), 10); assert!(ranges("x", 3).is_err()); assert!(ranges("1-2-3", 3).is_err());
        assert_eq!(show_ranges(&[4, 0, 1, 2]), "1-3, 5");
    }
    #[test] fn view_of_turned_pages() {
        for rot in [0, 90, 180, 270] { let g = Geo { media: [0.0, 0.0, 200.0, 300.0], crop: [10.0, 20.0, 110.0, 220.0], rot, unit: 1.0 }; let (w, h) = g.seen(); assert_eq!(g.view().on_box([0.0, 0.0, w, h]), g.crop); let v = g.view(); let i = v.then(v.inverse()); for (a, b) in i.0.iter().zip(Mat::ID.0) { assert!((a - b).abs() < 1e-9); } }
    }
}
