//! Building a new PDF out of pages from others. Takes along what the pages need and nothing else: links that lead to
//! pages that stay, form fields whose boxes are on them, bookmarks, layers and the document's own details.
use crate::{doc::*, font::text_string, save};
use lopdf::{Dictionary, Document, Object};
use og_core::{Ctx, Result};
use std::collections::{HashMap, HashSet, VecDeque};
use std::rc::Rc;

pub struct Builder { pub out: Pdf, fields: Vec<Id>, names: HashSet<String>, form: Option<Dictionary>, marks: Vec<Mark>, layers: Option<Dictionary>, files: Vec<Object>, parts: usize, sources: usize }
struct Mark { title: Object, dest: Option<Object>, action: Option<Object>, extra: Vec<(&'static str, Object)>, open: bool, kids: Vec<Mark> }
/// How much of the document around the pages to keep.
#[derive(Clone, Copy, PartialEq)]
pub enum Keep { /** Pages picked out of a file: title, bookmarks and form, but no attachments. */ Part, /** The same document with pages changed: attachments too. */ Whole }

/// Which copy of an annotation or form field is meant: the same page used twice needs its own.
type Key = (usize, Id);
struct Job<'a> {
    src: &'a mut Source, map: HashMap<Key, Id>, queue: VecDeque<(Key, Id)>, /** source page to its first copy */ first: HashMap<Id, Id>, /** form fields with no box left */ dropped: HashSet<Id>, /** form fields */ nodes: HashSet<Id>,
    /** the page being copied, for each repeat */ repeat: Vec<(Id, Id)>, take: bool,
}
/// A document to copy from, with what has to be known about all of it looked up once.
pub struct Source { pub pdf: Pdf, pages: HashSet<Id>, /** annotation to the pages it is on */ on: HashMap<Id, Vec<Id>>, sharing: HashMap<Id, usize>, dests: Option<HashMap<Vec<u8>, Object>>, cat: Rc<Dictionary>, marks: Option<Rc<Vec<Raw>>> }
/// A bookmark as the source has it, with its page already looked up.
struct Raw { title: Object, /** had something to lead to */ had: bool, dest: Option<Vec<Object>>, action: Option<Object>, extra: Vec<(&'static str, Object)>, open: bool, kids: Vec<Raw> }
impl Source {
    pub fn new(pdf: Pdf) -> Source { let mut on: HashMap<Id, Vec<Id>> = HashMap::new(); for p in &pdf.pages { for a in annots(&pdf.doc, *p) { if let Object::Reference(r) = a { on.entry(r).or_default().push(*p); } } } let sharing = sharing(&pdf.doc, &pdf.pages); Source { pages: pdf.pages.iter().copied().collect(), on, sharing, dests: None, cat: Rc::new(catalog(&pdf.doc)), marks: None, pdf } }
    pub fn len(&self) -> usize { self.pdf.len() }
    fn read_marks(&mut self, first: Id, seen: &mut HashSet<Id>, depth: usize) -> Vec<Raw> {
        let mut out = vec![]; let mut at = Some(first); while let Some(id) = at { if depth > 40 || !seen.insert(id) { break; } let Some(d) = dict_of(&self.pdf.doc, id).cloned() else { break }; let below = d.get(b"First").ok().and_then(|o| o.as_reference().ok()); let kids = below.map(|f| self.read_marks(f, seen, depth + 1)).unwrap_or_default();
            let raw = target(&self.pdf.doc, &d); let dest = raw.as_ref().and_then(|r| self.resolve(r.0.clone())); let doc = &self.pdf.doc; let action = if raw.is_none() { d.get(b"A").ok().cloned() } else { None }; let mut extra = vec![]; for k in ["C", "F"] { let v = get(doc, &d, k.as_bytes()); if !matches!(v, Object::Null) { extra.push((k, v.clone())); } }
            out.push(Raw { title: get(doc, &d, b"Title").clone(), had: raw.is_some() || action.is_some(), dest, action, extra, open: get_num(doc, &d, b"Count").is_some_and(|c| c > 0.0), kids }); at = d.get(b"Next").ok().and_then(|o| o.as_reference().ok()); } out
    }
    /// A destination in any form as `[page /Fit ...]`, or None.
    fn resolve(&mut self, raw: Object) -> Option<Vec<Object>> {
        let mut o = raw; for _ in 0..4 { match o { Object::Array(mut a) => { if let Some(Object::Integer(n)) = a.first() { let p = *self.pdf.pages.get(usize::try_from(*n).ok()?)?; a[0] = Object::Reference(p); } return Some(a); } Object::Dictionary(d) => o = get(&self.pdf.doc, &d, b"D").clone(), Object::Name(n) | Object::String(n, _) => { if self.dests.is_none() { self.dests = Some(named(&self.pdf.doc)); } o = self.dests.as_ref().unwrap().get(&n)?.clone(); } _ => return None } } None
    }
}
impl Builder {
    pub fn new() -> Builder { let mut doc = Document::new(); doc.version = "1.5".into(); Builder { out: Pdf { doc, pages: vec![], was_encrypted: false, fixed: 0 }, fields: vec![], names: HashSet::new(), form: None, marks: vec![], layers: None, files: vec![], parts: 0, sources: 0 } }
    pub fn blank(&mut self, w: f64, h: f64) { let mut d = Dictionary::new(); d.set("Type", name("Page")); d.set("MediaBox", rect([0.0, 0.0, w, h])); d.set("Resources", Dictionary::new()); let id = add(&mut self.out.doc, d); self.out.pages.push(id); }
    /// The last page's size as it is seen, in points.
    pub fn last_size(&self) -> (f64, f64) { let g = self.out.geo(self.out.len() - 1); g.points() }

    /// Copy pages (positions from 0, in this order, repeats allowed). `take` empties the source as it goes, for when it is not needed again.
    pub fn add(&mut self, ctx: &Ctx, src: &mut Source, order: &[usize], keep: Keep, take: bool) -> Result<()> {
        self.sources += 1; let mut chosen: HashSet<Id> = HashSet::new(); for i in order { chosen.insert(src.pdf.pages[*i]); } let all = chosen.len() == src.pdf.pages.len(); let cat = src.cat.clone(); if src.pdf.doc.version > self.out.doc.version { self.out.doc.version = src.pdf.doc.version.clone(); }
        let mut j = Job { map: HashMap::new(), queue: VecDeque::new(), first: HashMap::new(), dropped: HashSet::new(), nodes: HashSet::new(), repeat: vec![], take, src };
        let form = get_dict(&j.src.pdf.doc, &cat, b"AcroForm").cloned(); let mut roots: HashSet<Id> = HashSet::new();
        if let Some(f) = &form { if let Object::Array(a) = get(&j.src.pdf.doc, f, b"Fields") { let ids: Vec<Id> = a.iter().filter_map(|o| o.as_reference().ok()).collect(); let mut seen = HashSet::new(); for id in ids { roots.insert(id); let on = &j.src.on; let kept = |id: &Id| on.get(id).is_some_and(|p| p.iter().any(|p| chosen.contains(p))); let alive = field_alive(&j.src.pdf.doc, id, &kept, &mut j.nodes, &mut j.dropped, &mut seen, 0); if !alive { j.dropped.insert(id); } } } }
        // Cut the resource lists down before anything is moved out of the source.
        let mut slimmed: HashMap<Id, Object> = HashMap::new(); if !all { for p in &chosen { let mut d = dict_of(&j.src.pdf.doc, *p).unwrap().clone(); slim(&j.src.pdf.doc, *p, &mut d, &j.src.sharing); if let Ok(r) = d.get(b"Resources") { slimmed.insert(*p, r.clone()); } } }

        let base = self.out.pages.len(); let mut plan: Vec<(Id, Id, usize)> = vec![];
        for i in order { let p = j.src.pdf.pages[*i]; let new = self.out.doc.new_object_id(); let scope = if j.first.contains_key(&p) { j.repeat.push((p, new)); j.repeat.len() } else { j.first.insert(p, new); 0 }; plan.push((p, new, scope)); self.out.pages.push(new); }
        let mut widgets: Vec<(usize, usize, Id)> = vec![];
        for (p, new, scope) in plan {
            ctx.check()?; let mut d = dict_of(&j.src.pdf.doc, p).unwrap().clone(); for k in [&b"Parent"[..], b"StructParents", b"B"] { d.remove(k); } if get_name(&j.src.pdf.doc, &d, b"Tabs") == Some(b"S") { d.remove(b"Tabs"); }
            if let Some(r) = slimmed.get(&p) { d.set("Resources", r.clone()); }
            let mut list = vec![]; for a in annots(&j.src.pdf.doc, p) {
                let Some(mut ad) = as_dict(deref(&j.src.pdf.doc, &a)).cloned() else { continue }; if !j.fix_link(&mut ad) { continue; } let sub = get_name(&j.src.pdf.doc, &ad, b"Subtype").unwrap_or(b"").to_vec();
                let id = match a { Object::Reference(r) => { let k = (scope, r); if sub == b"Widget" { widgets.push((scope, self.parts, r)); } match j.map.get(&k) { Some(n) => *n, None => { let n = self.out.doc.new_object_id(); j.map.insert(k, n); n } } } _ => self.out.doc.new_object_id() };
                ad.remove(b"StructParent"); ad.set("P", new); list.push((id, ad)); }
            for (id, mut ad) in list.iter().cloned() { ad.remove(b"P"); let mut o = Object::Dictionary(ad); self.remap(&mut j, &mut o, scope, false); if let Object::Dictionary(d) = &mut o { d.set("P", new); if matches!(d.get(b"Parent"), Ok(Object::Null)) { d.remove(b"Parent"); } } self.out.doc.objects.insert(id, o); }
            d.remove(b"Annots"); let mut o = Object::Dictionary(d); self.remap(&mut j, &mut o, scope, false); if let Object::Dictionary(d) = &mut o { if !list.is_empty() { d.set("Annots", list.iter().map(|x| Object::Reference(x.0)).collect::<Vec<_>>()); } } self.out.doc.objects.insert(new, o); self.drain(&mut j)?;
        }
        // The form: every field that still has a box on some page.
        if let Some(f) = form { if !widgets.is_empty() { let mut tops: Vec<(usize, Id)> = vec![]; for (scope, _, w) in &widgets { let mut id = *w; for _ in 0..64 { match dict_of(&j.src.pdf.doc, id).and_then(|d| d.get(b"Parent").ok()).and_then(|o| o.as_reference().ok()) { Some(p) if dict_of(&j.src.pdf.doc, p).is_some() => id = p, _ => break } } if roots.contains(&id) && !tops.contains(&(*scope, id)) { tops.push((*scope, id)); } }
            let mut last = usize::MAX; let mut taken = self.names.clone(); let mut fresh: Vec<String> = vec![]; tops.sort_by_key(|t| t.0);
            for (scope, id) in tops { if scope != last { taken.extend(fresh.drain(..)); last = scope; } let Some(new) = j.map.get(&(scope, id)).copied() else { continue }; if let Some(d) = dict_mut(&mut self.out.doc, new) { let t = d.get(b"T").ok().and_then(|t| lopdf::decode_text_string(t).ok()).unwrap_or_default(); let mut u = t.clone(); let mut n = 2; while taken.contains(&u) { u = format!("{t}_{n}"); n += 1; } if u != t { d.set("T", text_string(&u)); } fresh.push(u); } self.fields.push(new); }
            taken.extend(fresh); self.names = taken; self.parts += 1;
            let mut keepf = Dictionary::new(); for k in [&b"DR"[..], b"DA", b"Q", b"NeedAppearances"] { if let Ok(v) = f.get(k) { keepf.set(k, v.clone()); } } let mut o = Object::Dictionary(keepf); self.remap(&mut j, &mut o, 0, false); self.drain(&mut j)?; self.join_form(o);
        } }
        for w in &widgets { if let Some(id) = j.map.get(&(w.0, w.2)) { unsign(&mut self.out.doc, *id); } }
        // Bookmarks that still lead somewhere.
        if let Some(first) = get_dict(&j.src.pdf.doc, &cat, b"Outlines").and_then(|o| o.get(b"First").ok()).and_then(|o| o.as_reference().ok()) { let raw = match &j.src.marks { Some(m) => m.clone(), None => { let m = Rc::new(j.src.read_marks(first, &mut HashSet::new(), 0)); j.src.marks = Some(m.clone()); m } }; let marks = self.keep_marks(&mut j, &raw, all); self.marks.extend(marks); self.drain(&mut j)?; }
        if let Some(oc) = get_dict(&j.src.pdf.doc, &cat, b"OCProperties").cloned() { let mut o = Object::Dictionary(oc); self.remap(&mut j, &mut o, 0, false); self.drain(&mut j)?; self.join_layers(o); }
        if keep == Keep::Whole { if let Some(n) = get_dict(&j.src.pdf.doc, &cat, b"Names").and_then(|n| n.get(b"EmbeddedFiles").ok()).cloned() { let mut leaves = vec![]; name_leaves(&j.src.pdf.doc, &n, &mut leaves, 0); for (k, v) in leaves { let mut v = v; self.remap(&mut j, &mut v, 0, false); self.files.push(k); self.files.push(v); } self.drain(&mut j)?; } }
        // One source: keep what describes the document.
        let mut whole = Dictionary::new(); if self.sources == 1 { for k in [&b"Lang"[..], b"ViewerPreferences", b"PageLayout", b"PageMode", b"OutputIntents", b"Metadata"] { if let Ok(v) = cat.get(k) { whole.set(k, v.clone()); } } if let Some(i) = j.src.pdf.doc.trailer.get(b"Info").ok().filter(|i| i.as_reference().is_ok()) { whole.set("Info", i.clone()); } }
        let mut o = Object::Dictionary(whole); self.remap(&mut j, &mut o, 0, false); self.drain(&mut j)?; if self.out.doc.trailer.get(b"Root").is_err() { let mut d = Dictionary::new(); d.set("Type", name("Catalog")); let c = add(&mut self.out.doc, d); self.out.doc.trailer.set("Root", c); }
        let c = catalog_id(&self.out.doc).unwrap(); if self.sources == 1 { if let Object::Dictionary(mut d) = o { if let Some(i) = d.remove(b"Info") { if !matches!(i, Object::Null) { self.out.doc.trailer.set("Info", i); } } if let Ok(i) = j.src.pdf.doc.trailer.get(b"ID") { let i = i.clone(); self.out.doc.trailer.set("ID", i); } if get_name(&self.out.doc, &d, b"PageMode") == Some(b"UseAttachments") && keep == Keep::Part { d.remove(b"PageMode"); } dict_mut(&mut self.out.doc, c).unwrap().extend(&d); } }
        else { let cd = dict_mut(&mut self.out.doc, c).unwrap(); for k in [&b"Metadata"[..], b"OutputIntents", b"Lang"] { cd.remove(k); } self.out.doc.trailer.remove(b"Info"); self.out.doc.trailer.remove(b"ID"); }
        debug_assert!(self.out.pages.len() == base + order.len()); Ok(())
    }

    /// Copy everything waiting in the queue.
    fn drain(&mut self, j: &mut Job) -> Result<()> {
        while let Some(((scope, id), new)) = j.queue.pop_front() {
            if self.out.doc.objects.contains_key(&new) { continue; } let mut o = match j.src.pdf.doc.objects.get_mut(&id) { Some(Object::Stream(s)) if j.take => { let mut t = lopdf::Stream::new(s.dict.clone(), std::mem::take(&mut s.content)); t.allows_compression = false; Object::Stream(t) } Some(o) => o.clone(), None => Object::Null };
            self.remap(j, &mut o, scope, false); self.out.doc.objects.insert(new, o);
        } Ok(())
    }
    /// Where a reference in the source leads in the new file. None when it leads to something left behind.
    fn lead(&mut self, j: &mut Job, id: Id, scope: usize) -> Option<Id> {
        if let Some(n) = j.first.get(&id) { return Some(if scope > 0 && j.repeat[scope - 1].0 == id { j.repeat[scope - 1].1 } else { *n }); } if j.gone(id) || !j.src.pdf.doc.objects.contains_key(&id) { return None; }
        let key = if let Some(p) = j.src.on.get(&id) { if scope > 0 && !p.contains(&j.repeat[scope - 1].0) { return None; } (scope, id) } else if j.nodes.contains(&id) { (scope, id) } else { (0, id) };
        if let Some(n) = j.map.get(&key) { return Some(*n); } if dict_of(&j.src.pdf.doc, id).is_some_and(|d| is_type(d, b"Pages") || is_type(d, b"StructTreeRoot") || is_type(d, b"StructElem") || is_type(d, b"Catalog")) { return None; }
        let n = self.out.doc.new_object_id(); j.map.insert(key, n); j.queue.push_back((key, n)); Some(n)
    }
    fn remap(&mut self, j: &mut Job, o: &mut Object, scope: usize, list: bool) {
        match o {
            Object::Reference(r) => { *o = self.lead(j, *r, scope).map(Object::Reference).unwrap_or(Object::Null) }
            Object::Array(a) => { // A destination whose page is gone goes too.
                if let (Some(Object::Reference(r)), Some(Object::Name(_))) = (a.first(), a.get(1)) { if j.src.pages.contains(r) && !j.first.contains_key(r) { *o = Object::Null; return; } }
                a.iter_mut().for_each(|x| self.remap(j, x, scope, false)); if list { a.retain(|x| !matches!(x, Object::Null)); } }
            Object::Dictionary(d) => { for (k, v) in d.iter_mut() { let l = matches!(k.as_slice(), b"Kids" | b"Annots" | b"Fields" | b"OCGs" | b"ON" | b"OFF"); self.remap(j, v, scope, l); } }
            Object::Stream(s) => { let mut d = Object::Dictionary(std::mem::take(&mut s.dict)); self.remap(j, &mut d, scope, false); if let Object::Dictionary(d) = d { s.dict = d; } }
            _ => {}
        }
    }
    fn join_form(&mut self, o: Object) {
        let Object::Dictionary(new) = o else { return }; let Some(have) = &mut self.form else { self.form = Some(new); return }; if matches!(new.get(b"NeedAppearances"), Ok(Object::Boolean(true))) { have.set("NeedAppearances", true); } if !have.has(b"DA") { if let Ok(v) = new.get(b"DA") { have.set("DA", v.clone()); } }
        let doc = &self.out.doc; let mut dr = get_dict(doc, have, b"DR").cloned().unwrap_or_default(); if let Some(b) = get_dict(doc, &new, b"DR") { for (k, v) in b.iter() { match (dr.get(k).ok().map(|x| deref(doc, x)).and_then(as_dict), as_dict(deref(doc, v))) { (Some(x), Some(y)) => { let mut m = x.clone(); for (n, f) in y.iter() { if !m.has(n) { m.set(n.clone(), f.clone()); } } dr.set(k.clone(), m); } (None, _) => dr.set(k.clone(), v.clone()), _ => {} } } } have.set("DR", dr);
    }
    fn join_layers(&mut self, o: Object) {
        let Object::Dictionary(new) = o else { return }; let Some(mut have) = self.layers.take() else { self.layers = Some(new); return }; let doc = &self.out.doc; let arr = |d: &Dictionary, k: &[u8]| get(doc, d, k).as_array().cloned().unwrap_or_default();
        let mut a = arr(&have, b"OCGs"); a.extend(arr(&new, b"OCGs")); have.set("OCGs", a); let mut d = get_dict(doc, &have, b"D").cloned().unwrap_or_default(); let e = get_dict(doc, &new, b"D").cloned().unwrap_or_default(); for k in [&b"Order"[..], b"ON", b"OFF", b"AS", b"RBGroups", b"Locked"] { let mut a = arr(&d, k); a.extend(arr(&e, k)); if !a.is_empty() { d.set(k, a); } }
        if get_name(doc, &e, b"BaseState") == Some(b"OFF") && get_name(doc, &d, b"BaseState") != Some(b"OFF") { let on = arr(&e, b"ON"); let mut off = arr(&d, b"OFF"); off.extend(arr(&new, b"OCGs").into_iter().filter(|x| !on.contains(x))); d.set("OFF", off); } have.set("D", d); self.layers = Some(have);
    }
    /// Bookmarks whose page stays, and the ones above them.
    fn keep_marks(&mut self, j: &mut Job, raw: &[Raw], all: bool) -> Vec<Mark> {
        let mut out = vec![]; for m in raw { let kids = self.keep_marks(j, &m.kids, all); let lost = m.had && m.action.is_none() && !m.dest.as_ref().and_then(|d| d.first()).and_then(|p| p.as_reference().ok()).is_some_and(|p| j.first.contains_key(&p));
            if (m.had && lost || !m.had && !all) && kids.is_empty() { continue; } let mut dest = if lost { None } else { m.dest.clone().map(Object::Array) }; let mut action = m.action.clone(); for x in [&mut dest, &mut action].into_iter().flatten() { self.remap(j, x, 0, false); }
            out.push(Mark { title: m.title.clone(), dest, action, extra: m.extra.clone(), open: m.open, kids }); } out
    }
    fn write_marks(doc: &mut Document, parent: Id, marks: Vec<Mark>) -> (Option<Id>, Option<Id>, i64) {
        let ids: Vec<Id> = marks.iter().map(|_| doc.new_object_id()).collect(); let mut shown = 0; let n = ids.len();
        for (i, m) in marks.into_iter().enumerate() { let mut d = Dictionary::new(); d.set("Title", m.title); d.set("Parent", parent); if let Some(x) = m.dest { d.set("Dest", x); } if let Some(x) = m.action { d.set("A", x); } for (k, v) in m.extra { d.set(k, v); } if i > 0 { d.set("Prev", ids[i - 1]); } if i + 1 < n { d.set("Next", ids[i + 1]); } shown += 1; let (f, l, c) = Self::write_marks(doc, ids[i], m.kids); if let (Some(f), Some(l)) = (f, l) { d.set("First", f); d.set("Last", l); d.set("Count", if m.open { c } else { -c }); if m.open { shown += c; } } doc.objects.insert(ids[i], Object::Dictionary(d)); }
        (ids.first().copied(), ids.last().copied(), shown)
    }
    /// The finished document.
    pub fn done(mut self) -> Pdf {
        self.out.plant(); let c = catalog_id(&self.out.doc).unwrap(); let doc = &mut self.out.doc;
        if !self.fields.is_empty() { let mut f = self.form.unwrap_or_default(); f.set("Fields", self.fields.into_iter().map(Object::Reference).collect::<Vec<_>>()); let id = add(doc, f); dict_mut(doc, c).unwrap().set("AcroForm", id); }
        if !self.marks.is_empty() { let o = doc.new_object_id(); let (f, l, n) = Self::write_marks(doc, o, self.marks); let mut d = Dictionary::new(); d.set("Type", name("Outlines")); d.set("First", f.unwrap()); d.set("Last", l.unwrap()); d.set("Count", n); doc.objects.insert(o, Object::Dictionary(d)); dict_mut(doc, c).unwrap().set("Outlines", o); } else if get_name(doc, &catalog(doc), b"PageMode") == Some(b"UseOutlines") { dict_mut(doc, c).unwrap().remove(b"PageMode"); }
        if let Some(l) = self.layers { let id = add(doc, l); dict_mut(doc, c).unwrap().set("OCProperties", id); }
        if !self.files.is_empty() { let mut v: Vec<(Vec<u8>, Object)> = self.files.chunks(2).map(|p| (p[0].as_str().unwrap_or(b"file").to_vec(), p[1].clone())).collect(); v.sort_by(|a, b| a.0.cmp(&b.0)); let mut seen: HashSet<Vec<u8>> = HashSet::new(); let mut a = vec![]; for (mut k, x) in v { while !seen.insert(k.clone()) { k.push(b'_'); } a.push(Object::String(k, lopdf::StringFormat::Literal)); a.push(x); } let mut e = Dictionary::new(); e.set("Names", a); let mut n = Dictionary::new(); n.set("EmbeddedFiles", e); dict_mut(doc, c).unwrap().set("Names", n); }
        self.out
    }
    pub fn save(self) -> Result<Vec<u8>> { save::save(self.done().doc) }
}

impl Job<'_> {
    /// Left behind: a page not chosen, something on such a page only, or a form field with no box left.
    fn gone(&self, id: Id) -> bool { (self.src.pages.contains(&id) && !self.first.contains_key(&id)) || self.dropped.contains(&id) || self.src.on.get(&id).is_some_and(|p| !p.iter().any(|p| self.first.contains_key(p))) }
    /// Point a link or bookmark at a page that stays, straight to it. False when its page is gone.
    fn fix_link(&mut self, d: &mut Dictionary) -> bool {
        let doc = &self.src.pdf.doc; let Some((raw, by_action)) = target(doc, d) else { return true };
        let widget = get_name(doc, d, b"Subtype") == Some(b"Widget"); let good = self.src.resolve(raw).filter(|a| a.first().and_then(|p| p.as_reference().ok()).is_some_and(|p| self.first.contains_key(&p)));
        match good { Some(a) => { if by_action { d.remove(b"A"); let mut x = Dictionary::new(); x.set("S", name("GoTo")); x.set("D", a); if widget { d.set("A", x); } else { let v = x.remove(b"D").unwrap(); d.set("Dest", v); } } else { d.set("Dest", a); } true } None => { d.remove(b"Dest"); d.remove(b"A"); widget } }
    }
}
/// Where a link or bookmark leads inside the document, and whether it says so through an action.
fn target(doc: &Document, d: &Dictionary) -> Option<(Object, bool)> { if let Ok(x) = d.get(b"Dest") { return Some((deref(doc, x).clone(), false)); } get_dict(doc, d, b"A").filter(|a| get_name(doc, a, b"S") == Some(b"GoTo")).map(|a| (get(doc, a, b"D").clone(), true)) }
/// Every named destination.
fn named(doc: &Document) -> HashMap<Vec<u8>, Object> { let c = catalog(doc); let mut m = HashMap::new(); if let Some(d) = get_dict(doc, &c, b"Dests") { for (k, v) in d.iter() { m.insert(k.clone(), deref(doc, v).clone()); } } if let Some(t) = get_dict(doc, &c, b"Names").and_then(|n| n.get(b"Dests").ok()) { let mut l = vec![]; name_leaves(doc, t, &mut l, 0); for (k, v) in l { if let Ok(k) = k.as_str() { m.insert(k.to_vec(), deref(doc, &v).clone()); } } } m }
fn name_leaves(doc: &Document, t: &Object, out: &mut Vec<(Object, Object)>, depth: usize) { let Some(d) = as_dict(deref(doc, t)) else { return }; if depth > 32 || out.len() > 500_000 { return; } if let Object::Array(a) = get(doc, d, b"Names") { for p in a.chunks(2) { if let [k, v] = p { out.push((deref(doc, k).clone(), v.clone())); } } } if let Object::Array(a) = get(doc, d, b"Kids") { for k in a { name_leaves(doc, k, out, depth + 1); } } }
fn annots(doc: &Document, p: Id) -> Vec<Object> { dict_of(doc, p).map(|d| get(doc, d, b"Annots")).and_then(|a| a.as_array().ok()).cloned().unwrap_or_default() }
/// Whether a form field still has a box on a page that stays. Notes every field node on the way.
fn field_alive(doc: &Document, id: Id, kept: &dyn Fn(&Id) -> bool, own: &mut HashSet<Id>, dropped: &mut HashSet<Id>, seen: &mut HashSet<Id>, depth: usize) -> bool { if depth > 40 || !seen.insert(id) { return kept(&id); } own.insert(id); let kids: Vec<Id> = dict_of(doc, id).map(|d| get(doc, d, b"Kids")).and_then(|k| k.as_array().ok()).map(|a| a.iter().filter_map(|o| o.as_reference().ok()).collect()).unwrap_or_default(); let mut alive = kept(&id); for k in kids { if field_alive(doc, k, kept, own, dropped, seen, depth + 1) { alive = true } else { dropped.insert(k); } } alive }
/// Changing a file breaks its digital signatures, so a copy leaves the broken signature out and keeps how it looked.
fn unsign(doc: &mut Document, mut id: Id) { for _ in 0..64 { let Some(d) = dict_mut(doc, id) else { return }; if matches!(d.get(b"FT"), Ok(Object::Name(n)) if n == b"Sig") { d.remove(b"V"); d.remove(b"Lock"); return; } match d.get(b"Parent").ok().and_then(|o| o.as_reference().ok()) { Some(p) => id = p, None => return } } }

/// How many pages use each resource list, so that lists written for a whole book are cut down for a few pages of it.
fn sharing(doc: &Document, pages: &[Id]) -> HashMap<Id, usize> { let mut m = HashMap::new(); for p in pages { let Some(d) = dict_of(doc, *p) else { continue }; if let Ok(Object::Reference(r)) = d.get(b"Resources") { *m.entry(*r).or_insert(0) += 1; } if let Some(r) = get_dict(doc, d, b"Resources") { for k in [&b"XObject"[..], b"Font"] { if let Ok(Object::Reference(x)) = r.get(k) { *m.entry(*x).or_insert(0) += 1; } } } } m }
fn slim(doc: &Document, page: Id, d: &mut Dictionary, shared: &HashMap<Id, usize>) {
    let many = |o: Option<&Object>| matches!(o, Some(Object::Reference(r)) if shared.get(r).copied().unwrap_or(0) > 1); let Some(res) = get_dict(doc, d, b"Resources").cloned() else { return };
    let outer = many(d.get(b"Resources").ok()); let keys: Vec<&[u8]> = [&b"XObject"[..], b"Font"].into_iter().filter(|k| outer || many(res.get(k).ok())).filter(|k| get_dict(doc, &res, k).is_some_and(|x| x.len() > 1 || outer)).collect(); if keys.is_empty() { return; }
    let Some(c) = content(doc, page) else { return }; let mut used = HashSet::new(); names_in(&c, &mut used);
    // Forms and letter shapes without resources of their own borrow the page's.
    let mut seen = HashSet::new(); loop { let mut more = vec![]; if let Some(x) = get_dict(doc, &res, b"XObject") { for (k, v) in x.iter() { if !used.contains(k) { continue; } let Ok(id) = v.as_reference() else { return }; if !seen.insert(id) { continue; } if let Some(Object::Stream(s)) = doc.objects.get(&id) { if get_name(doc, &s.dict, b"Subtype") == Some(b"Form") && !s.dict.has(b"Resources") { match plain(s) { Some(c) => more.push(c), None => return } } } } } if more.is_empty() { break; } for c in more { names_in(&c, &mut used); } }
    if let Some(f) = get_dict(doc, &res, b"Font") { if f.iter().any(|(k, v)| used.contains(k) && as_dict(deref(doc, v)).is_some_and(|f| get_name(doc, f, b"Subtype") == Some(b"Type3") && !f.has(b"Resources"))) { return; } }
    let mut res = res; for k in keys { let mut x = get_dict(doc, &res, k).cloned().unwrap_or_default(); let gone: Vec<Vec<u8>> = x.iter().map(|e| e.0.clone()).filter(|n| !used.contains(n)).collect(); for g in gone { x.remove(&g); } res.set(k, x); } d.set("Resources", res);
}
/// Everything in a content stream that could be a name. Too many is harmless, so nothing here has to understand the content.
fn names_in(c: &[u8], out: &mut HashSet<Vec<u8>>) { let mut i = 0; while let Some(p) = memchr::memchr(b'/', &c[i..]) { i += p + 1; let e = c[i..].iter().position(|b| b" \t\r\n\x0c\0()<>[]{}/%".contains(b)).map(|x| i + x).unwrap_or(c.len()); let raw = &c[i..e]; if raw.contains(&b'#') { if let Some(Object::Name(n)) = crate::salvage::Reader::new(&c[i - 1..e], 0).object(0) { out.insert(n); } } out.insert(raw.to_vec()); i = e; } }
