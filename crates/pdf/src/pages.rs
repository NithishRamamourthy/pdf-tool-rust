//! Page operations: joining, splitting, picking, turning, resizing and laying pages out on sheets.
use crate::{copy::*, doc::*, save, save::stream};
use lopdf::{Dictionary, Document, Object};
use og_core::{bail, json, Ctx, Error, Input, OutFile, Reply, Result, Value};
use std::collections::HashMap;

const NONE: &str = "No pages match that range.";
fn size(n: &str) -> Option<(f64, f64)> { Some(match n { "A3" => (841.89, 1190.55), "A4" => (595.28, 841.89), "A5" => (419.53, 595.28), "A6" => (297.64, 419.53), "B5" => (498.9, 708.66), "Letter" => (612.0, 792.0), "Legal" => (612.0, 1008.0), "Tabloid" => (792.0, 1224.0), "Executive" => (521.86, 756.0), _ => return None }) }
pub(crate) fn one(inputs: Vec<Input>) -> Result<(String, Vec<u8>)> { let f = inputs.into_iter().next().ok_or_else(|| Error::new("Add a PDF first."))?; Ok((f.stem(), f.bytes()?)) }
/// Page numbers for a file name, cut short when there are very many.
fn tag(idx: &[usize]) -> String { let s = show_ranges(idx).replace(", ", "_"); if s.len() <= 60 { return s; } let cut = s[..60].rfind('_').unwrap_or(60); format!("{}-and-more", &s[..cut]) }
fn answer(files: Vec<(String, Vec<u8>, usize)>) -> Reply { let pages: Vec<usize> = files.iter().map(|f| f.2).collect(); Reply::files(files.into_iter().map(|(n, b, _)| OutFile::pdf(n, b)).collect()).with(json!({ "pages": pages })) }
fn pick(ctx: &Ctx, src: &mut Source, idx: &[usize], keep: Keep, take: bool) -> Result<Vec<u8>> { let mut b = Builder::new(); b.add(ctx, src, idx, keep, take)?; ctx.check()?; b.save() }
fn single(ctx: &Ctx, name: String, bytes: Vec<u8>, idx: Vec<usize>, keep: Keep) -> Result<Reply> { let mut s = Source::new(open(&bytes)?); drop(bytes); let out = pick(ctx, &mut s, &idx, keep, true)?; Ok(answer(vec![(name, out, idx.len())])) }

/// What a file is, without changing it: { pages, encrypted, needsPassword, sizes: [[w, h]] as seen in points, rotations, version }. `password` is optional.
pub fn info(_: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p = P(v); let mut all = vec![]; for f in inputs { let b = f.bytes()?; let pw = Some(p.str("password")).filter(|s| !s.is_empty()); all.push(match open_with(&b, pw) {
        Ok(d) => { let g: Vec<Geo> = (0..d.len()).map(|i| d.geo(i)).collect(); let r = |v: f64| (v * 100.0).round() / 100.0; json!({ "pages": d.len(), "encrypted": d.was_encrypted, "needsPassword": false, "sizes": g.iter().map(|g| { let (w, h) = g.points(); [r(w), r(h)] }).collect::<Vec<_>>(), "rotations": g.iter().map(|g| g.rot).collect::<Vec<_>>(), "version": d.doc.version }) }
        Err(e) if e.code == Some("password") || e.code == Some("unsupported") => json!({ "pages": null, "encrypted": true, "needsPassword": e.code == Some("password"), "sizes": [], "rotations": [], "error": e.msg }), Err(e) => json!({ "pages": null, "encrypted": false, "needsPassword": false, "sizes": [], "rotations": [], "error": e.msg }) }); }
    let first = all.first().cloned().unwrap_or(Value::Null); let mut m = first; m["files"] = json!(all); Ok(Reply::meta(m))
}

