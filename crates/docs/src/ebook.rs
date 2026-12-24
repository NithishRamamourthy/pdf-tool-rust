//! Reading e-books: EPUB, and MOBI / AZW / AZW3 without DRM.
use crate::blocks::{from_dom, Block, Kind};
use crate::docx::xml;
use crate::dom::{self, El, Node};
use crate::pack::{resolve, Pack};
use og_core::{bail, Result};
use std::rc::Rc;

pub struct Book { pub title: String, pub author: String, pub blocks: Vec<Block> }
const DRM: &str = "This e-book has DRM (copy protection), so it cannot be converted.";

pub fn epub(bytes: Vec<u8>, cover: bool) -> Result<Book> {
    let mut z = Pack::open(bytes, "an EPUB file")?;
    if let Some(e) = z.text("META-INF/encryption.xml") { if e.contains("EncryptedData") && !e.contains("obfuscation") { bail!("{DRM}"); } } if z.has("META-INF/rights.xml") && z.has("META-INF/encryption.xml") && z.text("META-INF/encryption.xml").is_some_and(|e| e.contains("aes")) { bail!("{DRM}"); }
    let opf_path = z.text("META-INF/container.xml").and_then(|t| xml(&t).and_then(|d| d.descendants().find(|n| n.tag_name().name() == "rootfile").and_then(|n| n.attribute("full-path").map(str::to_string)))); let Some(opf_path) = opf_path else { bail!("This does not look like an EPUB file.") }; let Some(opf) = z.text(&opf_path) else { bail!("This EPUB file is damaged: its list of chapters is missing.") }; let Some(d) = xml(&opf) else { bail!("This EPUB file is damaged: its list of chapters can't be read.") };
    let tag = |n: &str| d.descendants().filter(|x| x.tag_name().name() == n).collect::<Vec<_>>(); let meta = |n: &str| tag(n).first().and_then(|n| n.text()).unwrap_or("").trim().to_string(); let (title, author) = (meta("title"), tag("creator").iter().filter_map(|n| n.text()).map(str::trim).collect::<Vec<_>>().join(", "));
    struct It { id: String, href: String, kind: String, cover: bool } let cover_id = tag("meta").iter().find(|m| m.attribute("name") == Some("cover")).and_then(|m| m.attribute("content")).unwrap_or("").to_string();
    let items: Vec<It> = tag("item").iter().map(|n| { let a = |k: &str| n.attribute(k).unwrap_or("").to_string(); It { cover: a("properties").contains("cover-image") || (!cover_id.is_empty() && a("id") == cover_id), id: a("id"), href: resolve(&opf_path, &a("href")), kind: a("media-type") } }).collect(); let mut blocks: Vec<Block> = vec![]; let mut shown: Option<Rc<Vec<u8>>> = None;
    if cover { if let Some(c) = items.iter().find(|i| i.cover && i.kind.starts_with("image/") && !i.kind.contains("svg")) { if let Some(b) = z.get(&c.href) { let b = Rc::new(b); shown = Some(b.clone()); blocks.push(Block::new(Kind::Img { data: b, w: crate::blocks::Width::Part(1.0), left: false })); blocks.push(Block::new(Kind::PageBreak)); } } }
    let mut seen: std::collections::HashMap<String, Option<Rc<Vec<u8>>>> = Default::default(); let mut any = false;
    for r in tag("itemref") { if r.attribute("linear") == Some("no") { continue; } let Some(it) = r.attribute("idref").and_then(|i| items.iter().find(|x| x.id == i)) else { continue }; let Some(t) = z.text(&it.href) else { continue }; let mut el = dom::xhtml(&t).unwrap_or_else(|| dom::html(&t)); local(&mut el, &it.href);
        let mut b = from_dom(&el, &mut |src| { let p = resolve(&it.href, src); seen.entry(p.clone()).or_insert_with(|| z.get(&p).map(Rc::new)).clone() });
        // a cover page that only repeats the cover picture, or a cover the person did not want
        let only_pic = b.len() == 1 && matches!(b[0].kind, Kind::Img { .. }); if only_pic && !any && (!cover || shown.as_ref().is_some_and(|s| matches!(&b[0].kind, Kind::Img { data, .. } if **data == **s))) { any = true; continue; } any = true;
        if b.is_empty() { continue; } b[0].anchors.push(format!("{}#", it.href)); if !blocks.is_empty() && !matches!(blocks.last().unwrap().kind, Kind::PageBreak) { blocks.push(Block::new(Kind::Hr)); } blocks.append(&mut b); }
    if blocks.is_empty() { bail!("No readable chapters were found in this e-book."); } Ok(Book { title, author, blocks })
}
/// Make addresses inside the book unique across its files, so links between chapters work.
fn local(e: &mut El, file: &str) {
    for (k, v) in &mut e.attrs { if k == "id" || (k == "name" && e.tag == "a") { *v = format!("{file}#{v}"); } else if k == "href" && e.tag == "a" && !v.contains(':') { let (p, f) = v.split_once('#').unwrap_or((v, "")); let p = if p.is_empty() { file.to_string() } else { resolve(file, p) }; *v = format!("#{p}#{f}"); } }
    for k in &mut e.kids { if let Node::El(c) = k { local(c, file); } }
}

