//! Looking inside a PDF: details, sizes, structure, fonts, colours, attachments. And changing or removing its details.
use crate::doc::*;
use lopdf::{Dictionary, Document, Object, ObjectId};
use og_core::*;
use serde::Deserialize;
use std::collections::{BTreeSet, HashSet};

pub fn one(inputs: Vec<Input>) -> Result<Vec<u8>> { inputs.into_iter().next().ok_or_else(|| Error::new("Add a PDF first."))?.bytes() }
fn find(b: &[u8], pat: &[u8]) -> Option<usize> { b.windows(pat.len()).position(|w| w == pat) }
fn count(b: &[u8], pat: &[u8]) -> usize { let mut i = 0; let mut n = 0; while i + pat.len() <= b.len() { if &b[i..i + pat.len()] == pat { n += 1; i += pat.len(); } else { i += 1; } } n }
pub fn saves(b: &[u8]) -> usize { count(b, b"%%EOF") }
fn digit_dot(b: &[u8]) -> Option<String> { (b.len() >= 3 && b[0].is_ascii_digit() && b[1] == b'.' && b[2].is_ascii_digit()).then(|| lossy(&b[..3])) }
/// Version facts from the raw bytes, so they work for locked files too.
fn version(b: &[u8]) -> Value {
    let head = &b[..b.len().min(1024)]; let header = find(head, b"%PDF-").and_then(|i| digit_dot(&head[i + 5..])); let tail = &b[b.len().saturating_sub(2_000_000)..];
    let mut catalog = None; let mut at = 0; while let Some(i) = find(&tail[at..], b"/Version") { let r = &tail[at + i + 8..]; let k = r.iter().position(|c| !c.is_ascii_whitespace()).unwrap_or(0); if r.get(k) == Some(&b'/') { if let Some(v) = digit_dot(&r[k + 1..]) { catalog = Some(v); break; } } at += i + 8; }
    json!({ "header": header.unwrap_or("?".into()), "catalog": catalog, "linearized": find(&b[..b.len().min(4096)], b"/Linearized").is_some(), "updates": saves(tail) })
}
/// Facts for a list of files: pages, version, protection. A file that can't be read still gets a row.
pub fn facts(ctx: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> {
    let mut out = vec![]; let n = inputs.len();
    for (i, f) in inputs.into_iter().enumerate() {
        ctx.check()?; ctx.progress(i as f32 / n as f32, f.name.clone()); let name = f.name.clone(); let b = f.bytes()?; let mut v = version(&b);
        let (pages, locked) = match lopdf::Document::load_metadata_mem(&b) { Ok(m) => (m.page_count as usize, m.encrypted), Err(e) => (0, matches!(e, lopdf::Error::Decryption(_) | lopdf::Error::InvalidPassword)) };
        // The page count in the file can be wrong, so walk the pages where possible.
        let (pages, locked) = match lopdf::Document::load_mem(&b) { Ok(d) if !d.is_encrypted() => (d.page_iter().count(), d.was_encrypted()), Ok(d) => (d.page_iter().count().max(pages), true), Err(_) => (pages, locked || find(&b, b"/Encrypt").is_some()) };
        // Without the password the words are unreadable, but in many files the list of pages is not.
        let pages = if pages == 0 && locked { let mut c = b.clone(); let mut at = 0; while let Some(i) = find(&c[at..], b"/Encrypt") { c[at + i + 7] = b'x'; at += i + 8; } lopdf::Document::load_mem(&c).map(|d| d.page_iter().count()).unwrap_or(0) } else { pages };
        v["name"] = json!(name); v["pages"] = json!(pages); v["encrypted"] = json!(locked); v["size"] = json!(b.len()); out.push(v);
    }
    Ok(Reply::meta(json!(out)))
}
pub fn info_dict(d: &Document) -> Option<&Dictionary> { d.trailer.get(b"Info").ok().and_then(|o| dict_of(look(d, o))) }
pub fn details(d: &Document) -> Value {
    let i = info_dict(d); let t = |k: &str| i.and_then(|i| get_text(d, i, k)).unwrap_or_default(); let dt = |k: &str| i.and_then(|i| get_text(d, i, k)).and_then(|s| pdf_date(&s));
    json!({ "title": t("Title"), "author": t("Author"), "subject": t("Subject"), "keywords": t("Keywords"), "creator": t("Creator"), "producer": t("Producer"), "created": dt("CreationDate"), "modified": dt("ModDate"), "xmp": d.catalog().is_ok_and(|c| get(d, c, "Metadata").is_some()) })
}
pub fn meta(_: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> { let b = one(inputs)?; let d = open(&b)?; let mut v = details(&d); v["pages"] = json!(d.page_iter().count()); v["version"] = version(&b)["header"].clone(); Ok(Reply::meta(v)) }

#[derive(Deserialize)] struct Details { title: String, author: String, subject: String, keywords: String, creator: String, producer: String }
pub fn set_meta(_: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: Details = params(p)?; let mut d = open(&one(inputs)?)?; let mut i = info_dict(&d).cloned().unwrap_or_default();
    let keys = p.keywords.split([',', ';']).map(str::trim).filter(|k| !k.is_empty()).collect::<Vec<_>>().join(", ");
    for (k, v) in [("Title", &p.title), ("Author", &p.author), ("Subject", &p.subject), ("Keywords", &keys), ("Creator", &p.creator), ("Producer", &p.producer)] { if v.trim().is_empty() { i.remove(k.as_bytes()); } else { i.set(k, text_obj(v)); } }
    i.set("ModDate", now()); let id = d.add_object(i); d.trailer.set("Info", id);
    // The hidden XMP copy of the same details would now say something else, and many readers prefer it.
    let had = d.catalog_mut().e()?.remove(b"Metadata").is_some(); Ok(Reply::file(OutFile::pdf("details.pdf", save(&mut d)?)).with(json!({ "xmpRemoved": had })))
}
/// Details, XMP (everywhere it is kept), editor data and the file ID.
pub fn strip_details(d: &mut Document) { d.trailer.remove(b"Info"); d.trailer.remove(b"ID"); strip_xmp(d); }
pub fn strip_xmp(d: &mut Document) {
    for o in d.objects.values_mut() { let x = match o { Object::Dictionary(x) => x, Object::Stream(s) => &mut s.dict, _ => continue }; if matches!(x.get(b"Metadata"), Ok(Object::Reference(_))) { x.remove(b"Metadata"); } }
    if let Ok(c) = d.catalog_mut() { c.remove(b"Metadata"); c.remove(b"PieceInfo"); } for p in page_ids(d) { if let Ok(p) = d.get_dictionary_mut(p) { p.remove(b"Metadata"); p.remove(b"PieceInfo"); p.remove(b"LastModified"); } }
}
pub fn strip_meta(_: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> { let mut d = open(&one(inputs)?)?; strip_details(&mut d); Ok(Reply::file(OutFile::pdf("clean.pdf", save(&mut d)?))) }

/* ---------- what takes the space ---------- */
pub fn sizes(_: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> {
    let d = open(&one(inputs)?)?; let mut kinds: Vec<(&str, usize, usize)> = vec![]; let mut big: Vec<(&str, String, usize, String)> = vec![];
    // Font files and colour profiles are known by what points at them.
    let (mut fonts, mut icc) = (HashSet::new(), HashSet::new());
    fn walk(o: &Object, fonts: &mut HashSet<ObjectId>, icc: &mut HashSet<ObjectId>, depth: usize) { if depth > 60 { return; } match o { Object::Array(a) => { if let [Object::Name(n), Object::Reference(r), ..] = &a[..] { if n == b"ICCBased" { icc.insert(*r); } } for x in a { walk(x, fonts, icc, depth + 1); } } Object::Dictionary(x) => dict(x, fonts, icc, depth), Object::Stream(s) => dict(&s.dict, fonts, icc, depth), _ => {} } }
    fn dict(x: &Dictionary, fonts: &mut HashSet<ObjectId>, icc: &mut HashSet<ObjectId>, depth: usize) { for (k, v) in x.iter() { if let Object::Reference(r) = v { if k.starts_with(b"FontFile") { fonts.insert(*r); } if k == b"DestOutputProfile" { icc.insert(*r); } } walk(v, fonts, icc, depth + 1); } }
    for o in d.objects.values() { walk(o, &mut fonts, &mut icc, 0); }
    for (id, o) in &d.objects {
        let Object::Stream(s) = o else { continue }; let x = &s.dict; let (t, st) = (get_name(&d, x, "Type"), get_name(&d, x, "Subtype")); let n = s.content.len();
        let k = if st == "Image" { "Images" } else if st == "Form" { "Form drawings" } else if fonts.contains(id) || matches!(st.as_str(), "Type1C" | "CIDFontType0C" | "OpenType") { "Fonts" } else if t == "ObjStm" { "Object streams" } else if t == "XRef" { "Cross-reference" } else if t == "Metadata" { "XMP metadata" } else if t == "EmbeddedFile" { "Attachments" } else if icc.contains(id) { "Colour profiles" } else { "Page content and other" };
        match kinds.iter_mut().find(|e| e.0 == k) { Some(e) => { e.1 += 1; e.2 += n; } None => kinds.push((k, 1, n)) }
        let f = s.filters().map(|v| v.iter().map(|f| lossy(f)).collect::<Vec<_>>().join(" ")).unwrap_or_default();
        big.push((k, format!("{} {} R", id.0, id.1), n, if st == "Image" { format!("{}×{} {f}", get_num(&d, x, "Width").unwrap_or(0.0), get_num(&d, x, "Height").unwrap_or(0.0)) } else { String::new() }));
    }
    kinds.sort_by(|a, b| b.2.cmp(&a.2)); big.sort_by(|a, b| b.2.cmp(&a.2)); big.truncate(15);
    Ok(Reply::meta(json!({ "pages": d.page_iter().count(), "kinds": kinds.iter().map(|k| json!({ "kind": k.0, "count": k.1, "bytes": k.2 })).collect::<Vec<_>>(), "big": big })))
}

/* ---------- structure ---------- */
fn short(o: &Object) -> String { let s = match o { Object::Null => "null".into(), Object::Boolean(b) => b.to_string(), Object::Integer(i) => i.to_string(), Object::Real(_) => n(num(o).unwrap()), Object::Name(x) => format!("/{}", lossy(x)), Object::String(b, _) => if b.iter().all(|c| (0x20..0x7f).contains(c)) { format!("({})", lossy(b)) } else { match text(o) { Some(t) if !t.chars().any(|c| c.is_control()) => format!("({t})"), _ => format!("<{}>", b.iter().take(64).map(|c| format!("{c:02X}")).collect::<String>()) } }, Object::Reference(r) => format!("{} {} R", r.0, r.1), Object::Array(a) => format!("[ {} ]", a.iter().take(20).map(short).collect::<Vec<_>>().join(" ")), Object::Dictionary(d) => format!("<< {} >>", d.iter().take(20).map(|(k, v)| format!("/{} {}", lossy(k), short(v))).collect::<Vec<_>>().join(" ")), Object::Stream(_) => "stream".into() }; if s.chars().count() > 120 { s.chars().take(120).collect::<String>() + "…" } else { s } }
fn summary(d: &Document, o: &Object) -> String { match o { Object::Stream(s) => { let t = get_name(d, &s.dict, "Type"); format!("stream {}", if t.is_empty() { get_name(d, &s.dict, "Subtype") } else { t }) } Object::Dictionary(x) => { let t = get_name(d, x, "Type"); format!("<< {} >>", if t.is_empty() { "dictionary".into() } else { t }) } Object::Array(a) => format!("[{} items]", a.len()), _ => String::new() } }
/// `{ref, sum, kids}`, `{ref, seen}`, `{dict: [[key, node]]}`, `{len, dict}`, `{arr, more}` or a plain string.
fn tree(d: &Document, o: &Object, depth: usize, seen: &mut HashSet<ObjectId>, left: &mut usize) -> Value {
    if *left == 0 { return json!("…"); } *left -= 1; let deep = |v: &Object| matches!(v, Object::Reference(_) | Object::Dictionary(_) | Object::Array(_)) && depth < 7;
    match o {
        Object::Reference(r) => { let key = format!("{} {} R", r.0, r.1); if depth > 6 || !seen.insert(*r) { return json!({ "ref": key, "seen": true }); } let t = d.get_object(*r).unwrap_or(&Object::Null); json!({ "ref": key, "sum": summary(d, t), "kids": tree(d, t, depth + 1, seen, left) }) }
        Object::Dictionary(x) => json!({ "dict": x.iter().map(|(k, v)| json!([format!("/{}", lossy(k)), if deep(v) { tree(d, v, depth + 1, seen, left) } else { json!(short(v)) }])).collect::<Vec<_>>() }),
        Object::Stream(s) => json!({ "len": s.content.len(), "of": tree(d, &Object::Dictionary(s.dict.clone()), depth + 1, seen, left) }),
        Object::Array(a) => json!({ "arr": a.iter().take(50).map(|v| if deep(v) { tree(d, v, depth + 1, seen, left) } else { json!(short(v)) }).collect::<Vec<_>>(), "more": a.len().saturating_sub(50) }),
        o => json!(short(o)),
    }
}
pub fn structure(_: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> {
    let b = one(inputs)?; let d = open(&b)?; let v = version(&b); let t = |k: &str| d.trailer.get(k.as_bytes()).map(short).unwrap_or_default(); let root = d.trailer.get(b"Root").cloned().unwrap_or(Object::Null);
    let objects = d.objects.values().filter(|o| !matches!(o.type_name(), Ok(n) if n == b"ObjStm" || n == b"XRef")).count(); let mut left = 20_000;
    Ok(Reply::meta(json!({ "version": v["header"], "updates": v["updates"], "objects": objects, "pages": d.page_iter().count(), "root": t("Root"), "info": t("Info"), "id": t("ID"), "tree": tree(&d, &root, 0, &mut HashSet::new(), &mut left) })))
}

/* ---------- pages, fonts, colours ---------- */
pub fn page_sizes(_: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> {
    let d = open(&one(inputs)?)?;
    Ok(Reply::meta(json!(d.page_iter().map(|p| { let b = page_box(&d, p); let (w, h) = b.size(true); json!({ "w": w, "h": h, "rot": b.rot, "cropped": (b.media[2] - b.media[0] - (b.view[2] - b.view[0])).abs() > 1.0 || (b.media[3] - b.media[1] - (b.view[3] - b.view[1])).abs() > 1.0 }) }).collect::<Vec<_>>())))
}
/// Calls `f` for the resources of a page and of every form drawing used inside it.
fn all_resources(d: &Document, page: ObjectId, f: &mut dyn FnMut(&Dictionary, Option<Vec<u8>>)) {
    fn go(d: &Document, res: &Dictionary, content: Option<Vec<u8>>, f: &mut dyn FnMut(&Dictionary, Option<Vec<u8>>), seen: &mut HashSet<ObjectId>, depth: usize) {
        f(res, content); if depth > 12 { return; }
        for kind in ["XObject", "Pattern"] { if let Some(x) = get_dict(d, res, kind) { for (_, v) in x.iter() { if let Ok(r) = v.as_reference() { if !seen.insert(r) { continue; } } if let Object::Stream(s) = look(d, v) { if get_name(d, &s.dict, "Subtype") == "Form" || kind == "Pattern" { let empty = Dictionary::new(); go(d, get_dict(d, &s.dict, "Resources").unwrap_or(&empty), plain(s), f, seen, depth + 1); } } } } }
    }
    let empty = Dictionary::new(); go(d, inherited(d, page, "Resources").and_then(dict_of).unwrap_or(&empty), page_content(d, page), f, &mut HashSet::new(), 0);
    // comments and form answers have drawings too
    for a in annot_refs(d, page) { if let Some(ap) = dict_of(look(d, &a)).and_then(|a| get_dict(d, a, "AP")).and_then(|ap| get(d, ap, "N")) { let one = |o: &Object, f: &mut dyn FnMut(&Dictionary, Option<Vec<u8>>)| if let Object::Stream(s) = o { if let Some(r) = get_dict(d, &s.dict, "Resources") { go(d, r, plain(s), f, &mut HashSet::new(), 1); } }; match ap { Object::Dictionary(x) => for (_, v) in x.iter() { one(look(d, v), f); }, o => one(o, f) } } }
}
pub fn fonts(ctx: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> {
    struct F { base: String, sub: String, emb: bool, enc: String, pages: BTreeSet<usize> } let d = open(&one(inputs)?)?; let mut out: Vec<F> = vec![];
    for (i, p) in d.page_iter().enumerate() { ctx.check()?;
        all_resources(&d, p, &mut |res, _| { let Some(fs) = get_dict(&d, res, "Font") else { return }; for (_, v) in fs.iter() { let Some(f) = dict_of(look(&d, v)) else { continue }; let (base, sub) = (get_name(&d, f, "BaseFont"), get_name(&d, f, "Subtype"));
            if let Some(e) = out.iter_mut().find(|e| e.base == base && e.sub == sub) { e.pages.insert(i + 1); continue; }
            let kid = get_arr(&d, f, "DescendantFonts").and_then(|a| a.first()).and_then(|o| dict_of(look(&d, o))); let desc = get_dict(&d, f, "FontDescriptor").or_else(|| kid.and_then(|k| get_dict(&d, k, "FontDescriptor")));
            let emb = sub == "Type3" || desc.is_some_and(|x| ["FontFile", "FontFile2", "FontFile3"].iter().any(|k| x.has(k.as_bytes())));
            let enc = match get(&d, f, "Encoding") { Some(Object::Name(n)) => lossy(n), Some(o) => { let b = dict_of(o).map(|e| get_name(&d, e, "BaseEncoding")).unwrap_or_default(); if b.is_empty() { "Custom".into() } else { format!("{b}, changed") } } None => String::new() };
            out.push(F { base, sub, emb, enc, pages: [i + 1].into() }); } }); }
    Ok(Reply::meta(json!(out.iter().map(|f| { let b = f.base.as_bytes(); let subset = b.len() > 7 && b[6] == b'+' && b[..6].iter().all(u8::is_ascii_uppercase); json!({ "base": if f.sub == "Type3" && f.base.is_empty() { "Drawn letters (Type 3)".into() } else { f.base.clone() }, "sub": f.sub, "emb": f.emb, "subset": subset, "enc": f.enc, "pages": f.pages }) }).collect::<Vec<_>>())))
}
fn space(d: &Document, o: &Object, depth: usize) -> String {
    match look(d, o) { _ if depth > 8 => "?".into(), Object::Name(n) => lossy(n), Object::Array(a) => { let first = a.first().map(|x| look(d, x)).and_then(|x| x.as_name().ok()).map(lossy).unwrap_or("?".into()); let at = |i: usize| a.get(i).unwrap_or(&Object::Null);
        match first.as_str() { "ICCBased" => { let n = dict_of(look(d, at(1))).and_then(|s| get_num(d, s, "N")).unwrap_or(0.0) as i64; format!("ICCBased ({})", match n { 3 => "RGB".into(), 4 => "CMYK".into(), 1 => "Grey".into(), n => format!("{n} channels") }) }
            "Separation" => format!("Separation ({})", look(d, at(1)).as_name().map(lossy).unwrap_or_default()), "DeviceN" => format!("DeviceN ({})", look(d, at(1)).as_array().map(|v| v.iter().filter_map(|x| x.as_name().ok()).map(lossy).collect::<Vec<_>>().join(", ")).unwrap_or_default()),
            "Indexed" => format!("Indexed on {}", space(d, at(1), depth + 1)), "Pattern" if a.len() > 1 => format!("Pattern on {}", space(d, at(1), depth + 1)), _ => first } } _ => "?".into() }
}
pub fn colours(ctx: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> {
    let d = open(&one(inputs)?)?; let mut out: Vec<(String, BTreeSet<usize>)> = vec![];
    for (i, p) in d.page_iter().enumerate() { ctx.check()?; let mut note = |k: String| match out.iter_mut().find(|e| e.0 == k) { Some(e) => { e.1.insert(i + 1); } None => out.push((k, [i + 1].into())) };
        all_resources(&d, p, &mut |res, content| {
            if let Some(c) = get_dict(&d, res, "ColorSpace") { for (_, v) in c.iter() { note(space(&d, v, 0)); } }
            if let Some(x) = get_dict(&d, res, "Shading") { for (_, v) in x.iter() { if let Some(cs) = dict_of(look(&d, v)).and_then(|s| get(&d, s, "ColorSpace")) { note(format!("{} (shading)", space(&d, cs, 0))); } } }
            if let Some(x) = get_dict(&d, res, "XObject") { for (_, v) in x.iter() { if let Object::Stream(s) = look(&d, v) { if get_name(&d, &s.dict, "Subtype") == "Image" { let k = if matches!(get(&d, &s.dict, "ImageMask"), Some(Object::Boolean(true))) { "Stencil".into() } else { get(&d, &s.dict, "ColorSpace").map(|c| space(&d, c, 0)).unwrap_or_else(|| if s.filters().is_ok_and(|f| f.contains(&&b"JPXDecode"[..])) { "JPEG 2000".into() } else { "?".into() }) }; note(format!("{k} (image)")); } } } }
            if let Some(c) = content { for o in Ops::new(&c) { match o.op(&c) { b"rg" | b"RG" => note("DeviceRGB (drawing)".into()), b"k" | b"K" => note("DeviceCMYK (drawing)".into()), b"g" | b"G" => note("DeviceGray (drawing)".into()), _ => {} } } }
        }); }
    Ok(Reply::meta(json!(out.iter().map(|(k, v)| { let s = v.iter().take(12).map(|p| format!("page {p}")).collect::<Vec<_>>().join(", "); json!([k, if v.len() > 12 { format!("{s} and {} more", v.len() - 12) } else { s }]) }).collect::<Vec<_>>())))
}

/* ---------- attachments ---------- */
#[derive(Deserialize)] struct Pw { #[serde(default)] password: Option<String> }
pub fn attachments(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: Pw = params(p)?; let d = open_with(&one(inputs)?, p.password.as_deref())?; let mut spec: Vec<(String, Object, usize)> = vec![]; let c = d.catalog().e()?;
    if let Some(t) = get_dict(&d, c, "Names").and_then(|n| get_dict(&d, n, "EmbeddedFiles")) { spec.extend(name_tree(&d, t).into_iter().map(|(k, v)| (k, v, 0))); }
    if let Some(a) = get_arr(&d, c, "AF") { spec.extend(a.iter().map(|o| (String::new(), o.clone(), 0))); }
    for (i, p) in d.page_iter().enumerate() { for a in annot_refs(&d, p) { if let Some(x) = dict_of(look(&d, &a)) { if get_name(&d, x, "Subtype") == "FileAttachment" { if let Ok(f) = x.get(b"FS") { spec.push((String::new(), f.clone(), i + 1)); } } } } }
    let mut seen = HashSet::new(); let mut files = vec![]; let mut meta = vec![]; let n = spec.len();
    for (i, (key, o, page)) in spec.into_iter().enumerate() { ctx.check()?; ctx.progress(i as f32 / n as f32, "Reading attachments…");
        let Some(f) = dict_of(look(&d, &o)) else { continue }; let Some(ef) = get_dict(&d, f, "EF") else { continue }; let Some(r) = ["UF", "F", "Unix", "Mac", "DOS"].iter().find_map(|k| ef.get(k.as_bytes()).ok()) else { continue };
        if let Ok(id) = r.as_reference() { if page == 0 && !seen.insert(id) { continue; } } let Object::Stream(s) = look(&d, r) else { continue };
        let full = get_text(&d, f, "UF").or_else(|| get_text(&d, f, "F")).filter(|s| !s.trim().is_empty()).unwrap_or(key); let name = full.rsplit(['/', '\\']).next().unwrap_or("").trim().to_string(); let name = if name.is_empty() { format!("attachment-{}", files.len() + 1) } else { name };
        let Some(b) = plain(s) else { bail!("The attached file {name} could not be unpacked, so nothing was saved.") }; meta.push(json!({ "name": name, "page": page })); files.push(OutFile::new(name, "application/octet-stream", b)); }
    Ok(Reply::files(files).with(json!(meta)))
}
