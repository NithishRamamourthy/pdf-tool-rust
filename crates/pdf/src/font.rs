//! Text in any language the font has, as a small embedded font that can be searched and copied.
//!
//! ```ignore
//! let mut f = Font::builtin(Face::Sans);
//! let w = f.width("Page 1 of 9", 10.0);
//! let ops = f.show("Page 1 of 9", 10.0);        // "[<0001>...] TJ": put it between "BT /F1 10 Tf 1 0 0 1 x y Tm" and "ET"
//! let id = f.finish(&mut doc)?;                 // writes the font; use the id in /Resources /Font
//! ```
//! `show` remembers which letters were used, so call `finish` once, after the last `show`. Reserve the object number first
//! with `doc.new_object_id()` and use [`Font::finish_at`] when the pages have to be written before the font.
use crate::{doc::name, save::stream};
use lopdf::{Dictionary, Document, Object, ObjectId, StringFormat};
use og_core::{Error, Result};
use std::borrow::Cow;
use std::collections::{BTreeSet, HashMap};
use std::fmt::Write;
use unicode_normalization::UnicodeNormalization;

/// The fonts that come with the app (DejaVu: Latin, Greek, Cyrillic, Hebrew, Arabic, Armenian, Georgian and many signs).
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Face { Sans, SansBold, Serif, SerifBold, Mono, MonoBold }
impl Face {
    /// The names the screens use: sans, bold, serif, serifBold, mono, monoBold.
    pub fn named(s: &str) -> Face { match s { "bold" | "sansBold" => Face::SansBold, "serif" => Face::Serif, "serifBold" => Face::SerifBold, "mono" => Face::Mono, "monoBold" => Face::MonoBold, _ => Face::Sans } }
    pub fn data(self) -> &'static [u8] {
        macro_rules! f { ($n:literal) => { include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../ui/vendor/pdffonts/", $n)) } }
        match self { Face::Sans => f!("DejaVuSans.ttf"), Face::SansBold => f!("DejaVuSans-Bold.ttf"), Face::Serif => f!("DejaVuSerif.ttf"), Face::SerifBold => f!("DejaVuSerif-Bold.ttf"), Face::Mono => f!("DejaVuSansMono.ttf"), Face::MonoBold => f!("DejaVuSansMono-Bold.ttf") }
    }
}

/// A placed letter. Distances are in thousandths of the font size.
#[derive(Clone, Copy, Debug)]
pub struct Glyph { pub cid: u16, pub advance: f64, pub dx: f64, pub dy: f64, natural: f64 }

pub struct Font {
    data: Cow<'static, [u8]>, index: u32, em: f64,
    /// (glyph in the font, the text it stands for) to the code written in the PDF. One letter shape can stand for different text, so both count.
    codes: HashMap<(u16, String), u16>, list: Vec<(u16, String, f64)>, missing: BTreeSet<char>,
}
impl Font {
    pub fn builtin(face: Face) -> Font { Font::new(Cow::Borrowed(face.data()), 0).expect("bundled font") }
    /// A TrueType font from a file. `index` picks one from a collection (.ttc).
    pub fn from_bytes(data: Vec<u8>, index: u32) -> Result<Font> { Font::new(Cow::Owned(data), index) }
    fn new(data: Cow<'static, [u8]>, index: u32) -> Result<Font> {
        let f = ttf_parser::Face::parse(&data, index).map_err(|_| Error::new("This font file could not be read."))?; if f.tables().glyf.is_none() { return Err(Error::coded("unsupported", "Only TrueType fonts (.ttf) can be used here.")); } let em = f.units_per_em() as f64;
        Ok(Font { data, index, em, codes: HashMap::new(), list: vec![(0, String::new(), 0.0)], missing: BTreeSet::new() })
    }
    /// Letters that were asked for but that this font does not have (they show as boxes).
    pub fn missing(&self) -> String { self.missing.iter().collect() }
    pub fn has(&self, c: char) -> bool { ttf_parser::Face::parse(&self.data, self.index).ok().and_then(|f| f.glyph_index(c)).is_some() }
    /// (ascent, descent) in thousandths of the size; descent is negative.
    pub fn heights(&self) -> (f64, f64) { let f = ttf_parser::Face::parse(&self.data, self.index).unwrap(); (f.ascender() as f64 * 1000.0 / self.em, f.descender() as f64 * 1000.0 / self.em) }

