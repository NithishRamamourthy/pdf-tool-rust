//! Shared PDF helpers on top of lopdf: opening and saving, page boxes and inherited settings, a small content-stream reader, and adding a layer to a page.
use lopdf::{dictionary, Dictionary, Document, LoadOptions, Object, ObjectId, SaveOptions, Stream, StringFormat};
use og_core::*;
use std::collections::{HashMap, HashSet};

pub const DAMAGED: &str = "This PDF could not be read. It may be damaged; try the Repair PDF tool first.";
pub const LOCKED: &str = "This PDF is password protected. Unlock it first with the Unlock PDF tool, then try again.";
/// No single stream may unpack to more than this.
pub const MAX_STREAM: usize = 512 << 20;

/// lopdf's errors in plain words: `.e()?`.
pub trait Plain<T> { fn e(self) -> Result<T>; }
impl<T> Plain<T> for std::result::Result<T, lopdf::Error> { fn e(self) -> Result<T> { self.map_err(|_| Error::new("Part of this PDF is missing or damaged. Try the Repair PDF tool first.")) } }
pub fn open(bytes: &[u8]) -> Result<Document> { open_with(bytes, None) }
pub fn open_with(bytes: &[u8], password: Option<&str>) -> Result<Document> {
    let o = LoadOptions { password: password.map(String::from), max_decompressed_size: Some(MAX_STREAM), ..Default::default() };
    let d = Document::load_mem_with_options(bytes, o).map_err(|e| match e { lopdf::Error::Decryption(_) | lopdf::Error::InvalidPassword => Error::coded("password", LOCKED), _ => Error::new(DAMAGED) })?;
    if d.is_encrypted() { return Err(Error::coded("password", LOCKED)); }
    if d.catalog().is_err() || d.page_iter().next().is_none() { bail!("{DAMAGED}"); }
    Ok(d)
}
/// Write one clean version: nothing that is no longer used, packed the modern way.
pub fn save(d: &mut Document) -> Result<Vec<u8>> {
    let mut t = Dictionary::new(); for k in ["Root", "Info", "ID"] { if let Ok(v) = d.trailer.get(k.as_bytes()) { t.set(k, v.clone()); } } d.trailer = t;
    d.prune_objects();
    d.objects.retain(|_, o| !matches!(o.type_name(), Ok(n) if n == b"ObjStm" || n == b"XRef"));
    for o in d.objects.values_mut() { if let Object::Stream(s) = o { if !s.dict.has(b"Filter") && s.content.len() > 64 && !s.dict.has_type(b"Metadata") { let _ = s.compress(); } } }
    d.max_id = d.objects.keys().map(|k| k.0).max().unwrap_or(0);
    let mut out = Vec::new(); d.save_with_options(&mut out, SaveOptions { use_object_streams: true, use_xref_streams: true, ..Default::default() })?; Ok(out)
}
/// The object itself, following references (never in circles).
pub fn look<'a>(d: &'a Document, o: &'a Object) -> &'a Object { d.dereference(o).map(|x| x.1).unwrap_or(&Object::Null) }
pub fn get<'a>(d: &'a Document, dict: &'a Dictionary, k: &str) -> Option<&'a Object> { let v = look(d, dict.get(k.as_bytes()).ok()?); if v.is_null() { None } else { Some(v) } }
pub fn dict_of(o: &Object) -> Option<&Dictionary> { match o { Object::Dictionary(d) => Some(d), Object::Stream(s) => Some(&s.dict), _ => None } }
pub fn get_dict<'a>(d: &'a Document, dict: &'a Dictionary, k: &str) -> Option<&'a Dictionary> { get(d, dict, k).and_then(dict_of) }
pub fn get_arr<'a>(d: &'a Document, dict: &'a Dictionary, k: &str) -> Option<&'a Vec<Object>> { get(d, dict, k).and_then(|o| o.as_array().ok()) }
pub fn get_name(d: &Document, dict: &Dictionary, k: &str) -> String { get(d, dict, k).and_then(|o| o.as_name().ok()).map(lossy).unwrap_or_default() }
pub fn get_num(d: &Document, dict: &Dictionary, k: &str) -> Option<f64> { get(d, dict, k).and_then(num) }
pub fn get_text(d: &Document, dict: &Dictionary, k: &str) -> Option<String> { get(d, dict, k).and_then(text) }
pub fn num(o: &Object) -> Option<f64> { match o { Object::Integer(i) => Some(*i as f64), Object::Real(r) => Some(*r), _ => None } }
pub fn lossy(b: &[u8]) -> String { String::from_utf8_lossy(b).into_owned() }
/// A text string, whichever of the PDF encodings it is in.
pub fn text(o: &Object) -> Option<String> {
    let b = o.as_str().ok()?;
    if b.starts_with(&[0xFF, 0xFE]) { let u: Vec<u16> = b[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect(); return Some(String::from_utf16_lossy(&u)); }
    if b.starts_with(&[0xFE, 0xFF]) { let u: Vec<u16> = b[2..].chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect(); return Some(String::from_utf16_lossy(&u)); }
    Some(lopdf::decode_text_string(o).unwrap_or_else(|_| b.iter().map(|c| *c as char).collect()))
}
pub fn text_obj(s: &str) -> Object { if s.bytes().all(|b| (0x20..0x7f).contains(&b)) { return Object::String(s.as_bytes().to_vec(), StringFormat::Literal); } let mut b = vec![0xFE, 0xFF]; for u in s.encode_utf16() { b.extend(u.to_be_bytes()); } Object::String(b, StringFormat::Hexadecimal) }
pub fn name(s: &str) -> Object { Object::Name(s.as_bytes().to_vec()) }
pub fn real(v: f64) -> Object { let v = if v.is_finite() { (v * 1e5).round() / 1e5 } else { 0.0 }; if v.fract() == 0.0 && v.abs() < 1e9 { Object::Integer(v as i64) } else { Object::Real(v) } }
pub fn reals(v: &[f64]) -> Object { Object::Array(v.iter().map(|x| real(*x)).collect()) }
/// A number in a content stream.
pub fn n(v: f64) -> String { if !v.is_finite() { return "0".into(); } let s = format!("{v:.4}"); let s = s.trim_end_matches('0').trim_end_matches('.'); if s.is_empty() || s == "-0" { "0".into() } else { s.into() } }

/// `D:20240131120000+10'00'` as ISO 8601, for the screen to show in the person's own time.
pub fn pdf_date(s: &str) -> Option<String> {
    let s = s.trim().trim_start_matches("D:"); let dg: String = s.chars().take_while(|c| c.is_ascii_digit()).take(14).collect(); if dg.len() < 4 { return None; }
    let g = |a: usize, def: u32| dg.get(a..a + 2).and_then(|x| x.parse().ok()).unwrap_or(def); let (mo, da, h, mi, se) = (g(4, 1), g(6, 1), g(8, 0), g(10, 0), g(12, 0));
    if !(1..=12).contains(&mo) || !(1..=31).contains(&da) || h > 23 || mi > 59 || se > 59 { return None; }
    let z = &s[dg.len()..]; let zone = match z.chars().next() { Some(c @ ('+' | '-')) => { let q: String = z[1..].chars().filter(|c| c.is_ascii_digit()).collect(); format!("{c}{:0>2}:{:0>2}", q.get(..2).unwrap_or("00"), q.get(2..4).unwrap_or("00")) } _ => "Z".into() };
    Some(format!("{}-{mo:02}-{da:02}T{h:02}:{mi:02}:{se:02}{zone}", &dg[..4]))
}
/// Now, in UTC, as a PDF date.
pub fn now() -> Object {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0); let (days, s) = (t.div_euclid(86400), t.rem_euclid(86400));
    let z = days + 719468; let era = z.div_euclid(146097); let doe = z.rem_euclid(146097); let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365; let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); let mp = (5 * doy + 2) / 153; let d = doy - (153 * mp + 2) / 5 + 1; let m = if mp < 10 { mp + 3 } else { mp - 9 }; let y = yoe + era * 400 + (m <= 2) as i64;
    Object::string_literal(format!("D:{y:04}{m:02}{d:02}{:02}{:02}{:02}Z", s / 3600, s / 60 % 60, s % 60))
}

