//! Writing PDFs. Only objects that something still uses are written, small objects are packed together, and the
//! cross-reference table is compressed, so files stay small. Can also lock the file (AES-256) or lay it out for
//! viewing while it downloads ("linearised").
use crate::doc::*;
use lopdf::encryption::{crypt_filters::{Aes256CryptFilter, CryptFilter}, encrypt_object, EncryptionState, EncryptionVersion, Permissions};
use lopdf::{Dictionary, Document, Object, Stream, StringFormat};
use og_core::{Error, Result};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Write;
use std::sync::Arc;

#[derive(Default, Clone, Copy)]
pub struct Opts<'a> { pub linear: bool, pub lock: Option<&'a Lock> }
/// Passwords and what people may do without the owner password.
pub struct Lock { pub user: String, pub owner: String, pub allowed: Permissions }

/// Save with everything packed as small as it goes.
pub fn save(doc: Document) -> Result<Vec<u8>> { save_with(doc, Opts::default()) }
impl Pdf {
    /// Write the pages as listed, after building their page tree.
    pub fn save(mut self) -> Result<Vec<u8>> { self.plant(); save(self.doc) }
}
pub fn deflate(data: &[u8]) -> Vec<u8> { let mut e = flate2::write::ZlibEncoder::new(Vec::with_capacity(data.len() / 2 + 64), flate2::Compression::new(9)); let _ = e.write_all(data); e.finish().unwrap_or_default() }
/// A new stream object, compressed.
pub fn stream(mut dict: Dictionary, data: &[u8]) -> Stream { let z = deflate(data); if z.len() + 20 < data.len() { dict.set("Filter", name("FlateDecode")); Stream::new(dict, z) } else { Stream::new(dict, data.to_vec()) }.with_compression(false) }

/// Write an object as compactly as PDF allows.
pub fn put(out: &mut Vec<u8>, o: &Object) {
    let gap = |out: &mut Vec<u8>| if out.last().is_some_and(|c| !b"()<>[]{} \n".contains(c)) { out.push(b' ') };
    match o {
        Object::Null => { gap(out); out.extend(b"null") } Object::Boolean(b) => { gap(out); out.extend(if *b { &b"true"[..] } else { b"false" }) } Object::Integer(i) => { gap(out); let _ = write!(out, "{i}"); }
        Object::Real(r) => { gap(out); let r = if r.is_finite() { *r } else { 0.0 }; let _ = write!(out, "{r}"); }
        Object::Reference(id) => { gap(out); let _ = write!(out, "{} {} R", id.0, id.1); } Object::Name(n) => put_name(out, n),
        Object::String(s, f) => { let odd = s.iter().filter(|c| **c < 32 || **c > 126 || matches!(c, b'(' | b')' | b'\\')).count();
            if *f == StringFormat::Hexadecimal || odd * 2 > s.len() { out.push(b'<'); for c in s { let _ = write!(out, "{c:02X}"); } out.push(b'>') } else { out.push(b'('); for &c in s { match c { b'(' | b')' | b'\\' => { out.push(b'\\'); out.push(c) } 13 => out.extend(b"\\r"), 10 => out.extend(b"\\n"), _ => out.push(c) } } out.push(b')') } }
        Object::Array(a) => { out.push(b'['); for x in a { put(out, x) } out.push(b']') } Object::Dictionary(d) => put_dict(out, d),
        Object::Stream(s) => { put_dict(out, &s.dict); out.extend(b"\nstream\n"); out.extend(&s.content); out.extend(b"\nendstream") }
    }
}
fn put_name(out: &mut Vec<u8>, n: &[u8]) { out.push(b'/'); for &c in n { if (33..=126).contains(&c) && !b"()<>[]{}/%#".contains(&c) { out.push(c) } else { let _ = write!(out, "#{c:02X}"); } } }
fn put_dict(out: &mut Vec<u8>, d: &Dictionary) { out.extend(b"<<"); for (k, v) in d.iter() { put_name(out, k); put(out, v) } out.extend(b">>") }