/// Params: outName, blank, ranges: ["", "1-3", ...] one per file.
pub fn merge(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p = P(v); let n = inputs.len(); if n == 0 { bail!("Add at least two PDFs to merge."); } let mut b = Builder::new();
    for (i, f) in inputs.into_iter().enumerate() {
        ctx.check()?; ctx.progress(i as f32 / n as f32 * 0.8, format!("Adding {}", f.name)); let label = f.name.clone(); let named = |e: Error| if n > 1 && e.code != Some("cancelled") { Error { msg: format!("{label}: {}", e.msg), code: e.code } } else { e };
        let mut s = Source::new(open(&f.bytes()?).map_err(named)?); let idx = ranges(p.0["ranges"][i].as_str().unwrap_or(""), s.len()).map_err(named)?; if idx.is_empty() { return Err(named(Error::new(NONE))); } b.add(ctx, &mut s, &idx, Keep::Whole, true)?;
        if p.on("blank") && i + 1 < n && b.out.len() % 2 == 1 { let (w, h) = b.last_size(); b.blank(w, h); }
    }
    ctx.progress(0.85, "Saving"); ctx.check()?; let pages = b.out.len(); let name = match p.str("outName").trim() { "" => "merged", x => x }.trim_end_matches(".pdf").to_string(); Ok(answer(vec![(format!("{name}.pdf"), b.save()?, pages)]))
}
/// Params: how ("each", "every", "half", "ranges"), every, ranges ("1-3; 4-6").
pub fn split(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p = P(v); let (name, bytes) = one(inputs)?; let mut s = Source::new(open(&bytes)?); drop(bytes); let n = s.len(); let all: Vec<usize> = (0..n).collect();
    let groups: Vec<Vec<usize>> = match p.str("how") { "every" => all.chunks(p.or("every", 1.0).max(1.0) as usize).map(|c| c.to_vec()).collect(), "half" => { let m = n.div_ceil(2); vec![all[..m].to_vec(), all[m..].to_vec()] } "ranges" => p.str("ranges").split([';', '\n']).filter(|r| !r.trim().is_empty()).map(|r| ranges(r, n)).collect::<Result<_>>()?, _ => all.chunks(1).map(|c| c.to_vec()).collect() };
    let groups: Vec<_> = groups.into_iter().filter(|g| !g.is_empty()).collect(); if groups.is_empty() { bail!("{NONE}"); } let total = groups.len(); let mut out = vec![]; let mut used: HashMap<String, usize> = HashMap::new();
    for (i, g) in groups.into_iter().enumerate() { ctx.check()?; ctx.progress(i as f32 / total as f32, format!("File {} of {total}", i + 1)); let b = pick(ctx, &mut s, &g, Keep::Part, false)?; let mut nm = format!("{name}-{}", tag(&g)); let k = used.entry(nm.clone()).or_insert(0); *k += 1; if *k > 1 { nm = format!("{nm} ({k})"); } out.push((format!("{nm}.pdf"), b, g.len())); }
    Ok(answer(out))
}
pub fn extract(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); let (name, bytes) = one(inputs)?; let mut s = Source::new(open(&bytes)?); drop(bytes); let idx = ranges(p.str("range"), s.len())?; if idx.is_empty() { bail!("{NONE}"); } let b = pick(ctx, &mut s, &idx, Keep::Part, true)?; Ok(answer(vec![(format!("{name}-pages-{}.pdf", tag(&idx)), b, idx.len())])) }
pub fn delete(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p = P(v); let (name, bytes) = one(inputs)?; let mut s = Source::new(open(&bytes)?); drop(bytes); let n = s.len(); let del: std::collections::HashSet<usize> = ranges(p.str("range"), n)?.into_iter().collect(); if del.is_empty() { bail!("{NONE}"); } if del.len() >= n { bail!("That would delete every page."); }
    let idx: Vec<usize> = (0..n).filter(|i| !del.contains(i)).collect(); let b = pick(ctx, &mut s, &idx, Keep::Whole, true)?; Ok(answer(vec![(format!("{name}-edited.pdf"), b, idx.len())]))
}
pub fn duplicate(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p = P(v); let (name, bytes) = one(inputs)?; let mut s = Source::new(open(&bytes)?); drop(bytes); let n = s.len(); let mut dup = ranges(p.str("range"), n)?; if dup.is_empty() { bail!("{NONE}"); } dup.sort_unstable(); dup.dedup(); let times = p.or("times", 2.0).clamp(2.0, 100_000.0) as usize; if n + dup.len() * (times - 1) > 50_000 { bail!("That would make {} pages. Choose fewer copies.", n + dup.len() * (times - 1)); }
    let mut idx = vec![]; if p.str("where") == "end" { idx.extend(0..n); for _ in 1..times { idx.extend(&dup); } } else { for i in 0..n { idx.push(i); if dup.binary_search(&i).is_ok() { idx.extend(std::iter::repeat_n(i, times - 1)); } } } let b = pick(ctx, &mut s, &idx, Keep::Whole, true)?; Ok(answer(vec![(format!("{name}-duplicated.pdf"), b, idx.len())]))
}
pub fn reverse(ctx: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> { let (name, bytes) = one(inputs)?; let mut s = Source::new(open(&bytes)?); drop(bytes); let idx: Vec<usize> = (0..s.len()).rev().collect(); let b = pick(ctx, &mut s, &idx, Keep::Whole, true)?; Ok(answer(vec![(format!("{name}-reversed.pdf"), b, idx.len())])) }
/// Params: which ("odd", "even", "both").
pub fn oddeven(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p = P(v); let (name, bytes) = one(inputs)?; let mut s = Source::new(open(&bytes)?); drop(bytes); let n = s.len(); let which = p.str("which"); let mut out = vec![];
    for (w, from) in [("odd", 0), ("even", 1)] { if which == if w == "odd" { "even" } else { "odd" } { continue; } let idx: Vec<usize> = (from..n).step_by(2).collect(); if idx.is_empty() { if which == "even" { bail!("This PDF has only one page, so it has no even pages."); } continue; } let b = pick(ctx, &mut s, &idx, Keep::Part, false)?; out.push((format!("{name}-{w}.pdf"), b, idx.len())); } Ok(answer(out))
}
/// One PDF with all fronts then all backs, or two PDFs. Params: backReversed.
pub fn frontback(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p = P(v); let rev = p.on("backReversed"); if inputs.len() > 2 { bail!("Add one PDF, or two: the fronts and the backs."); } if inputs.len() == 1 { let (name, bytes) = one(inputs)?; let n = open(&bytes)?.len(); let h = n.div_ceil(2); let mut back: Vec<usize> = (h..n).collect(); if rev { back.reverse(); } let mut idx = vec![]; for i in 0..h { idx.push(i); if let Some(b) = back.get(i) { idx.push(*b); } } return single(ctx, format!("{name}-collated.pdf"), bytes, idx, Keep::Whole); }
    let mut it = inputs.into_iter(); let (Some(a), Some(b)) = (it.next(), it.next()) else { bail!("Add a PDF first.") }; let mut b0 = Builder::new(); let mut f = Source::new(open(&a.bytes()?)?); let nf = f.len(); b0.add(ctx, &mut f, &(0..nf).collect::<Vec<_>>(), Keep::Whole, true)?; drop(f); let mut k = Source::new(open(&b.bytes()?)?); let nb = k.len(); let mut order: Vec<usize> = (0..nb).collect(); if rev { order.reverse(); } b0.add(ctx, &mut k, &order, Keep::Whole, true)?;
    let all = std::mem::take(&mut b0.out.pages); for i in 0..nf.max(nb) { if i < nf { b0.out.pages.push(all[i]); } if i < nb { b0.out.pages.push(all[nf + i]); } } let n = b0.out.len(); Ok(answer(vec![("scans-collated.pdf".into(), b0.save()?, n)]))
}

fn edit(ctx: &Ctx, inputs: Vec<Input>, f: impl FnOnce(&Ctx, &mut Pdf) -> Result<String>) -> Result<Reply> { let (name, bytes) = one(inputs)?; let mut d = open(&bytes)?; drop(bytes); let suffix = f(ctx, &mut d)?; ctx.check()?; let n = d.len(); Ok(answer(vec![(format!("{name}-{suffix}.pdf"), d.save()?, n)])) }
/// Params: deg (90, 180, 270), range.
pub fn rotate(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); edit(ctx, inputs, |_, d| { let mut idx = ranges(p.str("range"), d.len())?; if idx.is_empty() { bail!("{NONE}"); } idx.sort_unstable(); idx.dedup(); for i in idx { let r = (d.geo(i).rot + p.or("deg", 90.0) as i64).rem_euclid(360); d.page_mut(i).set("Rotate", r); } Ok("rotated".into()) }) }
fn sides(p: &P) -> [f64; 4] { ["top", "right", "bottom", "left"].map(|k| mm(p.or(k, 0.0))) }
/// Params: top, right, bottom, left in mm (of the page as it is seen), range, hard.
pub fn crop(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); edit(ctx, inputs, |_, d| {
    let mut idx = ranges(p.str("range"), d.len())?; if idx.is_empty() { bail!("{NONE}"); } idx.sort_unstable(); idx.dedup(); let m = sides(&p); for i in idx { let g = d.geo(i); let [t, r, b, l] = m.map(|x| x / g.unit); let (w, h) = g.seen(); if w - l - r < 10.0 / g.unit || h - t - b < 10.0 / g.unit { bail!("Those margins would leave nothing of page {}.", i + 1); } let mut n = g.view().on_box([l, b, w - r, h - t]);
        // Negative margins show more of the page, up to its real edge.
        n = [n[0].max(g.media[0]), n[1].max(g.media[1]), n[2].min(g.media[2]), n[3].min(g.media[3])]; let pg = d.page_mut(i); pg.set("CropBox", rect(n)); if p.on("hard") { pg.set("MediaBox", rect(n)); } inner_boxes(&mut d.doc, d.pages[i], |b| [b[0].max(n[0]), b[1].max(n[1]), b[2].min(n[2]), b[3].min(n[3])]); }
    Ok("cropped".into()) }) }
