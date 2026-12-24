//! Taking watermarks out: marked blocks, layers, comments, named drawings, and words the person gives.
use crate::doc::*;
use lopdf::{Dictionary, Document, Object, ObjectId, Stream};
use og_core::*;
use serde::Deserialize;
use std::collections::HashSet;

#[derive(Deserialize)] struct P { #[serde(default)] text: String }
#[derive(Default)] struct Count { annots: usize, artifacts: usize, ocg: usize, text: usize, xobj: usize }
fn has(h: &str, needle: &str) -> bool { h.to_ascii_lowercase().contains(needle) }
fn wm_name(s: &str) -> bool { let s = s.to_lowercase(); s.contains("watermark") || s.contains("water mark") || s.contains("draft") || s.contains("confidential") || s.contains("sample") }
fn squash(s: &str) -> String { s.to_lowercase().chars().filter(|c| !c.is_whitespace() && *c != '\u{0}').collect() }

pub fn remove(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: P = params(p)?; let mut d = open(&crate::info::one(inputs)?)?; let mut c = Count::default(); let want = squash(&p.text);
    let mut layers: HashSet<ObjectId> = HashSet::new(); if let Some(o) = get_dict(&d, d.catalog().e()?, "OCProperties") { for r in get_arr(&d, o, "OCGs").into_iter().flatten() { if let (Ok(id), Some(x)) = (r.as_reference(), dict_of(look(&d, r))) { if wm_name(&get_text(&d, x, "Name").unwrap_or_default()) { layers.insert(id); } } } }
    // membership dictionaries that name only watermark layers
    let more: Vec<ObjectId> = d.objects.iter().filter(|(_, o)| dict_of(o).is_some_and(|x| x.has_type(b"OCMD") && match x.get(b"OCGs") { Ok(Object::Reference(r)) => layers.contains(r), Ok(Object::Array(a)) => !a.is_empty() && a.iter().all(|r| r.as_reference().is_ok_and(|r| layers.contains(&r))), _ => false })).map(|(k, _)| *k).collect(); layers.extend(more);
    let ids = page_ids(&d); let n = ids.len();
    for (i, pg) in ids.iter().enumerate() {
        ctx.check()?; ctx.progress(i as f32 / n as f32 * 0.7, format!("Page {} of {n}…", i + 1)); let list = annot_refs(&d, *pg); let keep: Vec<Object> = list.iter().filter(|r| !dict_of(look(&d, r)).is_some_and(|a| get_name(&d, a, "Subtype") == "Watermark" || (a.get(b"OC").and_then(Object::as_reference).is_ok_and(|r| layers.contains(&r))))).cloned().collect();
        if keep.len() != list.len() { c.annots += list.len() - keep.len(); let x = d.get_dictionary_mut(*pg).e()?; if keep.is_empty() { x.remove(b"Annots"); } else { x.set("Annots", keep); } }
        let Some(src) = page_content(&d, *pg) else { continue }; let res = inherited(&d, *pg, "Resources").and_then(dict_of).cloned().unwrap_or_default();
        if let Some(out) = clean(&d, &src, &res, &layers, &want, &mut c) { let id = d.add_object(Stream::new(Dictionary::new(), out)); d.get_dictionary_mut(*pg).e()?.set("Contents", id); }
    }
    // Drawings used on the pages can hold a watermark too.
    let forms: Vec<ObjectId> = d.objects.iter().filter(|(_, o)| matches!(o, Object::Stream(s) if get_name(&d, &s.dict, "Subtype") == "Form")).map(|(k, _)| *k).collect();
    for id in forms { ctx.check()?; let Ok(Object::Stream(s)) = d.get_object(id) else { continue }; let Some(src) = plain(s) else { continue }; let res = get_dict(&d, &s.dict, "Resources").cloned().unwrap_or_default(); if let Some(out) = clean(&d, &src, &res, &layers, &want, &mut c) { if let Ok(Object::Stream(s)) = d.get_object_mut(id) { s.set_plain_content(out); } } }
    let total = c.annots + c.artifacts + c.ocg + c.text + c.xobj; let m = json!({ "annots": c.annots, "artifacts": c.artifacts, "ocg": c.ocg, "text": c.text, "xobj": c.xobj }); if total == 0 { return Ok(Reply::meta(m)); }
    Ok(Reply::file(OutFile::pdf("no-watermark.pdf", save(&mut d)?)).with(m))
}
/// Cuts and swaps found in one content stream: (from, to, what to put there).
fn clean(d: &Document, c: &[u8], res: &Dictionary, layers: &HashSet<ObjectId>, want: &str, n: &mut Count) -> Option<Vec<u8>> {
    let props = get_dict(d, res, "Properties"); let xo = get_dict(d, res, "XObject"); let fonts = get_dict(d, res, "Font");
    let ops: Vec<Instr> = Ops::new(c).collect(); let mut cuts: Vec<(usize, usize, &'static str)> = vec![];
    let wm_props = |t: Tok, w: &[u8]| -> (bool, bool) { if t == Tok::Name { let Some(v) = props.and_then(|p| p.get(&name_of(w)).ok()) else { return (false, false) }; let layer = v.as_reference().is_ok_and(|r| layers.contains(&r)); return (dict_of(look(d, v)).is_some_and(|x| get_name(d, x, "Subtype") == "Watermark"), layer) } let s = lossy(w); let _ = t; (has(&s, "watermark"), false) };
    let mut i = 0; let mut font: Vec<u8> = vec![]; let mut block: Vec<(usize, String)> = vec![]; // the text shown since BT, to catch words set letter by letter
    let shown = |o: &Instr, font: &[u8]| -> (String, String) { let (mut a, mut b) = (String::new(), String::new()); for (t, x, y) in o.args() { if matches!(t, Tok::Str | Tok::Hex) { let by = str_bytes(*t, &c[*x..*y]); a.extend(by.iter().map(|q| *q as char)); b.push_str(&decode(d, fonts, font, &by)); if *t == Tok::Hex { a.push('\u{1}'); a.extend(by.chunks(2).map(|q| char::from_u32((q[0] as u32) << 8 | q.get(1).copied().unwrap_or(0) as u32).unwrap_or(' '))); } } } (a, b) };
    while i < ops.len() {
        let o = &ops[i]; match o.op(c) {
            b"BDC" | b"BMC" => { let tag = o.arg(c, 0).map(|a| name_of(a.1)).unwrap_or_default(); let span = o.args().get(1).map(|a| (a.0, &c[a.1..o.args().last().unwrap().2])); let (wm, layer) = span.map(|(t, w)| wm_props(t, w)).unwrap_or_default(); let art = tag == b"Artifact" && wm; let oc = tag == b"OC" && layer;
                if art || oc { let mut depth = 1; let mut j = i + 1; while j < ops.len() { match ops[j].op(c) { b"BDC" | b"BMC" => depth += 1, b"EMC" => { depth -= 1; if depth == 0 { break; } } _ => {} } j += 1; }
                    if j < ops.len() { // take the whole block when it leaves the drawing state as it found it, or else only what it paints
                        let (mut q, mut low, mut bt) = (0i32, 0i32, 0i32); let mut stateful = false; for x in &ops[i + 1..j] { match x.op(c) { b"q" => q += 1, b"Q" => { q -= 1; low = low.min(q); } b"BT" => bt += 1, b"ET" => bt -= 1, b"cm" | b"W" | b"W*" if q == 0 => stateful = true, _ => {} } }
                        if q == 0 && low == 0 && bt == 0 && !stateful { cuts.push((o.start, ops[j].end, " ")); } else { for x in &ops[i + 1..j] { match x.op(c) { b"Do" | b"Tj" | b"TJ" | b"'" | b"\"" | b"sh" | b"BI" => cuts.push((x.start, x.end, " ")), b"f" | b"F" | b"f*" | b"B" | b"B*" | b"b" | b"b*" | b"S" | b"s" => cuts.push((x.start, x.end, "n")), _ => {} } } }
                        if art { n.artifacts += 1; } else { n.ocg += 1; } i = j + 1; continue; } } }
            b"Do" => { let k = o.arg(c, 0).map(|a| name_of(a.1)).unwrap_or_default(); if let Some(v) = xo.and_then(|x| x.get(&k).ok()) { if let Some(x) = dict_of(look(d, v)) { let piece = get_dict(d, x, "PieceInfo").is_some_and(|p| has(&format!("{p:?}"), "watermark")); let layer = x.get(b"OC").and_then(Object::as_reference).is_ok_and(|r| layers.contains(&r)); if has(&lossy(&k), "watermark") || piece || layer { cuts.push((o.start, o.end, " ")); n.xobj += 1; } } } }
            b"Tf" => font = o.arg(c, 0).map(|a| name_of(a.1)).unwrap_or_default(),
            b"BT" => block.clear(),
            b"Tj" | b"TJ" | b"'" | b"\"" if !want.is_empty() => { let (a, b) = shown(o, &font); if a.split('\u{1}').any(|x| squash(x).contains(want)) || squash(&b).contains(want) { cuts.push((o.start, o.end, " ")); n.text += 1; } else { block.push((i, squash(if b.trim().is_empty() { a.split('\u{1}').next().unwrap_or("") } else { &b }))); } }
            b"ET" if !want.is_empty() && block.len() > 1 => { if block.iter().map(|b| &b.1[..]).collect::<String>() == want { for (k, _) in &block { cuts.push((ops[*k].start, ops[*k].end, " ")); } n.text += 1; } block.clear(); }
            _ => {}
        } i += 1;
    }
    if cuts.is_empty() { return None; } cuts.sort(); let mut out = Vec::with_capacity(c.len()); let mut at = 0; for (a, b, w) in cuts { if a < at { continue; } out.extend_from_slice(&c[at..a]); out.push(b' '); out.extend_from_slice(w.as_bytes()); out.push(b' '); at = b; } out.extend_from_slice(&c[at..]); Some(out)
}
fn decode(d: &Document, fonts: Option<&Dictionary>, key: &[u8], b: &[u8]) -> String { fonts.and_then(|f| f.get(key).ok()).and_then(|f| dict_of(look(d, f))).and_then(|f| f.get_font_encoding_with_limit(d, 1 << 24).ok()).and_then(|e| e.bytes_to_string(b).ok()).unwrap_or_default() }
