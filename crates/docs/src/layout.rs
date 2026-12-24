//! Turns blocks into pages: line breaking, headings, lists, tables that run over pages, code boxes, pictures, links, bookmarks and page numbers.
use crate::blocks::{Align, Block, Cell, Kind as B, Para, Run, Style, Width};
use crate::fonts::{is_rtl, Fonts, Kind, Shaped};
use crate::pdfout::{join, put_text, Book, Item, Meta, Page, Rgb, INK};
use crate::pics::{mm, page_size, Pic};
use og_core::{bail, Ctx, Result};
use serde::Deserialize;
use std::collections::HashMap;
use std::rc::Rc;

const LINE: Rgb = [204, 204, 209]; const GREY: Rgb = [107, 107, 117]; const HEAD_BG: Rgb = [240, 240, 245]; const CODE_BG: Rgb = [240, 240, 245]; const PRE_BG: Rgb = [242, 242, 247]; const PRE_EDGE: Rgb = [224, 224, 230]; const BAR: Rgb = [204, 204, 214];
const IND: f32 = 16.0; const PAD: f32 = 4.0;
const MAX_PAGES: usize = 30_000;

#[derive(Deserialize, Clone)]
#[serde(default, rename_all = "camelCase")]
pub struct Opts { pub size: String, pub landscape: bool, #[serde(deserialize_with = "number")] pub margin: f32, #[serde(deserialize_with = "number")] pub font_size: f32, pub family: String, pub page_numbers: bool, pub title: String, pub author: String, pub table_scale: f32, pub no_code_bg: bool }
impl Default for Opts { fn default() -> Self { Opts { size: "A4".into(), landscape: false, margin: 18.0, font_size: 11.0, family: "sans".into(), page_numbers: false, title: String::new(), author: String::new(), table_scale: 0.88, no_code_bg: false } } }
/// Number boxes on the screens hand over a number or its text; an empty box is 0.
pub fn number<'de, D: serde::Deserializer<'de>>(d: D) -> Result<f32, D::Error> { let v = serde_json::Value::deserialize(d)?; Ok(v.as_f64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())).unwrap_or(0.0) as f32) }

/// A piece that never splits: a line of text, a picture, a table row that fits.
#[derive(Default, Clone)]
struct Frag { h: f32, gap: f32, items: Vec<Item>, keep: f32, bars: Vec<(f32, u32)>, back: Option<Back>, anchors: Vec<String>, head: Option<(u8, String)>, new_page: bool }
/// A box drawn behind several pieces (code).
#[derive(Clone, Copy)]
struct Back { id: u32, x: f32, w: f32 }
#[derive(Clone)]
struct RowCell { x: f32, w: f32, frags: Vec<Frag>, bg: Option<Rgb>, y: f32, h: f32 }
struct Row { h: f32, cells: Vec<RowCell>, head: Option<Rc<Row>>, bars: Vec<(f32, u32)> }
enum Flow { Frag(Frag), Row(Row) }

#[derive(Clone)]
struct Word { sh: Rc<Shaped>, st: Rc<Style>, kind: Kind, size: f32, w: f32, sp: u32, nl: bool, cut: bool, rtl: bool }

struct Lay<'a, 'f> { f: &'a mut Fonts<'f>, ctx: &'a Ctx, base: f32, lh: f32, code_bg: bool, page_h: f32, id: u32, pics: HashMap<usize, Option<Rc<Pic>>>, cell: bool, table: f32, dent: HashMap<u8, f32>, links: &'a std::collections::HashSet<String> }

fn face(st: &Style) -> Kind { match (st.mono, st.bold) { (true, true) => Kind::MonoBold, (true, false) => Kind::Mono, (_, true) => Kind::Bold, _ => Kind::Regular } }
fn is_cjk(c: char) -> bool { matches!(c, '\u{2e80}'..='\u{9fff}' | '\u{ac00}'..='\u{d7af}' | '\u{f900}'..='\u{faff}' | '\u{ff00}'..='\u{ffef}' | '\u{20000}'..='\u{3ffff}' | '\u{e01}'..='\u{edf}') }
fn no_start(c: char) -> bool { matches!(c, '、' | '。' | '，' | '．' | '！' | '？' | '：' | '；' | '」' | '』' | '）' | '】' | '》' | '〉' | '”' | '’' | 'ー' | '々' | '\u{e30}'..='\u{e3a}' | '\u{e45}'..='\u{e4e}') }

