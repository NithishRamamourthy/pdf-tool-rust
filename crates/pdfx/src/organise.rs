//! Page organiser: reorder, turn, repeat, remove and add blank pages, from one or several PDFs.
use crate::doc::*;
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId};
use og_core::*;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};

#[derive(Deserialize)] struct Entry { #[serde(default)] src: usize, #[serde(default)] n: usize, #[serde(default)] rot: i64, #[serde(default)] blank: Option<[f64; 2]> }
#[derive(Deserialize)] struct P { pages: Vec<Entry> }

fn dests(d: &Document) -> HashMap<String, Object> {
    let mut m = HashMap::new(); let Ok(c) = d.catalog() else { return m }; if let Some(o) = get_dict(d, c, "Dests") { for (k, v) in o.iter() { m.insert(lossy(k), v.clone()); } }
    if let Some(t) = get_dict(d, c, "Names").and_then(|n| get_dict(d, n, "Dests")) { m.extend(name_tree(d, t)); }
    m.into_iter().filter_map(|(k, v)| { let o = look(d, &v); let a = match o { Object::Array(_) => o.clone(), Object::Dictionary(x) => get(d, x, "D")?.clone(), _ => return None }; Some((k, a)) }).collect()
}
/// Links by name only work in the file the names came from, so point them straight at the page.
fn direct_links(d: &mut Document, pages: &[ObjectId]) {
    let map = dests(d); if map.is_empty() { return; } let key = |o: &Object| match o { Object::Name(n) => Some(lossy(n)), o => text(o) };
    for p in pages { let list = annot_refs(d, *p); let mut inline = false; let new: Vec<Object> = list.iter().map(|r| {
        let Some(a) = dict_of(look(d, r)) else { return r.clone() }; let mut a = a.clone(); let mut hit = false;
        if let Some(t) = a.get(b"Dest").ok().map(|o| look(d, o)).and_then(key).and_then(|k| map.get(&k)) { a.set("Dest", t.clone()); hit = true; }
        if let Some(act) = get_dict(d, &a, "A").filter(|x| get_name(d, x, "S") == "GoTo") { if let Some(t) = get(d, act, "D").and_then(key).and_then(|k| map.get(&k)) { let mut act = act.clone(); act.set("D", t.clone()); a.set("A", act); hit = true; } }
        if !hit { return r.clone(); } match r { Object::Reference(id) => { d.objects.insert(*id, Object::Dictionary(a)); r.clone() } _ => { inline = true; Object::Dictionary(a) } } }).collect();
        if inline { if let Ok(p) = d.get_dictionary_mut(*p) { p.set("Annots", new); } } }
}
fn join(d: &Document, a: &mut Dictionary, b: &Dictionary, k: &str) { if let Some(x) = get_arr(d, b, k) { let mut v = get_arr(d, a, k).cloned().unwrap_or_default(); v.extend(x.iter().cloned()); a.set(k, v); } }
/// Bring another file's objects in. Returns its pages under their new numbers.
fn bring(base: &mut Document, mut d: Document, no: usize) -> Vec<ObjectId> {
    d.renumber_objects_with(base.max_id + 1); let ids = page_ids(&d); direct_links(&mut d, &ids); let cat = d.catalog().cloned().unwrap_or_default(); base.max_id = d.max_id.max(d.objects.keys().map(|k| k.0).max().unwrap_or(0)); base.objects.extend(d.objects);
    // form fields
    if let Some(f) = get_dict(base, &cat, "AcroForm").cloned() { match acroform(base).cloned() { None => set_acroform(base, Some(f)), Some(mut mine) => {
        let title = |d: &Document, o: &Object| dict_of(look(d, o)).and_then(|x| get_text(d, x, "T")).unwrap_or_default(); let taken: HashSet<String> = get_arr(base, &mine, "Fields").into_iter().flatten().map(|o| title(base, o)).collect();
        for r in get_arr(base, &f, "Fields").cloned().unwrap_or_default() { let t = title(base, &r); if taken.contains(&t) { if let Ok(id) = r.as_reference() { if let Ok(x) = base.get_dictionary_mut(id) { x.set("T", text_obj(&format!("{t} ({})", no + 1))); } } } }
        join(base, &mut mine, &f, "Fields"); let mut dr = get_dict(base, &mine, "DR").cloned().unwrap_or_default(); if let Some(o) = get_dict(base, &f, "DR") { for (k, v) in o.iter() { let (Some(from), mut to) = (dict_of(look(base, v)), dr.get(k).ok().and_then(|x| dict_of(look(base, x))).cloned().unwrap_or_default()) else { continue }; for (n, x) in from.iter() { if !to.has(n) { to.set(n.clone(), x.clone()); } } dr.set(k.clone(), to); } } mine.set("DR", dr);
        if matches!(get(base, &f, "NeedAppearances"), Some(Object::Boolean(true))) { mine.set("NeedAppearances", true); } set_acroform(base, Some(mine)); } } }
    // layers
    if let Some(o) = get_dict(base, &cat, "OCProperties").cloned() { let mine = base.catalog().ok().and_then(|c| get_dict(base, c, "OCProperties")).cloned(); let new = match mine { None => o, Some(mut m) => { join(base, &mut m, &o, "OCGs"); let mut dm = get_dict(base, &m, "D").cloned().unwrap_or_default(); if let Some(x) = get_dict(base, &o, "D") { for k in ["OFF", "ON", "Order", "AS", "RBGroups", "Locked"] { join(base, &mut dm, x, k); } } m.set("D", dm); m } }; if let Ok(c) = base.catalog_mut() { c.set("OCProperties", new); } }
    ids
}
/// Settings: `pages`: `[{ src, n, rot } | { blank: [w, h], rot }]` in the new order. Inputs: the PDFs, `src` counts from 0.
pub fn organise(ctx: &Ctx, p: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: P = params(p)?; if p.pages.is_empty() { bail!("There are no pages to save."); } if p.pages.len() > 50_000 { bail!("That is more than 50,000 pages. Save them in smaller parts."); }
    let used: HashSet<usize> = p.pages.iter().filter(|e| e.blank.is_none()).map(|e| e.src).collect(); let mut base: Option<Document> = None; let mut ids: HashMap<usize, Vec<ObjectId>> = HashMap::new(); let total = inputs.len();
    for (i, f) in inputs.into_iter().enumerate() { if !used.contains(&i) { continue; } ctx.check()?; ctx.progress(i as f32 / total as f32 * 0.6, format!("Opening {}…", f.name)); let nm = f.name.clone(); let d = open(&f.bytes()?).map_err(|e| Error { msg: format!("{nm}: {}", e.msg), code: e.code })?;
        match &mut base { None => { ids.insert(i, page_ids(&d)); base = Some(d); } Some(b) => { let v = bring(b, d, i); ids.insert(i, v); } } }
    let mut d = base.unwrap_or_else(|| { let mut d = Document::with_version("1.7"); let c = d.add_object(dictionary! { "Type" => "Catalog" }); d.trailer.set("Root", c); d });
    let root = d.new_object_id(); let mut kids: Vec<Object> = vec![]; let mut done: HashSet<ObjectId> = HashSet::new(); let mut repeats = false; let mut orig: HashMap<ObjectId, i64> = HashMap::new();
    for (k, e) in p.pages.iter().enumerate() {
        if k % 50 == 0 { ctx.check()?; ctx.progress(0.6 + 0.3 * k as f32 / p.pages.len() as f32, "Building…"); }
        if let Some([w, h]) = e.blank { if !(w >= 1.0 && h >= 1.0 && w <= 14400.0 && h <= 14400.0) { bail!("A blank page has a size that makes no sense."); } let c = d.add_object(lopdf::Stream::new(Dictionary::new(), vec![])); kids.push(d.add_object(dictionary! { "Type" => "Page", "Parent" => root, "MediaBox" => reals(&[0.0, 0.0, w, h]), "Rotate" => e.rot.rem_euclid(360), "Resources" => Dictionary::new(), "Contents" => c }).into()); continue; }
        let Some(id) = ids.get(&e.src).and_then(|v| v.get(e.n)).copied() else { bail!("Page {} is not in the file any more. Add the PDF again.", e.n + 1) };
        let mut pg = d.get_dictionary(id).e()?.clone(); let first = done.insert(id);
        if first { for k in ["Resources", "MediaBox", "CropBox"] { if !pg.has(k.as_bytes()) { let v = { let mut at = id; let mut seen = HashSet::new(); loop { if !seen.insert(at) { break None; } let Ok(x) = d.get_dictionary(at) else { break None }; if let Ok(v) = x.get(k.as_bytes()) { break Some(v.clone()); } match x.get(b"Parent").and_then(Object::as_reference) { Ok(p) => at = p, _ => break None } } }; if let Some(v) = v { pg.set(k, v); } } } if !pg.has(b"MediaBox") { pg.set("MediaBox", reals(&[0.0, 0.0, 612.0, 792.0])); } }
        let own = *orig.entry(id).or_insert_with(|| page_box(&d, id).rot); let to = if first { id } else { repeats = true; d.new_object_id() };
        if !first { // its own copies of the comments, so moving one does not move the other; form answers stay as a picture of themselves
            let list = annot_refs(&d, id); let mut mine = vec![]; for a in &list { if let Some(x) = dict_of(look(&d, a)) { let sub = get_name(&d, x, "Subtype"); if sub == "Popup" { continue; } let mut x = x.clone(); x.remove(b"Popup"); x.remove(b"IRT"); x.set("P", to); if sub == "Widget" { for k in ["Parent", "FT", "T", "Kids", "V", "AA", "A"] { x.remove(k.as_bytes()); } x.set("Subtype", "Stamp"); } mine.push(d.add_object(x).into()); } } if mine.is_empty() { pg.remove(b"Annots"); } else { pg.set("Annots", Object::Array(mine)); } pg.remove(b"StructParents"); pg.remove(b"B"); }
        pg.set("Rotate", (own + e.rot).rem_euclid(360)); pg.set("Parent", root); d.objects.insert(to, Object::Dictionary(pg)); kids.push(to.into());
    }
    let gone: HashSet<ObjectId> = ids.values().flatten().filter(|i| !done.contains(i)).copied().collect(); let widgets: HashSet<ObjectId> = gone.iter().flat_map(|p| annot_refs(&d, *p)).filter_map(|a| a.as_reference().ok()).collect(); drop_widgets(&mut d, &widgets);
    let count = kids.len(); d.objects.insert(root, Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => kids.clone(), "Count" => count as i64 })); let same = ids.len() == 1 && ids.values().next().is_some_and(|v| v.iter().map(|i| Object::Reference(*i)).collect::<Vec<_>>() == kids);
    { let c = d.catalog_mut().e()?; c.set("Pages", root); if !same { c.remove(b"PageLabels"); } }
    if !gone.is_empty() || repeats || ids.len() > 1 { drop_structure(&mut d); }
    forget(&mut d, &gone); forget(&mut d, &widgets); for g in gone.iter().chain(&widgets) { d.objects.remove(g); } if !gone.is_empty() { dead_links(&mut d); }
    ctx.progress(0.95, "Saving…"); Ok(Reply::file(OutFile::pdf("organised.pdf", save(&mut d)?)).with(json!({ "pages": count })))
}
/// Take out bookmarks' and links' targets that pointed at a page that is gone.
fn dead_links(d: &mut Document) {
    let nil = |o: Option<&Object>| matches!(o, Some(Object::Array(a)) if matches!(a.first(), Some(Object::Null)));
    for o in d.objects.values_mut() { let Object::Dictionary(x) = o else { continue }; if nil(x.get(b"Dest").ok()) { x.remove(b"Dest"); } if let Ok(Object::Dictionary(a)) = x.get(b"A") { if nil(a.get(b"D").ok()) { x.remove(b"A"); } } }
}
