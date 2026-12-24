//! Reading Word documents (.docx): headings, lists with their own numbering, tables with joined cells, pictures, links, notes, text boxes, colours and page breaks.
use crate::blocks::{number, text_run, Align, Block, Cell, Kind, Para, Run, Style, Width, HSIZE};
use crate::dom::color;
use crate::pack::{resolve, Pack};
use og_core::{Error, Result};
use roxmltree::{Document, Node};
use std::collections::HashMap;
use std::rc::Rc;

type N<'a, 'i> = Node<'a, 'i>;
fn kids<'a, 'i>(n: N<'a, 'i>) -> impl Iterator<Item = N<'a, 'i>> { n.children().filter(|c| c.is_element()) }
fn kid<'a, 'i>(n: N<'a, 'i>, name: &str) -> Option<N<'a, 'i>> { let r = kids(n).find(|c| c.tag_name().name() == name); r }
fn at<'a>(n: N<'a, '_>, name: &str) -> Option<&'a str> { n.attributes().find(|a| a.name() == name).map(|a| a.value()) }
fn val<'a>(n: N<'a, '_>, name: &str) -> Option<&'a str> { kid(n, name).and_then(|c| at(c, "val")) }
fn on(n: N<'_, '_>, name: &str) -> Option<bool> { kid(n, name).map(|c| !matches!(at(c, "val"), Some("0" | "false" | "none" | "off"))) }
pub fn xml(s: &str) -> Option<Document<'_>> { Document::parse_with_options(s.trim_start_matches('\u{feff}'), roxmltree::ParsingOptions { allow_dtd: true, nodes_limit: 40_000_000, ..Default::default() }).ok() }

#[derive(Default, Clone)]
struct RP { bold: Option<bool>, italic: Option<bool>, strike: Option<bool>, under: Option<bool>, caps: Option<bool>, hide: Option<bool>, color: Option<Option<[u8; 3]>>, bg: Option<Option<[u8; 3]>>, shift: Option<i8>, mono: Option<bool> }
impl RP {
    fn read(p: N<'_, '_>) -> RP {
        let mut r = RP { bold: on(p, "b"), italic: on(p, "i"), strike: on(p, "strike").or(on(p, "dstrike")), under: on(p, "u"), caps: on(p, "caps"), hide: on(p, "vanish"), ..Default::default() };
        r.color = val(p, "color").map(|v| if v == "auto" { None } else { color(&format!("#{v}")) }); r.shift = val(p, "vertAlign").map(|v| match v { "superscript" => 1, "subscript" => -1, _ => 0 });
        r.bg = val(p, "highlight").map(|v| match v { "none" => None, "darkYellow" => Some([128, 128, 0]), "darkMagenta" => Some([128, 0, 128]), "darkCyan" => Some([0, 128, 128]), v => color(&v.to_lowercase()) }).or_else(|| kid(p, "shd").and_then(|s| at(s, "fill")).map(|v| if v == "auto" { None } else { color(&format!("#{v}")) }));
        if let Some(f) = kid(p, "rFonts").and_then(|f| at(f, "ascii").or(at(f, "hAnsi"))) { let l = f.to_lowercase(); r.mono = Some(["mono", "courier", "consol", "menlo", "typewriter"].iter().any(|k| l.contains(k))); } r
    }
    fn over(mut self, o: &RP) -> RP { macro_rules! m { ($($f:ident),*) => { $(if o.$f.is_some() { self.$f = o.$f; })* } } m!(bold, italic, strike, under, caps, hide, color, bg, shift, mono); self }
}
#[derive(Default, Clone)]
struct StyleDef { name: String, based: Option<String>, rp: RP, align: Option<Align>, level: Option<u8>, num: Option<(String, usize)>, before: Option<bool> }
#[derive(Clone, Default)]
struct Level { start: i64, fmt: String, text: String }
#[derive(Default)]
struct Lists { abs: HashMap<String, Vec<Level>>, nums: HashMap<String, (String, HashMap<usize, i64>)>, count: HashMap<String, Vec<i64>>, begun: std::collections::HashSet<(String, usize)> }
type Rels = HashMap<String, (String, bool)>;