/// Bleed, trim and art boxes have to stay inside the page.
fn inner_boxes(doc: &mut Document, id: Id, f: impl Fn([f64; 4]) -> [f64; 4]) { let Some(d) = dict_of(doc, id).cloned() else { return }; for k in [&b"BleedBox"[..], b"TrimBox", b"ArtBox"] { if d.has(k) { let n = get_box(doc, &d, k).map(&f).filter(|b| b[2] - b[0] > 1.0 && b[3] - b[1] > 1.0); let p = dict_mut(doc, id).unwrap(); match n { Some(b) => p.set(k, rect(b)), None => { p.remove(k); } } } } }
/// Params: top, right, bottom, left in mm (of the page as it is seen), range.
pub fn margins(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); edit(ctx, inputs, |ctx, d| {
    let mut idx = ranges(p.str("range"), d.len())?; if idx.is_empty() { bail!("{NONE}"); } idx.sort_unstable(); idx.dedup(); let m = sides(&p); for i in idx { ctx.check()?; let g = d.geo(i); let [t, r, b, l] = m.map(|x| x / g.unit); let (w, h) = g.seen(); if w + l + r < 10.0 || h + t + b < 10.0 { bail!("Those margins would leave nothing of page {}.", i + 1); } let n = g.view().on_box([-l, -b, w + r, h + t]);
        // Anything that was hidden past the old edge must stay hidden in the new margin.
        let c = g.crop; wrap(d, i, &format!("{} {} {} {} re W n\n", fmt(c[0]), fmt(c[1]), fmt(c[2] - c[0]), fmt(c[3] - c[1]))); let pg = d.page_mut(i); pg.set("MediaBox", rect(n)); pg.set("CropBox", rect(n)); }
    Ok("margins".into()) }) }
