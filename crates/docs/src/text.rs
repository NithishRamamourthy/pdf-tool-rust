//! Text files of any common encoding, and CSV.
use crate::blocks::{text_run, Align, Block, Cell, Kind, Para, HSIZE};
use og_core::{bail, Result};

/// UTF-8, UTF-16 (with or without its marker), or else the old Windows encoding. XML and HTML can name their own.
pub fn decode(b: &[u8]) -> String {
    if let Some((e, n)) = encoding_rs::Encoding::for_bom(b) { return e.decode_without_bom_handling(&b[n..]).0.into_owned(); } if let Ok(s) = std::str::from_utf8(b) { return s.to_string(); }
    let n = b.len().min(4000) / 2 * 2; if n >= 4 { let zeros = |o: usize| b[..n].iter().skip(o).step_by(2).filter(|c| **c == 0).count() * 2; if zeros(1) > n * 4 / 10 { return encoding_rs::UTF_16LE.decode(b).0.into_owned(); } if zeros(0) > n * 4 / 10 { return encoding_rs::UTF_16BE.decode(b).0.into_owned(); } }
    let head = String::from_utf8_lossy(&b[..b.len().min(1024)]).to_lowercase(); for k in ["encoding=", "charset="] { if let Some(i) = head.find(k) { let name: String = head[i + k.len()..].trim_start_matches(['"', '\'']).chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect(); if let Some(e) = encoding_rs::Encoding::for_label(name.as_bytes()) { if e != encoding_rs::UTF_8 { return e.decode(b).0.into_owned(); } } } }
    encoding_rs::WINDOWS_1252.decode(b).0.into_owned()
}
fn sep(t: &str) -> u8 {
    if let Some(s) = t.strip_prefix("sep=") { return *s.as_bytes().first().unwrap_or(&b','); } let mut best = (b',', 0usize);
    for d in [b',', b';', b'\t', b'|'] { let mut counts = vec![]; let (mut n, mut q) = (0usize, false); for &c in t.as_bytes().iter().take(60_000) { match c { b'"' => q = !q, b'\n' if !q => { counts.push(n); n = 0; if counts.len() > 30 { break; } } c if c == d && !q => n += 1, _ => {} } } if n > 0 || counts.is_empty() { counts.push(n); } let first = counts[0]; let same = counts.iter().filter(|c| **c == first).count(); let score = if first == 0 { 0 } else { first * same * 4 / counts.len() + same }; if score > best.1 { best = (d, score); } } best.0
}
pub fn csv_rows(b: &[u8]) -> Result<Vec<Vec<String>>> {
    let t = decode(b); let d = sep(&t); let body = if t.starts_with("sep=") { t.split_once('\n').map(|x| x.1).unwrap_or("") } else { &t }; let mut out = vec![];
    for r in csv::ReaderBuilder::new().has_headers(false).flexible(true).delimiter(d).from_reader(body.as_bytes()).records() { let r = match r { Ok(r) => r, Err(e) => bail!("This CSV file could not be read ({e}).") }; out.push(r.iter().map(|s| s.trim().to_string()).collect::<Vec<_>>()); }
    let w = out.iter().map(|r| r.iter().rposition(|c| !c.is_empty()).map_or(0, |i| i + 1)).max().unwrap_or(0); for r in &mut out { r.resize(w, String::new()); } out.retain(|r| r.iter().any(|c| !c.is_empty())); Ok(out)
}
fn is_number(s: &str) -> bool { let t = s.trim_start_matches(['-', '+', '(', '$', '€', '£', '₹', '¥', ' ']).trim_end_matches([')', '%', ' ']); !t.is_empty() && t.len() < 24 && t.bytes().any(|c| c.is_ascii_digit()) && t.bytes().all(|c| c.is_ascii_digit() || matches!(c, b'.' | b',')) && !(t.len() > 1 && t.starts_with('0') && !t.contains(['.', ','])) }
/// A table with its first row as the heading row, numbers to the right.
pub fn csv_blocks(b: &[u8], title: Option<&str>) -> Result<Vec<Block>> {
    let rows = csv_rows(b)?; if rows.is_empty() { bail!("There are no rows in this file."); } let w = rows[0].len(); if w > 1000 { bail!("That table has too many columns to lay out."); } let mut out = vec![]; if let Some(t) = title { let mut r = text_run(t); r.st.bold = true; out.push(Block::new(Kind::Para(Para { runs: vec![r], head: 2, scale: HSIZE[2], ..Default::default() }))); }
    let num: Vec<bool> = (0..w).map(|c| { let mut v = rows.iter().skip(1).map(|r| r[c].as_str()).filter(|s| !s.is_empty()).peekable(); v.peek().is_some() && v.all(is_number) }).collect(); let one = rows.len() == 1;
    let rows = rows.into_iter().enumerate().map(|(i, r)| r.into_iter().enumerate().map(|(c, t)| { let th = i == 0 && !one; let mut run = text_run(t); run.st.bold = th; Cell { blocks: if run.text.is_empty() { vec![] } else { vec![Block::new(Kind::Para(Para { runs: vec![run], align: if num[c] { Align::Right } else { Align::Auto }, ..Default::default() }))] }, th, span: 1, rows: 1, bg: None } }).collect()).collect(); out.push(Block::new(Kind::Table { rows, widths: vec![] })); Ok(out)
}
