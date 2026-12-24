//! A small document tree, read from HTML (html5ever) or XHTML (roxmltree), so the layout code has one thing to walk.
use std::cell::RefCell;

/// Deeper nesting than this is flattened: real documents never need it, and it keeps the recursive code safe.
const MAX_DEPTH: usize = 180;

#[derive(Debug, Clone)]
pub enum Node { El(El), Text(String) }
#[derive(Debug, Clone, Default)]
pub struct El { pub tag: String, pub attrs: Vec<(String, String)>, pub kids: Vec<Node> }
impl El {
    pub fn attr(&self, k: &str) -> Option<&str> { self.attrs.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str()) }
    pub fn text(&self) -> String { let mut s = String::new(); fn go(e: &El, s: &mut String) { for k in &e.kids { match k { Node::Text(t) => s.push_str(t), Node::El(e) if e.tag == "br" => s.push('\n'), Node::El(e) => go(e, s) } } } go(self, &mut s); s }
}

/// Tens of thousands of tags inside each other would take minutes to untangle, and no real page has them.
pub fn too_deep(src: &str) -> bool {
    let b = src.as_bytes(); let (mut d, mut i) = (0usize, 0); while let Some(k) = b[i..].iter().position(|c| *c == b'<') { i += k + 1; let close = b.get(i) == Some(&b'/'); let s = i + close as usize; let n = b[s..].iter().take(12).take_while(|c| c.is_ascii_alphanumeric()).count(); if n == 0 { continue; } let t = src[s..s + n].to_ascii_lowercase();
        if matches!(t.as_str(), "p" | "li" | "td" | "th" | "tr" | "dt" | "dd" | "tbody" | "thead" | "tfoot" | "option" | "br" | "hr" | "img" | "input" | "meta" | "link" | "wbr" | "col" | "area" | "base" | "source" | "mbp") { continue; } if close { d = d.saturating_sub(1); } else { d += 1; if d > 20_000 { return true; } } } false
}
/// Any HTML, however untidy. Scripts, styles and the like are left out.
pub fn html(src: &str) -> El {
    if too_deep(src) { return El::default(); }
    let doc = scraper::Html::parse_document(src);
    fn conv(n: ego_tree::NodeRef<'_, scraper::Node>, out: &mut Vec<Node>, depth: usize) {
        match n.value() {
            scraper::Node::Text(t) => out.push(Node::Text(t.to_string())),
            scraper::Node::Element(e) => {
                let tag = e.name().to_ascii_lowercase(); if skip(&tag) { return; }
                if depth >= MAX_DEPTH { for c in deep_text(n) { out.push(Node::Text(c)); } return; }
                let mut el = El { tag, attrs: e.attrs().map(|(k, v)| (k.to_ascii_lowercase(), v.to_string())).collect(), kids: vec![] };
                for c in n.children() { conv(c, &mut el.kids, depth + 1); }
                out.push(Node::El(el));
            }
            scraper::Node::Document | scraper::Node::Fragment => for c in n.children() { conv(c, out, depth + 1); },
            _ => {}
        }
    }
    fn deep_text(n: ego_tree::NodeRef<'_, scraper::Node>) -> Vec<String> { n.descendants().filter_map(|d| match d.value() { scraper::Node::Text(t) if !d.parent().and_then(|p| p.value().as_element().map(|e| skip(e.name()))).unwrap_or(false) => Some(t.to_string()), _ => None }).collect() }
    let mut kids = vec![]; conv(doc.tree.root(), &mut kids, 0);
    El { tag: "div".into(), attrs: vec![], kids }
}
pub fn skip(tag: &str) -> bool { matches!(tag, "head" | "script" | "style" | "template" | "title" | "meta" | "link" | "iframe" | "object" | "embed" | "noscript" | "svg" | "math" | "select" | "textarea" | "audio" | "video" | "canvas") }

/// XHTML from an e-book. None when it is not well formed (then `html` reads it).
pub fn xhtml(src: &str) -> Option<El> {
    let doc = roxmltree::Document::parse_with_options(&named_entities(src), roxmltree::ParsingOptions { allow_dtd: true, nodes_limit: 5_000_000, ..Default::default() }).ok().map(|d| {
        fn conv(n: roxmltree::Node<'_, '_>, out: &mut Vec<Node>, depth: usize) {
            if n.is_text() { out.push(Node::Text(n.text().unwrap_or("").to_string())); return; } if !n.is_element() { return; }
            let tag = n.tag_name().name().to_ascii_lowercase(); if tag == "svg" { // covers are often an <image> inside an <svg>
                for i in n.descendants().filter(|x| x.tag_name().name() == "image") { if let Some(h) = i.attributes().find(|a| a.name() == "href") { out.push(Node::El(El { tag: "img".into(), attrs: vec![("src".into(), h.value().into())], kids: vec![] })); } } return; }
            if skip(&tag) { return; } if depth >= MAX_DEPTH { out.extend(n.descendants().filter(|d| d.is_text()).map(|d| Node::Text(d.text().unwrap_or("").to_string()))); return; }
            let mut el = El { tag, attrs: n.attributes().map(|a| (a.name().to_ascii_lowercase(), a.value().to_string())).collect(), kids: vec![] };
            for c in n.children() { conv(c, &mut el.kids, depth + 1); } out.push(Node::El(el));
        }
        let mut kids = vec![]; conv(d.root_element(), &mut kids, 0); kids
    })?;
    Some(El { tag: "div".into(), attrs: vec![], kids: doc })
}
/// XHTML may use HTML's named characters (&nbsp; and friends) without declaring them.
fn named_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len()); let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]); rest = &rest[i..]; let end = rest.as_bytes().iter().take(12).position(|&b| b == b';');
        match end { Some(e) if rest.as_bytes()[1..e].iter().all(u8::is_ascii_alphanumeric) && !matches!(&rest[1..e], "amp" | "lt" | "gt" | "quot" | "apos") => { match entity(&rest[1..e]) { Some(c) => out.push(c), None => { out.push_str("&amp;"); out.push_str(&rest[1..=e]); } } rest = &rest[e + 1..]; } _ => { out.push('&'); rest = &rest[1..]; } }
    }
    out.push_str(rest); out
}
fn entity(n: &str) -> Option<char> {
    thread_local!(static SEEN: RefCell<std::collections::HashMap<String, Option<char>>> = RefCell::default());
    SEEN.with(|m| *m.borrow_mut().entry(n.to_string()).or_insert_with(|| { let t = html(&format!("<p>&{n};</p>")).text(); let mut c = t.chars(); match (c.next(), c.next()) { (Some(a), None) => Some(a), _ => None } }))
}

