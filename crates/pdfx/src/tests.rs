//! The operations on the sample files from both source projects, and on awkward pages made from them. Results are checked with qpdf, poppler and pypdf where they are installed.
use crate::doc::*;
use lopdf::{dictionary, Dictionary, Document, Object, Stream};
use og_core::*;
use std::path::PathBuf;
use std::process::Command;

pub fn fx(n: &str) -> Vec<u8> { let base = concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/"); std::fs::read(format!("{base}{n}")).unwrap_or_else(|e| panic!("{n}: {e}")) }
fn og(n: &str) -> Vec<u8> { fx(&format!("og/fixtures/{n}")) }
fn fb(n: &str) -> Vec<u8> { fx(&format!("fb/fixtures/{n}")) }
fn run(op: &str, p: Value, files: Vec<Vec<u8>>) -> Result<Reply> { let f = crate::OPS.iter().find(|o| o.0 == op).unwrap_or_else(|| panic!("no {op}")).1; f(&Ctx::test(), p, files.into_iter().enumerate().map(|(i, b)| Input::mem(format!("in{i}.pdf"), b)).collect()) }
fn first(r: Result<Reply>) -> Vec<u8> { let f = r.unwrap().files.remove(0); Input { name: f.name, mime: f.mime, data: f.data }.bytes().unwrap() }
/// Keep the file where a person can look at it, and have qpdf check it.
fn keep(n: &str, b: &[u8]) -> PathBuf {
    let d = std::env::temp_dir().join("offgrid-pdfx"); std::fs::create_dir_all(&d).unwrap(); let p = d.join(n); std::fs::write(&p, b).unwrap();
    if let Ok(o) = Command::new("qpdf").arg("--check").arg(&p).output() { assert!(o.status.success(), "qpdf {n}: {}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr)); } p
}
fn words(p: &PathBuf, page: usize) -> String { let o = Command::new("pdftotext").args(["-f", &page.to_string(), "-l", &page.to_string()]).arg(p).arg("-").output().expect("pdftotext"); String::from_utf8_lossy(&o.stdout).split_whitespace().collect::<Vec<_>>().join(" ") }
/// Everything in the file, unpacked: what someone digging for hidden words would see.
fn dug(b: &[u8]) -> String { let d = Document::load_mem(b).unwrap(); let mut s = String::from_utf8_lossy(b).into_owned(); for o in d.objects.values() { s.push_str(&format!("{o:?}")); if let Object::Stream(x) = o { if let Some(p) = plain(x) { s.push_str(&String::from_utf8_lossy(&p)); } } } s }
fn save_raw(mut d: Document) -> Vec<u8> { let mut v = vec![]; d.save_to(&mut v).unwrap(); v }
/// doc.pdf with every page awkward in its own way: turned 0, 90, 180, 270, a crop box away from the corner, settings kept on the page tree, and content that leaves the drawing state in a mess.
fn awkward() -> Vec<u8> {
    let mut d = Document::load_mem(&og("doc.pdf")).unwrap(); let ids = page_ids(&d);
    for (i, p) in ids.iter().enumerate() {
        let mut c = page_content(&d, *p).unwrap(); c.splice(0..0, b"1 0 0 1 100 -50 cm ".iter().copied()); c.extend(b" 2 0 0 2 30 30 cm q 0.5 g"); let c = d.add_object(Stream::new(Dictionary::new(), c));
        let res = inherited(&d, *p, "Resources").cloned().unwrap(); let pg = d.get_dictionary_mut(*p).unwrap(); pg.set("Contents", c); pg.remove(b"Resources"); pg.remove(b"MediaBox"); pg.set("Rotate", i as i64 * 90);
        let up = pg.get(b"Parent").unwrap().as_reference().unwrap(); let t = d.get_dictionary_mut(up).unwrap(); t.set("MediaBox", reals(&[100.0, -50.0, 695.0, 792.0])); t.set("CropBox", reals(&[120.0, 200.0, 620.0, 760.0])); let old = t.get(b"Resources").ok().cloned();
        let mut all = old.and_then(|o| o.as_dict().ok().cloned()).unwrap_or_default(); for (k, v) in res.as_dict().unwrap().iter() { let mut s = get_dict(&d, &all, &lossy(k)).cloned().unwrap_or_default(); if let Some(x) = dict_of(look(&d, v)) { for (a, b) in x.iter() { s.set(a.clone(), b.clone()); } all.set(k.clone(), s); } else { all.set(k.clone(), v.clone()); } }
        d.get_dictionary_mut(up).unwrap().set("Resources", all);
    }
    save_raw(d)
}
fn every_item(page: usize) -> Vec<Value> { let c = |t: &str, x: f64, y: f64, w: f64, h: f64, col: &str| json!({ "type": t, "page": page, "x": x, "y": y, "w": w, "h": h, "color": col, "width": 2 }); vec![
    json!({ "type": "text", "page": page, "x": 40, "y": 60, "size": 16, "font": "sans", "color": "#aa0000", "text": format!("Added on {page}: Ünïcödé Ж ½\nsecond line") }), json!({ "type": "text", "page": page, "x": 40, "y": 110, "size": 14, "font": "serifBold", "color": "#004400", "text": "Serif bold AVATAR שלום مرحبا" }), json!({ "type": "date", "page": page, "x": 40, "y": 135, "size": 12, "font": "mono", "color": "#111111", "text": "24/12/2026" }),
    c("highlight", 40.0, 160.0, 120.0, 14.0, "#ffe34d"), c("underline", 40.0, 180.0, 120.0, 14.0, "#d62828"), c("strike", 40.0, 200.0, 120.0, 14.0, "#d62828"), c("rect", 200.0, 160.0, 60.0, 40.0, "#0000ff"), c("ellipse", 280.0, 160.0, 60.0, 40.0, "#0000ff"), c("line", 200.0, 220.0, 60.0, 30.0, "#008800"), c("arrow", 280.0, 220.0, 60.0, 30.0, "#008800"), c("whiteout", 40.0, 230.0, 60.0, 30.0, "#000000"), c("check", 120.0, 230.0, 30.0, 30.0, "#008800"), c("cross", 160.0, 230.0, 30.0, 30.0, "#cc0000"),
    json!({ "type": "ink", "page": page, "x": 40, "y": 280, "w": 100, "h": 30, "color": "#aa00aa", "width": 3, "pts": [[40, 300], [70, 280], [100, 310], [140, 290]] }), json!({ "type": "image", "page": page, "x": 200, "y": 270, "w": 120, "h": 90, "img": 0 }), json!({ "type": "sign", "page": page, "x": 40, "y": 320, "w": 140, "h": 50, "img": 1 }), json!({ "type": "note", "page": page, "x": 330, "y": 60, "text": "Check – this" })] }

#[test]
fn edit_on_awkward_pages() {
    let src = awkward(); keep("awkward.pdf", &src); let items: Vec<Value> = (0..4).flat_map(every_item).collect(); let out = first(run("pdfx.edit", json!({ "items": items, "zoom": 1.4 }), vec![src, og("photo.jpg"), og("signature.png")])); let p = keep("edited.pdf", &out);
    for i in 0..4 { let t = words(&p, i + 1); for w in [&format!("Added on {i}: Ünïcödé Ж ½")[..], "second line", "Serif bold AVATAR", "24/12/2026", "שלום"] { assert!(t.contains(w) || t.contains(&w.chars().rev().collect::<String>()), "page {i} lacks {w}: {t}"); } }
    let d = open(&out).unwrap(); let pg = page_ids(&d); for p in &pg { let a = annot_refs(&d, *p); let a = dict_of(look(&d, a.last().unwrap())).unwrap().clone(); assert_eq!(get_text(&d, &a, "Contents").unwrap(), "Check – this"); let r = rect_in(&d, &a, "Rect").unwrap(); let v = page_box(&d, *p).view; assert!(r[0] >= v[0] && r[1] >= v[1] && r[2] <= v[2] && r[3] <= v[3], "note is off the page: {r:?}"); }
    // the photo stays the JPG it was
    assert!(d.objects.values().any(|o| matches!(o, Object::Stream(s) if s.filters().is_ok_and(|f| f == [&b"DCTDecode"[..]]) && s.dict.get(b"Width").is_ok_and(|w| w.as_i64().unwrap() > 100))));
}
#[test]
fn organise_awkward() {
    let r = run("pdfx.organise", json!({ "pages": [{ "src": 0, "n": 3, "rot": 90 }, { "src": 1, "n": 0, "rot": 0 }, { "blank": [595.28, 841.89], "rot": 90 }, { "src": 0, "n": 0, "rot": 0 }, { "src": 0, "n": 0, "rot": 180 }] }), vec![awkward(), og("doc-b.pdf")]); let out = first(r); let p = keep("organised.pdf", &out);
    let d = open(&out).unwrap(); let ids = page_ids(&d); assert_eq!(ids.iter().map(|p| page_box(&d, *p).rot).collect::<Vec<_>>(), [0, 0, 90, 0, 180]); assert_eq!(page_box(&d, ids[0]).view, [120.0, 200.0, 620.0, 760.0]); assert!(words(&p, 1).contains("Page 4")); assert!(words(&p, 5).contains("Page 1")); assert!(words(&p, 3).trim().is_empty());
    let all = dug(&out); assert!(!all.contains("Page 2 ") || !all.contains("on page 3"), "a removed page is still inside");
}
#[test]
fn redact_really_removes() {
    for (src, tag) in [(og("doc.pdf"), "plain"), (awkward(), "awkward")] {
        assert!(dug(&src).contains("jane.doe")); let marks: Vec<Value> = (0..4).map(|p| json!({ "page": p, "x": 40, "y": 60, "w": 300, "h": 40 })).collect(); let r = run("pdfx.redact", json!({ "marks": marks, "dpi": 150 }), vec![src.clone()]).unwrap(); assert_eq!(r.meta["pages"], 4); let out = first(Ok(r)); let p = keep(&format!("redacted-{tag}.pdf"), &out); for i in 1..=4 { assert!(words(&p, i).trim().is_empty()); } assert!(!dug(&out).contains("jane.doe") && !dug(&out).contains("Offgrid test document"));
        // one page only: the others keep their text, and nothing of the marked page's instructions is left
        let one = first(run("pdfx.redact", json!({ "marks": [{ "page": 1, "x": 0, "y": 0, "w": 9999, "h": 200 }], "dpi": 100 }), vec![src])); let p = keep(&format!("redacted-one-{tag}.pdf"), &one); assert!(words(&p, 1).contains("Page 1") && words(&p, 2).trim().is_empty() && !dug(&one).contains("on page 2") && !dug(&one).contains("Page 2"));
    }
    // a form page: the answer must leave the form as well
    let out = first(run("pdfx.redact", json!({ "marks": [{ "page": 0, "x": 0, "y": 0, "w": 600, "h": 800 }], "dpi": 100 }), vec![og("form.pdf")])); keep("redacted-form.pdf", &out); assert!(!dug(&out).contains("Jane Doe"));
}
#[test]
fn flatten_forms() {
    let out = first(run("pdfx.flatten", json!({ "scripts": true }), vec![og("form.pdf")])); let p = keep("flat-form.pdf", &out); assert!(words(&p, 1).contains("Jane Doe")); let d = open(&out).unwrap(); assert!(acroform(&d).is_none() && annot_refs(&d, page_ids(&d)[0]).is_empty());
    // the same form with every drawing taken out: they have to be made again
    let mut d = Document::load_mem(&og("form.pdf")).unwrap(); for o in d.objects.values_mut() { if let Object::Dictionary(x) = o { if x.has(b"Rect") { x.remove(b"AP"); } } } let r = run("pdfx.flatten", json!({}), vec![save_raw(d)]).unwrap(); assert_eq!(r.meta["fields"], 2); let p = keep("flat-form-bare.pdf", &first(Ok(r))); assert!(words(&p, 1).contains("Jane Doe"), "{}", words(&p, 1));
    let r = run("pdfx.flatten", json!({ "scripts": true }), vec![fb("private.pdf")]).unwrap(); assert!(r.meta["scripts"].as_i64().unwrap() > 0); assert!(!dug(&first(Ok(r))).contains("JavaScript"));
}
#[test]
fn flatten_every_kind() {
    let mut d = Document::load_mem(&og("doc-b.pdf")).unwrap(); let pg = page_ids(&d)[0]; d.get_dictionary_mut(pg).unwrap().set("Rotate", 90); let mut an: Vec<Object> = vec![]; let mut fields: Vec<Object> = vec![];
    let mk = || dictionary! { "BC" => reals(&[0.0, 0.0, 0.6]), "BG" => reals(&[0.95, 0.97, 1.0]) }; let tx = |t: &str, y: f64, h: f64, v: &str, extra: Dictionary| { let mut x = dictionary! { "Type" => "Annot", "Subtype" => "Widget", "FT" => "Tx", "T" => text_obj(t), "Rect" => reals(&[60.0, y, 260.0, y + h]), "V" => text_obj(v), "DA" => Object::string_literal("/Helv 0 Tf 0 0 0.5 rg"), "MK" => mk(), "F" => 4 }; for (k, v) in extra.into_iter() { x.set(k, v); } x };
    for x in [tx("a", 600.0, 20.0, "Left (plain)", Dictionary::new()), tx("b", 570.0, 20.0, "Centred", dictionary! { "Q" => 1 }), tx("c", 540.0, 20.0, "Right Žluťoučký", dictionary! { "Q" => 2 }), tx("d", 470.0, 60.0, "Several lines of text that have to wrap at the edge of the box\nand a new line", dictionary! { "Ff" => 1 << 12 }), tx("e", 440.0, 20.0, "AB12", dictionary! { "Ff" => 1 << 24, "MaxLen" => 8 }), tx("f", 410.0, 20.0, "secret", dictionary! { "Ff" => 1 << 13 }), tx("h", 380.0, 20.0, "HIDDEN", dictionary! { "F" => 2 }), tx("r", 280.0, 60.0, "Turned", dictionary! { "MK" => dictionary! { "R" => 90 } }),
        dictionary! { "Subtype" => "Widget", "FT" => "Btn", "T" => text_obj("k"), "Rect" => reals(&[300.0, 600.0, 316.0, 616.0]), "V" => "Yes", "AS" => "Yes", "MK" => mk() }, dictionary! { "Subtype" => "Widget", "FT" => "Btn", "Ff" => 1 << 15, "T" => text_obj("o"), "Rect" => reals(&[330.0, 600.0, 346.0, 616.0]), "V" => "A", "AS" => "A", "MK" => mk() },
        dictionary! { "Subtype" => "Widget", "FT" => "Ch", "Ff" => 1 << 17, "T" => text_obj("ch"), "Rect" => reals(&[300.0, 570.0, 420.0, 590.0]), "V" => text_obj("nz"), "Opt" => vec![Object::Array(vec![text_obj("nz"), text_obj("New Zealand")])], "MK" => mk() }] { let id = d.add_object(x); an.push(id.into()); fields.push(id.into()); }
    let c = |r: f64, g: f64, b: f64| reals(&[r, g, b]); for x in [dictionary! { "Subtype" => "Highlight", "Rect" => reals(&[60.0, 700.0, 260.0, 720.0]), "QuadPoints" => reals(&[60.0, 720.0, 260.0, 720.0, 60.0, 700.0, 260.0, 700.0]), "C" => c(1.0, 1.0, 0.0), "Contents" => text_obj("a hidden remark") }, dictionary! { "Subtype" => "Square", "Rect" => reals(&[300.0, 500.0, 360.0, 540.0]), "C" => c(1.0, 0.0, 0.0), "IC" => c(1.0, 0.9, 0.9) }, dictionary! { "Subtype" => "Circle", "Rect" => reals(&[380.0, 500.0, 440.0, 540.0]), "C" => c(0.0, 0.5, 0.0) }, dictionary! { "Subtype" => "Line", "Rect" => reals(&[300.0, 450.0, 440.0, 490.0]), "L" => reals(&[300.0, 450.0, 440.0, 490.0]), "C" => c(0.0, 0.0, 1.0) }, dictionary! { "Subtype" => "Ink", "Rect" => reals(&[300.0, 400.0, 440.0, 440.0]), "InkList" => vec![reals(&[300.0, 400.0, 350.0, 440.0, 400.0, 400.0, 440.0, 440.0])], "C" => c(0.5, 0.0, 0.5) }, dictionary! { "Subtype" => "FreeText", "Rect" => reals(&[300.0, 340.0, 440.0, 380.0]), "Contents" => text_obj("Typed on top"), "DA" => Object::string_literal("/Helv 14 Tf 1 0 0 rg") }, dictionary! { "Subtype" => "Squiggly", "Rect" => reals(&[300.0, 300.0, 440.0, 316.0]), "C" => c(1.0, 0.0, 0.0) }, dictionary! { "Subtype" => "Text", "Rect" => reals(&[500.0, 700.0, 520.0, 720.0]), "Contents" => text_obj("sticky") }] { an.push(d.add_object(x).into()); }
    d.get_dictionary_mut(pg).unwrap().set("Annots", an); let f = d.add_object(dictionary! { "Fields" => fields, "DR" => dictionary! { "Font" => dictionary! { "Helv" => dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding" } } } }); d.catalog_mut().unwrap().set("AcroForm", f);
    let src = save_raw(d); keep("kinds.pdf", &src); let r = run("pdfx.flatten", json!({ "annots": true, "scripts": true }), vec![src]).unwrap(); assert_eq!((r.meta["fields"].as_i64(), r.meta["annots"].as_i64()), (Some(11), Some(8))); let out = first(Ok(r)); let p = keep("flat-kinds.pdf", &out); let t = words(&p, 1); for w in ["Left (plain)", "Centred", "Right Žluťoučký", "to wrap", "New Zealand", "******", "Typed on top"] { assert!(t.contains(w), "lacks {w}: {t}"); } let all = dug(&out); assert!(!all.contains("HIDDEN") && !all.contains("remark") && !all.contains("sticky"));
}
#[test]
fn watermarks() {
    let out = first(run("pdfx.unwatermark", json!({ "text": "DRAFT" }), vec![og("watermarked.pdf")])); let p = keep("unmarked.pdf", &out); assert!(!words(&p, 1).contains("DRAFT") && words(&p, 1).contains("quick brown fox"));
    assert!(run("pdfx.unwatermark", json!({}), vec![og("doc.pdf")]).unwrap().files.is_empty());
    // marked block, layer, and letters set one by one
    let mut d = Document::load_mem(&og("doc-b.pdf")).unwrap(); let pg = page_ids(&d)[0]; let oc = d.add_object(dictionary! { "Type" => "OCG", "Name" => text_obj("Watermark") }); d.catalog_mut().unwrap().set("OCProperties", dictionary! { "OCGs" => vec![oc.into()], "D" => Dictionary::new() }); let mut res = inherited(&d, pg, "Resources").unwrap().as_dict().unwrap().clone(); let font = String::from_utf8(get_dict(&d, &res, "Font").unwrap().iter().next().unwrap().0.clone()).unwrap(); res.set("Properties", dictionary! { "oc1" => oc }); let mut c = page_content(&d, pg).unwrap(); c.extend(format!(" /Artifact <</Type /Pagination /Subtype /Watermark>> BDC q BT /{font} 40 Tf 100 400 Td (ARTIFACT) Tj ET Q EMC /OC /oc1 BDC BT /{font} 40 Tf 100 300 Td (LAYER) Tj ET EMC BT /{font} 40 Tf 100 200 Td (S) Tj 30 0 Td (E) Tj 30 0 Td (C) Tj ET BT /{font} 12 Tf 100 100 Td (after) Tj ET").bytes()); let c = d.add_object(Stream::new(Dictionary::new(), c)); let x = d.get_dictionary_mut(pg).unwrap(); x.set("Contents", c); x.set("Resources", res);
    let r = run("pdfx.unwatermark", json!({ "text": "S E C" }), vec![save_raw(d)]).unwrap(); assert_eq!((&r.meta["artifacts"], &r.meta["ocg"], &r.meta["text"]), (&json!(1), &json!(1), &json!(1)), "{}", r.meta); let t = words(&keep("unmarked2.pdf", &first(Ok(r))), 1); assert!(!t.contains("ARTIFACT") && !t.contains("LAYER") && !t.contains('S') && t.contains("after"), "{t}");
}
#[test]
fn metadata_and_privacy() {
    let out = first(run("pdfx.set_meta", json!({ "title": "Naïve ✓", "author": "A", "subject": "", "keywords": "one; two", "creator": "", "producer": "" }), vec![og("doc.pdf")])); keep("meta.pdf", &out); let m = run("pdfx.meta", json!({}), vec![out.clone()]).unwrap().meta; assert_eq!((&m["title"], &m["keywords"], &m["pages"]), (&json!("Naïve ✓"), &json!("one, two"), &json!(4))); assert!(m["modified"].as_str().unwrap().starts_with("20"));
    let out = first(run("pdfx.strip_meta", json!({}), vec![out])); let m = run("pdfx.meta", json!({}), vec![out]).unwrap().meta; assert!(m["title"] == "" && m["modified"].is_null());
    let s = run("pdfx.scan", json!({}), vec![fb("private.pdf")]).unwrap().meta; let fix: Vec<String> = s.as_array().unwrap().iter().filter_map(|f| f["fix"].as_str().map(String::from)).collect(); assert!(["info", "js", "files", "comments", "photos", "revisions"].iter().all(|k| fix.iter().any(|f| f == k)), "{s}"); let out = first(run("pdfx.clean", json!({ "on": fix }), vec![fb("private.pdf")])); keep("private-clean.pdf", &out); let again = run("pdfx.scan", json!({}), vec![out.clone()]).unwrap().meta; assert!(again.as_array().unwrap().iter().all(|f| f["fix"].is_null()), "{again}"); let all = dug(&out); for w in ["Jane Doe", "JavaScript", "budget.txt", "Sample Camera"] { assert!(!all.contains(w), "{w} is still inside"); }
    let out = first(run("pdfx.clean", json!({ "on": ["form"] }), vec![og("form.pdf")])); keep("form-clean.pdf", &out); assert!(!dug(&out).contains("Jane Doe"));
}
#[test]
fn covered_words() {
    let r = run("pdfx.redcheck", json!({}), vec![fb("report.pdf")]).unwrap().meta; assert_eq!(r["pages"].as_array().unwrap().len(), 1, "{r}"); assert_eq!(r["pages"][0]["page"], 2); assert!(r["pages"][0]["hits"].to_string().contains("PELICAN"), "{r}");
    for f in ["article.pdf", "doc.pdf", "form.pdf", "doc-b.pdf", "attach.pdf"] { let r = run("pdfx.redcheck", json!({}), vec![fb(f)]).unwrap().meta; assert!(r["pages"].as_array().unwrap().is_empty() && r["need"].as_array().unwrap().is_empty(), "{f}: {r}"); }
    // boxes drawn with the editor, black, white and blue, on awkward pages
    for col in ["#000000", "#ffffff", "#2244cc"] { let items: Vec<Value> = (0..4).flat_map(|p| (0..40).map(move |k| json!({ "type": "line", "page": p, "x": -50, "y": k * 20, "w": 900, "h": 0, "width": 30, "color": col }))).collect(); let b = first(run("pdfx.edit", json!({ "items": items }), vec![awkward()])); let r = run("pdfx.redcheck", json!({}), vec![b]).unwrap().meta; assert_eq!(r["pages"].as_array().unwrap().len(), 4, "{col}: {r}"); }
}
#[test]
fn fingerprints() {
    let out = first(run("pdfx.mark", json!({ "copies": [{ "code": "deadbeef", "name": "x.pdf" }] }), vec![og("doc.pdf")])); let p = keep("marked.pdf", &out); let how = |b: Vec<u8>| run("pdfx.trace", json!({}), vec![b]).unwrap().meta; let r = how(out.clone()); assert_eq!(r[0], json!({ "code": "deadbeef", "how": "hidden text" })); assert_eq!(r[1]["how"], "file details");
    // only a picture of it left: the dots still tell
    let flat = first(run("pdfx.redact", json!({ "all": true, "dpi": 150, "quality": 92 }), vec![out])); assert_eq!(how(flat), json!([{ "code": "deadbeef", "how": "dot pattern" }])); assert_eq!(how(og("doc.pdf")), json!([])); let _ = p;
    let out = first(run("pdfx.mark", json!({ "copies": [{ "code": "0badf00d", "name": "x.pdf" }] }), vec![awkward()])); assert_eq!(how(out)[0]["code"], "0badf00d");
}
#[test]
fn looks_inside() {
    let f = run("pdfx.facts", json!({}), vec![og("doc.pdf"), og("locked.pdf"), b"not a pdf".to_vec(), fb("broken.pdf")]).unwrap().meta; assert_eq!((&f[0]["pages"], &f[0]["header"], &f[0]["encrypted"]), (&json!(4), &json!("1.3"), &json!(false))); assert_eq!(f[1]["encrypted"], true); assert_eq!(f[1]["pages"], 4, "{f}"); assert_eq!(f[2]["pages"], 0); assert_eq!(f[3]["pages"], 3, "{f}");
    let e = run("pdfx.attachments", json!({}), vec![og("locked.pdf")]).err().unwrap(); assert_eq!(e.code, Some("password")); assert!(run("pdfx.attachments", json!({ "password": "secret" }), vec![og("locked.pdf")]).is_ok()); let r = run("pdfx.attachments", json!({}), vec![og("attach.pdf")]).unwrap(); assert_eq!(r.files[0].name, "notes.txt"); assert_eq!(first(Ok(r)), b"Attached notes for the test.\n");
    let s = run("pdfx.page_sizes", json!({}), vec![awkward()]).unwrap().meta; assert_eq!((s[1]["w"].as_f64(), s[1]["h"].as_f64(), &s[1]["cropped"]), (Some(560.0), Some(500.0), &json!(true)));
    for op in ["pdfx.sizes", "pdfx.structure", "pdfx.fonts", "pdfx.colours", "pdfx.meta"] { for f in ["article.pdf", "report.pdf", "form.pdf", "photo-heavy.pdf", "private.pdf", "scanned.pdf"] { run(op, json!({}), vec![fb(f)]).unwrap_or_else(|e| panic!("{op} {f}: {e}")); } assert!(run(op, json!({}), vec![b"%PDF-1.4 rubbish".to_vec()]).is_err()); assert!(run(op, json!({}), vec![vec![]]).is_err()); }
}
#[test]
fn pictures() {
    let r = run("pdfx.render", json!({ "pages": [1, 3], "dpi": 72, "fmt": "png", "name": "d" }), vec![og("doc.pdf")]).unwrap(); assert_eq!(r.files.iter().map(|f| &f.name[..]).collect::<Vec<_>>(), ["d-2.png", "d-4.png"]); let im = image::load_from_memory(&first(Ok(r))).unwrap(); assert_eq!((im.width(), im.height()), (596, 842).min((595.28f64.ceil() as u32, 841.89f64.ceil() as u32)));
    for f in ["jpeg", "webp"] { let b = first(run("pdfx.render", json!({ "pages": [0], "dpi": 96, "fmt": f, "name": "d", "crop": [10, 20, 300, 200] }), vec![awkward()])); let im = image::load_from_memory(&b).unwrap(); assert_eq!((im.width(), im.height()), (300, 200)); }
    let r = run("pdfx.pictures", json!({ "fmt": "png", "min": 32, "name": "d" }), vec![og("doc.pdf")]).unwrap(); assert_eq!(r.meta["pics"], json!([{ "page": 1, "w": 320, "h": 240 }])); let r = run("pdfx.pictures", json!({ "fmt": "jpeg", "min": 32, "name": "d" }), vec![fb("scanned.pdf")]).unwrap(); assert_eq!(r.files.len(), 2, "{}", r.meta);
    assert_eq!(run("pdfx.render", json!({ "pages": [0], "dpi": 72, "fmt": "png", "name": "d" }), vec![og("locked.pdf")]).err().unwrap().code, Some("password")); assert!(run("pdfx.render", json!({ "pages": [0], "dpi": 72, "fmt": "png", "name": "d", "password": "secret" }), vec![og("locked.pdf")]).is_ok()); assert!(run("pdfx.render", json!({ "pages": [9], "dpi": 72, "fmt": "png", "name": "d" }), vec![og("doc.pdf")]).is_err());
}
/// Cut and scrambled files must give an answer or an error, never a panic or a hang.
#[test]
fn damaged_files() {
    let ctx: [(&str, Value); 13] = [("pdfx.facts", json!({})), ("pdfx.meta", json!({})), ("pdfx.sizes", json!({})), ("pdfx.structure", json!({})), ("pdfx.fonts", json!({})), ("pdfx.colours", json!({})), ("pdfx.attachments", json!({})), ("pdfx.scan", json!({})), ("pdfx.clean", json!({ "on": ["info", "xmp", "js", "files", "comments", "form", "photos"] })), ("pdfx.flatten", json!({ "annots": true, "scripts": true })), ("pdfx.unwatermark", json!({ "text": "a" })), ("pdfx.edit", json!({ "items": [{ "type": "text", "page": 0, "x": 1, "y": 1, "text": "x" }] })), ("pdfx.pictures", json!({ "fmt": "png", "name": "a" }))];
    let mut seed = 7u32; let mut rnd = move |n: usize| { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; seed as usize % n };
    for f in ["private.pdf", "form.pdf", "report.pdf"] { let b = fb(f); for k in 0..6 { let mut x = b.clone(); if k % 2 == 0 { x.truncate(b.len() * (k + 2) / 9); } for _ in 0..20 { let i = rnd(x.len()); x[i] = rnd(256) as u8; } for (op, p) in &ctx { let t = std::time::Instant::now(); let _ = run(op, p.clone(), vec![x.clone()]); assert!(t.elapsed().as_secs() < 20, "{op} on {f} took too long"); } } }
}
/// Not a check: how lopdf's own text reading compares (the screens stay on pdf.js), and how long 600 DPI takes.
#[test] #[ignore] fn measure() {
    for f in ["article", "report", "doc", "form", "private", "watermarked"] { let d = Document::load_mem(&fb(&format!("{f}.pdf"))).unwrap(); let n: Vec<u32> = (1..=page_ids(&d).len() as u32).collect(); let t = d.extract_text(&n).unwrap_or_default(); println!("{f}: lopdf {} words", t.split_whitespace().count()); }
    for fmt in ["png", "jpeg", "webp"] { for f in [og("doc.pdf"), fb("photo-heavy.pdf"), fb("article.pdf")] { let t = std::time::Instant::now(); let n = page_ids(&open(&f).unwrap()).len(); let r = run("pdfx.render", json!({ "pages": (0..n).collect::<Vec<_>>(), "dpi": 600, "fmt": fmt, "name": "d" }), vec![f]).unwrap(); println!("{fmt} 600 DPI, {n} pages: {:?}, {} KB, need {}", t.elapsed(), r.files.iter().map(|f| match &f.data { Data::Mem(v) => v.len() as u64, Data::File(p) => std::fs::metadata(p).unwrap().len() }).sum::<u64>() / 1024, r.meta["need"]); } }
    if let Ok(b) = std::env::var("BIG").map(|p| std::fs::read(p).unwrap()) { let n = page_ids(&open(&b).unwrap()).len(); for (op, p) in [("pdfx.facts", json!({})), ("pdfx.fonts", json!({})), ("pdfx.colours", json!({})), ("pdfx.scan", json!({})), ("pdfx.organise", json!({ "pages": (0..n).rev().map(|i| json!({ "src": 0, "n": i, "rot": 90 })).collect::<Vec<_>>() })), ("pdfx.edit", json!({ "items": (0..n).map(|i| json!({ "type": "text", "page": i, "x": 9, "y": 9, "text": "x" })).collect::<Vec<_>>() })), ("pdfx.redact", json!({ "marks": [{ "page": 5, "x": 0, "y": 0, "w": 99, "h": 99 }], "dpi": 150 })), ("pdfx.redcheck", json!({})), ("pdfx.mark", json!({ "copies": [{ "code": "deadbeef", "name": "x.pdf" }] })), ("pdfx.trace", json!({})), ("pdfx.render", json!({ "pages": (0..n).collect::<Vec<_>>(), "dpi": 150, "fmt": "jpeg", "name": "d", "zip": "d.zip" }))] { let t = std::time::Instant::now(); let r = run(op, p, vec![b.clone()]).unwrap(); println!("{op}, {n} pages: {:?}, {} KB", t.elapsed(), r.files.iter().map(|f| match &f.data { Data::Mem(v) => v.len() as u64, Data::File(p) => std::fs::metadata(p).unwrap().len() }).sum::<u64>() / 1024); } }
}