/// Params: size ("A4" ... or "custom" with w, h in mm), fit ("fit", "stretch"), keepOrient.
pub fn resize(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); edit(ctx, inputs, |ctx, d| {
    let (tw, th) = match size(p.str("size")) { Some(s) => s, None => (mm(p.or("w", 0.0)), mm(p.or("h", 0.0))) }; if !(10.0..=14400.0).contains(&tw) || !(10.0..=14400.0).contains(&th) { bail!("Type a page size between 4 mm and 5080 mm."); } let mut moved = HashMap::new(); let n = d.len();
    for i in 0..n { ctx.check()?; ctx.progress(i as f32 / n as f32 * 0.8, ""); let g = d.geo(i); let (w, h) = g.seen(); let (tw, th) = if p.on("keepOrient") && (w > h) != (tw > th) && w != h { (th, tw) } else { (tw, th) };
        let (sx, sy) = if p.str("fit") == "stretch" { (tw / w, th / h) } else { let k = (tw / w).min(th / h); (k, k) }; let (pw, ph) = if g.rot % 180 == 0 { (tw, th) } else { (th, tw) }; let new = Geo { media: [0.0, 0.0, pw, ph], crop: [0.0, 0.0, pw, ph], rot: g.rot, unit: 1.0 };
        let m = g.view().inverse().then(Mat::scale(sx, sy)).then(Mat::shift((tw - w * sx) / 2.0, (th - h * sy) / 2.0)).then(new.view()); reshape(d, i, &g, new.media, m)?; moved.insert(d.pages[i], m); }
    move_dests(&mut d.doc, &moved); Ok(if p.str("size").is_empty() { "resized".into() } else { p.str("size").to_string() }) }) }

