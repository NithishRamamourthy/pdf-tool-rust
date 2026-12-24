//! Flattening: form answers and comments become part of the page.
use crate::doc::*;
use crate::edit::{oval, Rgb};
use crate::text::{Fonts, Kind};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use og_core::*;
use serde::Deserialize;

/// Names of the form fields.
pub fn list(_: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> { let d = open(&crate::info::one(inputs)?)?; Ok(Reply::meta(json!({ "fields": fields(&d).into_iter().map(|f| f.name).collect::<Vec<_>>(), "xfa": acroform(&d).is_some_and(|f| f.has(b"XFA")) }))) }

#[derive(Deserialize)] struct P { #[serde(default)] annots: bool, #[serde(default)] scripts: bool }
pub fn flatten(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: P = params(p)?; let mut d = open(&crate::info::one(inputs)?)?; let fs = fields(&d); let count = fs.len(); let form = acroform(&d).cloned().unwrap_or_default(); let stale = matches!(get(&d, &form, "NeedAppearances"), Some(Object::Boolean(true)));
    let dr = get_dict(&d, &form, "DR").cloned().unwrap_or_default(); let mut fonts = Fonts::default();
    let mut owner = std::collections::HashMap::new(); for (i, f) in fs.iter().enumerate() { for w in &f.widgets { if let Ok(r) = w.as_reference() { owner.insert(r, i); } } }
    let ids = page_ids(&d); let (mut drawn, mut pages, mut unseen) = (0usize, 0usize, 0usize);
    for (k, page) in ids.iter().enumerate() {
        ctx.check()?; ctx.progress(k as f32 / ids.len() as f32, format!("Page {} of {}…", k + 1, ids.len())); let list = annot_refs(&d, *page); if list.is_empty() { continue; } let mut keep = vec![]; let mut ops = String::new(); let mut here = false;
        for r in list {
            let Some(a) = dict_of(look(&d, &r)).cloned() else { continue }; let sub = get_name(&d, &a, "Subtype"); let widget = sub == "Widget"; if !widget && !p.annots { keep.push(r); continue; }
            if widget && count == 0 && !p.annots { keep.push(r); continue; }
            if !widget && !matches!(sub.as_str(), "Link" | "Popup") { drawn += 1; here = true; if !get_text(&d, &a, "Contents").unwrap_or_default().trim().is_empty() && !matches!(sub.as_str(), "FreeText" | "Stamp") { unseen += 1; } }
            if get_num(&d, &a, "F").unwrap_or(0.0) as i64 & 0b100010 != 0 || matches!(sub.as_str(), "Link" | "Popup") { continue; }
            let Some(rect) = rect_in(&d, &a, "Rect") else { continue }; let field = r.as_reference().ok().and_then(|r| owner.get(&r)).map(|i| &fs[*i].dict);
            let mut ap = if widget && stale && field.is_some_and(|f| matches!(get_name(&d, f, "FT").as_str(), "Tx" | "Ch")) { None } else { appearance(&d, &a) };
            if ap.is_none() { ap = if widget { match field { Some(f) => draw_field(&mut d, &mut fonts, f, &a, rect, &dr)?, None => None } } else { draw_annot(&mut d, &mut fonts, &sub, &a, rect)? }; }
            let Some(id) = ap else { continue }; let Ok(Object::Stream(s)) = d.get_object(id) else { continue }; let bb = rect_in(&d, &s.dict, "BBox").unwrap_or([0.0, 0.0, rect[2] - rect[0], rect[3] - rect[1]]); let m = get_arr(&d, &s.dict, "Matrix").map(|v| v.iter().filter_map(num).collect::<Vec<_>>()).filter(|v| v.len() == 6).map(|v| [v[0], v[1], v[2], v[3], v[4], v[5]]).unwrap_or([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
            let t = bbox_of(m, bb); let (tw, th) = (t[2] - t[0], t[3] - t[1]); if tw <= 0.0 || th <= 0.0 { continue; } let (sx, sy) = ((rect[2] - rect[0]) / tw, (rect[3] - rect[1]) / th);
            { let no_res = !s.dict.has(b"Resources"); let dr = dr.clone(); if let Ok(Object::Stream(s)) = d.get_object_mut(id) { s.dict.set("Type", "XObject"); s.dict.set("Subtype", "Form"); if no_res { s.dict.set("Resources", dr); } if !s.dict.has(b"BBox") { s.dict.set("BBox", reals(&bb)); } } }
            let key = add_resource(&mut d, *page, "XObject", "OgA", Object::Reference(id))?; ops.push_str(&format!("q {} 0 0 {} {} {} cm /{key} Do Q\n", n(sx), n(sy), n(rect[0] - t[0] * sx), n(rect[1] - t[1] * sy)));
        }
        pages += here as usize; if !ops.is_empty() { append_content(&mut d, *page, &ops)?; } let pg = d.get_dictionary_mut(*page).e()?; if keep.is_empty() { pg.remove(b"Annots"); } else { pg.set("Annots", keep); }
    }
    if count > 0 || p.annots { set_acroform(&mut d, None); if let Ok(c) = d.catalog_mut() { c.remove(b"NeedsRendering"); } } let scripts = if p.scripts { strip_scripts(&mut d) } else { 0 };
    let missing: String = fonts.missing.iter().collect(); fonts.finish(&mut d)?; Ok(Reply::file(OutFile::pdf("flattened.pdf", save(&mut d)?)).with(json!({ "fields": count, "scripts": scripts, "annots": drawn, "pages": pages, "texts": unseen, "missing": missing })))
}
/// The drawing a comment or form box brings along, for the state it is in.
fn appearance(d: &Document, a: &Dictionary) -> Option<ObjectId> {
    let ap = get_dict(d, a, "AP")?; let r = ap.get(b"N").ok()?; match look(d, r) { Object::Stream(_) => r.as_reference().ok(), Object::Dictionary(x) => { let st = get_name(d, a, "AS"); let st = if st.is_empty() { get_name(d, a, "V") } else { st }; x.get(st.as_bytes()).or_else(|_| x.get(b"Off")).ok()?.as_reference().ok().filter(|r| matches!(d.get_object(*r), Ok(Object::Stream(_)))) } _ => None }
}
fn colour(d: &Document, a: &Dictionary, k: &str) -> Option<Rgb> { let v: Vec<f64> = get_arr(d, a, k)?.iter().filter_map(num).collect(); match v[..] { [g] => Some(Rgb(g, g, g)), [r, g, b] => Some(Rgb(r, g, b)), [c, m, y, k] => Some(Rgb((1.0 - c) * (1.0 - k), (1.0 - m) * (1.0 - k), (1.0 - y) * (1.0 - k))), _ => None } }
fn form_obj(d: &mut Document, w: f64, h: f64, ops: String, res: Dictionary, m: Option<M>) -> ObjectId { let mut x = dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => reals(&[0.0, 0.0, w, h]), "Resources" => res }; if let Some(m) = m { x.set("Matrix", reals(&m)); } d.add_object(Stream::new(x, ops.into_bytes())) }

const HELV: [u16; 95] = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
/// Lays out field text: the form's own font for plain letters when its widths are known, Helvetica otherwise, and the bundled font for everything else.
struct Face { key: String, widths: Option<(i64, Vec<f64>)>, res: Dictionary, plain: bool }
impl Face {
    fn new(d: &Document, dr: &Dictionary, name: &str, value: &str) -> Face {
        let plain = value.chars().all(|c| (' '..='~').contains(&c) || c == '\n'); let f = get_dict(d, dr, "Font").and_then(|f| f.get(name.as_bytes()).ok());
        if let (true, Some(r), Some(x)) = (plain, f, f.and_then(|f| dict_of(look(d, f)))) { let sub = get_name(d, x, "Subtype"); let base = get_name(d, x, "BaseFont"); let enc_ok = !matches!(get(d, x, "Encoding"), Some(Object::Dictionary(e)) if e.has(b"BaseEncoding") && get_name(d, e, "BaseEncoding") == "MacExpertEncoding");
            let w = get_arr(d, x, "Widths").map(|w| (get_num(d, x, "FirstChar").unwrap_or(0.0) as i64, w.iter().map(|o| num(look(d, o)).unwrap_or(0.0)).collect::<Vec<_>>())).filter(|(a, w)| *a <= 32 && *a + w.len() as i64 >= 122);
            let symbolic = get_dict(d, x, "FontDescriptor").and_then(|f| get_num(d, f, "Flags")).unwrap_or(32.0) as i64 & 4 != 0; let courier = base.contains("Courier");
            if matches!(sub.as_str(), "Type1" | "TrueType") && enc_ok && !symbolic && (w.is_some() || courier || (base == "Helvetica" || base == "ArialMT")) { let w = w.or(courier.then(|| (32, vec![600.0; 95]))); return Face { key: name.into(), widths: w, res: dictionary! { name => r.clone() }, plain: true }; } }
        Face { key: "OgHelv".into(), widths: None, res: dictionary! { "OgHelv" => dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica", "Encoding" => "WinAnsiEncoding" } }, plain }
    }
    fn width(&self, s: &str, size: f64, d: &mut Document, fonts: &mut Fonts) -> f64 { if !self.plain { return fonts.line(d, Kind::Sans, s, size).1; } s.bytes().map(|b| match &self.widths { Some((a, w)) => w.get((b as i64 - a) as usize).copied().unwrap_or(500.0), None => HELV.get((b as usize).wrapping_sub(32)).copied().unwrap_or(556) as f64 }).sum::<f64>() / 1000.0 * size }
    fn show(&self, s: &str, size: f64, d: &mut Document, fonts: &mut Fonts) -> String { if !self.plain { return fonts.line(d, Kind::Sans, s, size).0; } let e: String = s.chars().flat_map(|c| if matches!(c, '(' | ')' | '\\') { vec!['\\', c] } else { vec![c] }).collect(); format!("/{} {} Tf ({e}) Tj\n", self.key, n(size)) }
}
fn wrap(s: &str, size: f64, max: f64, face: &Face, d: &mut Document, f: &mut Fonts) -> Vec<String> {
    let mut out = vec![]; for para in s.split('\n') { let mut cur = String::new(); for word in para.split_inclusive(' ') { let t = format!("{cur}{word}"); if !cur.is_empty() && face.width(t.trim_end(), size, d, f) > max { out.push(std::mem::take(&mut cur).trim_end().to_string()); cur = word.to_string(); } else { cur = t; }
        while cur.chars().count() > 1 && face.width(cur.trim_end(), size, d, f) > max { let mut k = cur.chars().count() - 1; while k > 1 && face.width(&cur.chars().take(k).collect::<String>(), size, d, f) > max { k -= 1; } out.push(cur.chars().take(k).collect()); cur = cur.chars().skip(k).collect(); } } out.push(cur.trim_end().to_string()); } out
}
/// A drawing for a form box that has none (or an old one).
fn draw_field(d: &mut Document, fonts: &mut Fonts, f: &Dictionary, a: &Dictionary, rect: [f64; 4], dr: &Dictionary) -> Result<Option<ObjectId>> {
    let (rw, rh) = (rect[2] - rect[0], rect[3] - rect[1]); let mk = get_dict(d, a, "MK").cloned().unwrap_or_default(); let turn = (get_num(d, &mk, "R").unwrap_or(0.0) as i64).rem_euclid(360); let (w, h) = if turn % 180 != 0 { (rh, rw) } else { (rw, rh) }; if w <= 0.0 || h <= 0.0 { return Ok(None); }
    let m = match turn { 90 => Some([0.0, 1.0, -1.0, 0.0, rw, 0.0]), 180 => Some([-1.0, 0.0, 0.0, -1.0, rw, rh]), 270 => Some([0.0, -1.0, 1.0, 0.0, 0.0, rh]), _ => None };
    let ft = get_name(d, f, "FT"); let ff = get_num(d, f, "Ff").unwrap_or(0.0) as i64; let bw = get_dict(d, a, "BS").and_then(|b| get_num(d, b, "W")).unwrap_or(1.0).clamp(0.0, 20.0); let mut ops = String::new(); let mut res = Dictionary::new(); let radio = ft == "Btn" && ff & (1 << 15) != 0;
    if let Some(c) = colour(d, &mk, "BG") { ops.push_str(&if radio { format!("{}{}f\n", c.fill(), oval(w / 2.0, h / 2.0, w / 2.0, h / 2.0)) } else { format!("{}0 0 {} {} re f\n", c.fill(), n(w), n(h)) }); }
    let border = colour(d, &mk, "BC"); if let Some(c) = border { if bw > 0.0 { ops.push_str(&if radio { format!("{}{} w {}S\n", c.stroke(), n(bw), oval(w / 2.0, h / 2.0, (w - bw) / 2.0, (h - bw) / 2.0)) } else { format!("{}{} w {} {} {} {} re S\n", c.stroke(), n(bw), n(bw / 2.0), n(bw / 2.0), n(w - bw), n(h - bw)) }); } }
    let value = |d: &Document, k: &str| match get(d, f, k) { Some(Object::Stream(s)) => plain(s).map(|b| lossy(&b)), Some(Object::Array(v)) => Some(v.iter().filter_map(|x| text(look(d, x))).collect::<Vec<_>>().join("\n")), Some(o) => text(o), None => None };
    match ft.as_str() {
        "Btn" if ff & (1 << 16) == 0 => { let st = get_name(d, a, "AS"); let v = get_name(d, f, "V"); let on = if st.is_empty() { !v.is_empty() && v != "Off" } else { st != "Off" };
            if on { if radio { ops.push_str(&format!("0 g {}f\n", oval(w / 2.0, h / 2.0, w / 4.0, h / 4.0))); } else { ops.push_str(&format!("0 G {} w 1 J 1 j {} {} m {} {} l {} {} l S\n", n((w.min(h) / 8.0).max(1.0)), n(w * 0.2), n(h * 0.5), n(w * 0.42), n(h * 0.24), n(w * 0.8), n(h * 0.78))); } } }
        "Btn" => { let t = get_text(d, &mk, "CA").unwrap_or_default(); if !t.is_empty() { let face = Face::new(d, dr, "", &t); let mut s = (h * 0.5).clamp(4.0, 12.0); while s > 4.0 && face.width(&t, s, d, fonts) > w - 4.0 { s -= 0.5; } let tw = face.width(&t, s, d, fonts); let o = face.show(&t, s, d, fonts); ops.push_str(&format!("BT 0 g 1 0 0 1 {} {} Tm {o}ET\n", n((w - tw) / 2.0), n((h - s * 0.72) / 2.0))); res = face.res; } }
        "Tx" | "Ch" => {
            let mut v = value(d, "V").unwrap_or_default().replace("\r\n", "\n").replace('\r', "\n");
            if ft == "Ch" { if let Some(o) = get_arr(d, f, "Opt") { let show = |x: &str| o.iter().find_map(|p| match look(d, p) { Object::Array(q) if q.first().and_then(|e| text(look(d, e))).as_deref() == Some(x) => q.get(1).and_then(|e| text(look(d, e))), _ => None }).unwrap_or(x.to_string()); v = v.split('\n').map(show).collect::<Vec<_>>().join("\n"); } }
            if v.trim().is_empty() { if ops.is_empty() { return Ok(None); } } else {
                if ff & (1 << 13) != 0 && ft == "Tx" { v = "*".repeat(v.chars().count()); }
                let da = value(d, "DA").unwrap_or_default(); let (mut fname, mut size, mut col) = (String::new(), 0.0, String::new()); let c = da.as_bytes(); for o in Ops::new(c) { match o.op(c) { b"Tf" => { if let Some((_, x)) = o.arg(c, 0) { fname = lossy(&name_of(x)); } size = o.arg(c, 1).and_then(|x| lossy(x.1).parse().ok()).unwrap_or(0.0); } b"g" | b"rg" | b"k" => col = lossy(&c[o.start..o.end]), _ => {} } } let col = if col.is_empty() { "0 g".into() } else { col };
                let multi = ft == "Tx" && ff & (1 << 12) != 0; if !multi && !(ft == "Ch" && v.contains('\n')) { v = v.replace('\n', " "); } let face = Face::new(d, dr, &fname, &v); let pad = if border.is_some() { bw } else { 0.0 } + 2.0; let q = get_num(d, a, "Q").or_else(|| get_num(d, f, "Q")).unwrap_or(0.0) as i64; let inner = (w - pad * 2.0).max(1.0);
                let comb = get_num(d, f, "MaxLen").unwrap_or(0.0) as usize; let mut body = String::new();
                if ft == "Tx" && ff & (1 << 24) != 0 && !multi && (1..=500).contains(&comb) { let cell = w / comb as f64; let s = if size > 0.0 { size } else { (h * 0.65).min(cell * 1.4).clamp(4.0, 24.0) }; for (i, ch) in v.chars().take(comb).enumerate() { let t = ch.to_string(); let tw = face.width(&t, s, d, fonts); let o = face.show(&t, s, d, fonts); body.push_str(&format!("1 0 0 1 {} {} Tm {o}", n(cell * i as f64 + (cell - tw) / 2.0), n((h - s * 0.72) / 2.0))); } }
                else if multi || v.contains('\n') { let mut s = if size > 0.0 { size } else { 12.0 }; let mut lines; loop { lines = wrap(&v, s, inner, &face, d, fonts); if size > 0.0 || s <= 4.0 || lines.len() as f64 * s * 1.15 <= h - pad * 2.0 { break; } s -= 0.5; } for (i, t) in lines.iter().enumerate() { if t.is_empty() { continue; } let tw = face.width(t, s, d, fonts); let o = face.show(t, s, d, fonts); body.push_str(&format!("1 0 0 1 {} {} Tm {o}", n(pad + match q { 1 => (inner - tw) / 2.0, 2 => inner - tw, _ => 0.0 }), n(h - pad - s * 0.9 - i as f64 * s * 1.15))); } }
                else { let mut s = if size > 0.0 { size } else { (h * 0.68).clamp(4.0, 24.0) }; if size <= 0.0 { let tw = face.width(&v, s, d, fonts); if tw > inner { s = (s * inner / tw).max(4.0); } } let tw = face.width(&v, s, d, fonts); let o = face.show(&v, s, d, fonts); body = format!("1 0 0 1 {} {} Tm {o}", n(pad + match q { 1 => (inner - tw) / 2.0, 2 => inner - tw, _ => 0.0 }), n((h - s * 0.72) / 2.0)); }
                ops.push_str(&format!("q 0 0 {} {} re W n BT {col} {body}ET Q\n", n(w), n(h))); res = if face.plain { face.res } else { fonts.resources() }; } }
        _ => return Ok(None),
    }
    if ops.is_empty() { return Ok(None); } let mut r = Dictionary::new(); if !res.is_empty() { r.set("Font", res); } Ok(Some(form_obj(d, w, h, ops, r, m)))
}
/// A drawing for a comment that has none, the way viewers draw one.
fn draw_annot(d: &mut Document, fonts: &mut Fonts, sub: &str, a: &Dictionary, rect: [f64; 4]) -> Result<Option<ObjectId>> {
    let (w, h) = (rect[2] - rect[0], rect[3] - rect[1]); if w <= 0.0 || h <= 0.0 { return Ok(None); } let c = colour(d, a, "C"); let ink = c.unwrap_or(Rgb(0.0, 0.0, 0.0)); let fill = colour(d, a, "IC"); let bw = get_dict(d, a, "BS").and_then(|b| get_num(d, b, "W")).or_else(|| get_arr(d, a, "Border").and_then(|b| b.get(2)).and_then(num)).unwrap_or(1.0).clamp(0.0, 50.0);
    let pts = |k: &str| -> Vec<(f64, f64)> { get_arr(d, a, k).map(|v| v.iter().filter_map(|x| num(look(d, x))).collect::<Vec<_>>().chunks_exact(2).map(|p| (p[0] - rect[0], p[1] - rect[1])).collect()).unwrap_or_default() }; let path = |v: &[(f64, f64)]| v.iter().enumerate().map(|(i, p)| format!("{} {} {} ", n(p.0), n(p.1), if i == 0 { "m" } else { "l" })).collect::<String>();
    let paint = match (fill.is_some(), bw > 0.0 && c.is_some()) { (true, true) => "B", (true, false) => "f", (false, true) => "S", _ => "n" }; let pen = format!("{}{}{} w ", fill.map(|f| f.fill()).unwrap_or_default(), ink.stroke(), n(bw)); let mut res = Dictionary::new(); let mut ops = String::new(); let alpha = get_num(d, a, "CA").unwrap_or(1.0); let mut gs = dictionary! { "Type" => "ExtGState", "ca" => real(alpha), "CA" => real(alpha) };
    match sub {
        "Highlight" | "Underline" | "StrikeOut" | "Squiggly" => { let mut q = pts("QuadPoints"); if q.len() < 4 { q = vec![(0.0, h), (w, h), (0.0, 0.0), (w, 0.0)]; } if sub == "Highlight" { gs.set("BM", "Multiply"); }
            for p in q.chunks_exact(4) { let (x0, x1) = (p.iter().map(|p| p.0).fold(f64::MAX, f64::min), p.iter().map(|p| p.0).fold(f64::MIN, f64::max)); let (y0, y1) = (p.iter().map(|p| p.1).fold(f64::MAX, f64::min), p.iter().map(|p| p.1).fold(f64::MIN, f64::max)); let t = ((y1 - y0) / 16.0).max(0.5);
                ops.push_str(&match sub { "Highlight" => format!("{}{} {} {} {} re f\n", c.unwrap_or(Rgb(1.0, 0.9, 0.2)).fill(), n(x0), n(y0), n(x1 - x0), n(y1 - y0)), "Squiggly" => { let k = ((x1 - x0) / (t * 3.0)).ceil().clamp(1.0, 2000.0) as usize; let v: Vec<_> = (0..=k).map(|i| (x0 + (x1 - x0) * i as f64 / k as f64, y0 + t * if i % 2 == 0 { 1.0 } else { 2.5 })).collect(); format!("{}{} w {}S\n", ink.stroke(), n(t), path(&v)) } _ => { let y = if sub == "Underline" { y0 + t * 1.5 } else { (y0 + y1) / 2.0 }; format!("{}{} w {} {} m {} {} l S\n", ink.stroke(), n(t), n(x0), n(y), n(x1), n(y)) } }); } }
        "Square" => ops = format!("{pen}{} {} {} {} re {paint}\n", n(bw / 2.0), n(bw / 2.0), n((w - bw).max(0.0)), n((h - bw).max(0.0))),
        "Circle" => ops = format!("{pen}{}{paint}\n", oval(w / 2.0, h / 2.0, ((w - bw) / 2.0).max(0.0), ((h - bw) / 2.0).max(0.0))),
        "Line" => ops = format!("{pen}{}S\n", path(&pts("L"))), "PolyLine" => ops = format!("{pen}{}S\n", path(&pts("Vertices"))), "Polygon" => ops = format!("{pen}{}h {paint}\n", path(&pts("Vertices"))),
        "Ink" => { let l: Vec<Vec<(f64, f64)>> = get_arr(d, a, "InkList").map(|v| v.iter().filter_map(|x| look(d, x).as_array().ok()).map(|v| v.iter().filter_map(num).collect::<Vec<_>>().chunks_exact(2).map(|p| (p[0] - rect[0], p[1] - rect[1])).collect()).collect()).unwrap_or_default(); ops = format!("{pen}1 J 1 j {}S\n", l.iter().map(|v| path(v)).collect::<String>()); }
        "FreeText" => { let t = get_text(d, a, "Contents").unwrap_or_default().replace("\r\n", "\n").replace('\r', "\n"); let da = get_text(d, a, "DA").unwrap_or_default(); let c2 = da.as_bytes(); let (mut size, mut col) = (12.0, "0 g".to_string()); for o in Ops::new(c2) { match o.op(c2) { b"Tf" => size = o.arg(c2, 1).and_then(|x| lossy(x.1).parse().ok()).filter(|v: &f64| *v > 0.0).unwrap_or(12.0), b"g" | b"rg" | b"k" => col = lossy(&c2[o.start..o.end]), _ => {} } }
            if let Some(c) = c { ops.push_str(&format!("{}0 0 {} {} re f\n", c.fill(), n(w), n(h))); } let face = Face::new(d, &Dictionary::new(), "", &t); let mut body = String::new(); for (i, l) in wrap(&t, size, (w - 4.0).max(1.0), &face, d, fonts).iter().enumerate() { if l.is_empty() { continue; } let o = face.show(l, size, d, fonts); body.push_str(&format!("1 0 0 1 2 {} Tm {o}", n(h - 2.0 - size * 0.9 - i as f64 * size * 1.15))); } ops.push_str(&format!("BT {col} {body}ET\n")); res.set("Font", if face.plain { face.res } else { fonts.resources() }); }
        _ => return Ok(None),
    }
    res.set("ExtGState", dictionary! { "Gs" => gs }); Ok(Some(form_obj(d, w, h, format!("/Gs gs {ops}"), res, None)))
}