fn be16(b: &[u8], i: usize) -> usize { b.get(i..i + 2).map_or(0, |v| u16::from_be_bytes([v[0], v[1]]) as usize) }
fn be32(b: &[u8], i: usize) -> usize { b.get(i..i + 4).map_or(0, |v| u32::from_be_bytes([v[0], v[1], v[2], v[3]]) as usize) }
/// PalmDoc compression: letters, pairs with a space, and "copy N bytes from back there".
fn palm(src: &[u8], out: &mut Vec<u8>) {
    let start = out.len(); let mut i = 0; while i < src.len() { let c = src[i]; i += 1; match c { 0 | 9..=0x7f => out.push(c), 1..=8 => { let e = (i + c as usize).min(src.len()); out.extend_from_slice(&src[i..e]); i = e; } 0xc0..=0xff => { out.push(b' '); out.push(c ^ 0x80); }
        _ => { let n = ((c as usize) << 8) | src.get(i).copied().unwrap_or(0) as usize; i += 1; let (dist, len) = ((n >> 3) & 0x7ff, (n & 7) + 3); if dist == 0 || dist > out.len() - start { continue; } for _ in 0..len { out.push(out[out.len() - dist]); } } } }
}
/// Text records can end with extra bytes that are not text.
fn trailing(rec: &[u8], flags: usize) -> &[u8] {
    let mut end = rec.len(); for bit in (1..16).rev() { if flags & (1 << bit) == 0 { continue; } let (mut size, mut shift) = (0usize, 0); for k in 0..4 { if end < k + 1 { break; } let b = rec[end - 1 - k]; size |= ((b & 0x7f) as usize) << shift; shift += 7; if b & 0x80 != 0 { break; } } end = end.saturating_sub(size); }
    if flags & 1 != 0 && end > 0 { end = end.saturating_sub((rec[end - 1] & 3) as usize + 1); } &rec[..end]
}
pub fn mobi(b: &[u8]) -> Result<Book> {
    if b.len() < 80 || !matches!(&b[60..68], b"BOOKMOBI" | b"TEXtREAd") { bail!("This does not look like a MOBI or AZW3 e-book."); } let n = be16(b, 76); let mut offs: Vec<usize> = (0..n).map(|i| be32(b, 78 + i * 8)).collect(); offs.push(b.len()); let rec = |i: usize| -> &[u8] { match (offs.get(i), offs.get(i + 1)) { (Some(&a), Some(&z)) if a <= z && z <= b.len() => &b[a..z], _ => &[] } };
    let r0 = rec(0); if r0.len() < 16 { bail!("This e-book is damaged and can't be read."); } let (comp, count) = (be16(r0, 0), be16(r0, 8)); if be16(r0, 12) != 0 { bail!("{DRM}"); } if comp == 17480 { bail!("This e-book uses HUFF/CDIC compression, which Offgrid cannot read yet. Convert it to EPUB first."); }
    let mut title = b[..32].iter().take_while(|c| **c != 0).map(|c| if *c == b'_' { ' ' } else { *c as char }).collect::<String>(); let (mut enc, mut flags, mut first, mut author) = (encoding_rs::WINDOWS_1252, 0, 0, String::new()); let mut kf8 = false;
    if r0.get(16..20) == Some(b"MOBI") { let hl = be32(r0, 20); if be32(r0, 28) == 65001 { enc = encoding_rs::UTF_8; } first = be32(r0, 108); kf8 = be32(r0, 36) == 8; if hl >= 0xe4 && r0.len() > 0xf4 { flags = be16(r0, 0xf2); } let (o, l) = (be32(r0, 84), be32(r0, 88)); if let Some(t) = r0.get(o..o.saturating_add(l)).filter(|t| !t.is_empty() && o > 0) { title = enc.decode(t).0.into_owned(); }
        if be32(r0, 128) & 0x40 != 0 { let mut p = 16 + hl; if r0.get(p..p + 4) == Some(b"EXTH") { let c = be32(r0, p + 8); p += 12; let mut names = vec![]; for _ in 0..c.min(1000) { let (k, l) = (be32(r0, p), be32(r0, p + 4)); let Some(v) = r0.get(p + 8..p.saturating_add(l)) else { break }; if k == 100 { names.push(enc.decode(v).0.into_owned()); } if k == 503 { title = enc.decode(v).0.into_owned(); } p += l.max(8); } author = names.join(", "); } } }
    let mut text = vec![]; for i in 1..=count.min(n.saturating_sub(1)) { let r = trailing(rec(i), flags); if comp == 2 { palm(r, &mut text) } else { text.extend_from_slice(r) } }
    if kf8 { let f = rec(be32(r0, 0xc0)); if f.starts_with(b"FDST") { let end = be32(f, 16); if be32(f, 8) > 1 && end > 0 && end < text.len() { text.truncate(end); } } } // after the pages come style sheets, which are not text
    let mut pics: Vec<Option<Rc<Vec<u8>>>> = vec![]; if first > 0 && first < n { for i in first..n { let r = rec(i); if r.starts_with(b"FLIS") || r.starts_with(b"\xe9\x8e\r\n") { break; } pics.push((r.starts_with(&[0xff, 0xd8]) || r.starts_with(b"\x89PNG") || r.starts_with(b"GIF8")).then(|| Rc::new(r.to_vec()))); } }
    // links inside a MOBI name a byte position in the text: leave a mark at each of them
    let mut marks = vec![]; let key = b"filepos="; let mut i = 0; while let Some(k) = text[i..].windows(key.len()).position(|w| w.eq_ignore_ascii_case(key)) { i += k + key.len(); let d: String = text[i..].iter().take(12).skip_while(|c| **c == b'"' || **c == b'\'').take_while(|c| c.is_ascii_digit()).map(|c| *c as char).collect(); if let Ok(v) = d.parse::<usize>() { if v < text.len() { marks.push(v); } } }
    marks.sort_unstable(); marks.dedup(); let mut src = Vec::with_capacity(text.len()); let mut from = 0; for m in marks { let open = text[..m].iter().rposition(|c| *c == b'<' || *c == b'>').is_some_and(|p| text[p] == b'<'); if open { continue; } src.extend_from_slice(&text[from..m]); src.extend_from_slice(format!("<a id=\"fp{m}\"></a>").as_bytes()); from = m; } src.extend_from_slice(&text[from..]);
    let mut el = dom::html(&enc.decode(&src).0); fn fix(e: &mut El) { if e.tag == "mbp:pagebreak" { e.tag = "hr".into(); } if e.tag == "img" { let v = e.attr("recindex").and_then(|v| v.parse::<usize>().ok()).or_else(|| e.attr("src").and_then(|s| s.strip_prefix("kindle:embed:")).and_then(|s| usize::from_str_radix(s.get(..4)?, 32).ok())); if let Some(v) = v { e.attrs.retain(|a| a.0 != "src"); e.attrs.push(("src".into(), format!("rec:{v}"))); } } if let Some(p) = e.attr("filepos").and_then(|v| v.trim().parse::<usize>().ok()) { e.attrs.push(("href".into(), format!("#fp{p}"))); } let mut kids = std::mem::take(&mut e.kids); for k in &mut kids { if let Node::El(c) = k { fix(c); } } // <mbp:pagebreak> has no end, so what follows sits inside it
        for k in kids { match k { Node::El(mut c) if c.tag == "hr" && !c.kids.is_empty() => { let inner = std::mem::take(&mut c.kids); e.kids.push(Node::El(c)); e.kids.extend(inner); } k => e.kids.push(k) } } } fix(&mut el);
    let blocks = from_dom(&el, &mut |s| s.strip_prefix("rec:").and_then(|v| v.parse::<usize>().ok()).and_then(|v| pics.get(v.checked_sub(1)?).cloned().flatten())); if blocks.is_empty() { bail!("No text was found in this e-book."); } Ok(Book { title: title.trim().to_string(), author, blocks })
}