/// Put the page's own content between `before` and what comes after, with its graphics state closed off.
pub fn wrap(d: &mut Pdf, i: usize, before: &str) { let ids = content_ids(&d.doc, d.page(i)); if ids.is_empty() { return; } let c = content(&d.doc, d.pages[i]).unwrap_or_default(); let (pre, post) = balance(&c); let a = add(&mut d.doc, stream(Dictionary::new(), format!("q\n{before}{}", "q\n".repeat(pre + 1)).as_bytes())); let z = add(&mut d.doc, stream(Dictionary::new(), "\nQ".repeat(post + 2).as_bytes())); let all: Vec<Object> = std::iter::once(a).chain(ids).chain([z]).map(Object::Reference).collect(); d.page_mut(i).set("Contents", all); }
/// How unbalanced a page's `q` and `Q` are: (extra q needed in front, extra Q needed behind).
pub fn balance(c: &[u8]) -> (usize, usize) {
    let (mut depth, mut low) = (0i64, 0i64); let mut i = 0; let ws = |b: u8| b" \t\r\n\x0c\0".contains(&b); let delim = |b: u8| b"()<>[]{}/%".contains(&b);
    while i < c.len() { match c[i] {
        b'(' => { let mut n = 1; i += 1; while i < c.len() && n > 0 { match c[i] { b'\\' => i += 1, b'(' => n += 1, b')' => n -= 1, _ => {} } i += 1; } } b'%' => while i < c.len() && c[i] != 10 && c[i] != 13 { i += 1 }, b'/' => { i += 1; while i < c.len() && !ws(c[i]) && !delim(c[i]) { i += 1 } }
        x if ws(x) || delim(x) => i += 1,
        _ => { let s = i; while i < c.len() && !ws(c[i]) && !delim(c[i]) { i += 1 } match &c[s..i] { b"q" => depth += 1, b"Q" => { depth -= 1; low = low.min(depth) } b"ID" => i = image_end(c, i), _ => {} } } } }
    ((-low) as usize, (depth - low).max(0) as usize)
}
/// Where an inline picture's data ends: at an EI that stands alone and is followed by something that reads as content.
fn image_end(c: &[u8], from: usize) -> usize { let ws = |b: u8| b" \t\r\n\x0c\0".contains(&b); let mut i = from + 1; while let Some(p) = memchr::memmem::find(&c[i.min(c.len())..], b"EI") { let p = i + p; if p > 0 && ws(c[p - 1]) && c.get(p + 2).is_none_or(|b| ws(*b)) && c[(p + 2).min(c.len())..(p + 12).min(c.len())].iter().all(|b| ws(*b) || (32..127).contains(b)) { return p + 2; } i = p + 2; } c.len() }

/// Move and scale a page's content, notes and boxes onto a page of a new size.
fn reshape(d: &mut Pdf, i: usize, old: &Geo, media: [f64; 4], m: Mat) -> Result<()> {
    let c = old.crop; let clip = format!("{} {} {} {} re W n\n", fmt(c[0]), fmt(c[1]), fmt(c[2] - c[0]), fmt(c[3] - c[1])); let res = get_dict(&d.doc, d.page(i), b"Resources").cloned().unwrap_or_default();
    // Patterns and gradients are placed from the page's corner, not from the content's, so those pages go in as one piece.
    if get_dict(&d.doc, &res, b"Pattern").is_some_and(|x| !x.is_empty()) { let f = as_form(d, i, false)?; let page = d.page_mut(i); let mut x = Dictionary::new(); x.set("P", f); let mut r = Dictionary::new(); r.set("XObject", x); page.set("Resources", r); let s = add(&mut d.doc, stream(Dictionary::new(), format!("q\n{}/P Do\nQ", m.cm()).as_bytes())); d.page_mut(i).set("Contents", s); } else { wrap(d, i, &format!("{}{clip}", m.cm())); }
    for a in annot_ids(&mut d.doc, d.pages[i]) { move_annot(&mut d.doc, a, m); } inner_boxes(&mut d.doc, d.pages[i], |b| m.on_box(b)); let p = d.page_mut(i); p.set("MediaBox", rect(media)); p.remove(b"CropBox"); p.remove(b"UserUnit"); p.remove(b"VP"); Ok(())
}
/// A page's annotations, each as an object of its own.
pub fn annot_ids(doc: &mut Document, page: Id) -> Vec<Id> {
    let Some(d) = dict_of(doc, page) else { return vec![] }; let Object::Array(a) = get(doc, d, b"Annots").clone() else { return vec![] }; let mut out = vec![]; let mut made = false; for o in a { match o { Object::Reference(r) if dict_of(doc, r).is_some() => out.push(r), Object::Dictionary(x) => { made = true; out.push(add(doc, x)) } _ => {} } } if made { let l: Vec<Object> = out.iter().map(|x| Object::Reference(*x)).collect(); dict_mut(doc, page).unwrap().set("Annots", l); } out
}
fn move_annot(doc: &mut Document, id: Id, m: Mat) {
    let Some(d) = dict_of(doc, id).cloned() else { return }; let mut n = d.clone(); if let Some(r) = get_box(doc, &d, b"Rect") { n.set("Rect", rect(m.on_box(r))); }
    fn pts(doc: &Document, o: &Object, m: Mat) -> Object { let Object::Array(a) = deref(doc, o) else { return o.clone() }; if a.iter().any(|x| matches!(deref(doc, x), Object::Array(_))) { return Object::Array(a.iter().map(|x| pts(doc, x, m)).collect()); } let v: Vec<f64> = a.iter().filter_map(|x| num(deref(doc, x))).collect(); Object::Array(v.chunks(2).flat_map(|p| if p.len() == 2 { let (x, y) = m.at(p[0], p[1]); vec![real(x), real(y)] } else { vec![real(p[0])] }).collect()) }
    for k in [&b"QuadPoints"[..], b"Vertices", b"L", b"CL", b"InkList", b"Path"] { if let Ok(v) = d.get(k) { n.set(k, pts(doc, v, m)); } } doc.objects.insert(id, Object::Dictionary(n));
}
/// Links and bookmarks that point at a spot on a page must follow it.
fn move_dests(doc: &mut Document, moved: &HashMap<Id, Mat>) {
    fn go(o: &mut Object, m: &HashMap<Id, Mat>, depth: usize) { if depth > 60 { return; } match o { Object::Array(a) => { if let (Some(Object::Reference(p)), Some(Object::Name(k))) = (a.first(), a.get(1)) { if let Some(t) = m.get(p) { let k = k.clone(); let v = |a: &[Object], i: usize| a.get(i).and_then(num); let set = |a: &mut [Object], i: usize, x: f64| if a.get(i).and_then(num).is_some() { a[i] = real(x) };
            match k.as_slice() { b"XYZ" => { let (x, y) = t.at(v(a, 2).unwrap_or(0.0), v(a, 3).unwrap_or(0.0)); set(a, 2, x); set(a, 3, y) } b"FitH" | b"FitBH" => { let y = t.at(0.0, v(a, 2).unwrap_or(0.0)).1; set(a, 2, y) } b"FitV" | b"FitBV" => { let x = t.at(v(a, 2).unwrap_or(0.0), 0.0).0; set(a, 2, x) } b"FitR" => if let (Some(x), Some(y), Some(z), Some(w)) = (v(a, 2), v(a, 3), v(a, 4), v(a, 5)) { for (i, n) in t.on_box([x, y, z, w]).into_iter().enumerate() { set(a, i + 2, n) } }, _ => {} } return; } } a.iter_mut().for_each(|x| go(x, m, depth + 1)) } Object::Dictionary(d) => d.iter_mut().for_each(|(_, x)| go(x, m, depth + 1)), _ => {} } }
    for o in doc.objects.values_mut() { go(o, moved, 0); }
}