pub fn each_ref(o: &Object, f: &mut impl FnMut(Id)) { match o { Object::Reference(r) => f(*r), Object::Array(a) => a.iter().for_each(|x| each_ref(x, f)), Object::Dictionary(d) => d.iter().for_each(|(_, x)| each_ref(x, f)), Object::Stream(s) => s.dict.iter().for_each(|(_, x)| each_ref(x, f)), _ => {} } }
fn each_dict_ref(d: &Dictionary, f: &mut impl FnMut(Id)) { d.iter().for_each(|(_, x)| each_ref(x, f)) }
/// Give references their new numbers. Ones that lead nowhere become null, which is what they mean.
fn renumber(o: &mut Object, m: &HashMap<Id, u32>) { match o { Object::Reference(r) => match m.get(r) { Some(n) => *r = (*n, 0), None => *o = Object::Null }, Object::Array(a) => a.iter_mut().for_each(|x| renumber(x, m)), Object::Dictionary(d) => renumber_dict(d, m), Object::Stream(s) => renumber_dict(&mut s.dict, m), _ => {} } }
fn renumber_dict(d: &mut Dictionary, m: &HashMap<Id, u32>) { d.iter_mut().for_each(|(_, x)| renumber(x, m)) }

pub fn random(n: usize) -> Result<Vec<u8>> { let mut b = vec![0u8; n]; getrandom::fill(&mut b).map_err(|_| Error::new("This computer could not supply random numbers, so the file was not locked."))?; Ok(b) }

