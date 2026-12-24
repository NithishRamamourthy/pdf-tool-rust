//! Stamping text or a picture onto pages: watermarks, page numbers, headers and footers, dates, Bates numbers.
//! Everything is placed on the page as it is seen, so turned and cropped pages come out upright.
use crate::{compress, doc::*, font::{Face, Font}, pages, save::stream};
use lopdf::{Dictionary, Document, Object};
use og_core::{bail, json, Ctx, Error, Input, OutFile, Reply, Result, Value};
use std::collections::{HashMap, HashSet};

fn fill(tpl: &str, vals: &[(&str, &str)]) -> String { let mut out = String::new(); let mut rest = tpl; while let Some(a) = rest.find('{') { out += &rest[..a]; rest = &rest[a..]; match rest.find('}').and_then(|e| vals.iter().find(|v| v.0 == &rest[1..e]).map(|v| (e, v.1))) { Some((e, v)) => { out += v; rest = &rest[e + 1..]; } None => { out.push('{'); rest = &rest[1..]; } } } out + rest }
fn colour(h: &str) -> [f64; 3] { let n = u32::from_str_radix(h.trim_start_matches('#'), 16).unwrap_or(0); [n >> 16 & 255, n >> 8 & 255, n & 255].map(|v| v as f64 / 255.0) }
/// A name no page uses yet for something of this kind, so it can be added to resource lists that pages share.
pub fn free_name(d: &Pdf, kind: &str, stem: &str) -> String { let mut taken = HashSet::new(); for i in 0..d.len() { if let Some(x) = get_dict(&d.doc, d.page(i), b"Resources").and_then(|r| get_dict(&d.doc, r, kind.as_bytes())) { taken.extend(x.iter().map(|e| e.0.clone()).filter(|k| k.starts_with(stem.as_bytes()))); } } (1..).map(|n| format!("{stem}{n}")).find(|n| !taken.contains(n.as_bytes())).unwrap() }
/// Add a font, picture or graphics state to a page's resources, wherever the page keeps them.
pub fn add_resource(doc: &mut Document, page: Id, kind: &str, key: &str, id: Id) {
    fn end(doc: &Document, d: &Dictionary, k: &[u8]) -> Option<Id> { let mut last = None; let mut o = d.get(k).ok()?; for _ in 0..32 { match o { Object::Reference(r) => { last = Some(*r); o = doc.objects.get(r)?; } Object::Dictionary(_) => return last, _ => return None } } None }
    let home = dict_of(doc, page).and_then(|p| end(doc, p, b"Resources")); let res = match home { Some(r) => dict_of(doc, r), None => dict_of(doc, page).and_then(|p| p.get(b"Resources").ok()).and_then(as_dict) }.cloned().unwrap_or_default();
    match end(doc, &res, kind.as_bytes()) { Some(k) => { dict_mut(doc, k).unwrap().set(key, id); } None => { let mut res = res; let mut x = res.get(kind.as_bytes()).ok().and_then(as_dict).cloned().unwrap_or_default(); x.set(key, id); res.set(kind, x); match home { Some(r) => { doc.objects.insert(r, Object::Dictionary(res)); } None => dict_mut(doc, page).unwrap().set("Resources", res) } } }
}

