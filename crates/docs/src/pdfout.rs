//! Pages with things placed on them (y runs down from the top, in points), and writing them as a PDF.
use crate::fonts::{Fonts, Kind};
use crate::pics::Pic;
use krilla::action::LinkAction; use krilla::annotation::{Annotation, LinkAnnotation, Target}; use krilla::color::rgb; use krilla::destination::XyzDestination; use krilla::geom::{PathBuilder, Point, Rect, Size, Transform}; use krilla::metadata::{DateTime, Metadata}; use krilla::num::NormalizedF32; use krilla::outline::{Outline, OutlineNode}; use krilla::page::PageSettings; use krilla::paint::{Fill, Stroke}; use krilla::text::KrillaGlyph;
use og_core::{Error, Result};
use std::collections::HashMap;
use std::rc::Rc;

pub type Rgb = [u8; 3];
pub const INK: Rgb = [26, 26, 31];
#[derive(Clone, Debug)]
pub enum Item {
    /// `y` is the baseline.
    Text { x: f32, y: f32, size: f32, color: Rgb, italic: bool, face: usize, text: String, glyphs: Vec<KrillaGlyph> },
    Rect { x: f32, y: f32, w: f32, h: f32, fill: Option<Rgb>, stroke: Option<(Rgb, f32)> },
    Line { x: f32, y: f32, x2: f32, y2: f32, color: Rgb, w: f32 },
    Image { x: f32, y: f32, w: f32, h: f32, pic: Rc<Pic> },
    Uri { x: f32, y: f32, w: f32, h: f32, uri: Rc<str> },
    Goto { x: f32, y: f32, w: f32, h: f32, name: Rc<str> },
}
impl Item {
    pub fn shift(&mut self, dx: f32, dy: f32) { match self { Item::Text { x, y, .. } | Item::Rect { x, y, .. } | Item::Image { x, y, .. } | Item::Uri { x, y, .. } | Item::Goto { x, y, .. } => { *x += dx; *y += dy; } Item::Line { x, y, x2, y2, .. } => { *x += dx; *y += dy; *x2 += dx; *y2 += dy; } } }
}
#[derive(Default)]
pub struct Page { pub w: f32, pub h: f32, pub items: Vec<Item> }
impl Page { pub fn new(w: f32, h: f32) -> Self { Page { w, h, items: vec![] } } }
#[derive(Default)]
pub struct Meta { pub title: String, pub author: String }
#[derive(Default)]
pub struct Book { pub pages: Vec<Page>, pub meta: Meta, /** level, words, page, y */ pub heads: Vec<(u8, String, usize, f32)>, pub anchors: HashMap<String, (usize, f32)> }

/// One line of text at a place. `anchor` 0 = starts at x, 0.5 = centred on x, 1 = ends at x. Gives its width.
#[allow(clippy::too_many_arguments)]
pub fn put_text(p: &mut Page, f: &mut Fonts<'_>, kind: Kind, s: &str, x: f32, y: f32, size: f32, color: Rgb, anchor: f32) -> f32 {
    let mut parts = vec![]; let mut w = 0.0; let sp = f.space(kind) * size; for (i, t) in s.split(' ').enumerate() { if i > 0 { w += sp; } let sh = f.shape(kind, t); parts.push((w, sh.clone())); w += sh.w * size; }
    // put the words back together with real spaces, so copying and searching work
    let space = f.shape(kind, " "); let mut runs: Vec<Item> = vec![]; let left = x - w * anchor;
    for (i, (wx, sh)) in parts.iter().enumerate() { if i > 0 { join(&mut runs, &space, left + wx - sp, y, size, color); } join(&mut runs, sh, left + wx, y, size, color); }
    p.items.extend(runs); w
}
pub fn join(runs: &mut Vec<Item>, sh: &crate::fonts::Shaped, mut x: f32, y: f32, size: f32, color: Rgb) {
    for s in &sh.segs {
        if s.glyphs.is_empty() { continue; }
        match runs.last_mut() { Some(Item::Text { face, text, glyphs, .. }) if *face == s.face && !s.rtl && !text.chars().any(crate::fonts::is_rtl) => { let o = text.len(); text.push_str(&s.text); glyphs.extend(s.glyphs.iter().cloned().map(|mut g| { g.text_range = g.text_range.start + o..g.text_range.end + o; g })); }
            _ => runs.push(Item::Text { x, y, size, color, italic: false, face: s.face, text: s.text.clone(), glyphs: s.glyphs.clone() }) }
        x += s.w * size;
    }
}

fn now() -> DateTime {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) as i64; let (y, m, d) = crate::civil(t.div_euclid(86400)); let s = t.rem_euclid(86400);
    DateTime::new(y as u16).month(m as u8).day(d as u8).hour((s / 3600) as u8).minute((s / 60 % 60) as u8).second((s % 60) as u8).utc_offset_hour(0).utc_offset_minute(0)
}
fn paint(c: Rgb) -> Fill { Fill { paint: rgb::Color::new(c[0], c[1], c[2]).into(), opacity: NormalizedF32::ONE, rule: Default::default() } }
fn rect(x: f32, y: f32, w: f32, h: f32) -> Option<Rect> { Rect::from_xywh(x, y, w.max(0.01), h.max(0.01)) }