    /// Turn one line of text into placed letters, left to right on the page: joins Arabic letters, applies kerning,
    /// and puts right-to-left text in its reading order.
    pub fn shape(&mut self, text: &str) -> Vec<Glyph> {
        let text: String = text.nfc().map(|c| if c.is_control() { ' ' } else { c }).collect(); let mut out = vec![]; if text.is_empty() { return out; }
        let data = std::mem::take(&mut self.data); let Some(face) = rustybuzz::Face::from_slice(&data, self.index) else { self.data = data; return out }; let k = 1000.0 / self.em;
        let info = unicode_bidi::BidiInfo::new(&text, None);
        for para in &info.paragraphs { let (levels, runs) = info.visual_runs(para, para.range.clone());
            for run in runs { let rtl = levels[run.start].is_rtl(); let part = &text[run.clone()]; let mut b = rustybuzz::UnicodeBuffer::new(); b.push_str(part); b.set_direction(if rtl { rustybuzz::Direction::RightToLeft } else { rustybuzz::Direction::LeftToRight }); b.guess_segment_properties();
                let r = rustybuzz::shape(&face, &[], b); let (gi, gp) = (r.glyph_infos(), r.glyph_positions()); let mut starts: Vec<usize> = gi.iter().map(|g| g.cluster as usize).collect(); starts.sort_unstable(); starts.dedup(); let mut said: BTreeSet<usize> = BTreeSet::new();
                for (g, p) in gi.iter().zip(gp) { let c = g.cluster as usize; let end = starts.iter().find(|s| **s > c).copied().unwrap_or(part.len()); let gid = g.glyph_id as u16;
                    // The first letter of a group carries the whole group's text, the others none.
                    let txt = if said.insert(c) { part[c..end].to_string() } else { String::new() }; if gid == 0 { self.missing.extend(txt.chars()); }
                    let natural = face.glyph_hor_advance(ttf_parser::GlyphId(gid)).unwrap_or(0) as f64 * k; let cid = self.code(gid, txt, natural);
                    out.push(Glyph { cid, advance: p.x_advance as f64 * k, dx: p.x_offset as f64 * k, dy: p.y_offset as f64 * k, natural }); } } }
        drop(face); self.data = data; out
    }
    fn code(&mut self, gid: u16, text: String, w: f64) -> u16 { if let Some(c) = self.codes.get(&(gid, text.clone())) { return *c; } if self.list.len() >= 65535 { return 0; } let c = self.list.len() as u16; self.list.push((gid, text.clone(), w)); self.codes.insert((gid, text), c); c }
    pub fn width(&mut self, text: &str, size: f64) -> f64 { let n = self.list.len(); let w = self.shape(text).iter().map(|g| g.advance).sum::<f64>() * size / 1000.0; for (g, t, _) in self.list.drain(n..) { self.codes.remove(&(g, t)); } w }
    /// The operators that draw this text, for use inside BT ... ET with this font set at `size`.
    pub fn show(&mut self, text: &str, size: f64) -> String { let g = self.shape(text); Self::show_glyphs(&g, size) }
    pub fn show_glyphs(glyphs: &[Glyph], size: f64) -> String {
        let mut s = String::from("["); let mut open = false; let mut pend = 0.0f64; let mut rise = 0.0f64;
        for g in glyphs {
            if (g.dy - rise).abs() > 0.01 { if open { s.push('>'); open = false; } let _ = write!(s, "] TJ {} Ts [", crate::doc::fmt(g.dy * size / 1000.0)); rise = g.dy; }
            let before = pend + g.dx; if before.abs() > 0.05 { if open { s.push('>'); open = false; } let _ = write!(s, " {} ", crate::doc::fmt(-before)); }
            if !open { s.push('<'); open = true; } let _ = write!(s, "{:04X}", g.cid); pend = g.advance - g.natural - g.dx;
        }
        if open { s.push('>'); } s += "] TJ"; if rise != 0.0 { s += " 0 Ts"; } s
    }
    /// Write the font with only the letters used, and get its object number.
    pub fn finish(self, doc: &mut Document) -> Result<ObjectId> { let id = doc.new_object_id(); self.finish_at(doc, id)?; Ok(id) }
    pub fn finish_at(self, doc: &mut Document, id: ObjectId) -> Result<()> {
        let mut map = subsetter::GlyphRemapper::new(); let gids: Vec<u16> = self.list.iter().map(|l| map.remap(l.0)).collect(); let small = subsetter::subset(&self.data, self.index, &map).map_err(|e| Error::new(format!("The font could not be embedded ({e}).")))?;
        let face = ttf_parser::Face::parse(&self.data, self.index).map_err(|_| Error::new("This font file could not be read."))?; let k = 1000.0 / self.em; let r = |v: f64| Object::Integer(v.round() as i64);
        let ps = face.names().into_iter().filter(|n| n.name_id == ttf_parser::name_id::POST_SCRIPT_NAME).find_map(|n| n.to_string()).unwrap_or_else(|| "Font".into()); let ps: String = ps.chars().filter(|c| c.is_ascii_graphic() && !"()<>[]{}/%#+".contains(*c)).collect();
        // Six letters that depend on what is inside, as PDF wants for part-fonts.
        let mut h = 0xcbf29ce484222325u64; for b in &small { h = (h ^ *b as u64).wrapping_mul(0x100000001b3); } let tag: String = (0..6).map(|i| (b'A' + (h >> (i * 8) & 0xff) as u8 % 26) as char).collect(); let full = format!("{tag}+{ps}");
        let mut d = Dictionary::new(); d.set("Length1", small.len() as i64); let file = doc.add_object(stream(d, &small)); let bb = face.global_bounding_box(); let mono = face.is_monospaced(); let mut fl = 4; if mono { fl |= 1 } if ps.contains("Serif") { fl |= 2 } if face.is_italic() { fl |= 64 }
        let mut d = Dictionary::new(); d.set("Type", name("FontDescriptor")); d.set("FontName", name(&full)); d.set("Flags", fl); d.set("FontBBox", vec![r(bb.x_min as f64 * k), r(bb.y_min as f64 * k), r(bb.x_max as f64 * k), r(bb.y_max as f64 * k)]); d.set("ItalicAngle", r(face.italic_angle() as f64)); d.set("Ascent", r(face.ascender() as f64 * k)); d.set("Descent", r(face.descender() as f64 * k)); d.set("CapHeight", r(face.capital_height().unwrap_or(face.ascender()) as f64 * k)); d.set("StemV", if face.is_bold() { 140 } else { 80 }); d.set("FontFile2", file); let desc = doc.add_object(d);
        let cg = gids.iter().flat_map(|g| g.to_be_bytes()).collect::<Vec<_>>(); let cg = doc.add_object(stream(Dictionary::new(), &cg));
        let mut si = Dictionary::new(); si.set("Registry", Object::string_literal("Adobe")); si.set("Ordering", Object::string_literal("Identity")); si.set("Supplement", 0);
        let widths: Vec<Object> = self.list.iter().map(|l| crate::doc::real((l.2 * 100.0).round() / 100.0)).collect(); let mut d = Dictionary::new(); d.set("Type", name("Font")); d.set("Subtype", name("CIDFontType2")); d.set("BaseFont", name(&full)); d.set("CIDSystemInfo", si); d.set("FontDescriptor", desc); d.set("DW", 1000); d.set("W", vec![0.into(), Object::Array(widths)]); d.set("CIDToGIDMap", cg); let cid = doc.add_object(d);
        let mut m = String::from("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n");
        let named: Vec<(usize, &String)> = self.list.iter().enumerate().filter(|(_, l)| !l.1.is_empty()).map(|(i, l)| (i, &l.1)).collect(); for c in named.chunks(100) { let _ = writeln!(m, "{} beginbfchar", c.len()); for (i, t) in c { let hex: String = t.encode_utf16().map(|u| format!("{u:04X}")).collect(); let _ = writeln!(m, "<{i:04X}> <{hex}>"); } m += "endbfchar\n"; } m += "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n"; let tu = doc.add_object(stream(Dictionary::new(), m.as_bytes()));
        let mut d = Dictionary::new(); d.set("Type", name("Font")); d.set("Subtype", name("Type0")); d.set("BaseFont", name(&full)); d.set("Encoding", name("Identity-H")); d.set("DescendantFonts", vec![Object::Reference(cid)]); d.set("ToUnicode", tu); doc.objects.insert(id, Object::Dictionary(d)); Ok(())
    }
}
/// A text string for dictionaries: plain when it can be, UTF-16 otherwise.
pub fn text_string(s: &str) -> Object { if s.is_ascii() { Object::String(s.as_bytes().to_vec(), StringFormat::Literal) } else { let mut b = vec![0xFE, 0xFF]; b.extend(s.encode_utf16().flat_map(|u| u.to_be_bytes())); Object::String(b, StringFormat::Hexadecimal) } }

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn shapes() {
        let mut f = Font::builtin(Face::Sans); let g = f.shape("AV"); assert_eq!(g.len(), 2); assert!(g[0].advance < g[0].natural, "kerning"); assert!((f.width("iiii", 10.0) - 4.0 * f.width("i", 10.0)).abs() < 0.01);
        let a = f.shape("سلام"); assert!(!a.is_empty() && f.missing().is_empty()); f.shape("漢"); assert_eq!(f.missing(), "漢"); assert!(f.has('ß') && !f.has('漢'));
        assert!(Font::from_bytes(vec![1, 2, 3], 0).is_err());
    }
}