impl Lay<'_, '_> {
    fn words(&mut self, runs: &[Run], size: f32, pre: bool) -> Vec<Word> {
        let mut out: Vec<Word> = vec![]; let mut col = 0usize;
        for r in runs {
            let mut st = r.st.clone(); if let Some(l) = st.link.clone().filter(|l| l.starts_with('#')) { if !self.links.contains(&l[1..]) { st.link = None; st.color = None; } }
            let kind = face(&st); let sz = if st.small { size * 0.8 } else { size }; let st = Rc::new(st); let mut cur = String::new(); let empty = self.f.shape(kind, "");
            let end = |s: &mut Self, cur: &mut String, out: &mut Vec<Word>, cut: bool| { if cur.is_empty() { return; } let sh = s.f.shape(kind, cur); out.push(Word { w: sh.w * sz, rtl: cur.chars().any(is_rtl), sh, st: st.clone(), kind, size: sz, sp: 0, nl: false, cut }); cur.clear(); };
            let blank = |sp: u32, nl: bool| Word { sh: empty.clone(), st: st.clone(), kind, size: sz, w: 0.0, sp, nl, cut: false, rtl: false };
            let mut it = r.text.chars().peekable();
            while let Some(c) = it.next() { match c {
                '\n' => { end(self, &mut cur, &mut out, false); out.push(blank(0, true)); col = 0; }
                ' ' | '\t' => { end(self, &mut cur, &mut out, false); let n = if c == '\t' { 4 - (col % 4) as u32 } else { 1 }; col += n as usize; match out.last_mut() { Some(w) if !w.nl => { w.sp = if pre { w.sp + n } else { 1 } } _ => if pre { out.push(blank(n, false)); } } }
                '\u{200b}' | '\u{ad}' => end(self, &mut cur, &mut out, true),
                _ => { cur.push(c); col += 1; if is_cjk(c) && !it.peek().is_some_and(|&n| no_start(n) || !is_cjk(n) && !n.is_alphanumeric()) || !is_cjk(c) && it.peek().is_some_and(|&n| is_cjk(n) && !no_start(n) && c.is_alphanumeric()) { end(self, &mut cur, &mut out, true); } } } }
            end(self, &mut cur, &mut out, false);
        }
        out
    }
    /// Break words into lines no wider than `width`. Words that touch (bold next to plain) stay together.
    fn lines(&mut self, words: Vec<Word>, width: f32) -> Vec<Vec<Word>> {
        let mut lines = vec![]; let mut cur: Vec<Word> = vec![]; let mut cw = 0.0f32; let mut i = 0; let sp = |s: &Self, w: &Word| s.f.space(w.kind) * w.size * w.sp as f32;
        while i < words.len() {
            if words[i].nl { lines.push(std::mem::take(&mut cur)); cw = 0.0; i += 1; continue; }
            let mut j = i; while j + 1 < words.len() && words[j].sp == 0 && !words[j].cut && !words[j + 1].nl { j += 1; } let unit = &words[i..=j]; let uw: f32 = unit.iter().map(|w| w.w).sum(); let trail = cur.last().map(|w| sp(self, w)).unwrap_or(0.0);
            if cw + trail + uw <= width + 0.01 { cw += trail + uw; cur.extend_from_slice(unit); }
            else if uw <= width + 0.01 { if !cur.is_empty() { lines.push(std::mem::take(&mut cur)); } cw = uw; cur.extend_from_slice(unit); }
            else { // too long for any line: fill what is left, then carry on below
                if !cur.is_empty() && width - cw - trail < width * 0.25 { lines.push(std::mem::take(&mut cur)); cw = 0.0; } else { cw += trail; }
                for w in unit { let mut text: String = w.sh.segs.iter().map(|s| s.text.as_str()).collect(); if w.rtl { cur.push(w.clone()); cw += w.w; continue; }
                    while !text.is_empty() { let k = self.f.fit(w.kind, &text, w.size, width - cw); let first = self.f.shape(w.kind, &text[..k]); let fw = first.w * w.size; if cw + fw > width + 0.01 && !cur.is_empty() { lines.push(std::mem::take(&mut cur)); cw = 0.0; continue; }
                        let rest = text[k..].to_string(); let done = rest.is_empty(); cur.push(Word { sh: first, w: fw, sp: if done { w.sp } else { 0 }, ..w.clone() }); cw += fw; text = rest; if !done { lines.push(std::mem::take(&mut cur)); cw = 0.0; } } } }
            i = j + 1;
        }
        if !cur.is_empty() { lines.push(cur); } lines
    }
    /// The items of one line; `y` is the baseline.
    fn line(&mut self, mut ln: Vec<Word>, x: f32, y: f32, width: f32, align: Align, base_rtl: bool, out: &mut Vec<Item>) {
        if let Some(l) = ln.last_mut() { l.sp = 0; } let gap = |s: &Self, w: &Word| s.f.space(w.kind) * w.size * w.sp as f32;
        if ln.iter().any(|w| w.rtl) { order(&mut ln, base_rtl); }
        let lw: f32 = ln.iter().map(|w| w.w + gap(self, w)).sum(); let mut cx = x + match align { Align::Center => (width - lw) / 2.0, Align::Right => width - lw, Align::Auto if base_rtl => width - lw, _ => 0.0 }; let mut i = 0;
        while i < ln.len() {
            let st = ln[i].st.clone(); let size = ln[i].size; let mut j = i; while j + 1 < ln.len() && ln[j + 1].size == size && *ln[j + 1].st == *st { j += 1; }
            let yy = y - match st.shift { 1 => size * 0.42, -1 => -size * 0.15, _ => 0.0 }; let color = st.color.unwrap_or(INK); let space = self.f.shape(ln[i].kind, " "); let sw = space.w * size; let mut runs = vec![]; let x0 = cx;
            for (k, w) in ln[i..=j].iter().enumerate() { join(&mut runs, &w.sh, cx, yy, size, color); cx += w.w; for n in 0..w.sp { if i + k < ln.len() - 1 { join(&mut runs, &space, cx + n as f32 * sw, yy, size, color); } } cx += w.sp as f32 * sw; }
            let x1 = cx - ln[j].sp as f32 * sw; let w = x1 - x0;
            if w > 0.0 {
                if let Some(bg) = st.bg { out.push(Item::Rect { x: x0 - 1.0, y: yy - size * 0.9, w: w + 2.0, h: size * 1.15, fill: Some(bg), stroke: None }); }
                if st.mono && self.code_bg { out.push(Item::Rect { x: x0 - 1.5, y: yy - size * 0.9, w: w + 3.0, h: size * 1.18, fill: Some(CODE_BG), stroke: None }); }
            }
            for r in &mut runs { if let Item::Text { italic, .. } = r { *italic = st.italic; } } out.extend(runs);
            if w > 0.0 {
                if st.link.is_some() || st.under { out.push(Item::Line { x: x0, y: yy + 1.5, x2: x1, y2: yy + 1.5, color, w: 0.5 }); } if st.strike { out.push(Item::Line { x: x0, y: yy - size * 0.3, x2: x1, y2: yy - size * 0.3, color, w: 0.6 }); }
                if let Some(l) = &st.link { let (y, h) = (yy - size, size + 2.0); let low = l.to_ascii_lowercase(); if let Some(n) = l.strip_prefix('#') { out.push(Item::Goto { x: x0, y, w, h, name: n.into() }); } else if ["http:", "https:", "mailto:", "tel:"].iter().any(|p| low.starts_with(p)) { out.push(Item::Uri { x: x0, y, w, h, uri: uri(l).into() }); } }
            }
            i = j + 1;
        }
    }
    fn pic(&mut self, data: &Rc<Vec<u8>>) -> Option<Rc<Pic>> { let k = Rc::as_ptr(data) as usize; if let Some(p) = self.pics.get(&k) { return p.clone(); } let p = Pic::load(data).ok().map(Rc::new); self.pics.insert(k, p.clone()); p }
    fn pic_size(&mut self, p: &Pic, w: Width, room: f32) -> (f32, f32) { let nat = p.w as f32 * 0.75; let mut w = match w { Width::Natural => nat, Width::Pt(v) => v, Width::Part(k) => room * k }.min(room).max(1.0); let ratio = p.h as f32 / p.w as f32; let max = if self.cell { self.page_h * 0.6 } else { self.page_h }; let mut h = w * ratio; if h > max { h = max; w = h / ratio; } (w, h) }
    fn para(&mut self, p: &Para, b: &Block, x: f32, width: f32, out: &mut Vec<Flow>) {
        let base = self.base; let size = base * if p.scale > 0.0 { p.scale } else { 1.0 } * if p.small { 0.85 } else { 1.0 }; let lh = size * if p.head > 0 { 1.25 } else { self.lh }; let quote = if b.at.bars.is_empty() { 0.0 } else { 8.0 };
        let bw = match &p.bullet { Some(t) => (self.f.width(Kind::Regular, t, size) + self.f.space(Kind::Regular) * size + 2.0).max(if p.li { size * 0.9 } else { 0.0 }), None if p.li => self.dent.get(&b.at.indent).copied().unwrap_or(size * 0.9), None => 0.0 }; if p.bullet.is_some() { self.dent.insert(b.at.indent, bw); } let (x, width) = (x + bw + quote, (width - bw - quote).max(size));
        let mut words = self.words(&p.runs, size, p.pre); if !p.pre { while words.first().is_some_and(|w| w.w == 0.0 && !w.nl) { words.remove(0); } } let rtl = p.runs.iter().flat_map(|r| r.text.chars()).find(|c| c.is_alphabetic()).is_some_and(is_rtl);
        let lines = self.lines(words, width); let n = lines.len(); if n == 0 { return; } let plain = |r: &[Run]| r.iter().map(|r| r.text.as_str()).collect::<String>();
        let before = if p.head > 0 && !self.cell { size * if p.head <= 2 { 0.9 } else { 0.6 } } else { 0.0 };
        for (i, l) in lines.into_iter().enumerate() {
            let tall = l.iter().map(|w| w.size).fold(size, f32::max); let mut f = Frag { h: lh.max(tall * 1.2), ..Default::default() }; self.line(l, x, size, width, p.align, rtl, &mut f.items);
            if i == 0 { f.gap = before; f.anchors = b.anchors.clone(); if let Some(t) = &p.bullet { let s = self.f.shape(Kind::Regular, t); let mut b = vec![]; join(&mut b, &s, x - bw, size, size, INK); b.append(&mut f.items); f.items = b; } if p.head > 0 && !self.cell { f.head = Some((p.head, plain(&p.runs))); } }
            if p.head > 0 { f.keep = if i + 1 < n { lh } else { base * 3.0 }; } else if i == 0 && n > 2 { f.keep = lh; } else if i + 2 == n && n > 2 { f.keep = lh; }
            if i + 1 == n { if p.head > 0 && p.head <= 2 && !self.cell { f.items.push(Item::Line { x: 0.0, y: f.h + 3.0, x2: -1.0, y2: f.h + 3.0, color: LINE, w: 0.5 }); f.h += 5.0; } }
            self.bars(&mut f, b); out.push(Flow::Frag(f));
        }
        self.space(size * if p.li { 0.15 } else if p.head > 0 { 0.35 } else { 0.55 }, b, out);
    }
    /// White space after a block. It is dropped at the top of a page.
    fn space(&mut self, h: f32, b: &Block, out: &mut Vec<Flow>) { let mut f = Frag { gap: h, ..Default::default() }; self.bars(&mut f, b); out.push(Flow::Frag(f)); }
    fn bars(&self, f: &mut Frag, b: &Block) { f.bars = b.at.bars.iter().map(|(i, id)| (*i as f32 * IND - 6.0, *id)).collect(); }
    fn blocks(&mut self, list: &[Block], x0: f32, w0: f32, out: &mut Vec<Flow>) -> Result<()> {
        for (n, b) in list.iter().enumerate() {
            if !self.cell && n % 200 == 0 { self.ctx.check()?; self.ctx.progress(0.1 + 0.6 * n as f32 / list.len() as f32, "Laying out the pages…"); }
            let ind = (b.at.indent as f32 * IND).min(w0 * 0.6); let (x, width) = (x0 + ind, w0 - ind); let base = self.base; let q = if b.at.bars.is_empty() { 0.0 } else { 8.0 };
            let li = |k: &B| matches!(k, B::Para(p) if p.li); if n > 0 && li(&list[n - 1].kind) && !li(&b.kind) { self.space(base * 0.4, &Block { at: Default::default(), anchors: vec![], kind: B::Hr }, out); }
            match &b.kind {
                B::Para(p) => self.para(p, b, x, width, out),
                B::PageBreak => if !self.cell { out.push(Flow::Frag(Frag { new_page: true, anchors: b.anchors.clone(), ..Default::default() })); },
                B::Hr => { let mut f = Frag { h: base * 0.6, anchors: b.anchors.clone(), ..Default::default() }; f.items.push(Item::Line { x: x0, y: base * 0.6, x2: x0 + w0, y2: base * 0.6, color: LINE, w: 0.7 }); self.bars(&mut f, b); out.push(Flow::Frag(f)); self.space(base * 0.8, b, out); }
                B::Img { data, w, left } => { let Some(pic) = self.pic(data) else { continue }; let (w, h) = self.pic_size(&pic, *w, width - q); let mut f = Frag { h, anchors: b.anchors.clone(), ..Default::default() }; f.items.push(Item::Image { x: x + q + if *left || self.cell { 0.0 } else { (width - q - w) / 2.0 }, y: 0.0, w, h, pic }); self.bars(&mut f, b); out.push(Flow::Frag(f)); self.space(base * 0.8, b, out); }
                B::Pre(t) => { let size = base * 0.86; let lh = size * 1.35; let mw = self.f.width(Kind::Mono, "M", size); let max = (((width - q - 12.0) / mw) as usize).max(10); let mut lines = vec![];
                    for l in t.split('\n') { let mut s = String::new(); let mut n = 0; for c in l.chars() { if c == '\t' { let k = 4 - n % 4; s.extend(std::iter::repeat_n(' ', k)); n += k; } else { s.push(c); n += 1; } } let cs: Vec<char> = s.chars().collect(); if cs.is_empty() { lines.push(String::new()); } for c in cs.chunks(max) { lines.push(c.iter().collect()); } }
                    self.id += 1; let back = Back { id: self.id, x: x + q, w: width - q }; let n = lines.len(); out.push(Flow::Frag(Frag { gap: size * 0.4, ..Default::default() }));
                    for (i, l) in lines.into_iter().enumerate() { let top = if i == 0 { 5.0 } else { 0.0 }; let mut f = Frag { h: lh + top + if i + 1 == n { 5.0 } else { 0.0 }, back: Some(back), anchors: if i == 0 { b.anchors.clone() } else { vec![] }, ..Default::default() };
                        let mut p = Page::new(0.0, 0.0); if !l.trim().is_empty() { put_text(&mut p, self.f, Kind::Mono, l.trim_end(), x + q + 6.0, top + size, size, INK, 0.0); } f.items = p.items; self.bars(&mut f, b); out.push(Flow::Frag(f)); }
                    self.space(base * 0.7, b, out); }
                B::Table { rows, widths } => { if !self.cell { self.base = base * self.table; } let r = self.table(rows, widths, b, x + q, width - q, out); self.base = base; r? } // tables use slightly smaller letters
            }
        }
        Ok(())
    }
    /// The narrowest a cell can be without breaking words, and how wide it would like to be.
    fn wants(&mut self, blocks: &[Block], base: f32) -> (f32, f32) {
        let (mut lo, mut hi) = (0.0f32, 0.0f32);
        for b in blocks { let ind = b.at.indent as f32 * IND; let (a, z) = match &b.kind {
            B::Para(p) => { let size = base * if p.scale > 0.0 { p.scale } else { 1.0 }; let ws = self.words(&p.runs, size, p.pre); let (mut a, mut z, mut line, mut unit) = (0.0f32, 0.0f32, 0.0f32, 0.0f32); for w in &ws { if w.nl { z = z.max(line); line = 0.0; unit = 0.0; continue; } line += w.w; unit += w.w; a = a.max(unit); z = z.max(line); if w.sp > 0 || w.cut { unit = 0.0; line += w.sp as f32 * self.f.space(w.kind) * w.size; } } let bw = if p.li { size * 1.6 } else { 0.0 }; (a + bw, z + bw) }
            B::Img { data, w, .. } => match (self.pic(data), w) { (_, Width::Pt(v)) => (v.min(60.0), *v), (Some(p), _) => (24.0, p.w as f32 * 0.75), _ => (0.0, 0.0) },
            B::Pre(t) => { let m = self.f.width(Kind::Mono, "M", base * 0.86); (m * 10.0 + 12.0, t.split('\n').map(|l| l.chars().count()).max().unwrap_or(0) as f32 * m + 12.0) }
            B::Table { rows, .. } => { let n = rows.iter().map(|r| r.len()).max().unwrap_or(1); let mut cols = vec![(0.0f32, 0.0f32); n]; for r in rows { for (i, c) in r.iter().enumerate() { let v = self.wants(&c.blocks, base); cols[i].0 = cols[i].0.max(v.0 + PAD * 2.0); cols[i].1 = cols[i].1.max(v.1 + PAD * 2.0); } } (cols.iter().map(|c| c.0).sum(), cols.iter().map(|c| c.1).sum()) }
            _ => (0.0, 0.0) }; lo = lo.max(a + ind); hi = hi.max(z + ind); }
        (lo, hi)
    }
    fn table(&mut self, rows: &[Vec<Cell>], widths: &[f32], b: &Block, x: f32, width: f32, out: &mut Vec<Flow>) -> Result<()> {
        // put the cells on a grid, so cells that span rows or columns land where they should
        let mut busy: Vec<Vec<bool>> = vec![vec![]; rows.len()]; let mut spots: Vec<Vec<usize>> = vec![]; let mut ncol = 0;
        for (r, row) in rows.iter().enumerate() { let mut c = 0; let mut at = vec![]; for cell in row { while busy[r].get(c) == Some(&true) { c += 1; } at.push(c); if c + cell.span.max(1) > 2000 { bail!("That table has too many columns to lay out."); } for k in r..(r + cell.rows.max(1)).min(rows.len()) { for j in c..c + cell.span.max(1) { if busy[k].len() <= j { busy[k].resize(j + 1, false); } busy[k][j] = true; } } c += cell.span.max(1); } spots.push(at); ncol = ncol.max(busy[r].len()); }
        if ncol == 0 { return Ok(()); } let mut lo = vec![0.0f32; ncol]; let mut hi = vec![0.0f32; ncol]; let base = self.base; let full = |v: (f32, f32)| (v.0 + PAD * 2.0, v.1 + PAD * 2.0);
        for (r, row) in rows.iter().enumerate() { if r % 500 == 0 { self.ctx.check()?; } for (i, cell) in row.iter().enumerate() { if cell.span <= 1 { let v = full(self.wants(&cell.blocks, base)); let c = spots[r][i]; lo[c] = lo[c].max(v.0); hi[c] = hi[c].max(v.1); } } }
        for (r, row) in rows.iter().enumerate() { for (i, cell) in row.iter().enumerate() { if cell.span > 1 { let v = full(self.wants(&cell.blocks, base)); let cs = spots[r][i]..spots[r][i] + cell.span; let (a, z): (f32, f32) = (lo[cs.clone()].iter().sum(), hi[cs.clone()].iter().sum()); let n = cell.span as f32; for c in cs { if v.0 > a { lo[c] += (v.0 - a) / n; } if v.1 > z { hi[c] += (v.1 - z) / n; } } } } }
        for c in 0..ncol { lo[c] = lo[c].max(base * 1.6).min(width * 0.5); hi[c] = hi[c].max(lo[c]); }
        // too wide even with every word on its own line: smaller letters first, then side by side parts
        let gaps = PAD * 2.0 * ncol as f32; let need: f32 = lo.iter().sum::<f32>() - gaps; let shrink = if need + gaps > width { ((width - gaps) / need * 0.995).clamp(0.55, 1.0) } else { 1.0 }; for v in lo.iter_mut().chain(hi.iter_mut()) { *v = (*v - PAD * 2.0) * shrink + PAD * 2.0; }
        let simple = rows.iter().all(|r| r.iter().all(|c| c.span <= 1 && c.rows <= 1)); let total: f32 = lo.iter().sum(); let mut parts: Vec<std::ops::Range<usize>> = vec![];
        if total > width * 1.02 && simple { let n = (total / width).ceil(); let mut n = n; loop { parts.clear(); let goal = total / n; let (mut s, mut w) = (0, 0.0); for c in 0..ncol { if c > s && (w + lo[c] > width || w + lo[c] * 0.5 > goal) { parts.push(s..c); s = c; w = 0.0; } w += lo[c]; } parts.push(s..ncol); if parts.len() as f32 <= n + 0.5 || n > ncol as f32 { break; } n += 1.0; } } else { parts.push(0..ncol); }
        let (keep_base, keep_cell, keep_lh) = (self.base, self.cell, self.lh); self.base = base * shrink; self.cell = true; self.lh = 1.3; let cut = parts.len() > 1; let mut res = Ok(());
        for (pn, part) in parts.into_iter().enumerate() {
            let (l, h) = (&lo[part.clone()], &hi[part.clone()]); let (sl, sh): (f32, f32) = (l.iter().sum(), h.iter().sum());
            let cols: Vec<f32> = if widths.len() == ncol && !cut && widths.iter().all(|w| *w > 0.0) && { let t: f32 = widths.iter().sum(); widths.iter().zip(l).all(|(w, m)| w / t * width >= m * 0.98) } { let t: f32 = widths.iter().sum(); widths.iter().map(|w| w / t * width).collect() }
                else if sh <= width { let k = width / sh; h.iter().map(|v| v * k).collect() } else if sl < width { let k = (width - sl) / (sh - sl).max(0.01); l.iter().zip(h).map(|(a, z)| a + (z - a) * k).collect() } else { l.iter().map(|v| v * width / sl).collect() };
            out.push(Flow::Frag(Frag { gap: self.base * if pn == 0 { 0.3 } else { 1.0 }, ..Default::default() })); if pn == 0 && !b.anchors.is_empty() { out.push(Flow::Frag(Frag { anchors: b.anchors.clone(), ..Default::default() })); }
            res = self.rows(rows, &spots, &cols, part, x, b, out); if res.is_err() { break; }
        }
        (self.base, self.cell, self.lh) = (keep_base, keep_cell, keep_lh); res?; self.space(base * 0.8, b, out); Ok(())
    }
    #[allow(clippy::too_many_arguments)]
    fn rows(&mut self, rows: &[Vec<Cell>], spots: &[Vec<usize>], cols: &[f32], part: std::ops::Range<usize>, x: f32, b: &Block, out: &mut Vec<Flow>) -> Result<()> {
        let at = |c: usize| x + cols[..(c - part.start).min(cols.len())].iter().sum::<f32>(); let min_h = self.base * 1.3 + PAD * 2.0; let mut heads: Vec<Row> = vec![]; let nh = rows.iter().take_while(|r| !r.is_empty() && r.iter().all(|c| c.th)).count(); let nh = if nh == rows.len() || nh > 4 { 0 } else { nh };
        let mut r = 0; let mut head: Option<Rc<Row>> = None; let mut alone = None;
        while r < rows.len() {
            if r % 100 == 0 { self.ctx.check()?; } let mut end = r + 1; let mut k = r; while k < end { for c in &rows[k] { end = end.max((k + c.rows.max(1)).min(rows.len())); } k += 1; } if end - r > 60 || Some(r) == alone { end = r + 1; } // rows tied together by tall cells move as one
            let mut hs = vec![min_h; end - r]; let mut cells = vec![]; let mut spans = vec![];
            for (k, row) in rows[r..end].iter().enumerate() { for (i, c) in row.iter().enumerate() { let col = spots[r + k][i]; if !part.contains(&col) { continue; } let cx = at(col); let w = at(col + c.span.max(1)) - cx; let mut flow = vec![]; self.blocks(&c.blocks, cx + PAD, (w - PAD * 2.0).max(4.0), &mut flow)?; let mut frags = flatten(flow); while frags.last().is_some_and(|f| f.h == 0.0 && f.items.is_empty()) { frags.pop(); }
                let ch: f32 = frags.iter().map(|f| f.h + f.gap).sum::<f32>() + PAD * 2.0; let tall = c.rows.max(1).min(end - r - k); if tall == 1 { hs[k] = hs[k].max(ch); } else { spans.push((k, tall, ch)); } cells.push((k, tall, RowCell { x: cx, w, frags, bg: c.bg.or(c.th.then_some(HEAD_BG)), y: 0.0, h: 0.0 })); } }
            for (k, n, h) in spans { let have: f32 = hs[k..k + n].iter().sum(); if h > have { hs[k + n - 1] += h - have; } }
            if end - r > 1 && hs.iter().sum::<f32>() > self.page_h { alone = Some(r); continue; } // too tall to move as one
            let cells = cells.into_iter().map(|(k, n, mut c)| { c.y = hs[..k].iter().sum(); c.h = hs[k..k + n].iter().sum(); c }).collect(); let mut row = Row { h: hs.iter().sum(), cells, head: None, bars: vec![] }; let mut f = Frag::default(); self.bars(&mut f, b); row.bars = f.bars;
            if r < nh { heads.push(Row { h: row.h, cells: row.cells.clone(), head: None, bars: vec![] }); if end >= nh { let mut y = 0.0; let mut all = Row { h: 0.0, cells: vec![], head: None, bars: vec![] }; for h in heads.drain(..) { for mut c in h.cells { c.y += y; all.cells.push(c); } y += h.h; } all.h = y; if y < self.page_h * 0.4 { head = Some(Rc::new(all)); } } } else { row.head = head.clone(); }
            out.push(Flow::Row(row)); r = end;
        }
        Ok(())
    }
}
/// Right-to-left words read from the right: turn the line round, but keep left-to-right stretches in order.
fn order(ln: &mut [Word], base_rtl: bool) {
    let kind = |w: &Word| { let mut t = w.sh.segs.iter().flat_map(|s| s.text.chars()); if w.rtl { 'r' } else if t.clone().any(|c| c.is_alphabetic()) { 'l' } else if t.any(|c| c.is_ascii_digit()) { 'n' } else { 's' } }; let kinds: Vec<char> = ln.iter().map(kind).collect();
    for i in 1..ln.len() { match kinds[i] { 'n' => ln[i].rtl = ln[i - 1].rtl, 's' if ln[i - 1].rtl => ln[i].rtl = kinds[i..].iter().find(|k| **k != 's').map(|k| *k != 'l').unwrap_or(base_rtl), _ => {} } } // numbers follow the word before; signs only when both sides agree
    let gaps: Vec<u32> = ln.iter().map(|w| w.sp).collect(); let mut a = 0; if base_rtl { ln.reverse(); } while a < ln.len() { let mut b = a; while b < ln.len() && ln[b].rtl == ln[a].rtl { b += 1; } if ln[a].rtl != base_rtl { ln[a..b].reverse(); } a = b; }
    let n = ln.len(); for (i, w) in ln.iter_mut().enumerate() { w.sp = if i + 1 == n { 0 } else { gaps.iter().copied().max().unwrap_or(1).min(1) }; }
}
fn uri(u: &str) -> String { u.bytes().map(|b| if (0x21..0x7f).contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect() }

fn draw_frag(f: &Frag, x: f32, y: f32, out: &mut Vec<Item>) { if let Some(b) = f.back { out.push(Item::Rect { x: b.x + x, y, w: b.w, h: f.h, fill: Some(PRE_BG), stroke: None }); } for it in &f.items { let mut it = it.clone(); if !matches!(it, Item::Line { x2, .. } if x2 == -1.0) { it.shift(x, y); out.push(it); } } }
fn draw_row(r: &Row, y: f32, out: &mut Vec<Item>) { for c in &r.cells { out.push(Item::Rect { x: c.x, y: y + c.y, w: c.w, h: c.h, fill: c.bg, stroke: Some((LINE, 0.5)) }); let mut yy = y + c.y + PAD; for f in &c.frags { yy += f.gap; draw_frag(f, 0.0, yy, out); yy += f.h; } } }
/// A table inside a table cell: its rows become pieces that don't split.
fn flatten(flow: Vec<Flow>) -> Vec<Frag> { flow.into_iter().map(|f| match f { Flow::Frag(f) => f, Flow::Row(r) => { let mut items = vec![]; draw_row(&r, 0.0, &mut items); Frag { h: r.h, items, bars: r.bars, ..Default::default() } } }).collect() }

struct Pager { book: Book, w: f32, h: f32, m: f32, y: f32, open: Vec<(u32, bool, f32, f32, f32, f32)>, used: bool }
impl Pager {
    fn next(&mut self) -> Result<()> { self.close(); if self.book.pages.len() >= MAX_PAGES { bail!("That document is too long: it would make more than {MAX_PAGES} pages."); } self.book.pages.push(Page::new(self.w, self.h)); self.y = self.m; self.used = false; Ok(()) }
    /// Draw the bars and boxes behind what is on the page.
    fn close(&mut self) { let Some(p) = self.book.pages.last_mut() else { return }; let mut back = vec![]; for (_, bar, x, w, y0, y1) in self.open.drain(..) { back.push(if bar { Item::Rect { x, y: y0, w, h: y1 - y0, fill: Some(BAR), stroke: None } } else { Item::Rect { x, y: y0, w, h: y1 - y0, fill: Some(PRE_BG), stroke: Some((PRE_EDGE, 0.5)) } }); } back.append(&mut p.items); p.items = back; }
    fn mark(&mut self, id: u32, bar: bool, x: f32, w: f32, y0: f32, y1: f32) { match self.open.iter_mut().find(|o| o.0 == id && o.1 == bar) { Some(o) => o.5 = y1, None => self.open.push((id, bar, x, w, y0, y1)) } }
    fn room(&self) -> f32 { self.h - self.m - self.y }
    fn note(&mut self, anchors: &[String]) { let n = self.book.pages.len() - 1; for a in anchors { self.book.anchors.entry(a.clone()).or_insert((n, self.y)); } }
    fn frag(&mut self, f: Frag, left: f32) -> Result<()> {
        if f.new_page { if self.used { self.next()?; } self.note(&f.anchors); return Ok(()); }
        if f.h == 0.0 && f.items.is_empty() { self.note(&f.anchors); if self.used { for (x, id) in &f.bars { self.mark(*id, true, left + x, 2.5, self.y, self.y); } self.y += f.gap; } return Ok(()); }
        if self.used && f.gap + f.h + f.keep > self.room() + 0.5 { self.next()?; } if self.used { self.y += f.gap; } self.note(&f.anchors); let n = self.book.pages.len() - 1; if let Some((l, t)) = f.head { self.book.heads.push((l, t, n, self.y)); }
        for (x, id) in &f.bars { self.mark(*id, true, left + x, 2.5, self.y, self.y + f.h); } if let Some(b) = f.back { self.mark(b.id, false, b.x, b.w, self.y, self.y + f.h); }
        let (y, right) = (self.y, self.w - self.m); let page = self.book.pages.last_mut().unwrap(); for mut it in f.items { if let Item::Line { x, y: ly, x2, y2, .. } = &mut it { if *x2 == -1.0 { *x = left; *x2 = right; *ly += y; *y2 += y; page.items.push(it); continue; } } it.shift(0.0, y); page.items.push(it); }
        self.y += f.h; self.used = true; Ok(())
    }
    fn row(&mut self, mut r: Row, left: f32) -> Result<()> {
        let full = self.h - 2.0 * self.m - r.head.as_ref().map(|h| h.h).unwrap_or(0.0);
        if r.h > self.room() + 0.5 && self.used && (r.h <= full || self.room() < full * 0.3) { self.next()?; self.head(&r); }
        while r.h > self.room() + 0.5 { // taller than a page: fill this one and carry on overleaf
            let room = self.room(); let mut fits: Vec<usize> = r.cells.iter().map(|c| { let mut y = PAD * 2.0; c.frags.iter().take_while(|f| { y += f.gap + f.h; y <= room + 0.01 }).count() }).collect();
            if fits.iter().all(|k| *k == 0) { if self.used { self.next()?; self.head(&r); continue; } for k in &mut fits { *k = 1; } } // one piece taller than the page: let it run off rather than loop
            let mut rest = vec![]; for (c, k) in r.cells.iter_mut().zip(fits) { let later = c.frags.split_off(k.min(c.frags.len())); c.h = room; rest.push(RowCell { frags: later, ..c.clone() }); }
            let y = self.y; draw_row(&r, y, &mut self.book.pages.last_mut().unwrap().items); for (x, id) in &r.bars { self.mark(*id, true, left + x, 2.5, y, y + room); } self.y += room; self.used = true; if rest.iter().all(|c| c.frags.is_empty()) { return Ok(()); }
            r.h = rest.iter().map(|c| c.frags.iter().map(|f| f.h + f.gap).sum::<f32>()).fold(0.0, f32::max) + PAD * 2.0; for c in &mut rest { c.h = r.h; } r.cells = rest; self.next()?; self.head(&r);
        }
        let y = self.y; draw_row(&r, y, &mut self.book.pages.last_mut().unwrap().items); for (x, id) in &r.bars { self.mark(*id, true, left + x, 2.5, y, y + r.h); } self.y += r.h; self.used = true; Ok(())
    }
    fn head(&mut self, r: &Row) { if let Some(h) = &r.head { let y = self.y; draw_row(h, y, &mut self.book.pages.last_mut().unwrap().items); self.y += h.h; } }
}

/// Lay the blocks out and write the PDF. Gives the bytes and the number of pages.
pub fn make(ctx: &Ctx, blocks: Vec<Block>, o: &Opts, own_font: Option<Vec<u8>>) -> Result<(Vec<u8>, usize)> {
    let store = crate::fonts::Store::default(); let mut f = Fonts::new(&store, &o.family, own_font)?; let (mut w, mut h) = page_size(&o.size); if o.landscape { (w, h) = (h, w); }
    let m = mm(o.margin.clamp(0.0, 500.0)).min((w.min(h) - 90.0) / 2.0); let base = if o.font_size > 0.0 { o.font_size.clamp(2.0, 144.0) } else { 11.0 };
    let mut links = std::collections::HashSet::new(); fn gather(b: &[Block], l: &mut std::collections::HashSet<String>) { for b in b { l.extend(b.anchors.iter().cloned()); if let B::Table { rows, .. } = &b.kind { for c in rows.iter().flatten() { gather(&c.blocks, l); } } } } gather(&blocks, &mut links);
    let mut flow = vec![]; { let mut lay = Lay { f: &mut f, ctx, base, lh: 1.45, code_bg: !o.no_code_bg, page_h: h - 2.0 * m, id: 1 << 30, pics: HashMap::new(), cell: false, table: 1.0, dent: HashMap::new(), links: &links }; 
        lay.table = if o.table_scale > 0.0 { o.table_scale } else { 0.88 }; lay.blocks(&blocks, m, w - 2.0 * m, &mut flow)?; }
    drop(blocks); let mut p = Pager { book: Book { meta: Meta { title: o.title.clone(), author: o.author.clone() }, ..Default::default() }, w, h, m, y: m, open: vec![], used: false }; p.next()?;
    for (i, x) in flow.into_iter().enumerate() { if i % 5000 == 0 { ctx.check()?; } match x { Flow::Frag(f) => p.frag(f, m)?, Flow::Row(r) => p.row(r, m)? } }
    p.close(); let mut book = p.book; if book.pages.len() > 1 && book.pages.last().is_some_and(|p| p.items.is_empty()) { book.pages.pop(); let last = book.pages.len() - 1; for a in book.anchors.values_mut() { a.0 = a.0.min(last); } } let total = book.pages.len();
    if o.page_numbers { for (i, p) in book.pages.iter_mut().enumerate() { let (x, y) = (p.w / 2.0, p.h - m / 2.0); put_text(p, &mut f, Kind::Regular, &format!("{} / {total}", i + 1), x, y, 8.5, GREY, 0.5); } }
    Ok((crate::pdfout::write(ctx, book, &f)?, total))
}