/// Params: op ("watermark", "numbers", "header", "date", "bates") and the screen's settings; `dateText` is the date already written out.
/// The first input is the PDF, the second the picture for a picture watermark.
/// `at: { index, total }` treats a one-page PDF as that page of a longer one (for the preview).
pub fn stamp(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p = P(v); let mut it = inputs.into_iter(); let file = it.next().ok_or_else(|| Error::new("Add a PDF first."))?; let picture = it.next(); let (full, stem) = (file.name.clone(), file.stem()); let mut d = open(&file.bytes()?)?; let op = p.str("op").to_string(); let n = d.len();
    let (from, total) = match p.0["at"].as_object() { Some(a) => (a.get("index").and_then(Value::as_u64).unwrap_or(0) as usize, a.get("total").and_then(Value::as_u64).unwrap_or(1) as usize), None => (0, n) };
    let chosen: HashSet<usize> = ranges(p.str("range"), total)?.into_iter().collect(); if chosen.is_empty() { bail!("No pages match that range."); } let skip = p.on("skip"); let start = p.or("start", 1.0) as i64; let shift = start - 1 - skip as i64;
    let mut font = Font::builtin(Face::named(p.str("font"))); let font_id = d.doc.new_object_id(); let is_pic = op == "watermark" && p.str("kind") == "picture"; let [r, g, b] = colour(p.str("color")); let paint = format!("{} {} {} rg {} {} {} RG\n", fmt(r), fmt(g), fmt(b), fmt(r), fmt(g), fmt(b)); let alpha = (p.or("opacity", 100.0) / 100.0).clamp(0.0, 1.0);
    let (fname, gname, xname) = (free_name(&d, "Font", "OgF"), free_name(&d, "ExtGState", "OgG"), free_name(&d, "XObject", "OgI")); let gs = if alpha < 1.0 { let mut x = Dictionary::new(); x.set("Type", name("ExtGState")); x.set("ca", real(alpha)); x.set("CA", real(alpha)); Some(add(&mut d.doc, x)) } else { None };
    let pic = if is_pic { let f = picture.ok_or_else(|| Error::new("Choose a picture first."))?; Some(compress::embed_picture(&mut d.doc, &f.bytes()?)?) } else { None };
    if op == "watermark" && !is_pic && p.str("text").trim().is_empty() { bail!("Type the watermark text first."); }
    let mut same: HashMap<String, Id> = HashMap::new(); let mut count = 0i64;
    for i in 0..n {
        ctx.check()?; let nth = i + from; if !chosen.contains(&nth) || (skip && nth == 0) { continue; } ctx.progress(i as f32 / n as f32 * 0.8, format!("Page {} of {n}", i + 1)); let geo = d.geo(i); let (w, h) = geo.points(); let to_page = Mat::scale(1.0 / geo.unit, 1.0 / geo.unit).then(geo.view()); let key = format!("{w} {h} {:?}", to_page.0);
        let made = if op == "watermark" { same.get(&key).copied() } else { None };
        let id = match made { Some(id) => id, None => {
            let mut c = format!("q\n{}{}", to_page.cm(), if gs.is_some() { format!("/{gname} gs\n") } else { String::new() });
            match op.as_str() {
                "watermark" => { let ang = p.or("angle", 0.0); let turn = Mat::turn(ang); c += "/Artifact <</Type /Pagination /Subtype /Watermark>> BDC\n";
                    // Half sizes of one mark, and how to draw it with its middle at a point.
                    let (hw, hh, step, rise, draw): (f64, f64, f64, f64, Box<dyn Fn(f64, f64) -> String>) = if let Some((_, iw, ih)) = pic { let pw = w * p.or("pscale", 50.0).max(0.1) / 100.0; let ph = pw * ih / iw; let x = xname.clone(); (pw / 2.0, ph / 2.0, pw.max(ph) * 1.4, 0.8, Box::new(move |cx, cy| format!("q\n{}/{x} Do\nQ\n", Mat([pw, 0.0, 0.0, ph, -pw / 2.0, -ph / 2.0]).then(turn).then(Mat::shift(cx, cy)).cm()))) }
                        else { let size = p.or("size", 64.0).clamp(1.0, 2000.0); let text = p.str("text"); let tw = font.width(text, size); let show = font.show(text, size); c += &paint; let f = fname.clone(); (tw / 2.0, size / 2.0, tw.max(size) * 0.9 + size * 2.0, 0.6, Box::new(move |cx, cy| format!("BT\n/{f} {} Tf\n{} Tm\n{show}\nET\n", fmt(size), Mat::shift(-tw / 2.0, -size / 3.0).then(turn).then(Mat::shift(cx, cy)).nums()))) };
                    if p.on("tile") { let reach = (hw * hw + hh * hh).sqrt() * 1.1; let step = step.max(4.0); let mut y = -h; while y < h * 2.0 { let odd = (y / step + 0.5).floor() as i64 % 2 != 0; let mut x = -w; while x < w * 2.0 { let cx = x + if odd { step / 2.0 } else { 0.0 }; if cx > -reach && cx < w + reach && y > -reach && y < h + reach { c += &draw(cx, y); } x += step; } y += step * rise; } if c.len() > 20_000_000 { bail!("That would repeat the watermark too many times. Make it bigger."); } } else { c += &draw(w / 2.0, h / 2.0); } c += "EMC\n"; }
                _ => { let size = p.or("size", 10.0).clamp(1.0, 500.0); let m = mm(p.or("margin", 10.0)); c += &paint; let digits = p.or("digits", 6.0).clamp(1.0, 30.0) as usize; let bn = start + count; let bates = format!("{}{}{:0digits$}{}", p.str("prefix"), if bn < 0 { "-" } else { "" }, bn.abs(), p.str("suffix"));
                    let (ns, ts) = ((nth as i64 + 1 + shift).to_string(), (total as i64 + shift).to_string()); let vals = [("n", ns.as_str()), ("total", ts.as_str()), ("date", p.str("dateText")), ("file", full.as_str()), ("bates", bates.as_str())]; let tpl: Vec<(&str, &str)> = match op.as_str() { "header" => vec![(p.str("hl"), "tl"), (p.str("hc"), "tc"), (p.str("hr"), "tr"), (p.str("fl"), "bl"), (p.str("fc"), "bc"), (p.str("fr"), "br")], "bates" => vec![("{bates}", p.str("pos"))], _ => vec![(p.str("format"), p.str("pos"))] };
                    for (t, pos) in &tpl { let text = fill(t, &vals); if text.is_empty() { continue; } let tw = font.width(&text, size); let x = match pos.get(1..2) { Some("l") => m, Some("r") => w - m - tw, _ => (w - tw) / 2.0 }; let top = pos.starts_with('t'); let y = if top { h - m - size } else { m }; c += &format!("/Artifact <</Type /Pagination /Subtype /{}>> BDC\nBT\n/{fname} {} Tf\n1 0 0 1 {} {} Tm\n{}\nET\nEMC\n", if top { "Header" } else { "Footer" }, fmt(size), fmt(x), fmt(y), font.show(&text, size)); }
                    if op == "header" && p.on("line") { let any = |a: usize| tpl[a..a + 3].iter().any(|t| !t.0.is_empty()); let mut line = |y: f64| c += &format!("/Artifact BMC\n0.5 w {} {} m {} {} l S\nEMC\n", fmt(m), fmt(y), fmt(w - m), fmt(y)); if any(0) { line(h - m - size * 1.5) } if any(3) { line(m + size * 1.6) } } }
            }
            c += "Q\n"; let id = add(&mut d.doc, stream(Dictionary::new(), c.as_bytes())); if op == "watermark" { same.insert(key, id); } id } };
        count += 1; pages::wrap(&mut d, i, ""); let mut all: Vec<Object> = match d.page(i).get(b"Contents") { Ok(Object::Array(a)) => a.clone(), _ => vec![] }; all.push(id.into()); d.page_mut(i).set("Contents", all); let page = d.pages[i];
        if let Some(g) = gs { add_resource(&mut d.doc, page, "ExtGState", &gname, g); } if let Some(x) = pic { add_resource(&mut d.doc, page, "XObject", &xname, x.0); } else { add_resource(&mut d.doc, page, "Font", &fname, font_id); }
    }
    let missing = font.missing(); if !is_pic { font.finish_at(&mut d.doc, font_id)?; } ctx.progress(0.9, "Saving"); ctx.check()?; let suffix = match op.as_str() { "watermark" => "watermarked", "numbers" => "numbered", "header" => "header-footer", "date" => "dated", _ => "bates" };
    Ok(Reply::file(OutFile::pdf(format!("{stem}-{suffix}.pdf"), d.save()?)).with(json!({ "missing": missing, "stamped": count })))
}

#[cfg(test)]
mod tests { use super::*; #[test] fn fills() { assert_eq!(fill("Page {n} of {total} {x} {", &[("n", "2"), ("total", "9")]), "Page 2 of 9 {x} {"); } }