/* ---------- pages ---------- */
/// A page setting that may be kept higher up in the page tree (Resources, MediaBox, CropBox, Rotate).
pub fn inherited<'a>(d: &'a Document, page: ObjectId, k: &str) -> Option<&'a Object> {
    let mut id = page; let mut seen = HashSet::new();
    while seen.insert(id) { let p = d.get_dictionary(id).ok()?; if let Some(v) = get(d, p, k) { return Some(v); } id = p.get(b"Parent").ok()?.as_reference().ok()?; } None
}
fn rect(d: &Document, o: &Object) -> Option<[f64; 4]> { let a = o.as_array().ok()?; if a.len() < 4 { return None; } let v: Vec<f64> = a.iter().take(4).filter_map(|x| num(look(d, x))).collect(); if v.len() < 4 { return None; } Some([v[0].min(v[2]), v[1].min(v[3]), v[0].max(v[2]), v[1].max(v[3])]) }
pub fn rect_in(d: &Document, dict: &Dictionary, k: &str) -> Option<[f64; 4]> { rect(d, get(d, dict, k)?) }
#[derive(Clone, Copy, Debug)]
pub struct PageBox { pub media: [f64; 4], pub view: [f64; 4], pub rot: i64, pub unit: f64 }
pub fn page_box(d: &Document, page: ObjectId) -> PageBox {
    let media = inherited(d, page, "MediaBox").and_then(|o| rect(d, o)).filter(|r| r[2] - r[0] > 0.0 && r[3] - r[1] > 0.0).unwrap_or([0.0, 0.0, 612.0, 792.0]); let crop = inherited(d, page, "CropBox").and_then(|o| rect(d, o)).unwrap_or(media);
    let v = [media[0].max(crop[0]), media[1].max(crop[1]), media[2].min(crop[2]), media[3].min(crop[3])]; let view = if v[2] - v[0] > 0.0 && v[3] - v[1] > 0.0 { v } else { media };
    let r = inherited(d, page, "Rotate").and_then(num).unwrap_or(0.0) as i64; let rot = if r % 90 == 0 { r.rem_euclid(360) } else { 0 };
    let unit = d.get_dictionary(page).ok().and_then(|p| get_num(d, p, "UserUnit")).filter(|u| *u > 0.0).unwrap_or(1.0);
    PageBox { media, view, rot, unit }
}
pub type M = [f64; 6];
pub fn apply(m: M, x: f64, y: f64) -> (f64, f64) { (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]) }
pub fn bbox_of(m: M, r: [f64; 4]) -> [f64; 4] { let p = [apply(m, r[0], r[1]), apply(m, r[2], r[1]), apply(m, r[0], r[3]), apply(m, r[2], r[3])]; [p.iter().map(|p| p.0).fold(f64::MAX, f64::min), p.iter().map(|p| p.1).fold(f64::MAX, f64::min), p.iter().map(|p| p.0).fold(f64::MIN, f64::max), p.iter().map(|p| p.1).fold(f64::MIN, f64::max)] }
impl PageBox {
    /// Width and height in points. `turned`: as the page is shown, or as it was written.
    pub fn size(&self, turned: bool) -> (f64, f64) { let (w, h) = ((self.view[2] - self.view[0]) * self.unit, (self.view[3] - self.view[1]) * self.unit); if turned && self.rot % 180 != 0 { (h, w) } else { (w, h) } }
    /// From an upright frame (points, origin at the bottom left of the page as it is shown, y up) to the page's own units.
    pub fn frame(&self, turned: bool) -> M {
        let u = 1.0 / self.unit; let v = self.view;
        match if turned { self.rot } else { 0 } { 90 => [0.0, u, -u, 0.0, v[2], v[1]], 180 => [-u, 0.0, 0.0, -u, v[2], v[3]], 270 => [0.0, -u, u, 0.0, v[0], v[3]], _ => [u, 0.0, 0.0, u, v[0], v[1]] }
    }
}
pub fn page_ids(d: &Document) -> Vec<ObjectId> { d.page_iter().collect() }