/// A whole page as one reusable drawing. With `notes`, what its annotations and form fields look like is drawn in too.
pub fn as_form(d: &mut Pdf, i: usize, notes: bool) -> Result<Id> {
    let g = d.geo(i); let page = d.page(i).clone(); let ids = content_ids(&d.doc, &page); let mut res = get_dict(&d.doc, &page, b"Resources").cloned().unwrap_or_default();
    let mut f = Dictionary::new(); f.set("Type", name("XObject")); f.set("Subtype", name("Form")); f.set("BBox", rect(g.crop)); if let Ok(gr) = page.get(b"Group") { f.set("Group", gr.clone()); } let mut extra = String::new();
    if notes { let list = annot_ids(&mut d.doc, d.pages[i]); let mut x = get_dict(&d.doc, &res, b"XObject").cloned().unwrap_or_default(); let mut n = 0; for a in list { if let Some((ap, m)) = appearance(&d.doc, a) { let k = loop { let k = format!("OgA{n}"); n += 1; if !x.has(k.as_bytes()) { break k; } }; extra += &format!("q\n{}/{k} Do\nQ\n", m.cm()); x.set(k, ap); } } if !extra.is_empty() { res.set("XObject", x); } }
    let s = if extra.is_empty() && ids.len() == 1 { let Some(Object::Stream(s)) = d.doc.objects.get(&ids[0]) else { bail!("Page {} could not be read.", i + 1) }; let mut s = s.clone(); for (k, v) in f.iter() { s.dict.set(k.clone(), v.clone()); } s.dict.set("Resources", res); s } else { let c = content(&d.doc, d.pages[i]).ok_or_else(|| Error::new(format!("Page {} could not be read. Try the Repair PDF tool first.", i + 1)))?; let (pre, post) = balance(&c); let mut all = "q\n".repeat(pre + 1).into_bytes(); all.extend(&c); all.extend("\nQ".repeat(post + 1).bytes()); all.push(b'\n'); all.extend(extra.bytes()); f.set("Resources", res); stream(f, &all) }; Ok(add(&mut d.doc, s))
}
/// How an annotation looks when printed, and how to place it: None for hidden ones and ones with no look of their own.
fn appearance(doc: &Document, id: Id) -> Option<(Id, Mat)> {
    let a = dict_of(doc, id)?; let fl = get_num(doc, a, b"F").unwrap_or(0.0) as i64; if fl & (2 | 32) != 0 || get_name(doc, a, b"Subtype") == Some(b"Popup") { return None; } let ap = get_dict(doc, a, b"AP")?; let mut n = ap.get(b"N").ok()?; if let Object::Dictionary(st) = deref(doc, n) { n = st.get(get_name(doc, a, b"AS")?).ok()?; } let r = n.as_reference().ok()?; let Some(Object::Stream(s)) = doc.objects.get(&r) else { return None };
    let bb = get_box(doc, &s.dict, b"BBox")?; let m = get(doc, &s.dict, b"Matrix").as_array().ok().map(|v| v.iter().filter_map(num).collect::<Vec<_>>()).filter(|v| v.len() == 6).map(|v| Mat([v[0], v[1], v[2], v[3], v[4], v[5]])).unwrap_or(Mat::ID); let t = m.on_box(bb); let q = get_box(doc, a, b"Rect")?; if t[2] - t[0] < 1e-6 || t[3] - t[1] < 1e-6 { return None; } let (sx, sy) = ((q[2] - q[0]) / (t[2] - t[0]), (q[3] - q[1]) / (t[3] - t[1])); Some((r, Mat::shift(-t[0], -t[1]).then(Mat::scale(sx, sy)).then(Mat::shift(q[0], q[1]))))
}
/// Pages become drawings on new sheets; what only made sense for single pages (bookmarks, the form, links) goes.
fn sheets(ctx: &Ctx, d: &mut Pdf, w: f64, h: f64, each: Vec<Vec<(usize, [f64; 4])>>, border: bool) -> Result<()> {
    let n = d.len(); let total = each.len().max(1); let mut forms: Vec<Option<(Id, Geo)>> = vec![None; n]; let mut out = vec![];
    for (si, cells) in each.into_iter().enumerate() { ctx.check()?; ctx.progress(si as f32 / total as f32 * 0.8, format!("Sheet {} of {total}", si + 1)); let mut c = String::new(); let mut x = Dictionary::new();
        for (k, (i, b)) in cells.into_iter().enumerate() { if i >= n { continue; } let (id, g) = match forms[i] { Some(f) => f, None => { let g = d.geo(i); let f = (as_form(d, i, true)?, g); forms[i] = Some(f); f } }; let (pw, ph) = g.seen(); let s = ((b[2] - b[0]) / pw).min((b[3] - b[1]) / ph); let (sw, sh) = (pw * s, ph * s); let (x0, y0) = (b[0] + (b[2] - b[0] - sw) / 2.0, b[1] + (b[3] - b[1] - sh) / 2.0);
            let m = g.view().inverse().then(Mat::scale(s, s)).then(Mat::shift(x0, y0)); x.set(format!("P{k}"), id); c += &format!("q\n{}/P{k} Do\nQ\n", m.cm()); if border { c += &format!("q 0.6 G 0.5 w {} {} {} {} re S Q\n", fmt(x0), fmt(y0), fmt(sw), fmt(sh)); } }
        let mut r = Dictionary::new(); r.set("XObject", x); let mut p = Dictionary::new(); p.set("Type", name("Page")); p.set("MediaBox", rect([0.0, 0.0, w, h])); p.set("Resources", r); let s = add(&mut d.doc, stream(Dictionary::new(), c.as_bytes())); p.set("Contents", s); out.push(add(&mut d.doc, p)); }
    d.pages = out; let c = catalog_id(&d.doc).ok_or_else(|| Error::new("This PDF has no document catalogue."))?; let cat = dict_mut(&mut d.doc, c).unwrap(); for k in [&b"Outlines"[..], b"AcroForm", b"Names", b"Dests", b"StructTreeRoot", b"MarkInfo", b"PageLabels", b"OpenAction", b"AA", b"Threads", b"PageMode", b"PageLayout", b"Perms", b"DSS", b"SpiderInfo", b"PieceInfo"] { cat.remove(k); } Ok(())
}
/// Params: per, size, orient, margin, gap (mm), border.
pub fn nup(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); edit(ctx, inputs, |ctx, d| {
    let per = p.or("per", 2.0) as usize; let (cols, rows) = match per { 4 => (2, 2), 6 => (3, 2), 8 => (4, 2), 9 => (3, 3), 16 => (4, 4), 2 => (2, 1), _ => bail!("Choose 2, 4, 6, 8, 9 or 16 pages per sheet.") }; let (mut w, mut h) = size(p.str("size")).unwrap_or((595.28, 841.89)); let land = p.str("orient") == "landscape" || (p.str("orient") != "portrait" && cols > rows); if land { std::mem::swap(&mut w, &mut h); }
    let (c, r) = if land || cols <= rows { (cols, rows) } else { (rows, cols) }; let (m, g) = (mm(p.or("margin", 0.0)).max(0.0), mm(p.or("gap", 0.0)).max(0.0)); let (cw, ch) = ((w - 2.0 * m - (c - 1) as f64 * g) / c as f64, (h - 2.0 * m - (r - 1) as f64 * g) / r as f64); if cw < 10.0 || ch < 10.0 { bail!("The margin and gap leave no room for the pages. Make them smaller."); }
    let all: Vec<usize> = (0..d.len()).collect(); let each = all.chunks(per).map(|s| s.iter().enumerate().map(|(j, i)| { let (col, row) = (j % c, j / c); let x = m + col as f64 * (cw + g); let y = h - m - (row + 1) as f64 * ch - row as f64 * g; (*i, [x, y, x + cw, y + ch]) }).collect()).collect(); sheets(ctx, d, w, h, each, p.on("border"))?; Ok(format!("{per}-up")) }) }