pub fn save_with(mut doc: Document, opts: Opts) -> Result<Vec<u8>> {
    let root = catalog_id(&doc).ok_or_else(|| Error::new("This PDF has no document catalogue, so it cannot be saved."))?;
    let info = doc.trailer.get(b"Info").ok().and_then(|o| o.as_reference().ok()).filter(|i| dict_of(&doc, *i).is_some());
    // What is in use, in the order it is met: page by page, more or less.
    let mut order: Vec<Id> = vec![]; let mut seen: HashSet<Id> = HashSet::new(); let mut stack = vec![root]; if let Some(i) = info { stack.insert(0, i); }
    while let Some(id) = stack.pop() { if !seen.insert(id) { continue; } let Some(o) = doc.objects.get(&id) else { continue }; order.push(id); let at = stack.len(); each_ref(o, &mut |r| if !seen.contains(&r) { stack.push(r) }); stack[at..].reverse(); }
    let mut version = doc.version.clone(); if version.as_str() < "1.5" || version.len() != 3 { version = "1.5".into(); } if opts.lock.is_some() && version.as_str() < "1.7" { version = "1.7".into(); }
    let ids = trailer_ids(&doc)?;
    for id in &order { if let Some(Object::Stream(s)) = doc.objects.get_mut(id) { s.dict.remove(b"DL"); if !s.dict.has(b"Filter") && s.content.len() > 80 && !is_type(&s.dict, b"Metadata") { let z = deflate(&s.content); if z.len() + 20 < s.content.len() { s.dict.set("Filter", name("FlateDecode")); s.dict.remove(b"DecodeParms"); s.content = z; } } let n = s.content.len() as i64; s.dict.set("Length", n); } }
    if opts.linear && opts.lock.is_none() { return linear(doc, root, info, order, &version, ids); }

    // Numbering: streams first, then the packed objects, then the packs themselves.
    let (streams, small): (Vec<Id>, Vec<Id>) = order.into_iter().partition(|id| matches!(doc.objects.get(id), Some(Object::Stream(_)))); let mut num: HashMap<Id, u32> = HashMap::new(); for (i, id) in streams.iter().chain(&small).enumerate() { num.insert(*id, i as u32 + 1); }
    let mut next = num.len() as u32 + 1; let mut out = header(&version); let mut xref: Vec<(u32, u8, u64, u32)> = vec![(0, 0, 0, 65535)];
    let key = opts.lock.map(|l| state(l)).transpose()?; let lock_id = if key.is_some() { next += 1; Some(next - 1) } else { None };
    let mut emit = |out: &mut Vec<u8>, n: u32, mut o: Object| -> Result<()> { if let Some(k) = &key { encrypt_object(k, (n, 0), &mut o).map_err(|_| Error::new("The file could not be locked."))?; } xref.push((n, 1, out.len() as u64, 0)); let _ = writeln!(out, "{n} 0 obj"); put(out, &o); out.extend(b"\nendobj\n"); Ok(()) };
    for id in &streams { let mut o = doc.objects.remove(id).unwrap(); renumber(&mut o, &num); emit(&mut out, num[id], o)?; }
    let mut packed = vec![];
    for g in small.chunks(200) { let n = next; next += 1; let mut members = vec![]; for id in g { let mut o = doc.objects.remove(id).unwrap(); renumber(&mut o, &num); members.push((num[id], o)); } let (s, inside) = pack(members); for (i, m) in inside.into_iter().enumerate() { packed.push((m, 2u8, n as u64, i as u32)); } emit(&mut out, n, s)?; }
    let mut trailer = Dictionary::new(); trailer.set("Root", Object::Reference((num[&root], 0))); if let Some(i) = info { trailer.set("Info", Object::Reference((num[&i], 0))); } trailer.set("ID", ids);
    if let (Some(k), Some(n)) = (&key, lock_id) { let d = k.encode().map_err(|_| Error::new("The file could not be locked."))?; let mut d = d; let p = d.get(b"P").and_then(Object::as_i64).unwrap_or(-4); d.set("P", p as i32 as i64); xref.push((n, 1, out.len() as u64, 0)); let _ = writeln!(out, "{n} 0 obj"); put(&mut out, &Object::Dictionary(d)); out.extend(b"\nendobj\n"); trailer.set("Encrypt", Object::Reference((n, 0))); }
    xref.extend(packed); let at = out.len(); xref.push((next, 1, at as u64, 0)); xref.sort_by_key(|x| x.0); trailer.set("Size", next as i64 + 1);
    let _ = writeln!(out, "{next} 0 obj"); put(&mut out, &Object::Stream(xref_stream(trailer, &xref, true))); let _ = write!(out, "\nendobj\nstartxref\n{at}\n%%EOF\n"); Ok(out)
}
fn header(version: &str) -> Vec<u8> { let mut out = format!("%PDF-{version}\n").into_bytes(); out.extend([b'%', 0xE2, 0xE3, 0xCF, 0xD3, b'\n']); out }
/// Keep the file's own identifier and give this version a new second half.
fn trailer_ids(doc: &Document) -> Result<Object> { let new = random(16)?; let first = match doc.trailer.get(b"ID").map(|o| deref(doc, o)) { Ok(Object::Array(a)) => a.first().map(|o| deref(doc, o)).and_then(|o| match o { Object::String(s, _) if !s.is_empty() => Some(s.clone()), _ => None }), _ => None }.unwrap_or_else(|| new.clone()); Ok(Object::Array(vec![Object::String(first, StringFormat::Hexadecimal), Object::String(new, StringFormat::Hexadecimal)])) }
fn pack(members: Vec<(u32, Object)>) -> (Object, Vec<u32>) {
    let (mut head, mut body, mut ids) = (String::new(), Vec::new(), vec![]); for (n, o) in &members { head += &format!("{n} {} ", body.len()); put(&mut body, o); body.push(b'\n'); ids.push(*n); }
    let mut d = Dictionary::new(); d.set("Type", name("ObjStm")); d.set("N", members.len() as i64); d.set("First", head.len() as i64); let mut all = head.into_bytes(); all.extend(body); (Object::Stream(stream(d, &all)), ids)
}
/// A cross-reference stream for these entries (number, kind, offset or pack, position in pack).
fn xref_stream(mut d: Dictionary, x: &[(u32, u8, u64, u32)], squeeze: bool) -> Stream {
    let wide = if squeeze { let m = x.iter().map(|e| e.2).max().unwrap_or(0); (1..=8).find(|w| m < 1u64.checked_shl(8 * w).unwrap_or(u64::MAX)).unwrap_or(8) as usize } else { 5 };
    let mut rows = vec![]; let mut index: Vec<Object> = vec![]; let mut i = 0; while i < x.len() { let mut j = i + 1; while j < x.len() && x[j].0 == x[j - 1].0 + 1 { j += 1; } index.push((x[i].0 as i64).into()); index.push(((j - i) as i64).into()); i = j; }
    for e in x { rows.push(e.1); rows.extend(&e.2.to_be_bytes()[8 - wide..]); rows.extend((e.3.min(65535) as u16).to_be_bytes()); }
    d.set("Type", name("XRef")); d.set("W", vec![Object::Integer(1), Object::Integer(wide as i64), Object::Integer(2)]); if index.len() != 2 || index[0] != Object::Integer(0) || !squeeze { d.set("Index", index); }
    if !squeeze { return Stream::new(d, rows).with_compression(false); }
    // PNG "up" prediction: neighbouring rows are alike, so this packs well.
    let w = wide + 3; let mut up = Vec::with_capacity(rows.len() + x.len()); for (r, row) in rows.chunks(w).enumerate() { up.push(2); for (c, v) in row.iter().enumerate() { up.push(v.wrapping_sub(if r == 0 { 0 } else { rows[(r - 1) * w + c] })); } }
    let mut p = Dictionary::new(); p.set("Predictor", 12); p.set("Columns", w as i64); d.set("DecodeParms", p); d.set("Filter", name("FlateDecode")); Stream::new(d, deflate(&up)).with_compression(false)
}
fn state(l: &Lock) -> Result<EncryptionState> {
    let key = random(32)?; let filters: BTreeMap<Vec<u8>, Arc<dyn CryptFilter>> = BTreeMap::from([(b"StdCF".to_vec(), Arc::new(Aes256CryptFilter) as Arc<dyn CryptFilter>)]);
    EncryptionState::try_from(EncryptionVersion::V5 { encrypt_metadata: true, crypt_filters: filters, file_encryption_key: &key, stream_filter: b"StdCF".to_vec(), string_filter: b"StdCF".to_vec(), owner_password: &l.owner, user_password: &l.user, permissions: l.allowed }).map_err(|_| Error::coded("password", "That password has characters a PDF password cannot hold. Try another one."))
}

