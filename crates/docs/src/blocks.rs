//! The shape every document takes before it is laid out: paragraphs, pictures, tables and so on. HTML becomes this here; Word files in docx.rs.
use crate::dom::{self, color, css, El, Node};
use std::rc::Rc;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Style { pub bold: bool, pub italic: bool, pub mono: bool, pub strike: bool, pub under: bool, pub small: bool, /** 1 raised, -1 lowered */ pub shift: i8, pub color: Option<[u8; 3]>, pub bg: Option<[u8; 3]>, pub link: Option<Rc<str>> }
#[derive(Debug, Clone)]
pub struct Run { pub text: String, pub st: Style }
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub enum Align { #[default] Auto, Left, Center, Right }
/// Where a block sits: list and quote depth, and the bars to draw beside it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Place { pub indent: u8, pub bars: Vec<(u8, u32)> }
#[derive(Debug, Clone, Default)]
pub struct Para { pub runs: Vec<Run>, pub scale: f32, pub head: u8, pub bullet: Option<String>, pub li: bool, pub align: Align, pub small: bool, /** keep runs of spaces */ pub pre: bool }
#[derive(Debug, Clone, Default)]
pub struct Cell { pub blocks: Vec<Block>, pub th: bool, pub span: usize, pub rows: usize, pub bg: Option<[u8; 3]> }
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Width { Natural, Pt(f32), Part(f32) }
#[derive(Debug, Clone)]
pub enum Kind { Hr, PageBreak, Img { data: Rc<Vec<u8>>, w: Width, left: bool }, Pre(String), /** `widths` in any unit, empty to work them out */ Table { rows: Vec<Vec<Cell>>, widths: Vec<f32> }, Para(Para) }
#[derive(Debug, Clone)]
pub struct Block { pub at: Place, pub anchors: Vec<String>, pub kind: Kind }
impl Block { pub fn new(kind: Kind) -> Self { Block { at: Place::default(), anchors: vec![], kind } } }
pub fn text_run(t: impl Into<String>) -> Run { Run { text: t.into(), st: Style::default() } }

pub const HSIZE: [f32; 7] = [1.0, 2.0, 1.6, 1.3, 1.12, 1.0, 0.92];
type Pictures<'a> = &'a mut dyn FnMut(&str) -> Option<Rc<Vec<u8>>>;

fn is_block(t: &str) -> bool { matches!(t, "p" | "div" | "section" | "article" | "main" | "header" | "footer" | "aside" | "nav" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "ul" | "ol" | "menu" | "li" | "pre" | "blockquote" | "table" | "hr" | "figure" | "figcaption" | "dl" | "dt" | "dd" | "img" | "address" | "details" | "summary" | "center" | "body" | "html" | "form" | "fieldset" | "legend" | "caption" | "tr" | "td" | "th" | "tbody" | "thead" | "tfoot") }

/// `pictures` turns an image address into its bytes (data: addresses are handled here).
pub fn from_dom(root: &El, pictures: Pictures<'_>) -> Vec<Block> { let mut n = 0; run(root, pictures, Style::default(), Align::Auto, &mut n) }
fn run(root: &El, pictures: Pictures<'_>, st: Style, align: Align, ids: &mut u32) -> Vec<Block> {
    let mut b = Build { out: vec![], runs: vec![], at: Place::default(), cur: Para { align, ..Default::default() }, anchors: vec![], depth: 0, pictures, ids };
    b.kids(root, &st); b.flush(); b.out
}
struct Build<'a> { out: Vec<Block>, runs: Vec<Run>, at: Place, cur: Para, anchors: Vec<String>, depth: usize, pictures: Pictures<'a>, ids: &'a mut u32 }
impl Build<'_> {
    fn push(&mut self, kind: Kind) { self.out.push(Block { at: self.at.clone(), anchors: std::mem::take(&mut self.anchors), kind }); }
    fn flush(&mut self) {
        let mut runs = std::mem::take(&mut self.runs); let only_break = runs.iter().any(|r| r.text == "\n") && runs.iter().all(|r| r.text.trim().is_empty());
        if runs.iter().all(|r| r.text.trim().is_empty()) && !only_break { return; }
        while runs.last().is_some_and(|r| r.text.chars().all(|c| c == ' ')) { runs.pop(); } if !only_break && runs.last().is_some_and(|r| r.text == "\n") { runs.pop(); }
        let mut p = self.cur.clone(); p.runs = runs; self.cur.bullet = None; self.push(Kind::Para(p));
    }
    fn kids(&mut self, el: &El, st: &Style) { for k in &el.kids { match k { Node::Text(t) => self.text(t, st), Node::El(e) => self.el(e, st) } } }
    fn text(&mut self, t: &str, st: &Style) {
        let mut s = String::with_capacity(t.len()); let mut sp = false; for c in t.chars() { if matches!(c, ' ' | '\n' | '\t' | '\r' | '\u{c}') { if !sp { s.push(' '); } sp = true; } else { s.push(c); sp = false; } }
        if s.is_empty() { return; } match self.runs.last_mut() { Some(r) if r.st == *st && r.text != "\n" => { if r.text.ends_with(' ') && s.starts_with(' ') { s.remove(0); } r.text.push_str(&s) } _ => self.runs.push(Run { text: s, st: st.clone() }) }
    }
    fn el(&mut self, e: &El, st: &Style) {
        let tag = e.tag.as_str(); let style = e.attr("style").unwrap_or(""); if css(style, "display").is_some_and(|v| v == "none") || e.attr("hidden").is_some() { return; }
        if let Some(id) = e.attr("id").or(if tag == "a" { e.attr("name") } else { None }) { if !is_block(tag) || self.runs.is_empty() { self.anchors.push(id.to_string()); } else { self.flush(); self.anchors.push(id.to_string()); } }
        let breaks = |p: &str, q: &str| css(style, p).is_some_and(|v| v == "always" || v == "page") || css(style, q).is_some_and(|v| v == "always" || v == "page");
        if breaks("page-break-before", "break-before") { self.flush(); self.push(Kind::PageBreak); }
        let mut ns = st.clone(); inline(tag, e, style, &mut ns);
        match tag {
            "br" => self.runs.push(Run { text: "\n".into(), st: st.clone() }),
            "wbr" => self.runs.push(Run { text: "\u{200b}".into(), st: st.clone() }),
            "hr" => { self.flush(); self.push(Kind::Hr); }
            "img" | "image" => { let src = e.attr("src").or(e.attr("href")).unwrap_or(""); let data = if src.starts_with("data:") { data_url(src).map(Rc::new) } else { (self.pictures)(src) }; if let Some(data) = data { self.flush();
                let size = |v: &str| { let v = v.trim(); if let Some(p) = v.strip_suffix('%') { p.trim().parse().ok().map(|x: f32| Width::Part(x / 100.0)) } else if let Some(p) = v.strip_suffix("pt") { p.trim().parse().ok().map(Width::Pt) } else { v.trim_end_matches("px").trim().parse().ok().map(|x: f32| Width::Pt(x * 0.75)) } };
                let w = css(style, "width").and_then(size).or_else(|| e.attr("width").and_then(size)).filter(|w| !matches!(w, Width::Pt(x) | Width::Part(x) if *x <= 0.0)).unwrap_or(Width::Natural); self.push(Kind::Img { data, w, left: self.cur.align == Align::Left }); } }
            "input" => { if e.attr("type").is_some_and(|t| t.eq_ignore_ascii_case("checkbox")) { let m = if e.attr("checked").is_some() { "☑" } else { "☐" }; if self.cur.bullet.is_some() && self.runs.iter().all(|r| r.text.trim().is_empty()) { self.cur.bullet = Some(m.into()); } else { self.text(m, st); } } }
            "pre" => { self.flush(); let t = e.text().replace("\r\n", "\n"); self.push(Kind::Pre(t.strip_suffix('\n').unwrap_or(&t).to_string())); }
            "table" => { self.flush(); self.table(e, st); }
            "ul" | "ol" | "menu" => { self.flush(); let keep = (self.cur.clone(), self.at.clone(), self.depth); let mut n: i64 = e.attr("start").and_then(|s| s.trim().parse().ok()).unwrap_or(1); let kind = e.attr("type").unwrap_or("1").to_string();
                self.at.indent = self.at.indent.saturating_add(1).min(20); self.depth += 1;
                for k in &e.kids { match k { Node::El(li) if li.tag == "li" => { self.cur = Para { li: true, align: keep.0.align, small: keep.0.small, ..Default::default() }; if let Some(v) = li.attr("value").and_then(|v| v.trim().parse().ok()) { n = v; }
                        self.cur.bullet = Some(if tag == "ol" { let s = format!("{}.", number(n, &kind)); n += 1; s } else if css(style, "list-style-type").or(css(style, "list-style")).is_some_and(|v| v.starts_with("none")) { String::new() } else { ["•", "◦", "▪"][(self.depth - 1).min(2)].to_string() });
                        if let Some(id) = li.attr("id") { self.anchors.push(id.to_string()); } let ls = li.attr("style").unwrap_or(""); let mut s2 = st.clone(); inline("li", li, ls, &mut s2); self.kids(li, &s2); self.flush();
                        if self.cur.bullet.is_some() { let mut p = self.cur.clone(); p.runs = vec![text_run(" ")]; self.push(Kind::Para(p)); } }
                    Node::El(other) => { self.cur = Para { li: true, ..Default::default() }; self.el(other, st); self.flush(); } Node::Text(t) => if !t.trim().is_empty() { self.cur = Para { li: true, ..Default::default() }; self.text(t, st); self.flush(); } } }
                (self.cur, self.at, self.depth) = keep; }
            _ if is_block(tag) => {
                self.flush(); let keep = (self.cur.clone(), self.at.clone()); let bullet = self.cur.bullet.is_some();
                match tag { "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => { let n = tag.as_bytes()[1] - b'0'; self.cur.head = n; self.cur.scale = HSIZE[n as usize]; ns.bold = true; }
                    "blockquote" => { *self.ids += 1; self.at.indent = (self.at.indent + 1).min(20); let i = self.at.indent; self.at.bars.push((i, *self.ids)); }
                    "center" => self.cur.align = Align::Center, "figcaption" | "caption" => { self.cur.align = Align::Center; self.cur.small = true; }
                    "dt" | "summary" | "legend" => ns.bold = true, "dd" => self.at.indent = (self.at.indent + 1).min(20), _ => {} }
                if let Some(a) = css(style, "text-align").or(e.attr("align")) { self.cur.align = match a.to_ascii_lowercase().as_str() { "center" | "-webkit-center" => Align::Center, "right" | "end" => Align::Right, "left" | "start" | "justify" => Align::Left, _ => self.cur.align }; }
                self.kids(e, &ns); self.flush(); let used = bullet && self.cur.bullet.is_none(); (self.cur, self.at) = keep; if used { self.cur.bullet = None; }
            }
            "q" => { self.text("“", st); self.kids(e, &ns); self.text("”", st); }
            "rp" => {}
            _ => self.kids(e, &ns),
        }
        if breaks("page-break-after", "break-after") { self.flush(); self.push(Kind::PageBreak); }
    }
    fn table(&mut self, e: &El, st: &Style) {
        fn rows<'a>(e: &'a El, out: &mut Vec<&'a El>, cap: &mut Vec<&'a El>) { for k in &e.kids { if let Node::El(c) = k { match c.tag.as_str() { "tr" => out.push(c), "thead" | "tbody" | "tfoot" => rows(c, out, cap), "caption" => cap.push(c), _ => {} } } } }
        let (mut trs, mut cap) = (vec![], vec![]); rows(e, &mut trs, &mut cap); for c in cap { self.el(c, st); } let mut out = vec![];
        for tr in trs { let mut row = vec![]; for k in &tr.kids { let Node::El(c) = k else { continue }; if c.tag != "td" && c.tag != "th" { continue; } let th = c.tag == "th"; let style = c.attr("style").unwrap_or(""); let mut s = st.clone(); inline(&c.tag, c, style, &mut s); s.bg = None;
                let num = c.attr("data-t") == Some("n"); let align = match css(style, "text-align").or(c.attr("align")).or(css(tr.attr("style").unwrap_or(""), "text-align")).unwrap_or("") { "center" => Align::Center, "right" | "end" => Align::Right, _ if num && !th => Align::Right, _ => Align::Auto };
                let n = |k: &str| c.attr(k).and_then(|v| v.trim().parse::<usize>().ok()).unwrap_or(1).clamp(1, 1000);
                let bg = css(style, "background-color").or(css(style, "background")).or(c.attr("bgcolor")).or(css(tr.attr("style").unwrap_or(""), "background-color")).and_then(color);
                row.push(Cell { blocks: run(c, self.pictures, s, align, self.ids), th, span: n("colspan"), rows: n("rowspan"), bg }); }
            if !row.is_empty() { out.push(row); } }
        if !out.is_empty() { self.push(Kind::Table { rows: out, widths: vec![] }); }
    }
}
fn inline(tag: &str, e: &El, style: &str, s: &mut Style) {
    match tag { "b" | "strong" | "th" => s.bold = true, "i" | "em" | "cite" | "var" | "dfn" | "address" => s.italic = true, "code" | "kbd" | "samp" | "tt" => s.mono = true, "s" | "del" | "strike" => s.strike = true, "u" | "ins" => s.under = true, "mark" => s.bg = Some([255, 243, 163]), "small" => s.small = true, "sup" => { s.small = true; s.shift = 1 } "sub" => { s.small = true; s.shift = -1 }
        "font" => if let Some(c) = e.attr("color").and_then(color) { s.color = Some(c); }, "a" => if let Some(h) = e.attr("href").map(str::trim).filter(|h| !h.is_empty()) { s.link = Some(h.into()); s.color = Some([29, 78, 216]); }, _ => {} }
    if style.is_empty() { return; }
    if let Some(v) = css(style, "font-weight") { if v == "bold" || v == "bolder" || v.parse::<u32>().is_ok_and(|n| n >= 600) { s.bold = true; } else if v == "normal" || v == "400" { s.bold = false; } }
    if let Some(v) = css(style, "font-style") { s.italic = v == "italic" || v == "oblique"; }
    if let Some(v) = css(style, "text-decoration").or(css(style, "text-decoration-line")) { if v.contains("underline") { s.under = true; } if v.contains("line-through") { s.strike = true; } if v.contains("none") { s.under = false; } }
    if let Some(c) = css(style, "color").and_then(color) { s.color = Some(c); } if !is_block(tag) { if let Some(c) = css(style, "background-color").or(css(style, "background")).and_then(color) { s.bg = Some(c); } }
}
/// 3 as "3", "c", "C", "iii" or "III".
pub fn number(n: i64, kind: &str) -> String {
    let letters = |up: bool| { let mut n = n; let mut s = vec![]; while n > 0 { n -= 1; s.push((if up { b'A' } else { b'a' }) + (n % 26) as u8); n /= 26; } s.reverse(); String::from_utf8(s).unwrap() };
    let roman = || { let mut n = n; let mut s = String::new(); for (v, r) in [(1000, "m"), (900, "cm"), (500, "d"), (400, "cd"), (100, "c"), (90, "xc"), (50, "l"), (40, "xl"), (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i")] { while n >= v { s.push_str(r); n -= v; } } s };
    match kind { "a" if n > 0 => letters(false), "A" if n > 0 => letters(true), "i" if (1..4000).contains(&n) => roman(), "I" if (1..4000).contains(&n) => roman().to_uppercase(), _ => n.to_string() }
}
/// The bytes of a `data:` address.
pub fn data_url(u: &str) -> Option<Vec<u8>> {
    use base64::engine::{general_purpose::{GeneralPurpose, GeneralPurposeConfig}, DecodePaddingMode}; use base64::Engine;
    let (head, body) = u.strip_prefix("data:")?.split_once(',')?;
    if head.to_ascii_lowercase().ends_with(";base64") { let b: Vec<u8> = body.bytes().filter(|b| !b.is_ascii_whitespace()).collect(); GeneralPurpose::new(&base64::alphabet::STANDARD, GeneralPurposeConfig::new().with_decode_padding_mode(DecodePaddingMode::Indifferent)).decode(b).ok() } else { Some(unescape(body)) }
}
/// Undo %20 and friends.
pub fn unescape(s: &str) -> Vec<u8> { let b = s.as_bytes(); let mut out = Vec::with_capacity(b.len()); let mut i = 0; while i < b.len() { let h = |k: usize| b.get(k).and_then(|c| (*c as char).to_digit(16)); match (b[i], h(i + 1), h(i + 2)) { (b'%', Some(a), Some(c)) => { out.push((a * 16 + c) as u8); i += 3; } (c, ..) => { out.push(c); i += 1; } } } out }

pub fn from_html(src: &str) -> Vec<Block> { from_dom(&dom::html(src), &mut |_| None) }
/// GitHub-style Markdown: tables, task lists, strikethrough, bare links, footnotes.
pub fn from_markdown(src: &str) -> Vec<Block> {
    let mut o = comrak::Options::default(); o.extension.table = true; o.extension.strikethrough = true; o.extension.tasklist = true; o.extension.autolink = true; o.extension.footnotes = true; o.render.r#unsafe = true; o.extension.header_id_prefix = Some(String::new());
    from_html(&comrak::markdown_to_html(src, &o))
}
/// Plain text. With `keep`, every line break and space stays; without, single line breaks join up.
pub fn from_text(src: &str, keep: bool, mono: bool) -> Vec<Block> {
    let src = src.trim_start_matches('\u{feff}').replace("\r\n", "\n").replace('\r', "\n"); let mut out = vec![];
    let para = |t: String| { let mut p = Para { runs: vec![text_run(t)], pre: keep, ..Default::default() }; p.runs[0].st.mono = mono; Block::new(Kind::Para(p)) };
    for (i, page) in src.split('\u{c}').enumerate() { if i > 0 { out.push(Block::new(Kind::PageBreak)); }
        if keep { let mut cur: Vec<&str> = vec![]; let mut blank = 0;
            for l in page.trim_end_matches('\n').split('\n').chain([""]) { if l.trim().is_empty() { if !cur.is_empty() { out.push(para(cur.join("\n"))); cur.clear(); } else if !out.is_empty() && blank > 0 { out.push(para(" ".into())); } blank += 1; } else { cur.push(l); blank = 0; } }
            while out.last().is_some_and(|b| matches!(&b.kind, Kind::Para(p) if p.runs[0].text == " ")) { out.pop(); } }
        else { let mut cur: Vec<&str> = vec![]; for l in page.split('\n').chain([""]) { if l.trim().is_empty() { if !cur.is_empty() { out.push(para(cur.join(" "))); cur.clear(); } } else { cur.push(l.trim()); } } } }
    out
}