/// The page's Resources as its own copy, with this kind's entries copied too, so changing them touches no other page.
pub fn add_resource(d: &mut Document, page: ObjectId, kind: &str, base: &str, value: Object) -> Result<String> {
    let mut res = inherited(d, page, "Resources").and_then(dict_of).cloned().unwrap_or_default();
    let mut sub = get_dict(d, &res, kind).cloned().unwrap_or_default();
    let key = (0..).map(|i| format!("{base}{i}")).find(|k| !sub.has(k.as_bytes())).unwrap();
    sub.set(key.as_str(), value); res.set(kind, Object::Dictionary(sub)); d.get_dictionary_mut(page).e()?.set("Resources", Object::Dictionary(res)); Ok(key)
}
/// The unpacked content of a stream. Falls back to the raw bytes when it has no filter.
pub fn plain(s: &Stream) -> Option<Vec<u8>> { if !s.dict.has(b"Filter") { return Some(s.content.clone()); } s.decompressed_content_with_limit(MAX_STREAM).ok() }
/// All of a page's drawing instructions, joined. None when any part can't be unpacked.
pub fn page_content(d: &Document, page: ObjectId) -> Option<Vec<u8>> {
    let mut out = Vec::new(); let p = d.get_dictionary(page).ok()?;
    match get(d, p, "Contents") { None => {} Some(Object::Stream(s)) => out = plain(s)?, Some(Object::Array(a)) => for o in a { if let Object::Stream(s) = look(d, o) { out.extend(plain(s)?); out.push(b'\n'); } }, _ => {} } Some(out)
}
/// Draw `ops` on top of the page, safe from whatever state the page's own instructions leave behind.
pub fn append_content(d: &mut Document, page: ObjectId, ops: &str) -> Result<()> {
    // How many saved states the page leaves open (or closes too often).
    let (mut depth, mut low) = (0i64, 0i64); let mut open_text = false; if let Some(c) = page_content(d, page) { for o in Ops::new(&c) { match o.op(&c) { b"q" => depth += 1, b"Q" => { depth -= 1; low = low.min(depth); } b"BT" => open_text = true, b"ET" => open_text = false, _ => {} } } }
    let pre = d.add_object(Stream::new(Dictionary::new(), "q\n".repeat((1 - low) as usize).into_bytes()));
    let mut end = String::from("\n"); if open_text { end.push_str("ET\n"); } end.push_str(&"Q\n".repeat((depth - low + 1).clamp(1, 4096) as usize)); end.push_str(ops);
    let post = d.add_object(Stream::new(Dictionary::new(), end.into_bytes()));
    let mut list = vec![Object::Reference(pre)]; let p = d.get_dictionary(page).e()?;
    match p.get(b"Contents") { Ok(Object::Array(a)) => list.extend(a.iter().cloned()), Ok(r @ Object::Reference(id)) => match d.get_object(*id) { Ok(Object::Array(a)) => list.extend(a.iter().cloned()), Ok(Object::Stream(_)) => list.push(r.clone()), _ => {} }, _ => {} }
    list.push(Object::Reference(post)); d.get_dictionary_mut(page).e()?.set("Contents", Object::Array(list)); Ok(())
}
/// Put a finished drawing (a form XObject) on top of a page.
pub fn stamp(d: &mut Document, page: ObjectId, form: ObjectId, m: M) -> Result<()> {
    let k = add_resource(d, page, "XObject", "OgX", Object::Reference(form))?; append_content(d, page, &format!("q {} cm /{k} Do Q\n", m.iter().map(|v| n(*v)).collect::<Vec<_>>().join(" ")))
}
pub fn jpeg_xobject(jpg: Vec<u8>, w: u32, h: u32, comps: u8) -> Stream {
    let mut s = Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Image", "Width" => w as i64, "Height" => h as i64, "BitsPerComponent" => 8, "ColorSpace" => name(match comps { 1 => "DeviceGray", 4 => "DeviceCMYK", _ => "DeviceRGB" }), "Filter" => "DCTDecode" }, jpg).with_compression(false);
    if comps == 4 { s.dict.set("Decode", reals(&[1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0])); } s
}