// ---------- Linearised files (ISO 32000-1, annex F) ----------
/// Numbers written in a fixed width, so their values can be filled in once every place is known.
fn wide(n: usize) -> String { format!("{n:<10}") }
struct Bits { out: Vec<u8>, acc: u64, n: u32 }
impl Bits {
    fn new() -> Self { Bits { out: vec![], acc: 0, n: 0 } }
    fn put(&mut self, v: u64, bits: u32) { for k in (0..bits).rev() { self.acc = self.acc << 1 | (v >> k & 1); self.n += 1; if self.n == 8 { self.out.push(self.acc as u8); self.acc = 0; self.n = 0; } } }
    fn align(&mut self) { while self.n != 0 { self.put(0, 1) } }
    fn column(&mut self, v: impl Iterator<Item = u64>, bits: u32) { for x in v { self.put(x, bits) } self.align(); }
}
fn need(max: usize) -> u32 { usize::BITS - max.leading_zeros() }
fn linear(mut doc: Document, root: Id, info: Option<Id>, order: Vec<Id>, version: &str, ids: Object) -> Result<Vec<u8>> {
    let mut p = Pdf { doc, pages: vec![], was_encrypted: false, fixed: 0 }; p.settle(); doc = p.doc; let pages = p.pages; if pages.is_empty() { return Err(Error::new("This PDF has no pages.")); }
    let page_no: HashMap<Id, usize> = pages.iter().enumerate().map(|(i, p)| (*p, i)).collect(); let used: HashSet<Id> = order.iter().copied().collect();
    let is_node = |id: &Id| dict_of(&doc, *id).is_some_and(|d| is_type(d, b"Pages"));
    // Who uses what: each page's own reach, not following it to other pages or up the page tree.
    let reach = |from: &mut dyn FnMut(&mut Vec<Id>)| { let mut st = vec![]; from(&mut st); let mut seen: HashSet<Id> = HashSet::new(); let mut out = vec![]; while let Some(id) = st.pop() { if page_no.contains_key(&id) || is_node(&id) || !used.contains(&id) || !doc.objects.contains_key(&id) || id == root || !seen.insert(id) { continue; } out.push(id); each_ref(&doc.objects[&id], &mut |r| st.push(r)); } out };
    let mut opened: Vec<Id> = vec![]; { let c = catalog(&doc); let mut keys = vec![]; for k in [&b"ViewerPreferences"[..], b"PageMode", b"Threads", b"OpenAction", b"AcroForm"] { if let Ok(v) = c.get(k) { each_ref(v, &mut |r| keys.push(r)); } } opened.extend(reach(&mut |st| st.extend(&keys))); }
    let marks: Vec<Id> = { let mut k = vec![]; if let Ok(v) = catalog(&doc).get(b"Outlines") { each_ref(v, &mut |r| k.push(r)); } reach(&mut |st| st.extend(&k)) }; let mark_set: HashSet<Id> = marks.iter().copied().collect(); opened.retain(|x| !mark_set.contains(x));
    let open_set: HashSet<Id> = opened.iter().copied().collect(); let mut users: HashMap<Id, Vec<usize>> = HashMap::new(); let mut own: Vec<Vec<Id>> = vec![];
    for (i, pid) in pages.iter().enumerate() { let mut d = dict_of(&doc, *pid).cloned().unwrap_or_default(); d.remove(b"Parent"); d.remove(b"Thumb"); let r: Vec<Id> = reach(&mut |st| each_dict_ref(&d, &mut |r| st.push(r))).into_iter().filter(|x| !open_set.contains(x) && !mark_set.contains(x)).collect(); for x in &r { users.entry(*x).or_default().push(i); } own.push(r); }
    // Bookmarks that show as soon as the file opens belong with the first page.
    let early = get_name(&doc, &catalog(&doc), b"PageMode") == Some(b"UseOutlines"); let marks_at = 1 + own[0].len(); let first: Vec<Id> = std::iter::once(pages[0]).chain(own[0].iter().copied()).chain(marks.iter().copied().filter(|_| early)).collect();
    let rest: Vec<Vec<Id>> = (1..pages.len()).map(|i| std::iter::once(pages[i]).chain(own[i].iter().copied().filter(|x| users[x].len() == 1)).collect()).collect();
    let mut shared: Vec<Id> = users.iter().filter(|(_, u)| u.len() > 1 && !u.contains(&0)).map(|(k, _)| *k).collect(); shared.sort();
    let placed: HashSet<Id> = first.iter().chain(rest.iter().flatten()).chain(&shared).chain(&opened).chain(&marks).copied().chain([root]).collect(); let mut others: Vec<Id> = order.iter().copied().filter(|x| !placed.contains(x) && doc.objects.contains_key(x)).collect(); if let Some(i) = info { if !others.contains(&i) && !placed.contains(&i) { others.push(i); } }
    let (other_streams, other_small): (Vec<Id>, Vec<Id>) = others.into_iter().partition(|id| matches!(doc.objects[id], Object::Stream(_)));
    // Numbers: the second half of the file (pages after the first) comes first, as the format wants.
    let mut num: HashMap<Id, u32> = HashMap::new(); let mut n = 1u32; let mut give = |v: &mut dyn Iterator<Item = Id>, n: &mut u32| for id in v { num.insert(id, *n); *n += 1; };
    give(&mut rest.iter().flatten().copied(), &mut n); let shared_from = n; give(&mut shared.iter().copied(), &mut n); let late: Vec<Id> = if early { vec![] } else { marks.clone() }; give(&mut late.iter().copied(), &mut n); give(&mut other_streams.iter().copied(), &mut n); let packs = other_small.len().div_ceil(200) as u32; let pack_from = n; n += packs; let main_xref = n; n += 1; give(&mut other_small.iter().copied(), &mut n);
    let lin_no = n; n += 1; let first_xref = n; n += 1; give(&mut std::iter::once(root).chain(opened.iter().copied()), &mut n); let hint_no = n; n += 1; let first_page_no = n; give(&mut first.iter().copied(), &mut n); let size = n;
    let mut body = |id: Id| -> Vec<u8> { let mut o = doc.objects.remove(&id).unwrap_or(Object::Null); renumber(&mut o, &num); let mut v = format!("{} 0 obj\n", num[&id]).into_bytes(); put(&mut v, &o); v.extend(b"\nendobj\n"); v };
    let mut group = |v: &[Id]| -> Vec<(u32, Vec<u8>)> { v.iter().map(|id| (num[id], body(*id))).collect() };
    let part4 = group(&std::iter::once(root).chain(opened.iter().copied()).collect::<Vec<_>>()); let part6 = group(&first); let part7: Vec<_> = rest.iter().map(|r| group(r)).collect(); let part8 = group(&shared); let part8b = group(&late); let mut part9 = group(&other_streams); let mut packed = vec![];
    for (k, g) in other_small.chunks(200).enumerate() { let no = pack_from + k as u32; let m = g.iter().map(|id| { let mut o = doc.objects.remove(id).unwrap_or(Object::Null); renumber(&mut o, &num); (num[id], o) }).collect(); let (s, inside) = pack(m); for (i, m) in inside.into_iter().enumerate() { packed.push((m, 2u8, no as u64, i as u32)); } let mut v = format!("{no} 0 obj\n").into_bytes(); put(&mut v, &s); v.extend(b"\nendobj\n"); part9.push((no, v)); }
    let len = |g: &[(u32, Vec<u8>)]| g.iter().map(|x| x.1.len()).sum::<usize>();

    // Where everything goes. Offsets inside the hint tables are given as if the hint stream were not there.
    let mut trailer = Dictionary::new(); trailer.set("Root", Object::Reference((num[&root], 0))); if let Some(i) = info { trailer.set("Info", Object::Reference((num[&i], 0))); } trailer.set("ID", ids); trailer.set("Size", size as i64);
    let lin_dict = |total: usize, h: (usize, usize), e: usize, t: usize| format!("{lin_no} 0 obj\n<</Linearized 1/L {}/H [ {} {} ]/O {first_page_no}/E {}/N {}/T {}>>\nendobj\n", wide(total), wide(h.0), wide(h.1), wide(e), pages.len(), wide(t));
    let xref_obj = |no: u32, entries: &[(u32, u8, u64, u32)], prev: Option<usize>| { let s = xref_stream(trailer.clone(), entries, false); let mut v = format!("{no} 0 obj\n").into_bytes(); let mut d = vec![]; put(&mut d, &Object::Dictionary(s.dict.clone())); d.truncate(d.len() - 2); v.extend(d); if let Some(p) = prev { let _ = write!(v, "/Prev {}", wide(p)); } v.extend(b">>\nstream\n"); v.extend(&s.content); v.extend(b"\nendstream\nendobj\n"); v };
    let head = header(version); let blank: Vec<_> = (lin_no..size).map(|k| (k, 1u8, 0u64, 0u32)).collect(); let xref1_len = xref_obj(first_xref, &blank, Some(0)).len(); let tail1 = b"startxref\n0\n%%EOF\n"; let lin_at = head.len(); let xref1_at = lin_at + lin_dict(0, (0, 0), 0, 0).len(); let part4_at = xref1_at + xref1_len + tail1.len(); let hint_at = part4_at + len(&part4);
    let hints = { // everything measured as if the hint stream had no length
        let p6 = hint_at; let lens: Vec<usize> = std::iter::once(len(&part6)).chain(part7.iter().map(|g| len(g))).collect(); let counts: Vec<usize> = std::iter::once(part6.len()).chain(part7.iter().map(Vec::len)).collect();
        let mut sid: HashMap<Id, usize> = HashMap::new(); for (i, id) in first.iter().chain(&shared).enumerate() { sid.insert(*id, i); }
        let refs: Vec<Vec<usize>> = (0..pages.len()).map(|i| if i == 0 { vec![] } else { let mut v: Vec<usize> = own[i].iter().filter(|x| users[x].len() > 1).filter_map(|x| sid.get(x).copied()).collect(); v.sort_unstable(); v }).collect();
        let (cmin, cmax, lmin, lmax) = (*counts.iter().min().unwrap(), *counts.iter().max().unwrap(), *lens.iter().min().unwrap(), *lens.iter().max().unwrap()); let (cb, lb, rb, ib) = (need(cmax - cmin), need(lmax - lmin), need(refs.iter().map(Vec::len).max().unwrap()), need(refs.iter().flatten().copied().max().unwrap_or(0)));
        let mut w = Bits::new(); w.put(cmin as u64, 32); w.put(p6 as u64, 32); w.put(cb as u64, 16); w.put(lmin as u64, 32); w.put(lb as u64, 16); w.put(0, 32); w.put(0, 16); w.put(lmin as u64, 32); w.put(lb as u64, 16); w.put(rb as u64, 16); w.put(ib as u64, 16); w.put(0, 16); w.put(4, 16);
        w.column(counts.iter().map(|c| (c - cmin) as u64), cb); w.column(lens.iter().map(|l| (l - lmin) as u64), lb); w.column(refs.iter().map(|r| r.len() as u64), rb); w.column(refs.iter().flatten().map(|r| *r as u64), ib); w.column(refs.iter().flatten().map(|_| 0), 0); w.column(lens.iter().map(|_| 0), 0); w.column(lens.iter().map(|l| (l - lmin) as u64), lb);
        let s_at = w.out.len(); let sl: Vec<usize> = part6.iter().chain(&part8).map(|x| x.1.len()).collect(); let (smin, smax) = (*sl.iter().min().unwrap(), *sl.iter().max().unwrap()); let sb = need(smax - smin); let shared_at = p6 + lens.iter().sum::<usize>();
        w.put(if part8.is_empty() { 0 } else { shared_from as u64 }, 32); w.put(if part8.is_empty() { 0 } else { shared_at as u64 }, 32); w.put(part6.len() as u64, 32); w.put(sl.len() as u64, 32); w.put(0, 16); w.put(smin as u64, 32); w.put(sb as u64, 16); w.column(sl.iter().map(|l| (l - smin) as u64), sb); w.column(sl.iter().map(|_| 0), 1); w.align();
        let o_at = w.out.len(); if !marks.is_empty() { let (at, size) = if early { (p6 + len(&part6[..marks_at]), len(&part6[marks_at..])) } else { (shared_at + len(&part8), len(&part8b)) }; w.put(num[&marks[0]] as u64, 32); w.put(at as u64, 32); w.put(marks.len() as u64, 32); w.put(size as u64, 32); }
        let mut d = Dictionary::new(); d.set("S", s_at as i64); if !marks.is_empty() { d.set("O", o_at as i64); } let mut v = format!("{hint_no} 0 obj\n").into_bytes(); put(&mut v, &Object::Stream(stream(d, &w.out))); v.extend(b"\nendobj\n"); v };
    let mut at: Vec<(u32, u8, u64, u32)> = vec![]; let mut pos = part4_at; let place = |g: &[(u32, Vec<u8>)], pos: &mut usize, at: &mut Vec<(u32, u8, u64, u32)>| for (n, v) in g { at.push((*n, 1, *pos as u64, 0)); *pos += v.len(); };
    at.push((lin_no, 1, lin_at as u64, 0)); at.push((first_xref, 1, xref1_at as u64, 0)); place(&part4, &mut pos, &mut at); at.push((hint_no, 1, pos as u64, 0)); pos += hints.len(); place(&part6, &mut pos, &mut at); let end_first = pos; let mut at2: Vec<(u32, u8, u64, u32)> = vec![(0, 0, 0, 65535)];
    for g in &part7 { place(g, &mut pos, &mut at2); } place(&part8, &mut pos, &mut at2); place(&part8b, &mut pos, &mut at2); place(&part9, &mut pos, &mut at2); at2.extend(packed); at2.push((main_xref, 1, pos as u64, 0)); at.sort(); at2.sort();
    let xref2 = xref_obj(main_xref, &at2, None); let tail2 = format!("startxref\n{xref1_at}\n%%EOF\n"); let total = pos + xref2.len() + tail2.len(); let mut out = head; out.reserve(total); out.extend(lin_dict(total, (hint_at, hints.len()), end_first, pos).bytes()); out.extend(xref_obj(first_xref, &at, Some(pos))); out.extend(tail1);
    for g in std::iter::once(&part4) { for x in g { out.extend(&x.1) } } out.extend(&hints); for g in std::iter::once(&part6).chain(&part7).chain([&part8, &part8b, &part9]) { for x in g { out.extend(&x.1) } } debug_assert_eq!(out.len(), pos); out.extend(xref2); out.extend(tail2.bytes()); Ok(out)
}
