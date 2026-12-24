//! The GST invoice and the shop receipt. The screens do the sums and hand over finished words and amounts; the pages are drawn here.
use crate::fonts::{Fonts, Kind, Store};
use crate::pdfout::{put_text, write, Book, Item, Meta, Page, Rgb};
use crate::pics::Pic;
use og_core::*;
use serde::Deserialize;
use std::rc::Rc;

const INK: Rgb = [26, 26, 31]; const MUTE: Rgb = [107, 107, 115]; const ACC: Rgb = [199, 69, 43]; const LINE: Rgb = [217, 217, 217];
fn wrap(f: &mut Fonts<'_>, kind: Kind, s: &str, width: f32, size: f32) -> Vec<String> {
    let mut out = vec![]; for para in s.split('\n') { let mut cur = String::new(); for w in para.split(' ') { let mut w = w; while f.width(kind, w, size) > width && w.chars().count() > 1 { if !cur.is_empty() { out.push(std::mem::take(&mut cur)); } let k = f.fit(kind, w, size, width); if k >= w.len() { break; } out.push(w[..k].to_string()); w = &w[k..]; }
            let t = if cur.is_empty() { w.to_string() } else { format!("{cur} {w}") }; if !cur.is_empty() && t.split(' ').map(|p| f.width(kind, p, size) + f.space(kind) * size).sum::<f32>() - f.space(kind) * size > width { out.push(std::mem::replace(&mut cur, w.to_string())); } else { cur = t; } } out.push(cur); } out
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct Party { label: String, name: String, lines: Vec<String>, extra: Vec<String> }
#[derive(Deserialize)]
struct Col { label: String, w: f32, #[serde(default)] right: bool }
#[derive(Deserialize)]
struct Amount { label: String, value: String }
#[derive(Deserialize)]
struct Note { label: String, text: String }
#[derive(Deserialize)]
struct Invoice { title: String, #[serde(default)] meta: Vec<String>, from: Party, to: Party, cols: Vec<Col>, /** column 2 is the description and wraps */ rows: Vec<Vec<String>>, sums: Vec<Amount>, total: Amount, #[serde(default)] words: String, #[serde(default)] summary: Vec<String>, #[serde(default)] notes: Vec<Note>, #[serde(default)] sign: String, #[serde(default)] foot: String, #[serde(default)] name: String }
struct Pen<'a, 'f> { f: &'a mut Fonts<'f>, pages: Vec<Page>, y: f32 }
impl Pen<'_, '_> {
    #[allow(clippy::too_many_arguments)]
    fn t(&mut self, s: &str, x: f32, y: f32, kind: Kind, size: f32, color: Rgb, anchor: f32) { put_text(self.pages.last_mut().unwrap(), self.f, kind, s, x, y, size, color, anchor); }
    fn put(&mut self, i: Item) { self.pages.last_mut().unwrap().items.push(i); }
}
const W: f32 = 595.28; const H: f32 = 841.89; const M: f32 = 36.0;
/// Input 1, when there is one, is the logo.
pub fn invoice(ctx: &Ctx, v: Value, files: Vec<Input>) -> Result<Reply> {
    use Kind::{Bold as B, Regular as R}; let p: Invoice = params(v)?; if p.rows.is_empty() { bail!("Add at least one item."); } if p.cols.len() < 2 || p.rows.iter().any(|r| r.len() != p.cols.len()) { bail!("The items don't fit the table."); }
    let store = Store::default(); let mut f = Fonts::new(&store, "sans", None)?; let mut d = Pen { f: &mut f, pages: vec![Page::new(W, H)], y: M }; let logo = files.into_iter().next().map(|f| f.bytes()).transpose()?.and_then(|b| Pic::load(&b).ok()); let has_logo = logo.is_some();
    if let Some(pic) = logo { let s = (120.0 / pic.w as f32).min(50.0 / pic.h as f32); d.put(Item::Image { x: M, y: M, w: pic.w as f32 * s, h: pic.h as f32 * s, pic: Rc::new(pic) }); }
    d.t(&p.title, W - M, M + 18.0, B, 20.0, ACC, 1.0); for (i, m) in p.meta.iter().enumerate() { d.t(m, W - M, M + 34.0 + i as f32 * 13.0, R, 9.5, INK, 1.0); }
    d.y += if has_logo { 70.0 } else { 30.0 }; let cw = (W - 2.0 * M - 20.0) / 2.0; let mut low = d.y;
    let top = d.y.max(M + 34.0 + p.meta.len() as f32 * 13.0 + 4.0); // below the number and dates, so a long customer name can't run into them
    for (party, x) in [(&p.from, M), (&p.to, M + cw + 20.0)] { let mut y = top; d.t(&party.label, x, y, B, 8.0, MUTE, 0.0); y += 14.0; for l in wrap(d.f, B, if party.name.trim().is_empty() { "—" } else { &party.name }, cw, 11.0) { d.t(&l, x, y, B, 11.0, INK, 0.0); y += 13.0; } let mut all = vec![]; for l in party.lines.iter().chain(&party.extra) { if !l.trim().is_empty() { all.extend(wrap(d.f, R, l, cw, 9.5)); } } for l in all { d.t(&l, x, y, R, 9.5, INK, 0.0); y += 12.0; } low = low.max(y); }
    d.y = low + 10.0; let tw = W - 2.0 * M; let k = tw / p.cols.iter().map(|c| c.w).sum::<f32>(); let ws: Vec<f32> = p.cols.iter().map(|c| c.w * k).collect();
    let head = |d: &mut Pen<'_, '_>| { let y = d.y; d.put(Item::Rect { x: M, y: y - 2.0, w: tw, h: 18.0, fill: Some([245, 240, 230]), stroke: None }); let mut x = M; for (c, w) in p.cols.iter().zip(&ws) { d.t(&c.label, if c.right { x + w - 4.0 } else { x + 4.0 }, y + 11.0, B, 8.5, INK, if c.right { 1.0 } else { 0.0 }); x += w; } d.y += 20.0; }; head(&mut d);
    for (n, r) in p.rows.iter().enumerate() {
        ctx.check()?; let desc = wrap(d.f, R, &r[1], ws[1] - 8.0, 9.0); let rh = desc.len().max(1) as f32 * 11.0 + 6.0; let last = n + 1 == p.rows.len(); if H - d.y - rh < if last { 170.0 } else { M + 24.0 } { d.pages.push(Page::new(W, H)); d.y = M; head(&mut d); } let mut x = M; let y = d.y;
        for (i, (c, w)) in p.cols.iter().zip(&ws).enumerate() { if i == 1 { for (j, s) in desc.iter().enumerate() { d.t(s, x + 4.0, y + 10.0 + j as f32 * 11.0, R, 9.0, INK, 0.0); } } else if !r[i].is_empty() { let fit = (w - 6.0) / d.f.width(R, &r[i], 9.0).max(0.1); let size = 9.0 * fit.min(1.0); d.t(&r[i], if c.right { x + w - 4.0 } else { x + 4.0 }, y + 10.0, R, size, INK, if c.right { 1.0 } else { 0.0 }); } x += w; }
        d.y += rh; let y = d.y; d.put(Item::Line { x: M, y, x2: W - M, y2: y, color: LINE, w: 0.5 });
    }
    d.y += 8.0; let need = p.sums.len() as f32 * 15.0 + 32.0; if d.y + need > H - 110.0 { d.pages.push(Page::new(W, H)); d.y = M; } let lx = W - M - 230.0; for s in &p.sums { let y = d.y + 10.0; d.t(&s.label, lx, y, R, 9.5, MUTE, 0.0); d.t(&s.value, W - M, y, R, 9.5, INK, 1.0); d.y += 15.0; }
    let y = d.y; d.put(Item::Rect { x: lx - 6.0, y: y - 2.0, w: 236.0, h: 22.0, fill: Some([250, 237, 230]), stroke: None }); d.t(&p.total.label, lx, y + 14.0, B, 11.0, INK, 0.0); d.t(&p.total.value, W - M, y + 14.0, B, 11.0, INK, 1.0); d.y += 32.0;
    let room = |d: &mut Pen<'_, '_>, h: f32| if d.y + h > H - 104.0 { d.pages.push(Page::new(W, H)); d.y = M + 10.0; };
    if !p.words.is_empty() { for l in wrap(d.f, R, &p.words, tw, 9.0) { room(&mut d, 12.0); let y = d.y; d.t(&l, M, y, R, 9.0, INK, 0.0); d.y += 12.0; } }
    if !p.summary.is_empty() { d.y += 4.0; room(&mut d, 26.0); let y = d.y; d.t("Tax summary", M, y, B, 9.0, INK, 0.0); d.y += 13.0; for l in &p.summary { room(&mut d, 11.0); let y = d.y; d.t(l, M, y, R, 8.5, MUTE, 0.0); d.y += 11.0; } }
    d.y += 8.0; for n in &p.notes { if n.text.trim().is_empty() { continue; } room(&mut d, 24.0); let y = d.y; d.t(&n.label, M, y, B, 9.0, INK, 0.0); d.y += 12.0; for l in wrap(d.f, R, &n.text, tw, 9.0) { room(&mut d, 11.5); let y = d.y; d.t(&l, M, y, R, 9.0, INK, 0.0); d.y += 11.5; } d.y += 6.0; }
    d.t(&p.sign, W - M, H - 92.0, B, 9.0, INK, 1.0); d.put(Item::Line { x: W - M - 150.0, y: H - 62.0, x2: W - M, y2: H - 62.0, color: MUTE, w: 0.6 }); d.t("Authorised signatory", W - M, H - 50.0, R, 8.0, MUTE, 1.0); if !p.foot.is_empty() { d.t(&p.foot, M, H - 50.0, R, 8.0, MUTE, 0.0); }
    let pages = d.pages; let n = pages.len(); let mut book = Book { pages, meta: Meta { title: p.name, author: String::new() }, ..Default::default() }; if n > 1 { for (i, pg) in book.pages.iter_mut().enumerate() { put_text(pg, &mut f, R, &format!("{} / {n}", i + 1), W / 2.0, H - 24.0, 8.0, MUTE, 0.5); } }
    Ok(Reply::file(OutFile::pdf("invoice.pdf", write(ctx, book, &f)?)).with(json!({ "pages": n })))
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Line { /** centred */ c: String, a: String, b: String, bold: bool, big: bool }
#[derive(Deserialize)]
struct Receipt { lines: Vec<Line>, #[serde(default)] title: String }
/// An 80 mm till receipt in fixed-width letters: centred lines, or words on the left with an amount on the right.
pub fn receipt(ctx: &Ctx, v: Value, _: Vec<Input>) -> Result<Reply> {
    let p: Receipt = params(v)?; let store = Store::default(); let mut f = Fonts::new(&store, "mono", None)?; let w = 226.77; let (left, right) = (8.0, w - 8.0); let room = right - left; let lh = 11.0; let mut page = Page::new(w, 0.0); let mut y = 22.0; let ink = [0, 0, 0];
    let split = |f: &mut Fonts<'_>, k: Kind, s: &str, size: f32| -> Vec<String> { let mut out = vec![]; let mut cur = String::new(); let n = (room / f.width(k, "0", size)).floor().max(1.0) as usize; for w in s.split_whitespace() { let mut w: Vec<char> = w.chars().collect(); while !w.is_empty() { let used = cur.chars().count(); let gap = usize::from(used > 0); if used + gap + w.len() <= n { if gap > 0 { cur.push(' '); } cur.extend(w.drain(..)); } else if used > 0 { out.push(std::mem::take(&mut cur)); } else { let rest = w.split_off(n.min(w.len())); out.push(w.iter().collect()); w = rest; } } } if !cur.is_empty() { out.push(cur); } out };
    for l in &p.lines {
        let k = if l.bold { Kind::Bold } else { Kind::Regular }; let size = if l.big { 11.0 } else { 8.5 };

        if !l.c.is_empty() { let parts = split(&mut f, k, &l.c, size); for (i, s) in parts.iter().enumerate() { if i > 0 { y += lh; } put_text(&mut page, &mut f, k, s, w / 2.0, y, size, ink, 0.5); } }
        else { let (aw, bw) = (f.width(k, &l.a, size), f.width(k, &l.b, size)); put_text(&mut page, &mut f, k, &l.a, left, y, size, ink, 0.0); if !l.b.is_empty() { if aw + bw + 5.0 > room { y += lh; } put_text(&mut page, &mut f, k, &l.b, right, y, size, ink, 1.0); } }
        y += lh;
    }
    page.h = y + 10.0; let book = Book { pages: vec![page], meta: Meta { title: p.title, author: String::new() }, ..Default::default() }; Ok(Reply::file(OutFile::pdf("receipt.pdf", write(ctx, book, &f)?)))
}