/* ---------- content streams ---------- */
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tok { Num, Name, Str, Hex, Open, Close, DictOpen, DictClose, Op }
/// One instruction: the byte range from its first operand to its end, and its tokens (the last one is the operator).
pub struct Instr { pub start: usize, pub end: usize, pub toks: Vec<(Tok, usize, usize)> }
impl Instr {
    pub fn op<'a>(&self, c: &'a [u8]) -> &'a [u8] { match self.toks.last() { Some((Tok::Op, a, b)) => &c[*a..*b], _ => b"" } }
    pub fn args(&self) -> &[(Tok, usize, usize)] { &self.toks[..self.toks.len().saturating_sub(1)] }
    pub fn arg<'a>(&self, c: &'a [u8], i: usize) -> Option<(Tok, &'a [u8])> { self.args().get(i).map(|(t, a, b)| (*t, &c[*a..*b])) }
}
/// Reads instructions one at a time and never fails: junk is skipped.
pub struct Ops<'a> { c: &'a [u8], i: usize }
fn ws(b: u8) -> bool { matches!(b, 0 | 9 | 10 | 12 | 13 | 32) }
fn delim(b: u8) -> bool { matches!(b, b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%') }
impl<'a> Ops<'a> {
    pub fn new(c: &'a [u8]) -> Self { Ops { c, i: 0 } }
    fn token(&mut self) -> Option<(Tok, usize, usize)> {
        let c = self.c;
        loop {
            while self.i < c.len() && ws(c[self.i]) { self.i += 1; } if self.i >= c.len() { return None; } let a = self.i;
            match c[a] {
                b'%' => { while self.i < c.len() && c[self.i] != b'\n' && c[self.i] != b'\r' { self.i += 1; } }
                b'(' => { let mut depth = 0; while self.i < c.len() { match c[self.i] { b'\\' => self.i += 1, b'(' => depth += 1, b')' => { depth -= 1; if depth == 0 { self.i += 1; break; } } _ => {} } self.i += 1; } self.i = self.i.min(c.len()); return Some((Tok::Str, a, self.i)); }
                b'<' if c.get(a + 1) == Some(&b'<') => { self.i += 2; return Some((Tok::DictOpen, a, self.i)); }
                b'<' => { while self.i < c.len() && c[self.i] != b'>' { self.i += 1; } self.i = (self.i + 1).min(c.len()); return Some((Tok::Hex, a, self.i)); }
                b'>' if c.get(a + 1) == Some(&b'>') => { self.i += 2; return Some((Tok::DictClose, a, self.i)); }
                b'[' => { self.i += 1; return Some((Tok::Open, a, self.i)); } b']' => { self.i += 1; return Some((Tok::Close, a, self.i)); }
                b'/' => { self.i += 1; while self.i < c.len() && !ws(c[self.i]) && !delim(c[self.i]) { self.i += 1; } return Some((Tok::Name, a, self.i)); }
                b')' | b'>' | b'{' | b'}' => self.i += 1,
                _ => { while self.i < c.len() && !ws(c[self.i]) && !delim(c[self.i]) { self.i += 1; } let w = &c[a..self.i]; let is_num = w.iter().all(|b| b.is_ascii_digit() || matches!(b, b'+' | b'-' | b'.')) && w.iter().any(|b| b.is_ascii_digit()); return Some((if is_num { Tok::Num } else { Tok::Op }, a, self.i)); }
            }
        }
    }
}
impl Iterator for Ops<'_> {
    type Item = Instr;
    fn next(&mut self) -> Option<Instr> {
        let mut toks = Vec::new(); let mut nest = 0i32;
        loop {
            let t = self.token()?; match t.0 { Tok::DictOpen | Tok::Open => nest += 1, Tok::DictClose | Tok::Close => nest -= 1, _ => {} }
            // true, false and null are values, and so is anything inside brackets
            let w = &self.c[t.1..t.2]; if t.0 == Tok::Op && (nest > 0 && w != b"BT" && w != b"ET" && w != b"EMC" || matches!(w, b"true" | b"false" | b"null")) { toks.push((Tok::Num, t.1, t.2)); continue; }
            let is_op = t.0 == Tok::Op; toks.push(t); if toks.len() > 200_000 { toks.clear(); }
            if is_op {
                if w == b"BI" { // inline picture: skip to EI, past its data
                    let c = self.c; let mut k = self.i; while k + 2 <= c.len() && !(&c[k..k + 2] == b"ID" && ws(c[k.saturating_sub(1)]) && c.get(k + 2).is_none_or(|b| ws(*b))) { k += 1; } k += 3;
                    while k + 2 <= c.len() && !(&c[k..k + 2] == b"EI" && ws(c[k - 1]) && c.get(k + 2).is_none_or(|b| ws(*b)) && c[k + 2..c.len().min(k + 12)].iter().all(|b| ws(*b) || (0x20..0x7f).contains(b))) { k += 1; } self.i = (k + 2).min(c.len()); toks.last_mut().unwrap().2 = t.2; return Some(Instr { start: toks[0].1, end: self.i, toks });
                }
                return Some(Instr { start: toks[0].1, end: self.i, toks });
            }
        }
    }
}
/// The bytes of a (string) or <hex> token.
pub fn str_bytes(t: Tok, w: &[u8]) -> Vec<u8> {
    if t == Tok::Hex { let h: Vec<u8> = w.iter().filter_map(|b| (*b as char).to_digit(16).map(|d| d as u8)).collect(); return h.chunks(2).map(|p| p[0] << 4 | p.get(1).copied().unwrap_or(0)).collect(); }
    let w = &w[1..w.len().max(2) - 1]; let mut o = Vec::with_capacity(w.len()); let mut i = 0;
    while i < w.len() { if w[i] != b'\\' { o.push(w[i]); i += 1; continue; } i += 1; let Some(&e) = w.get(i) else { break }; i += 1;
        match e { b'n' => o.push(b'\n'), b'r' => o.push(b'\r'), b't' => o.push(b'\t'), b'b' => o.push(8), b'f' => o.push(12), b'\r' => { if w.get(i) == Some(&b'\n') { i += 1; } } b'\n' => {}
            b'0'..=b'7' => { let mut v = (e - b'0') as u32; for _ in 0..2 { match w.get(i) { Some(c @ b'0'..=b'7') => { v = v * 8 + (c - b'0') as u32; i += 1; } _ => break } } o.push(v as u8); } c => o.push(c) } }
    o
}
/// `/A#20B` as `A B`.
pub fn name_of(w: &[u8]) -> Vec<u8> { let w = w.strip_prefix(b"/").unwrap_or(w); let mut o = Vec::new(); let mut i = 0; while i < w.len() { if w[i] == b'#' && i + 2 < w.len() + 0 { if let Some(v) = std::str::from_utf8(&w[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) { o.push(v); i += 3; continue; } } o.push(w[i]); i += 1; } o }

/* ---------- scripts, forms and references ---------- */
fn is_script(d: &Document, a: &Dictionary) -> bool { matches!(get_name(d, a, "S").as_str(), "JavaScript" | "Launch" | "ImportData") }
/// Remove JavaScript and automatic actions (document, page, comment and form field). Returns how many were removed.
pub fn strip_scripts(d: &mut Document) -> usize {
    let mut count = 0; let root = d.trailer.get(b"Root").and_then(Object::as_reference).ok(); let pages: HashSet<ObjectId> = d.page_iter().collect();
    if let Some(root) = root {
        let (names, open_js) = { let c = d.catalog().ok(); (c.and_then(|c| c.get(b"Names").ok()).cloned(), c.and_then(|c| get_dict(d, c, "OpenAction")).is_some_and(|a| is_script(d, a))) };
        match names { Some(Object::Reference(id)) => if let Ok(nd) = d.get_dictionary_mut(id) { if nd.remove(b"JavaScript").is_some() { count += 1; } }, Some(Object::Dictionary(mut nd)) => if nd.remove(b"JavaScript").is_some() { count += 1; if let Ok(c) = d.get_dictionary_mut(root) { c.set("Names", nd); } }, _ => {} }
        if let Ok(c) = d.get_dictionary_mut(root) { if open_js && c.remove(b"OpenAction").is_some() { count += 1; } if c.remove(b"AA").is_some() { count += 1; } }
    }
    // Which actions are scripts, by object, worked out before anything changes.
    let bad: HashSet<ObjectId> = d.objects.iter().filter(|(_, o)| dict_of(o).is_some_and(|x| is_script(d, x))).map(|(k, _)| *k).collect();
    fn is_bad(o: Option<&Object>, bad: &HashSet<ObjectId>) -> bool { match o { Some(Object::Reference(r)) => bad.contains(r), Some(Object::Dictionary(a)) => a.get(b"S").and_then(Object::as_name).is_ok_and(|s| matches!(s, b"JavaScript" | b"Launch" | b"ImportData")), _ => false } }
    // Also inside dictionaries that are written in place (comments listed directly in a page's Annots, form fields and so on).
    fn walk(o: &mut Object, bad: &HashSet<ObjectId>, skip_aa: bool, depth: usize) -> usize {
        if depth > 60 { return 0; } let mut c = 0;
        match o {
            Object::Array(a) => for x in a { c += walk(x, bad, false, depth + 1); },
            Object::Dictionary(x) => { if !skip_aa && x.remove(b"AA").is_some() { c += 1; } for k in [&b"A"[..], b"Next"] { if is_bad(x.get(k).ok(), bad) { x.remove(k); c += 1; } else if let Ok(Object::Array(l)) = x.get_mut(k) { let n = l.len(); l.retain(|v| !is_bad(Some(v), bad)); c += n - l.len(); } } for (_, v) in x.iter_mut() { c += walk(v, bad, false, depth + 1); } }
            _ => {}
        } c
    }
    let _ = pages; for (_, o) in d.objects.iter_mut() { if !matches!(o, Object::Stream(_)) { count += walk(o, &bad, false, 0); } } count
}
/// The interactive form: (id of its dictionary or None when written in the catalog, the dictionary).
pub fn acroform(d: &Document) -> Option<&Dictionary> { get_dict(d, d.catalog().ok()?, "AcroForm") }
pub fn set_acroform(d: &mut Document, f: Option<Dictionary>) { let id = d.catalog().ok().and_then(|c| c.get(b"AcroForm").ok()).and_then(|o| o.as_reference().ok()); match (id, f) { (Some(id), Some(f)) => { d.objects.insert(id, Object::Dictionary(f)); } (_, Some(f)) => { if let Ok(c) = d.catalog_mut() { c.set("AcroForm", f); } } (_, None) => { if let Ok(c) = d.catalog_mut() { c.remove(b"AcroForm"); } } } }
/// Take form fields off the form when all their boxes on the pages are gone.
pub fn drop_widgets(d: &mut Document, gone: &HashSet<ObjectId>) {
    if gone.is_empty() { return; } let Some(form) = acroform(d).cloned() else { return };
    // returns false when nothing is left of the field
    fn keep(d: &mut Document, id: ObjectId, gone: &HashSet<ObjectId>, seen: &mut HashSet<ObjectId>) -> bool {
        if gone.contains(&id) { return false; } if !seen.insert(id) { return true; } let Ok(f) = d.get_dictionary(id) else { return true }; let Some(kids) = get_arr(d, f, "Kids").cloned() else { return true };
        let left: Vec<Object> = kids.iter().filter(|k| k.as_reference().map_or(true, |r| keep(d, r, gone, seen))).cloned().collect(); if left.is_empty() && !kids.is_empty() { return false; }
        if left.len() != kids.len() { if let Ok(f) = d.get_dictionary_mut(id) { f.set("Kids", left); } } true
    }
    let fields = get_arr(d, &form, "Fields").cloned().unwrap_or_default(); let mut seen = HashSet::new(); let left: Vec<Object> = fields.iter().filter(|f| f.as_reference().map_or(true, |r| keep(d, r, gone, &mut seen))).cloned().collect();
    if left.is_empty() { set_acroform(d, None); } else { let mut form = form; form.set("Fields", left); form.remove(b"CO"); form.remove(b"XFA"); set_acroform(d, Some(form)); }
}
pub fn annot_refs(d: &Document, page: ObjectId) -> Vec<Object> { d.get_dictionary(page).ok().and_then(|p| get_arr(d, p, "Annots")).cloned().unwrap_or_default() }
/// Point every reference to these objects at nothing, so what they held can go.
pub fn forget(d: &mut Document, gone: &HashSet<ObjectId>) {
    fn walk(o: &mut Object, gone: &HashSet<ObjectId>, depth: usize) { if depth > 100 { return; } match o { Object::Reference(r) if gone.contains(r) => *o = Object::Null, Object::Array(a) => for x in a { walk(x, gone, depth + 1); }, Object::Dictionary(x) => for (_, v) in x.iter_mut() { walk(v, gone, depth + 1); }, Object::Stream(s) => for (_, v) in s.dict.iter_mut() { walk(v, gone, depth + 1); }, _ => {} } }
    if gone.is_empty() { return; } for (_, o) in d.objects.iter_mut() { walk(o, gone, 0); } let mut t = Object::Dictionary(std::mem::take(&mut d.trailer)); walk(&mut t, gone, 0); if let Object::Dictionary(t) = t { d.trailer = t; }
}
/// The tagged-reading tree repeats the words of the pages, so it goes when page content is taken out.
pub fn drop_structure(d: &mut Document) { if let Ok(c) = d.catalog_mut() { c.remove(b"StructTreeRoot"); c.remove(b"MarkInfo"); } let ids = page_ids(d); for p in ids { if let Ok(p) = d.get_dictionary_mut(p) { p.remove(b"StructParents"); } } }
/// Every leaf of a name tree: (name, value).
pub fn name_tree(d: &Document, root: &Dictionary) -> Vec<(String, Object)> {
    fn go(d: &Document, n: &Dictionary, out: &mut Vec<(String, Object)>, depth: usize) { if depth > 30 || out.len() > 100_000 { return; } if let Some(a) = get_arr(d, n, "Names") { for p in a.chunks_exact(2) { out.push((text(look(d, &p[0])).unwrap_or_default(), p[1].clone())); } } if let Some(k) = get_arr(d, n, "Kids") { for x in k { if let Some(x) = dict_of(look(d, x)) { go(d, x, out, depth + 1); } } } }
    let mut out = vec![]; go(d, root, &mut out, 0); out
}
/// All form fields that hold a value of their own: (full name, id, dictionary with inherited FT, Ff, V, DA, Q, MaxLen, Opt filled in).
pub struct Field { pub name: String, pub id: Option<ObjectId>, pub dict: Dictionary, pub widgets: Vec<Object> }
pub fn fields(d: &Document) -> Vec<Field> {
    const KEYS: [&str; 9] = ["FT", "Ff", "V", "DA", "Q", "MaxLen", "Opt", "DV", "I"];
    fn go(d: &Document, o: &Object, parent: &Dictionary, prefix: &str, out: &mut Vec<Field>, seen: &mut HashSet<ObjectId>, depth: usize) {
        if depth > 50 || out.len() > 100_000 { return; } let id = o.as_reference().ok(); if let Some(i) = id { if !seen.insert(i) { return; } } let Some(f) = dict_of(look(d, o)) else { return };
        let mut all = parent.clone(); for k in KEYS { if let Ok(v) = f.get(k.as_bytes()) { all.set(k, v.clone()); } }
        let t = get_text(d, f, "T"); let nm = match &t { Some(t) if prefix.is_empty() => t.clone(), Some(t) => format!("{prefix}.{t}"), None => prefix.to_string() };
        let kids = get_arr(d, f, "Kids").cloned().unwrap_or_default(); let is_field = |k: &Object| dict_of(look(d, k)).is_some_and(|k| k.has(b"T") || k.has(b"Kids"));
        if kids.iter().any(is_field) { for k in &kids { go(d, k, &all, &nm, out, seen, depth + 1); } }
        else { let mut dict = f.clone(); for (k, v) in all.iter() { dict.set(k.clone(), v.clone()); } let widgets = if kids.is_empty() { vec![o.clone()] } else { kids }; out.push(Field { name: nm, id, dict, widgets }); }
    }
    let mut out = vec![]; let mut seen = HashSet::new(); if let Some(f) = acroform(d) { let base: Dictionary = ["DA", "Q"].iter().filter_map(|k| f.get(k.as_bytes()).ok().map(|v| (k.as_bytes().to_vec(), v.clone()))).collect::<HashMap<_, _>>().into_iter().collect(); for o in get_arr(d, f, "Fields").cloned().unwrap_or_default() { go(d, &o, &base, "", &mut out, &mut seen, 0); } } out
}