pub fn write(ctx: &og_core::Ctx, book: Book, fonts: &Fonts<'_>) -> Result<Vec<u8>> {
    let mut doc = krilla::Document::new(); let mut meta = Metadata::new().creator("Offgrid".into()).producer("Offgrid".into()).creation_date(now()); if !book.meta.title.trim().is_empty() { meta = meta.title(clean(&book.meta.title)); } if !book.meta.author.trim().is_empty() { meta = meta.authors(vec![clean(&book.meta.author)]); } doc.set_metadata(meta);
    let total = book.pages.len();
    for (n, p) in book.pages.iter().enumerate() {
        if n % 20 == 0 { ctx.check()?; ctx.progress(0.7 + 0.3 * n as f32 / total as f32, format!("Writing page {} of {total}…", n + 1)); }
        let mut page = doc.start_page_with(PageSettings::from_wh(p.w, p.h).ok_or("That page size can't be used.")?); let mut s = page.surface(); let mut notes = vec![];
        for it in &p.items { match it {
            Item::Text { x, y, size, color, italic, face, text, glyphs } => { s.set_stroke(None); s.set_fill(Some(paint(*color))); if *italic { s.push_transform(&Transform::from_row(1.0, 0.0, -0.2126, 1.0, 0.2126 * y, 0.0)); } s.draw_glyphs(Point::from_xy(*x, *y), glyphs, fonts.font(*face).clone(), text, *size, false); if *italic { s.pop(); } }
            Item::Rect { x, y, w, h, fill, stroke } => { let Some(r) = rect(*x, *y, *w, *h) else { continue }; let mut pb = PathBuilder::new(); pb.push_rect(r); let Some(path) = pb.finish() else { continue }; s.set_fill(fill.map(paint)); s.set_stroke(stroke.map(|(c, w)| Stroke { paint: rgb::Color::new(c[0], c[1], c[2]).into(), width: w, ..Default::default() })); if fill.is_some() || stroke.is_some() { s.draw_path(&path); } }
            Item::Line { x, y, x2, y2, color, w } => { let mut pb = PathBuilder::new(); pb.move_to(*x, *y); pb.line_to(*x2, *y2); let Some(path) = pb.finish() else { continue }; s.set_fill(None); s.set_stroke(Some(Stroke { paint: rgb::Color::new(color[0], color[1], color[2]).into(), width: *w, ..Default::default() })); s.draw_path(&path); }
            Item::Image { x, y, w, h, pic } => { let [a, b, c, d, e, f] = crate::pics::turn(pic.orient); // unit square, y up, turned the way the camera was held
                s.push_transform(&Transform::from_row(a * w, -b * h, -c * w, d * h, (c + e) * w + x, (1.0 - d - f) * h + y)); s.draw_image(pic.img.clone(), Size::from_wh(1.0, 1.0).unwrap()); s.pop(); }
            Item::Uri { x, y, w, h, uri } => if let Some(r) = rect(*x, *y, *w, *h) { notes.push(Annotation::new_link(LinkAnnotation::new(r, Target::Action(LinkAction::new(clean(uri)).into())), None)); },
            Item::Goto { x, y, w, h, name } => if let (Some(r), Some((pg, yy))) = (rect(*x, *y, *w, *h), book.anchors.get(&**name)) { notes.push(Annotation::new_link(LinkAnnotation::new(r, Target::Destination(XyzDestination::new(*pg, Point::from_xy(0.0, *yy)).into())), None)); },
        } }
        s.finish(); for a in notes { page.add_annotation(a); } page.finish();
    }
    if book.heads.len() > 1 { let mut o = Outline::new(); let mut stack: Vec<(u8, OutlineNode)> = vec![]; let up = |stack: &mut Vec<(u8, OutlineNode)>, o: &mut Outline| { let (_, n) = stack.pop().unwrap(); match stack.last_mut() { Some(p) => p.1.push_child(n), None => o.push_child(n) } };
        for (lvl, t, pg, y) in book.heads { while stack.last().is_some_and(|s| s.0 >= lvl) { up(&mut stack, &mut o); } let t = clean(&t); if t.is_empty() { continue; } stack.push((lvl, OutlineNode::new(t, XyzDestination::new(pg, Point::from_xy(0.0, y))))); }
        while !stack.is_empty() { up(&mut stack, &mut o); } doc.set_outline(o); }
    doc.finish().map_err(|e| Error::new(format!("The PDF could not be written ({e:?}).")))
}
fn clean(s: &str) -> String { s.chars().filter(|c| !c.is_control()).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ").chars().take(1000).collect() }
