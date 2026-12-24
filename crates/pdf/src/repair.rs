//! Getting a damaged PDF back: rebuild its structure two ways, keep the one that reads better, and mend cut-off streams.
use crate::{doc::*, pages::one, salvage, save};
use flate2::{Decompress, FlushDecompress, Status};
use lopdf::{Object, Stream};
use og_core::{json, Ctx, Error, Input, OutFile, Reply, Result, Value};

/// Unpack as much of a damaged stream as there is. The flag says whether it was whole.
fn inflate(b: &[u8]) -> (Vec<u8>, bool) {
    let run = |b: &[u8], zlib: bool| { let mut d = Decompress::new(zlib); let mut out: Vec<u8> = Vec::with_capacity(b.len().saturating_mul(4).clamp(1024, 1 << 26)); loop { let at = d.total_in() as usize; let before = out.len(); if out.capacity() - out.len() < 4096 { if out.len() >= MAX_STREAM { return (out, false); } out.reserve(out.len().max(65536)); } match d.decompress_vec(&b[at.min(b.len())..], &mut out, FlushDecompress::None) { Ok(Status::StreamEnd) => return (out, true), Ok(_) if out.len() == before && d.total_in() as usize == at => return (out, false), Ok(_) => {} Err(_) => return (out, false) } } };
    let (a, ok) = run(b, true); if ok || !a.is_empty() || b.len() < 3 { return (a, ok); } let (r, ok) = run(&b[2..], false); if r.is_empty() { run(b, false) } else { (r, ok) }
}
/// Rewrite compressed streams that end early or are garbled, with what could be read. Returns how many.
pub fn mend(d: &mut Pdf) -> usize {
    let mut fixed = 0; let ids: Vec<Id> = d.doc.objects.iter().filter(|(_, o)| matches!(o, Object::Stream(_))).map(|x| *x.0).collect();
    for id in ids { let Some(Object::Stream(s)) = d.doc.objects.get(&id) else { continue }; let f: Vec<Vec<u8>> = s.filters().map(|v| v.iter().map(|x| x.to_vec()).collect()).unwrap_or_default(); let Some(at) = f.iter().position(|n| n == b"FlateDecode" || n == b"Fl") else { continue }; if at > 1 { continue; }
        // Undo a text coding in front, if there is one.
        let packed = if at == 0 { s.content.clone() } else { let mut t = Stream::new(Default::default(), s.content.clone()); t.dict.set("Filter", Object::Name(f[0].clone())); match plain(&t) { Some(c) => c, None => continue } }; let (raw, whole) = inflate(&packed); if whole || packed.is_empty() { continue; }
        let mut dict = s.dict.clone(); let mut t = Stream::new(dict.clone(), save::deflate(&raw)); t.dict.set("Filter", if f.len() - at == 1 { name("FlateDecode") } else { Object::Array(f[at..].iter().map(|n| Object::Name(n.clone())).collect()) }); if at == 1 { if let Ok(Object::Array(p)) = dict.get(b"DecodeParms") { let p: Vec<Object> = p.iter().skip(1).cloned().collect(); t.dict.set("DecodeParms", if p.len() == 1 { p[0].clone() } else { Object::Array(p) }); } }
        // A picture must have all its rows, so the missing ones are filled in.
        if f.len() - at == 1 && get_name(&d.doc, &dict, b"Subtype") == Some(b"Image") { if let Some(mut px) = plain(&t) { if let Some(want) = picture_bytes(d, &dict) { if px.len() < want { px.resize(want, 0xFF); dict.remove(b"DecodeParms"); dict.set("Filter", name("FlateDecode")); t = Stream::new(dict, save::deflate(&px)); } } } }
        d.doc.objects.insert(id, Object::Stream(t)); fixed += 1; } fixed
}
fn picture_bytes(d: &Pdf, x: &lopdf::Dictionary) -> Option<usize> { let n = |k: &[u8]| get_num(&d.doc, x, k).map(|v| v as usize); let (w, h) = (n(b"Width")?, n(b"Height")?); let mask = matches!(x.get(b"ImageMask"), Ok(Object::Boolean(true))); let bits = if mask { 1 } else { n(b"BitsPerComponent")? }; let c = if mask { 1 } else { crate::compress::parts(&d.doc, get(&d.doc, x, b"ColorSpace"))? }; let row = w.checked_mul(bits)?.checked_mul(c)?.div_ceil(8); row.checked_mul(h).filter(|t| *t < MAX_STREAM) }
/// Pages whose content can be read.
fn readable(d: &Pdf) -> usize { (0..d.len()).filter(|i| { let p = d.page(*i); let had = p.has(b"Contents"); let ids = content_ids(&d.doc, p); (!had || !ids.is_empty()) && content(&d.doc, d.pages[*i]).is_some() }).count() }

/// Answers { pages, readable, how, notes }: pages in the new file, how many of them have readable content, what was done, and how many problems were fixed.
pub fn repair(ctx: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> {
    let (name, b) = one(inputs)?; if b.is_empty() { return Err(Error::new("This file is empty (0 bytes), so there is nothing to recover.")); } if memchr::memmem::find(&b, b"%PDF").is_none() { return Err(Error::new("This file does not look like a PDF at all. It may be a different kind of file, or only partly downloaded.")); }
    let mut best: Option<(usize, usize, Pdf, usize)> = None; let mut why = None; ctx.progress(0.1, "Reading what is left");
    for way in 0..2 { ctx.check()?; let r = if way == 0 { open_with(&b, None).map(|p| { let bad = if p.doc.xref_recovery.is_some() || p.doc.reference_table.entries.is_empty() { 1 } else { 0 } + p.fixed; (p, bad) }) } else { salvage::recover(&b, None).map(|r| (r.pdf, r.problems)) };
        match r { Ok((mut p, n)) => { let n = n + mend(&mut p); let ok = readable(&p); let better = match &best { None => true, Some((o, l, _, _)) => (ok, p.len()) > (*o, *l) }; if better { best = Some((ok, p.len(), p, n)); } else if let Some(x) = &mut best { x.3 = x.3.max(n); } } Err(e) => { if e.code == Some("password") || e.code == Some("unsupported") { why = Some(e); } } } ctx.progress(0.4 + 0.3 * way as f32, "Rebuilding"); }
    let Some((ok, n, mut d, notes)) = best else { return Err(match why { Some(e) if e.code == Some("password") => Error::coded("password", "This PDF is password protected. Try the Unlock PDF tool on it first."), Some(e) => e, None => Error::coded("damaged", "This PDF is too damaged to recover. No page could be read.") }) };
    // Page contents that lead nowhere would stop some programs from opening the page.
    for i in 0..d.len() { let ids = content_ids(&d.doc, d.page(i)); let had = d.page(i).has(b"Contents"); if had && ids.is_empty() { d.page_mut(i).remove(b"Contents"); } }
    let out = d.save()?; Ok(Reply::file(OutFile::pdf(format!("{name}-repaired.pdf"), out)).with(json!({ "pages": n, "readable": ok, "how": "Rebuilt the file structure", "notes": notes })))
}
#[cfg(test)]
mod tests { use super::*; #[test] fn partial() { let z = save::deflate(&b"hello world ".repeat(5000)); let (a, ok) = inflate(&z); assert!(ok && a.len() == 60000); let (a, ok) = inflate(&z[..z.len() / 2]); assert!(!ok && a.len() > 10000 && a.starts_with(b"hello world hello")); } }
