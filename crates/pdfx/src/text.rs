//! Text in the bundled DejaVu fonts: shaped (so Arabic joins up and right-to-left text reads the right way), embedded as small subsets, and still searchable.
use crate::doc::{n, name, real, reals};
use lopdf::{dictionary, Document, Object, ObjectId, Stream};
use og_core::*;
use rustybuzz::{ttf_parser, Direction, Face, Feature, UnicodeBuffer};
use std::collections::{BTreeMap, BTreeSet};

static SANS: &[u8] = include_bytes!("../../../ui/vendor/pdffonts/DejaVuSans.ttf");
static BOLD: &[u8] = include_bytes!("../../../ui/vendor/pdffonts/DejaVuSans-Bold.ttf");
static SERIF: &[u8] = include_bytes!("../../../ui/vendor/pdffonts/DejaVuSerif.ttf");
static SERIF_BOLD: &[u8] = include_bytes!("../../../ui/vendor/pdffonts/DejaVuSerif-Bold.ttf");
static MONO: &[u8] = include_bytes!("../../../ui/vendor/pdffonts/DejaVuSansMono.ttf");
static MONO_BOLD: &[u8] = include_bytes!("../../../ui/vendor/pdffonts/DejaVuSansMono-Bold.ttf");

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Kind { Sans, Bold, Serif, SerifBold, Mono, MonoBold }
impl Kind {
    pub fn parse(s: &str) -> Kind { match s { "bold" => Kind::Bold, "serif" => Kind::Serif, "serifBold" => Kind::SerifBold, "mono" => Kind::Mono, "monoBold" => Kind::MonoBold, _ => Kind::Sans } }
    fn data(self) -> &'static [u8] { match self { Kind::Sans => SANS, Kind::Bold => BOLD, Kind::Serif => SERIF, Kind::SerifBold => SERIF_BOLD, Kind::Mono => MONO, Kind::MonoBold => MONO_BOLD } }
    fn ps(self) -> &'static str { match self { Kind::Sans => "DejaVuSans", Kind::Bold => "DejaVuSans-Bold", Kind::Serif => "DejaVuSerif", Kind::SerifBold => "DejaVuSerif-Bold", Kind::Mono => "DejaVuSansMono", Kind::MonoBold => "DejaVuSansMono-Bold" } }
    fn key(self) -> String { format!("OgF{}", self as u8) }
    /// Where to look for a letter this font lacks.
    fn spare(self) -> Kind { match self { Kind::Bold | Kind::SerifBold | Kind::MonoBold => Kind::Bold, _ => Kind::Sans } }
}
struct Used { id: ObjectId, face: Face<'static>, map: subsetter::GlyphRemapper, uni: BTreeMap<u16, String>, width: BTreeMap<u16, f64> }
/// The fonts one document needs. Lines are laid out first; `finish` then writes the subsets.
#[derive(Default)]
pub struct Fonts { used: BTreeMap<Kind, Used>, pub missing: BTreeSet<char> }
impl Fonts {
    fn font(&mut self, d: &mut Document, k: Kind) -> &mut Used { self.used.entry(k).or_insert_with(|| Used { id: d.new_object_id(), face: Face::from_slice(k.data(), 0).expect("bundled font"), map: subsetter::GlyphRemapper::new(), uni: BTreeMap::new(), width: BTreeMap::new() }) }
    /// The text operators for one line starting at the current text position (use inside BT … ET), and its width in points.
    pub fn line(&mut self, d: &mut Document, kind: Kind, text: &str, size: f64) -> (String, f64) {
        let text: String = text.chars().flat_map(|c| if c == '\t' { "    ".chars().collect::<Vec<_>>() } else if c.is_control() || c == '\u{feff}' { vec![] } else { vec![c] }).collect(); if text.is_empty() { return (String::new(), 0.0); }
        let info = unicode_bidi::BidiInfo::new(&text, None); let mut ops = String::new(); let mut total = 0.0;
        let Some(para) = info.paragraphs.first() else { return (ops, 0.0) }; let (levels, runs) = info.visual_runs(para, para.range.clone());
        for run in runs { let rtl = levels[run.start].is_rtl();
            // split where the font has to change
            let mut parts: Vec<(Kind, String)> = vec![]; for c in text[run].chars() { let has = |k: Kind, s: &mut Self, d: &mut Document| s.font(d, k).face.glyph_index(c).is_some();
                let k = if has(kind, self, d) || c.is_whitespace() { kind } else if kind.spare() != kind && has(kind.spare(), self, d) { kind.spare() } else if has(Kind::Sans, self, d) { Kind::Sans } else { if !matches!(c, '\u{200b}'..='\u{200f}' | '\u{fe00}'..='\u{fe0f}') { self.missing.insert(c); } kind };
                match parts.last_mut() { Some(p) if p.0 == k => p.1.push(c), _ => parts.push((k, c.to_string())) } }
            if rtl { parts.reverse(); }
            for (k, s) in parts { let u = self.font(d, k); let em = u.face.units_per_em() as f64;
                let mut b = UnicodeBuffer::new(); b.push_str(&s); b.guess_segment_properties(); b.set_direction(if rtl { Direction::RightToLeft } else { Direction::LeftToRight });
                let off = |t: &[u8; 4]| Feature::new(ttf_parser::Tag::from_bytes(t), 0, ..); let g = rustybuzz::shape(&u.face, &[off(b"liga"), off(b"clig"), off(b"dlig")], b);
                let (inf, pos) = (g.glyph_infos(), g.glyph_positions()); let mut starts: Vec<usize> = inf.iter().map(|i| i.cluster as usize).collect(); starts.push(s.len()); starts.sort(); starts.dedup();
                ops.push_str(&format!("/{} {} Tf [", k.key(), n(size))); let mut seen = BTreeSet::new(); let mut hex = String::new(); let mut lift = 0i32;
                for (i, p) in inf.iter().zip(pos) {
                    let old = i.glyph_id as u16; let id = u.map.remap(old); let w = u.face.glyph_hor_advance(ttf_parser::GlyphId(old)).unwrap_or(0) as f64 * 1000.0 / em; u.width.insert(id, w);
                    if seen.insert(i.cluster) { let a = i.cluster as usize; let e = starts.iter().find(|x| **x > a).copied().unwrap_or(s.len()); u.uni.entry(id).or_insert_with(|| s[a..e].to_string()); }
                    let k1 = 1000.0 / em; let (x, adv) = (p.x_offset as f64 * k1, p.x_advance as f64 * k1);
                    if p.y_offset != lift { if !hex.is_empty() { ops.push_str(&format!("<{hex}>")); hex.clear(); } lift = p.y_offset; ops.push_str(&format!("] TJ {} Ts [", n(lift as f64 / em * size))); }
                    if x.abs() > 0.5 { if !hex.is_empty() { ops.push_str(&format!("<{hex}>")); hex.clear(); } ops.push_str(&n(-x)); }
                    hex.push_str(&format!("{id:04X}")); let fix = w + x - adv; if fix.abs() > 0.5 { ops.push_str(&format!("<{hex}>{}", n(fix))); hex.clear(); } total += adv / 1000.0 * size;
                }
                if !hex.is_empty() { ops.push_str(&format!("<{hex}>")); } ops.push_str("] TJ\n"); if lift != 0 { ops.push_str("0 Ts\n"); } }
        }
        (ops, total)
    }
    /// Entries for a drawing's Font resources.
    pub fn resources(&self) -> lopdf::Dictionary { self.used.iter().map(|(k, u)| (k.key().into_bytes(), Object::Reference(u.id))).collect() }
    pub fn finish(self, d: &mut Document) -> Result<()> {
        for (k, u) in self.used { if u.width.is_empty() { d.objects.insert(u.id, Object::Dictionary(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica" })); continue; }
            let data = subsetter::subset(k.data(), 0, &u.map).map_err(|e| Error::new(format!("The font could not be added ({e}).")))?; let len = data.len();
            // The six letters mark a subset; they come from which letters are in it.
            let mut h = 0xcbf29ce484222325u64; for g in u.uni.values().flat_map(|s| s.bytes()).chain([k as u8]) { h = (h ^ g as u64).wrapping_mul(0x100000001b3); } let tag: String = (0..6).map(|i| (b'A' + (h >> (i * 8) & 0xff) as u8 % 26) as char).collect(); let base = format!("{tag}+{}", k.ps());
            let mut fs = Stream::new(dictionary! { "Length1" => len as i64 }, data); let _ = fs.compress(); let file = d.add_object(fs); let em = 1000.0 / u.face.units_per_em() as f64; let bb = u.face.global_bounding_box(); let mono = matches!(k, Kind::Mono | Kind::MonoBold); let serif = matches!(k, Kind::Serif | Kind::SerifBold);
            let desc = d.add_object(dictionary! { "Type" => "FontDescriptor", "FontName" => name(&base), "Flags" => 4 | mono as i64 | (serif as i64) << 1, "FontBBox" => reals(&[bb.x_min as f64 * em, bb.y_min as f64 * em, bb.x_max as f64 * em, bb.y_max as f64 * em].map(f64::round)), "ItalicAngle" => 0, "Ascent" => real((u.face.ascender() as f64 * em).round()), "Descent" => real((u.face.descender() as f64 * em).round()), "CapHeight" => 729, "StemV" => if matches!(k, Kind::Bold | Kind::SerifBold | Kind::MonoBold) { 140 } else { 80 }, "FontFile2" => file });
            let w: Vec<Object> = u.width.iter().flat_map(|(g, w)| [Object::Integer(*g as i64), Object::Array(vec![real((w * 100.0).round() / 100.0)])]).collect();
            let cid = d.add_object(dictionary! { "Type" => "Font", "Subtype" => "CIDFontType2", "BaseFont" => name(&base), "CIDSystemInfo" => dictionary! { "Registry" => Object::string_literal("Adobe"), "Ordering" => Object::string_literal("Identity"), "Supplement" => 0 }, "FontDescriptor" => desc, "CIDToGIDMap" => "Identity", "DW" => 600, "W" => w });
            let mut cm = String::from("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n");
            let all: Vec<_> = u.uni.iter().filter(|(_, s)| !s.is_empty()).collect(); for c in all.chunks(100) { cm.push_str(&format!("{} beginbfchar\n", c.len())); for (g, s) in c { cm.push_str(&format!("<{g:04X}> <{}>\n", s.encode_utf16().map(|u| format!("{u:04X}")).collect::<String>())); } cm.push_str("endbfchar\n"); } cm.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend");
            let mut cs = Stream::new(lopdf::Dictionary::new(), cm.into_bytes()); let _ = cs.compress(); let tu = d.add_object(cs);
            d.objects.insert(u.id, Object::Dictionary(dictionary! { "Type" => "Font", "Subtype" => "Type0", "BaseFont" => name(&base), "Encoding" => "Identity-H", "DescendantFonts" => vec![Object::Reference(cid)], "ToUnicode" => tu })); }
        Ok(())
    }
}
