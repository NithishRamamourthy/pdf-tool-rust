//! Reading PDFs whose structure is broken: a tolerant object reader that ignores the cross-reference table,
//! finds every object in the file, and puts a page tree back together from what is left.
use crate::doc::*;
use lopdf::{xref::XrefEntry, Dictionary, Document, Object, Stream, StringFormat};
use memchr::memmem;
use og_core::{Error, Result};
use std::collections::{BTreeMap, HashMap, HashSet};

const DEPTH: usize = 100;
fn is_ws(c: u8) -> bool { matches!(c, 0 | 9 | 10 | 12 | 13 | 32) }
fn is_delim(c: u8) -> bool { b"()<>[]{}/%".contains(&c) }

/// Reads PDF objects from bytes, accepting damage: missing brackets, cut-off strings, stray words.
pub struct Reader<'a> { pub b: &'a [u8], pub i: usize }
impl<'a> Reader<'a> {
    pub fn new(b: &'a [u8], i: usize) -> Self { Reader { b, i } }
    fn at(&self, o: usize) -> u8 { *self.b.get(self.i + o).unwrap_or(&0) }
    pub fn ws(&mut self) { while self.i < self.b.len() { let c = self.b[self.i]; if is_ws(c) { self.i += 1 } else if c == b'%' { while self.i < self.b.len() && self.b[self.i] != 10 && self.b[self.i] != 13 { self.i += 1 } } else { break } } }
    fn word(&self) -> &'a [u8] { let mut j = self.i; while j < self.b.len() && !is_ws(self.b[j]) && !is_delim(self.b[j]) { j += 1 } &self.b[self.i..j] }
    fn uint(&mut self) -> Option<u64> { let s = self.i; while self.i < self.b.len() && self.b[self.i].is_ascii_digit() && self.i - s < 12 { self.i += 1 } if self.i == s { None } else { std::str::from_utf8(&self.b[s..self.i]).ok()?.parse().ok() } }
    fn name(&mut self) -> Vec<u8> {
        self.i += 1; let w = self.word(); self.i += w.len(); let mut out = Vec::with_capacity(w.len()); let mut k = 0; let hex = |c: u8| (c as char).to_digit(16);
        while k < w.len() { if w[k] == b'#' && k + 2 < w.len() && hex(w[k + 1]).is_some() && hex(w[k + 2]).is_some() { out.push((hex(w[k + 1]).unwrap() * 16 + hex(w[k + 2]).unwrap()) as u8); k += 3 } else { out.push(w[k]); k += 1 } } out
    }
    fn text(&mut self) -> Vec<u8> {
        // A string that swallows the end of its object has lost its closing bracket.
        let from = self.i; let out = self.text_raw(); let to = self.i.min(self.b.len()); self.i = to; if let Some(p) = memmem::find(&self.b[from..to], b"endobj") { let mut r = Reader::new(&self.b[..from + p], from); let t = r.text_raw(); self.i = from + p; return t; } out
    }
    fn text_raw(&mut self) -> Vec<u8> {
        self.i += 1; let mut out = vec![]; let mut open = 1;
        while self.i < self.b.len() { let c = self.b[self.i]; self.i += 1; match c {
            b'(' => { open += 1; out.push(c) } b')' => { open -= 1; if open == 0 { break; } out.push(c) }
            b'\\' => { let e = self.at(0); self.i += 1; match e { b'n' => out.push(10), b'r' => out.push(13), b't' => out.push(9), b'b' => out.push(8), b'f' => out.push(12), 13 => { if self.at(0) == 10 { self.i += 1 } } 10 => {}
                b'0'..=b'7' => { let mut v = (e - b'0') as u32; for _ in 0..2 { let d = self.at(0); if (b'0'..=b'7').contains(&d) { v = v * 8 + (d - b'0') as u32; self.i += 1 } else { break } } out.push(v as u8) } _ => out.push(e) } }
            13 => { out.push(10); if self.at(0) == 10 { self.i += 1 } } _ => out.push(c) } } out
    }
    fn hex(&mut self) -> Vec<u8> { self.i += 1; let mut out = vec![]; let mut hi = None; while self.i < self.b.len() { let c = self.b[self.i]; self.i += 1; if c == b'>' { break; } if let Some(d) = (c as char).to_digit(16) { match hi.take() { None => hi = Some(d), Some(h) => out.push((h * 16 + d) as u8) } } else if !is_ws(c) { self.i -= 1; break; } } if let Some(h) = hi { out.push((h * 16) as u8) } out }
    /// One object. None at a word that is not one (`endobj`, `stream`) or at the end.
    pub fn object(&mut self, depth: usize) -> Option<Object> {
        self.ws(); if self.i >= self.b.len() || depth > DEPTH { return None; }
        match self.b[self.i] {
            b'/' => Some(Object::Name(self.name())), b'(' => Some(Object::String(self.text(), StringFormat::Literal)),
            b'<' if self.at(1) == b'<' => { self.i += 2; Some(Object::Dictionary(self.dict(depth))) } b'<' => Some(Object::String(self.hex(), StringFormat::Hexadecimal)),
            b'[' => { self.i += 1; let mut a = vec![]; loop { self.ws(); if self.i >= self.b.len() { break; } let c = self.b[self.i]; if c == b']' { self.i += 1; break; } if c == b'>' { break; } match self.object(depth + 1) { Some(o) => a.push(o), None => { let w = self.word(); if w.is_empty() { self.i += 1 } else if matches!(w, b"endobj" | b"stream" | b"endstream" | b"obj") { break } else { self.i += w.len() } } } } Some(Object::Array(a)) }
            b'0'..=b'9' | b'+' | b'-' | b'.' => { let s = self.i; if self.b[s].is_ascii_digit() { if let Some(n) = self.uint() { let mut r = Reader::new(self.b, self.i); if is_ws(r.at(0)) { r.ws(); if let Some(g) = r.uint() { if is_ws(r.at(0)) { r.ws(); if r.word() == b"R" && n <= u32::MAX as u64 && g <= u16::MAX as u64 { self.i = r.i + 1; return Some(Object::Reference((n as u32, g as u16))); } } } } } self.i = s; }
                let w = self.word(); self.i += w.len(); Some(number(w)) }
            _ => { let w = self.word(); let o = match w { b"true" => Object::Boolean(true), b"false" => Object::Boolean(false), b"null" => Object::Null, _ => return None }; self.i += w.len(); Some(o) }
        }
    }
    fn dict(&mut self, depth: usize) -> Dictionary {
        let mut d = Dictionary::new();
        loop { self.ws(); if self.i >= self.b.len() { break; } let c = self.b[self.i]; if c == b'>' { self.i += 1; if self.at(0) == b'>' { self.i += 1 } break; }
            if c != b'/' { let w = self.word(); if matches!(w, b"endobj" | b"stream" | b"endstream" | b"obj") { break; } if self.object(depth + 1).is_none() { self.i += w.len().max(1) } continue; }
            let k = self.name(); self.ws(); if self.at(0) == b'>' && self.at(1) == b'>' { d.set(k, Object::Null); continue; } match self.object(depth + 1) { Some(v) => d.set(k, v), None => { d.set(k, Object::Null); if matches!(self.word(), b"endobj" | b"stream" | b"endstream") { break; } } } } d
    }
}
fn number(w: &[u8]) -> Object {
    let s: String = w.iter().map(|c| *c as char).collect(); if let Ok(i) = s.trim_start_matches('+').parse::<i64>() { return Object::Integer(i); } if let Ok(f) = s.parse::<f64>() { if f.is_finite() && !s.contains(['e', 'E', 'n', 'N']) { return Object::Real(f); } }
    // "--5", "1.2.3", "12-3": take what makes sense.
    let neg = s.starts_with('-'); let t: String = { let mut dot = false; s.trim_start_matches(['+', '-']).chars().take_while(|c| c.is_ascii_digit() || (*c == '.' && !std::mem::replace(&mut dot, true))).collect() }; let v = t.parse::<f64>().unwrap_or(0.0); Object::Real(if neg { -v } else { v })
}

struct Found { id: Id, pos: usize, obj: Object }
/// Every `n g obj` in the file, in file order. Stream contents are skipped, so nothing inside them counts.
fn scan(b: &[u8], problems: &mut usize) -> Vec<Found> {
    let finder = memmem::Finder::new(b"obj"); let mut out: Vec<Found> = vec![]; let mut from = 0; let heads: HashMap<Id, usize> = headers(b).into_iter().map(|(id, _, after)| (id, after)).collect();
    while let Some(k) = finder.find(&b[from.min(b.len())..]) { let p = from + k; from = p + 3; let Some((id, start)) = header_before(b, p) else { continue }; if b.get(p + 3).is_some_and(|c| !is_ws(*c) && !is_delim(*c) && !c.is_ascii_digit() && !matches!(c, b'-' | b'+' | b't' | b'f' | b'n')) { continue; }
        let mut r = Reader::new(b, p + 3); let Some(o) = r.object(0) else { continue }; r.ws();
        let obj = match o { Object::Dictionary(d) if b[r.i..].starts_with(b"stream") => { let (s, end, ok) = stream(b, d, r.i + 6, &heads); if !ok { *problems += 1 } r.i = end; Object::Stream(s) } o => { let w = b.get(r.i..(r.i + 6).min(b.len())).unwrap_or(b""); if w != b"endobj" { *problems += 1 } o } };
        from = r.i.max(from); out.push(Found { id, pos: start, obj }); }
    out
}
/// Reads "12 0 " backwards from just before "obj".
fn header_before(b: &[u8], p: usize) -> Option<(Id, usize)> {
    let mut i = p; let back = |i: &mut usize, f: fn(u8) -> bool| { let s = *i; while *i > 0 && s - *i < 24 && f(b[*i - 1]) { *i -= 1 } s - *i };
    if back(&mut i, is_ws) == 0 { return None; } let e = i; if back(&mut i, |c| c.is_ascii_digit()) == 0 { return None; } let g: u16 = std::str::from_utf8(&b[i..e]).ok()?.parse().ok()?; if back(&mut i, is_ws) == 0 { return None; } let e = i; if back(&mut i, |c| c.is_ascii_digit()) == 0 { return None; } let n: u32 = std::str::from_utf8(&b[i..e]).ok()?.parse().ok()?; (n <= 8_388_607 * 2).then_some(((n, g), i))
}
fn headers(b: &[u8]) -> Vec<(Id, usize, usize)> { memmem::find_iter(b, b" obj").filter_map(|p| header_before(b, p + 1).map(|(id, s)| (id, s, p + 4))).collect() }
/// The stream that starts after the word `stream` at `i`: (stream, where it ends, whether it was whole).
fn stream(b: &[u8], mut d: Dictionary, mut i: usize, heads: &HashMap<Id, usize>) -> (Stream, usize, bool) {
    if b.get(i) == Some(&13) { i += 1 } if b.get(i) == Some(&10) { i += 1 }
    let len = match d.get(b"Length") { Ok(Object::Integer(n)) => Some(*n), Ok(Object::Reference(r)) => heads.get(r).and_then(|p| Reader::new(b, *p).object(0)).and_then(|o| o.as_i64().ok()), _ => None };
    if let Some(n) = len.and_then(|n| usize::try_from(n).ok()) { if let Some(end) = i.checked_add(n).filter(|e| *e <= b.len()) { let mut r = Reader::new(b, end); while r.i < b.len() && is_ws(b[r.i]) { r.i += 1 } if b[r.i..].starts_with(b"endstream") { d.set("Length", n as i64); return (Stream { dict: d, content: b[i..end].to_vec(), allows_compression: false, start_position: None }, r.i + 9, true); } } }
    let rest = &b[i.min(b.len())..]; let es = memmem::find(rest, b"endstream"); let upto = es.unwrap_or(rest.len());
    // No "endstream" before the next object starts: the end of this one was lost.
    let cut = memmem::find_iter(&rest[..upto], b"endobj").find(|p| { let mut r = Reader::new(rest, p + 6); r.ws(); let mut q = Reader::new(rest, r.i); q.uint().is_some() && is_ws(q.at(0)) && { q.ws(); q.uint().is_some() } && { q.ws(); rest[q.i.min(rest.len())..].starts_with(b"obj") } });
    let mut end = cut.unwrap_or(upto); let next = i + end + if cut.is_some() { 0 } else if es.is_some() { 9 } else { 0 }; let whole = es.is_some() && cut.is_none();
    if whole { if end > 0 && rest[end - 1] == 10 { end -= 1 } if end > 0 && rest[end - 1] == 13 { end -= 1 } }
    let c = rest[..end].to_vec(); d.set("Length", c.len() as i64); (Stream { dict: d, content: c, allows_compression: false, start_position: None }, next, whole && len.is_none())
}

/// Objects packed in an object stream, as many as can be read.
fn unpack(s: &Stream) -> Vec<(u32, Object)> {
    let Some(c) = plain(s) else { return vec![] }; let n = s.dict.get(b"N").and_then(Object::as_i64).unwrap_or(0).clamp(0, 1_000_000) as usize; let first = s.dict.get(b"First").and_then(Object::as_i64).unwrap_or(0).max(0) as usize; let mut r = Reader::new(&c, 0); let mut out = vec![];
    for _ in 0..n { r.ws(); let Some(id) = r.uint() else { break }; r.ws(); let Some(off) = r.uint() else { break }; let at = first.saturating_add(off as usize); if at >= c.len() { continue; } if let Some(o) = Reader::new(&c, at).object(0) { out.push((id as u32, o)); } } out
}
fn trailers(b: &[u8]) -> Vec<Dictionary> { memmem::find_iter(b, b"trailer").filter_map(|p| match Reader::new(b, p + 7).object(0) { Some(Object::Dictionary(d)) => Some(d), _ => None }).collect() }
pub fn trailer_has_direct_encrypt(b: &[u8]) -> bool { trailers(b).iter().any(|t| matches!(t.get(b"Encrypt"), Ok(Object::Dictionary(_)))) }

pub struct Recovered { pub pdf: Pdf, pub problems: usize }
/// Rebuild a document from its objects alone.
pub fn recover(b: &[u8], password: Option<&str>) -> Result<Recovered> {
    looks_like_pdf(b)?; let hopeless = || Error::coded("damaged", "This PDF is too damaged to open. The Repair PDF tool may still get some pages back."); let mut problems = 0;
    let start = memmem::find(b, b"%PDF").unwrap_or(0); let version = b.get(start + 5..start + 8).and_then(|v| std::str::from_utf8(v).ok()).filter(|v| v.as_bytes()[0].is_ascii_digit() && v.as_bytes()[1] == b'.').unwrap_or("1.7").to_string();
    let found = scan(b, &mut problems); if found.is_empty() { return Err(hopeless()); }
    let mut doc = Document::new(); doc.version = version; let mut order: HashMap<Id, usize> = HashMap::new(); let mut boxes: Vec<Id> = vec![]; let mut info = Dictionary::new(); let mut latest: BTreeMap<u32, u16> = BTreeMap::new();
    for f in found {
        if let Some(d) = as_dict(&f.obj) { if is_type(d, b"XRef") { for (k, v) in d.iter() { if [&b"Root"[..], b"Info", b"ID", b"Encrypt"].contains(&k.as_slice()) { info.set(k.clone(), v.clone()); } } continue; } }
        // A later copy replaces an earlier one, unless the later one came out empty.
        if matches!(f.obj, Object::Null) && doc.objects.contains_key(&f.id) { continue; }
        if let Some(g) = latest.insert(f.id.0, f.id.1) { if g != f.id.1 { doc.objects.remove(&(f.id.0, g)); } }
        if as_dict(&f.obj).is_some_and(|d| is_type(d, b"ObjStm")) { boxes.push(f.id); } order.insert(f.id, f.pos); doc.max_id = doc.max_id.max(f.id.0); doc.objects.insert(f.id, f.obj);
    }
    for t in trailers(b) { for k in [&b"Root"[..], b"Info", b"ID", b"Encrypt"] { if let Ok(v) = t.get(k) { if !matches!(v, Object::Null) { info.set(k, v.clone()); } } } }
    let mut encrypted = false;
    if let Ok(e) = info.get(b"Encrypt").cloned() {
        let id = match e { Object::Reference(id) if dict_of(&doc, id).is_some() => id, Object::Dictionary(d) => add(&mut doc, d), _ => return Err(Error::coded("damaged", "This PDF is locked and the part that holds its lock is missing, so it cannot be opened.")) };
        encrypted = true; doc.trailer.set("Encrypt", id); if let Ok(i) = info.get(b"ID") { doc.trailer.set("ID", i.clone()); }
        let need = || no_entry(password);
        let pw = if doc.authenticate_password("").is_ok() { "" } else { password.filter(|p| doc.authenticate_password(p).is_ok()).ok_or_else(need)? }.to_string(); let _ = doc.decrypt(&pw); if doc.trailer.has(b"Encrypt") { return Err(need()); }
    }
    // The newest object streams win, and objects written on their own win over packed ones.
    for id in boxes.iter().rev() { let Some(Object::Stream(s)) = doc.objects.get(id) else { continue }; let base = order.get(id).copied().unwrap_or(0); let inner = unpack(s); let n = s.dict.get(b"N").and_then(Object::as_i64).unwrap_or(0); if (inner.len() as i64) < n { problems += 1; } for (i, (n, o)) in inner.into_iter().enumerate() { if !latest.contains_key(&n) { latest.insert(n, 0); order.insert((n, 0), base + i + 1); doc.max_id = doc.max_id.max(n); doc.objects.insert((n, 0), o); } } }
    for id in boxes { doc.objects.remove(&id); }
    let is_root = |doc: &Document, id: Id| dict_of(doc, id).is_some_and(|d| d.has(b"Pages") || is_type(d, b"Catalog"));
    let root = info.get(b"Root").ok().and_then(|o| o.as_reference().ok()).filter(|r| is_root(&doc, *r)).or_else(|| { problems += 1; let mut c: Vec<(usize, Id)> = doc.objects.iter().filter(|(_, o)| as_dict(o).is_some_and(|d| is_type(d, b"Catalog"))).map(|(id, _)| (order.get(id).copied().unwrap_or(0), *id)).collect(); c.sort(); c.last().map(|x| x.1) });
    let root = root.unwrap_or_else(|| { let mut d = Dictionary::new(); d.set("Type", name("Catalog")); add(&mut doc, d) }); doc.trailer.set("Root", root);
    let inf = info.get(b"Info").ok().and_then(|o| o.as_reference().ok()).filter(|r| dict_of(&doc, *r).is_some()).or_else(|| doc.objects.iter().find(|(_, o)| matches!(o, Object::Dictionary(d) if !d.has(b"Type") && !d.has(b"S") && (d.has(b"Producer") || d.has(b"Creator")) )).map(|(id, _)| *id)); if let Some(i) = inf { doc.trailer.set("Info", i); }
    if let Ok(i) = info.get(b"ID") { doc.trailer.set("ID", i.clone()); }
    let whole = tree_is_whole(&doc); let mut pdf = Pdf { doc, pages: vec![], was_encrypted: encrypted, fixed: 0 }; pdf.settle();
    if !whole || pdf.pages.is_empty() {
        problems += 1; let have: HashSet<Id> = pdf.pages.iter().copied().collect(); let mut more: Vec<(usize, Id)> = pdf.doc.objects.iter().filter(|(id, o)| !have.contains(id) && matches!(o, Object::Dictionary(d) if is_type(d, b"Page") || (!d.has(b"Type") && d.has(b"Contents") && d.has(b"MediaBox")))).map(|(id, _)| (order.get(id).copied().unwrap_or(usize::MAX), *id)).collect(); more.sort();
        if !more.is_empty() { let mut all: Vec<(usize, Id)> = pdf.pages.iter().map(|p| (order.get(p).copied().unwrap_or(usize::MAX), *p)).collect(); let sorted = all.windows(2).all(|w| w[0].0 <= w[1].0); all.extend(more); if sorted { all.sort(); } pdf.pages = all.into_iter().map(|x| x.1).collect(); lift(&mut pdf); pdf.plant(); pdf.settle(); }
    }
    if pdf.pages.is_empty() { return Err(hopeless()); } Ok(Recovered { pdf, problems })
}
/// Pages found loose in the file still name their old parent: take from it what they should have inherited.
fn lift(pdf: &mut Pdf) {
    for p in pdf.pages.clone() { let mut d = match dict_of(&pdf.doc, p) { Some(d) => d.clone(), None => continue }; let mut up = d.get(b"Parent").ok().and_then(|o| o.as_reference().ok()); for _ in 0..32 { let Some(u) = up.and_then(|u| dict_of(&pdf.doc, u)) else { break }; for k in [&b"Resources"[..], b"MediaBox", b"CropBox", b"Rotate"] { if !d.has(k) { if let Ok(v) = u.get(k) { d.set(k, v.clone()); } } } up = u.get(b"Parent").ok().and_then(|o| o.as_reference().ok()); }
        d.set("Type", name("Page")); pdf.doc.objects.insert(p, Object::Dictionary(d)); }
}
fn tree_is_whole(doc: &Document) -> bool {
    let Some(root) = catalog_id(doc).and_then(|c| dict_of(doc, c)).and_then(|c| c.get(b"Pages").ok()).and_then(|o| o.as_reference().ok()) else { return false }; let mut stack = vec![root]; let mut seen = HashSet::new();
    while let Some(id) = stack.pop() { if !seen.insert(id) { continue; } let Some(d) = dict_of(doc, id) else { return false }; if is_type(d, b"Page") { continue; } match get(doc, d, b"Kids") { Object::Array(a) => for k in a { match k { Object::Reference(r) => stack.push(*r), Object::Dictionary(_) => {} _ => return false } }, _ if d.has(b"Contents") => {} _ => return false } } true
}

/// lopdf leaves out objects it could not read. When something in use is missing, look for it in the file itself.
/// Objects the file lists as deleted stay deleted.
pub fn fill_missing(doc: &mut Document, b: &[u8]) {
    let mut missing: HashSet<Id> = HashSet::new(); fn refs(o: &Object, f: &mut impl FnMut(Id)) { match o { Object::Reference(r) => f(*r), Object::Array(a) => a.iter().for_each(|x| refs(x, f)), Object::Dictionary(d) => d.iter().for_each(|(_, x)| refs(x, f)), Object::Stream(s) => s.dict.iter().for_each(|(_, x)| refs(x, f)), _ => {} } }
    for o in doc.objects.values() { refs(o, &mut |r| { if !doc.objects.contains_key(&r) && !matches!(doc.reference_table.get(r.0), Some(XrefEntry::Free | XrefEntry::UnusableFree)) { missing.insert(r); } }); } refs(&Object::Dictionary(doc.trailer.clone()), &mut |r| { if !doc.objects.contains_key(&r) { missing.insert(r); } });
    // Many files mention objects that never existed. Only a scan that finds the header is worth the reading.
    if missing.is_empty() || !headers(b).iter().any(|h| missing.contains(&h.0)) { return; }
    let mut n = 0; for f in scan(b, &mut n) { if missing.contains(&f.id) && !matches!(f.obj, Object::Null) { doc.max_id = doc.max_id.max(f.id.0); doc.objects.insert(f.id, f.obj); } }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn lost_brackets() { let b = b"1 0 obj\n<</A (never closed>>\nendobj\n2 0 obj\n<</B (fine)>>\nendobj\n"; let mut n = 0; let f = scan(b, &mut n); assert_eq!(f.len(), 2); assert_eq!(f[1].id, (2, 0)); }
    #[test] fn reads_odd_objects() {
        let r = |s: &str| Reader::new(s.as_bytes(), 0).object(0);
        assert_eq!(r("<< /A 1 0 R /B [1 2 (a\\)b) <41 4>] /C#20D true >>").map(|o| { let d = o.as_dict().unwrap().clone(); (d.get(b"A").unwrap().as_reference().unwrap(), d.get(b"B").unwrap().as_array().unwrap().len(), d.has(b"C D")) }), Some(((1, 0), 4, true)));
        assert_eq!(r("(a\\101(b)\\\r\nc"), Some(Object::String(b"aA(b)c".to_vec(), StringFormat::Literal)));
        assert_eq!(r("--5.5"), Some(Object::Real(-5.5))); assert_eq!(r("12"), Some(Object::Integer(12))); assert!(r("endobj").is_none()); assert!(r("<< /A").is_some()); assert!(r(&"[".repeat(100000)).is_some());
    }
}