struct Doc { pack: Pack, styles: HashMap<String, StyleDef>, normal: Option<String>, lists: Lists, notes: HashMap<(bool, String), Vec<Block>>, used: Vec<(bool, String)>, media: HashMap<String, Option<Rc<Vec<u8>>>>, pub missed: usize, depth: usize }
#[derive(Clone, Default)]
struct Link { url: Option<Rc<str>> }
struct Field { code: String, shown: bool, link: Option<Rc<str>>, check: bool }

/// The blocks, the title from the file's properties, and how many pictures were in a format that can't be shown.
pub fn read(bytes: Vec<u8>) -> Result<(Vec<Block>, String, usize)> {
    let mut pack = Pack::open(bytes, "a Word document (.docx)")?; let bad = || Error::new("This does not look like a Word document (.docx), or the file is damaged.");
    let main = pack.text("_rels/.rels").and_then(|t| xml(&t).and_then(|d| d.descendants().find(|n| at(*n, "Type").is_some_and(|t| t.ends_with("/officeDocument"))).and_then(|n| at(n, "Target").map(|t| t.trim_start_matches('/').to_string())))).unwrap_or_else(|| "word/document.xml".into());
    let title = pack.text("docProps/core.xml").and_then(|t| xml(&t).and_then(|d| d.descendants().find(|n| n.tag_name().name() == "title").and_then(|n| n.text().map(str::to_string)))).unwrap_or_default();
    let text = pack.text(&main).ok_or_else(bad)?; let near = |f: &str| resolve(&main, f); let styles = pack.text(&near("styles.xml")); let nums = pack.text(&near("numbering.xml"));
    let mut d = Doc { pack, styles: HashMap::new(), normal: None, lists: Lists::default(), notes: HashMap::new(), used: vec![], media: HashMap::new(), missed: 0, depth: 0 };
    if let Some(t) = &styles { d.read_styles(t); } if let Some(t) = &nums { d.read_lists(t); }
    for (end, f) in [(false, "footnotes.xml"), (true, "endnotes.xml")] { let p = near(f); if let Some(t) = d.pack.text(&p) { if let Some(x) = xml(&t) { let rels = d.rels(&p); for n in kids(x.root_element()) { if let (Some(id), None | Some("normal")) = (at(n, "id"), at(n, "type")) { let mut b = vec![]; d.body(n, &rels, &mut b); d.notes.insert((end, id.to_string()), b); } } } } }
    let x = xml(&text).ok_or_else(bad)?; let body = x.descendants().find(|n| n.tag_name().name() == "body").ok_or_else(bad)?; let rels = d.rels(&main); let mut out = vec![]; d.body(body, &rels, &mut out);
    if !d.used.is_empty() { out.push(Block::new(Kind::Hr)); for (i, k) in d.used.clone().iter().enumerate() { let mut b = d.notes.remove(k).unwrap_or_default(); if b.is_empty() { b.push(Block::new(Kind::Para(Para { runs: vec![text_run("")], ..Default::default() }))); } for (j, mut x) in b.into_iter().enumerate() { if let Kind::Para(p) = &mut x.kind { p.small = true; if j == 0 { while p.runs.first().is_some_and(|r| r.text.trim().is_empty()) { p.runs.remove(0); } p.li = true; p.bullet = Some(format!("{}.", i + 1)); } } x.anchors.push(if j == 0 { format!("note{}", i + 1) } else { String::new() }); x.at.indent = 1; out.push(x); } } }
    Ok((out, title, d.missed))
}
impl Doc {
    fn rels(&mut self, part: &str) -> Rels { let (dir, file) = part.rsplit_once('/').unwrap_or(("", part)); let t = self.pack.text(&format!("{dir}/_rels/{file}.rels")).unwrap_or_default(); let mut m = Rels::new(); if let Some(d) = xml(&t) { for r in d.descendants().filter(|n| n.tag_name().name() == "Relationship") { if let (Some(id), Some(tg)) = (at(r, "Id"), at(r, "Target")) { let ext = at(r, "TargetMode") == Some("External"); m.insert(id.into(), (if ext { tg.into() } else { resolve(part, tg) }, ext)); } } } m }
    fn read_styles(&mut self, t: &str) {
        let Some(x) = xml(t) else { return };
        for s in x.descendants().filter(|n| n.tag_name().name() == "style") { let Some(id) = at(s, "styleId") else { continue }; let mut d = StyleDef { name: val(s, "name").unwrap_or("").to_lowercase(), based: val(s, "basedOn").map(Into::into), ..Default::default() };
            if let Some(p) = kid(s, "rPr") { d.rp = RP::read(p); } if let Some(p) = kid(s, "pPr") { d.align = val(p, "jc").map(jc); d.level = val(p, "outlineLvl").and_then(|v| v.parse::<u8>().ok()).filter(|v| *v < 9); d.num = numpr(p); d.before = on(p, "pageBreakBefore"); }
            if at(s, "default") == Some("1") && at(s, "type") == Some("paragraph") { self.normal = Some(id.into()); } self.styles.insert(id.into(), d); }
    }
    fn read_lists(&mut self, t: &str) {
        let Some(x) = xml(t) else { return }; let level = |l: N<'_, '_>| Level { start: val(l, "start").and_then(|v| v.parse().ok()).unwrap_or(1), fmt: val(l, "numFmt").unwrap_or("decimal").into(), text: val(l, "lvlText").unwrap_or("").into() };
        for a in kids(x.root_element()) { match a.tag_name().name() { "abstractNum" => { let mut v = vec![Level { start: 1, fmt: "bullet".into(), text: String::new() }; 9]; for l in kids(a).filter(|n| n.tag_name().name() == "lvl") { if let Some(i) = at(l, "ilvl").and_then(|v| v.parse::<usize>().ok()).filter(|i| *i < 9) { v[i] = level(l); } } if let Some(id) = at(a, "abstractNumId") { self.lists.abs.insert(id.into(), v); } }
            "num" => { if let (Some(id), Some(a2)) = (at(a, "numId"), val(a, "abstractNumId")) { let over = kids(a).filter(|n| n.tag_name().name() == "lvlOverride").filter_map(|o| Some((at(o, "ilvl")?.parse().ok()?, val(o, "startOverride")?.parse().ok()?))).collect(); self.lists.nums.insert(id.into(), (a2.into(), over)); } } _ => {} } }
    }
    /// The label for the next paragraph of a list: "2.", "iii)", "1.2" or a bullet.
    fn label(&mut self, id: &str, lvl: usize) -> Option<String> {
        let (abs, over) = self.lists.nums.get(id)?.clone(); let levels = self.lists.abs.get(&abs)?; let c = self.lists.count.entry(abs.clone()).or_insert_with(|| vec![i64::MIN; 9]);
        if let Some(s) = over.get(&lvl) { if self.lists.begun.insert((id.to_string(), lvl)) { c[lvl] = s - 1; } } if c[lvl] == i64::MIN { c[lvl] = levels[lvl].start - 1; } c[lvl] += 1; for x in &mut c[lvl + 1..] { *x = i64::MIN; } let l = &levels[lvl];
        if l.fmt == "bullet" { let ch = l.text.chars().next(); return Some(match ch { Some('o') | Some('◦') | Some('○') => "◦", Some('§') | Some('\u{f0a7}') | Some('▪') | Some('■') => "▪", Some('–') | Some('-') | Some('—') => "–", Some('\u{f0fc}') | Some('✓') => "✓", Some('\u{f0d8}') | Some('➢') => "➢", Some('\u{f0e0}') | Some('→') => "→", _ => "•" }.into()); } if l.fmt == "none" { return Some(String::new()); }
        let mut s = l.text.clone(); for k in 0..9 { let tag = format!("%{}", k + 1); if s.contains(&tag) { let v = if c[k] == i64::MIN { levels[k].start } else { c[k] }; let f = match levels[k].fmt.as_str() { "lowerLetter" => "a", "upperLetter" => "A", "lowerRoman" => "i", "upperRoman" => "I", _ => "1" }; let mut n = number(v, f); if levels[k].fmt == "decimalZero" && v < 10 { n = format!("0{v}"); } s = s.replace(&tag, &n); } } Some(s)
    }
    /// A style with everything it is based on.
    fn style(&self, id: Option<&str>) -> StyleDef { let mut chain = vec![]; let mut cur = id.map(str::to_string); while let Some(i) = cur { let Some(s) = self.styles.get(&i) else { break }; if chain.len() > 20 { break; } chain.push(s); cur = s.based.clone(); } let mut out = StyleDef::default(); for s in chain.iter().rev() { out.rp = std::mem::take(&mut out.rp).over(&s.rp); macro_rules! m { ($($f:ident),*) => { $(if s.$f.is_some() { out.$f = s.$f.clone(); })* } } m!(align, level, num, before); }
        out.name = chain.first().map(|s| s.name.clone()).unwrap_or_default(); if out.level.is_none() { out.level = chain.iter().find_map(|s| s.name.strip_prefix("heading ").and_then(|n| n.trim().parse::<u8>().ok()).map(|n| n.saturating_sub(1))); } out }
    fn body(&mut self, n: N<'_, '_>, rels: &Rels, out: &mut Vec<Block>) {
        if self.depth > 40 { return; } self.depth += 1;
        for c in kids(n) { match c.tag_name().name() { "p" => self.para(c, rels, out), "tbl" => self.table(c, rels, out), "sdt" => { if let Some(x) = kid(c, "sdtContent") { self.body(x, rels, out); } } "customXml" | "ins" | "moveTo" | "smartTag" => self.body(c, rels, out), "AlternateContent" => { if let Some(x) = kid(c, "Choice").or(kid(c, "Fallback")) { self.body(x, rels, out); } } _ => {} } }
        self.depth -= 1;
    }
    fn para(&mut self, n: N<'_, '_>, rels: &Rels, out: &mut Vec<Block>) {
        let pp = kid(n, "pPr"); let sid = pp.and_then(|p| val(p, "pStyle")).map(str::to_string).or(self.normal.clone()); let st = self.style(sid.as_deref()); let mut p = Para { align: pp.and_then(|p| val(p, "jc")).map(jc).or(st.align).unwrap_or_default(), ..Default::default() }; let mut at_ = crate::blocks::Place::default(); let mut rp = st.rp.clone();
        let level = pp.and_then(|p| val(p, "outlineLvl")).and_then(|v| v.parse::<u8>().ok()).or(st.level).filter(|v| *v < 6); let head = if st.name == "title" { Some(1) } else { level.map(|v| v + 1) }; if let Some(h) = head { p.head = h; p.scale = HSIZE[h as usize]; rp.bold = Some(true); rp.color = None; rp.caps = rp.caps.or(None); } if st.name == "subtitle" { p.scale = 1.2; }
        let num = pp.and_then(numpr).or_else(|| st.num.clone()); if let Some((id, lvl)) = num.filter(|(id, _)| id != "0") { if let Some(l) = self.label(&id, lvl) { if head.is_some() { if !l.is_empty() { p.bullet = Some(l); } } else { at_.indent = lvl as u8 + 1; p.li = true; p.bullet = Some(l); } } }
        if head.is_none() && !p.li { if let Some(i) = pp.and_then(|p| kid(p, "ind")).and_then(|i| at(i, "left").or(at(i, "start"))).and_then(|v| v.parse::<f32>().ok()) { at_.indent = (i / 720.0).round().clamp(0.0, 8.0) as u8; } }
        if st.name.contains("quote") { rp.italic = Some(true); at_.indent = at_.indent.max(1); }
        if on_or(pp, "pageBreakBefore", st.before) { out.push(Block::new(Kind::PageBreak)); }
        let mut w = Walk { runs: vec![], extra: vec![], anchors: vec![], fields: vec![], split: vec![] }; self.inline(n, rels, &rp, &Link::default(), &mut w); let line = pp.and_then(|p| kid(p, "pBdr")).is_some_and(|b| kid(b, "bottom").is_some() || kid(b, "top").is_some()); let empty = w.runs.iter().all(|r| r.text.trim().is_empty());
        // pictures and page breaks inside a paragraph split it
        let mut from = 0; let mut runs = w.runs; let mut first = true; let mut anchors = w.anchors; w.split.push((runs.len(), None)); let mut tail = std::mem::take(&mut runs);
        for (pos, k) in w.split { let mut rest = tail.split_off((pos - from).min(tail.len())); std::mem::swap(&mut rest, &mut tail); let part = rest; from = pos;
            if part.iter().any(|r| !r.text.trim().is_empty()) { let mut q = p.clone(); q.runs = part; if !first { q.bullet = None; } first = false; out.push(Block { at: at_.clone(), anchors: std::mem::take(&mut anchors), kind: Kind::Para(q) }); }
            if let Some(k) = k { let mut b = Block::new(k); b.at = at_.clone(); b.anchors = std::mem::take(&mut anchors); if let Kind::Img { left, .. } = &mut b.kind { *left = !matches!(p.align, Align::Center | Align::Auto); } out.push(b); } }
        if first && empty && w.extra.is_empty() { if line { out.push(Block::new(Kind::Hr)); } else if p.bullet.is_some() { p.runs = vec![text_run(" ")]; out.push(Block { at: at_, anchors, kind: Kind::Para(p) }); } else if !anchors.is_empty() { out.push(Block { at: at_, anchors, kind: Kind::Para(Para::default()) }); } } out.append(&mut w.extra);
    }
    fn inline(&mut self, n: N<'_, '_>, rels: &Rels, rp: &RP, link: &Link, w: &mut Walk) {
        for c in kids(n) { match c.tag_name().name() {
            "r" => self.run(c, rels, rp, link, w),
            "hyperlink" => { let url = at(c, "id").and_then(|i| rels.get(i)).map(|r| match at(c, "anchor") { Some(a) if !r.0.contains('#') => format!("{}#{a}", r.0), _ => r.0.clone() }).or_else(|| at(c, "anchor").map(|a| format!("#{a}"))); self.inline(c, rels, rp, &Link { url: url.map(Into::into) }, w); }
            "fldSimple" => { let url = at(c, "instr").and_then(hyper); self.inline(c, rels, rp, &if url.is_some() { Link { url } } else { link.clone() }, w); }
            "ins" | "moveTo" | "smartTag" | "customXml" | "dir" | "bdo" => self.inline(c, rels, rp, link, w), "sdt" => if let Some(x) = kid(c, "sdtContent") { self.inline(x, rels, rp, link, w); },
            "bookmarkStart" => if let Some(b) = at(c, "name") { w.anchors.push(b.to_string()); },
            "oMath" | "oMathPara" => { let t = math(c); w.text(&t, Style { italic: true, ..Default::default() }); }
            "AlternateContent" => if let Some(x) = kid(c, "Choice").or(kid(c, "Fallback")) { self.inline(x, rels, rp, link, w); }, _ => {} } }
    }
    fn run(&mut self, r: N<'_, '_>, rels: &Rels, rp: &RP, link: &Link, w: &mut Walk) {
        let mut p = rp.clone(); if let Some(x) = kid(r, "rPr") { if let Some(s) = val(x, "rStyle") { let s = self.style(Some(s)); if s.name != "hyperlink" { p = p.over(&s.rp); } } p = p.over(&RP::read(x)); } let t = |o: Option<bool>| o == Some(true); if t(p.hide) { return; }
        let link = w.fields.iter().rev().find_map(|f| f.link.clone()).or(link.url.clone()); let mut st = Style { bold: t(p.bold), italic: t(p.italic), strike: t(p.strike), under: t(p.under) && link.is_none(), mono: t(p.mono), color: p.color.flatten().filter(|c| *c != [0, 0, 0]), bg: p.bg.flatten(), shift: p.shift.unwrap_or(0), small: p.shift.unwrap_or(0) != 0, link: link.clone() }; if link.is_some() { st.color = Some([29, 78, 216]); } if st.bg == Some([255, 255, 255]) { st.bg = None; }
        for c in kids(r) { let name = c.tag_name().name();
            if name == "fldChar" { match at(c, "fldCharType") { Some("begin") => { let check = c.descendants().find(|n| n.tag_name().name() == "checkBox"); if let Some(b) = check { let ticked = on(b, "checked").or(on(b, "default")).unwrap_or(false); w.text(if ticked { "☑" } else { "☐" }, st.clone()); } w.fields.push(Field { code: String::new(), shown: false, link: None, check: check.is_some() }); } Some("separate") => if let Some(f) = w.fields.last_mut() { f.shown = true; f.link = hyper(&f.code); if let Some(l) = &f.link { st.link = Some(l.clone()); st.color = Some([29, 78, 216]); } }, Some("end") => { w.fields.pop(); st.link = link.clone(); if link.is_none() { st.color = p.color.flatten(); } } _ => {} } continue; }
            if name == "instrText" { if let Some(f) = w.fields.last_mut() { f.code.push_str(c.text().unwrap_or("")); } continue; } if w.fields.iter().any(|f| !f.shown || f.check) { continue; }
            match name {
                "t" => { let s = c.text().unwrap_or(""); if t(p.caps) { w.text(&s.to_uppercase(), st.clone()); } else { w.text(s, st.clone()); } }
                "tab" | "ptab" => w.text("    ", st.clone()), "cr" => w.text("\n", st.clone()), "noBreakHyphen" => w.text("\u{2011}", st.clone()), "softHyphen" => w.text("\u{ad}", st.clone()),
                "br" => match at(c, "type") { Some("page") => w.split.push((w.runs.len(), Some(Kind::PageBreak))), _ => w.text("\n", st.clone()) },
                "sym" => { let ch = at(c, "char").and_then(|h| u32::from_str_radix(h, 16).ok()).unwrap_or(0); let f = at(c, "font").unwrap_or("").to_lowercase(); w.text(&symbol(ch, &f).to_string(), st.clone()); }
                "footnoteReference" | "endnoteReference" => { if let Some(id) = at(c, "id") { let k = (name.starts_with("end"), id.to_string()); let i = self.used.iter().position(|u| *u == k).unwrap_or_else(|| { self.used.push(k); self.used.len() - 1 }) + 1; w.text(&i.to_string(), Style { shift: 1, small: true, link: Some(format!("#note{i}").into()), color: Some([29, 78, 216]), ..Default::default() }); } }
                "drawing" | "pict" | "object" => self.drawing(c, rels, w), "AlternateContent" => if let Some(x) = kid(c, "Choice").or(kid(c, "Fallback")) { for y in kids(x) { self.drawing(y, rels, w); } }, "ruby" => if let Some(b) = kid(c, "rubyBase") { self.inline(b, rels, rp, &Link { url: link.clone() }, w); }, _ => {} } }
    }
    fn drawing(&mut self, n: N<'_, '_>, rels: &Rels, w: &mut Walk) {
        let boxes: Vec<N> = n.descendants().filter(|x| x.tag_name().name() == "txbxContent" && !x.ancestors().skip(1).take_while(|a| *a != n).any(|a| matches!(a.tag_name().name(), "Fallback" | "txbxContent"))).collect(); let inside = |x: N<'_, '_>| x.ancestors().take_while(|a| *a != n).any(|a| matches!(a.tag_name().name(), "txbxContent" | "Fallback"));
        let mut last = None; for b in n.descendants().filter(|x| matches!(x.tag_name().name(), "blip" | "imagedata") && !inside(*x)) { let Some(id) = at(b, "embed").or(at(b, "id")).or(at(b, "link")) else { continue }; let Some((part, ext)) = rels.get(id).cloned() else { continue }; if ext || last.as_ref() == Some(&part) { continue; } last = Some(part.clone());
            let near = b.ancestors().find(|a| matches!(a.tag_name().name(), "pic" | "shape" | "rect")); let emu = near.and_then(|p| p.descendants().find(|x| x.tag_name().name() == "ext" && at(*x, "cx").is_some())).or_else(|| n.descendants().find(|x| x.tag_name().name() == "extent")).and_then(|x| at(x, "cx")?.parse::<f32>().ok()).filter(|v| *v > 0.0).map(|v| v / 12700.0); let css = near.and_then(|s| at(s, "style")).and_then(|s| crate::dom::css(s, "width")).and_then(|v| v.strip_suffix("pt").and_then(|v| v.parse::<f32>().ok()).or_else(|| v.strip_suffix("in").and_then(|v| v.parse::<f32>().ok()).map(|v| v * 72.0)));
            let data = match self.media.get(&part) { Some(d) => d.clone(), None => { let d = self.pack.get(&part).filter(|b| shows(b)).map(Rc::new); self.media.insert(part.clone(), d.clone()); d } }; match data { Some(data) => w.split.push((w.runs.len(), Some(Kind::Img { data, w: emu.or(css).map(Width::Pt).unwrap_or(Width::Natural), left: false }))), None => self.missed += 1 } }
        for b in boxes { self.body(b, rels, &mut w.extra); }
    }
    fn table(&mut self, t: N<'_, '_>, rels: &Rels, out: &mut Vec<Block>) {
        if self.depth > 40 { return; } self.depth += 1; let widths: Vec<f32> = kid(t, "tblGrid").map(|g| kids(g).filter(|c| c.tag_name().name() == "gridCol").map(|c| at(c, "w").and_then(|w| w.parse().ok()).unwrap_or(0.0)).collect()).unwrap_or_default();
        let mut rows: Vec<Vec<Cell>> = vec![]; let mut open: HashMap<usize, (usize, usize)> = HashMap::new(); // column -> cell that is still growing down
        fn trs<'a, 'i>(n: N<'a, 'i>, v: &mut Vec<N<'a, 'i>>) { for c in kids(n) { match c.tag_name().name() { "tr" => v.push(c), "sdt" => if let Some(x) = kid(c, "sdtContent") { trs(x, v) }, "ins" | "customXml" => trs(c, v), _ => {} } } } let mut list = vec![]; trs(t, &mut list); fn tcs<'a, 'i>(n: N<'a, 'i>, v: &mut Vec<N<'a, 'i>>) { for c in kids(n) { match c.tag_name().name() { "tc" => v.push(c), "sdt" => if let Some(x) = kid(c, "sdtContent") { tcs(x, v) }, "customXml" => tcs(c, v), _ => {} } } }
        for tr in list { let pr = kid(tr, "trPr"); if pr.is_some_and(|p| kid(p, "del").is_some()) { continue; } let th = pr.and_then(|p| on(p, "tblHeader")) == Some(true); let mut row = vec![]; let mut col = 0; let r = rows.len(); let gap = |k: &str| pr.and_then(|p| val(p, k)).and_then(|v| v.parse::<usize>().ok()).unwrap_or(0).min(60); let before = gap("gridBefore"); if before > 0 { row.push(Cell { span: before, rows: 1, ..Default::default() }); col = before; }
            let mut cells = vec![]; tcs(tr, &mut cells); for tc in cells { let p = kid(tc, "tcPr"); let span = p.and_then(|p| val(p, "gridSpan")).and_then(|v| v.parse::<usize>().ok()).unwrap_or(1).clamp(1, 200); let merge = p.and_then(|p| kid(p, "vMerge")).map(|m| at(m, "val") == Some("restart"));
                if merge == Some(false) { if let Some(&(or, oi)) = open.get(&col) { rows[or][oi].rows = r - or + 1; col += span; continue; } }
                let mut b = vec![]; self.body(tc, rels, &mut b); if th { for x in &mut b { if let Kind::Para(p) = &mut x.kind { for r in &mut p.runs { r.st.bold = true; } } } } let bg = p.and_then(|p| kid(p, "shd")).and_then(|s| at(s, "fill")).filter(|f| *f != "auto").and_then(|f| color(&format!("#{f}"))).filter(|c| *c != [255, 255, 255]);
                if merge == Some(true) { open.insert(col, (r, row.len())); } else { open.remove(&col); } row.push(Cell { blocks: b, th, span, rows: 1, bg }); col += span; }
            rows.push(row); }
        if rows.iter().any(|r| !r.is_empty()) { out.push(Block::new(Kind::Table { rows, widths })); } self.depth -= 1;
    }
}
struct Walk { runs: Vec<Run>, extra: Vec<Block>, anchors: Vec<String>, fields: Vec<Field>, split: Vec<(usize, Option<Kind>)> }
impl Walk { fn text(&mut self, t: &str, st: Style) { if t.is_empty() { return; } let here = self.split.last().is_some_and(|s| s.0 == self.runs.len()); match self.runs.last_mut() { Some(r) if r.st == st && !here => r.text.push_str(t), _ => self.runs.push(Run { text: t.into(), st }) } } }
fn jc(v: &str) -> Align { match v { "center" => Align::Center, "right" | "end" => Align::Right, "left" | "start" => Align::Left, _ => Align::Auto } }
fn numpr(p: N<'_, '_>) -> Option<(String, usize)> { let n = kid(p, "numPr")?; Some((val(n, "numId")?.to_string(), val(n, "ilvl").and_then(|v| v.parse().ok()).unwrap_or(0).min(8))) }
fn on_or(p: Option<N<'_, '_>>, k: &str, d: Option<bool>) -> bool { p.and_then(|p| on(p, k)).or(d) == Some(true) }
fn hyper(code: &str) -> Option<Rc<str>> { let c = code.trim(); let r = c.strip_prefix("HYPERLINK")?.trim(); let quoted = |s: &str| s.strip_prefix('"').and_then(|s| s.split_once('"')).map(|s| s.0.to_string()); if let Some(l) = r.strip_prefix("\\l") { return quoted(l.trim()).map(|s| format!("#{s}").into()); } quoted(r).map(Into::into) }
fn math(n: N<'_, '_>) -> String { let part = |k: &str| kid(n, k).map(math).unwrap_or_default(); match n.tag_name().name() { "t" => n.text().unwrap_or("").into(), "f" => format!("({})/({})", part("num"), part("den")), "sSup" => format!("{}^{}", part("e"), part("sup")), "sSub" => format!("{}_{}", part("e"), part("sub")), "rad" => format!("√({})", part("e")), _ => kids(n).map(math).collect() } }
/// Letters from Word's picture fonts as ordinary signs.
fn symbol(c: u32, font: &str) -> char { let c = if (0xf000..0xf100).contains(&c) { c - 0xf000 } else { c }; if font.contains("wingdings") { return match c { 0xfc => '✓', 0xfb => '✗', 0xfe => '☑', 0xfd => '☒', 0xa8 | 0x6f => '☐', 0xa7 => '▪', 0x6c => '●', 0x6e => '■', 0xd8 => '➢', 0xe0 => '→', 0xdf => '←', 0x4a => '☺', _ => '•' }; } if font.contains("symbol") { return match c { 0x61 => 'α', 0x62 => 'β', 0x67 => 'γ', 0x64 => 'δ', 0x65 => 'ε', 0x71 => 'θ', 0x6c => 'λ', 0x6d => 'μ', 0x70 => 'π', 0x72 => 'ρ', 0x73 => 'σ', 0x74 => 'τ', 0x66 => 'φ', 0x77 => 'ω', 0x44 => 'Δ', 0x53 => 'Σ', 0x57 => 'Ω', 0xb0 => '°', 0xb1 => '±', 0xb3 => '≥', 0xa3 => '≤', 0xb4 => '×', 0xb9 => '≠', 0xa5 => '∞', 0xd6 => '√', 0xae => '→', 0xb7 => '•', _ => '•' }; } char::from_u32(c).unwrap_or('•') }
fn shows(b: &[u8]) -> bool { b.starts_with(b"\x89PNG") || b.starts_with(&[0xff, 0xd8]) || b.starts_with(b"GIF8") || b.starts_with(b"BM") || b.starts_with(b"RIFF") || b.starts_with(b"II*\0") || b.starts_with(b"MM\0*") }