/// `color:#333` out of a style attribute.
pub fn css<'a>(style: &'a str, prop: &str) -> Option<&'a str> { style.split(';').rev().filter_map(|d| d.split_once(':')).find(|(k, _)| k.trim().eq_ignore_ascii_case(prop)).map(|(_, v)| v.trim().trim_end_matches("!important").trim()) }
pub fn color(v: &str) -> Option<[u8; 3]> {
    let v = v.trim().to_ascii_lowercase();
    if let Some(h) = v.strip_prefix('#') { if !h.is_ascii() { return None; } let p = |s: &str| u8::from_str_radix(s, 16).ok(); return match h.len() { 3 | 4 => { let f = |i: usize| p(&h[i..=i]).map(|x| x * 17); Some([f(0)?, f(1)?, f(2)?]) } 6 | 8 => Some([p(&h[0..2])?, p(&h[2..4])?, p(&h[4..6])?]), _ => None }; }
    if let Some(r) = v.strip_prefix("rgb") { let n: Vec<f32> = r.trim_start_matches('a').trim_matches(['(', ')', ' ']).split([',', ' ', '/']).filter(|s| !s.is_empty()).filter_map(|s| s.trim_end_matches('%').parse().ok()).collect(); if n.len() < 3 || n.get(3) == Some(&0.0) { return None; } return Some([n[0] as u8, n[1] as u8, n[2] as u8]); }
    Some(match v.as_str() { "black" => [0, 0, 0], "white" => [255, 255, 255], "red" => [255, 0, 0], "green" => [0, 128, 0], "blue" => [0, 0, 255], "yellow" => [255, 255, 0], "orange" => [255, 165, 0], "purple" => [128, 0, 128], "pink" => [255, 192, 203], "brown" => [165, 42, 42], "gray" | "grey" => [128, 128, 128], "silver" => [192, 192, 192], "lightgray" | "lightgrey" => [211, 211, 211], "darkgray" | "darkgrey" => [169, 169, 169], "navy" => [0, 0, 128], "teal" => [0, 128, 128], "maroon" => [128, 0, 0], "olive" => [128, 128, 0], "lime" => [0, 255, 0], "aqua" | "cyan" => [0, 255, 255], "fuchsia" | "magenta" => [255, 0, 255], "crimson" => [220, 20, 60], "tomato" => [255, 99, 71], "gold" => [255, 215, 0], "darkred" => [139, 0, 0], "darkgreen" => [0, 100, 0], "darkblue" => [0, 0, 139], _ => return None })
}