/// Params: size, margin (mm).
pub fn booklet(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); edit(ctx, inputs, |ctx, d| {
    let (h, w) = size(p.str("size")).unwrap_or((595.28, 841.89)); let half = w / 2.0; let m = mm(p.or("margin", 0.0)).max(0.0); if half - 2.0 * m < 10.0 || h - 2.0 * m < 10.0 { bail!("The margin leaves no room for the pages. Make it smaller."); } let total = d.len().div_ceil(4) * 4; let l = [m, m, half - m, h - m]; let r = [half + m, m, w - m, h - m]; let mut each = vec![];
    for i in 0..total / 4 { each.push(vec![(total - 1 - 2 * i, l), (2 * i, r)]); each.push(vec![(2 * i + 1, l), (total - 2 - 2 * i, r)]); } sheets(ctx, d, w, h, each, false)?; Ok("booklet".into()) }) }

/// Pages that are pictures: one JPEG per page. Params: sizes: [[w, h] in points], linear.
pub fn from_pictures(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let mut d = Pdf { doc: Document::new(), pages: vec![], was_encrypted: false, fixed: 0 }; d.doc.version = "1.5".into(); let n = inputs.len(); if n == 0 { bail!("There are no pages to save."); }
    for (i, f) in inputs.into_iter().enumerate() { ctx.check()?; ctx.progress(i as f32 / n as f32, ""); let b = f.bytes()?; let (w, h, c) = crate::compress::jpeg_size(&b).ok_or_else(|| Error::new(format!("Page {} is not a JPEG picture.", i + 1)))?; let s = &v["sizes"][i]; let (pw, ph) = (s[0].as_f64().filter(|x| *x > 0.0).unwrap_or(w as f64 * 0.75), s[1].as_f64().filter(|x| *x > 0.0).unwrap_or(h as f64 * 0.75));
        let mut x = Dictionary::new(); x.set("Type", name("XObject")); x.set("Subtype", name("Image")); x.set("Width", w as i64); x.set("Height", h as i64); x.set("ColorSpace", name(if c == 1 { "DeviceGray" } else { "DeviceRGB" })); x.set("BitsPerComponent", 8); x.set("Filter", name("DCTDecode")); let x = add(&mut d.doc, lopdf::Stream::new(x, b)); let mut xs = Dictionary::new(); xs.set("Im", x); let mut r = Dictionary::new(); r.set("XObject", xs); let c = add(&mut d.doc, stream(Dictionary::new(), format!("q {} 0 0 {} 0 0 cm /Im Do Q", fmt(pw), fmt(ph)).as_bytes())); let mut p = Dictionary::new(); p.set("Type", name("Page")); p.set("MediaBox", rect([0.0, 0.0, pw, ph])); p.set("Resources", r); p.set("Contents", c); let p = add(&mut d.doc, p); d.pages.push(p); }
    d.plant(); let out = save::save_with(d.doc, save::Opts { linear: v["linear"].as_bool().unwrap_or(false), lock: None })?; Ok(answer(vec![("pages.pdf".into(), out, n)]))
}

#[cfg(test)]
mod tests { use super::*; #[test] fn balances() { assert_eq!(balance(b"q 1 0 0 1 0 0 cm (q Q\\) q) Tj Q"), (0, 0)); assert_eq!(balance(b"q q Q"), (0, 1)); assert_eq!(balance(b"Q q"), (1, 1)); assert_eq!(balance(b"/q gs <</q 1>> BI /W 1 ID \x01Q EI Q"), (1, 0)); assert_eq!(balance(b"Q Q q"), (2, 1)); } }
