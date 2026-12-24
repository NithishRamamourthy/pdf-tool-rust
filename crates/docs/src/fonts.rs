//! Fonts for the PDFs: the DejaVu family that ships with the app, the person's own font, and the computer's fonts for scripts DejaVu does not have.
//! Text is shaped with rustybuzz, so joined and stacked scripts (Tamil, Hindi, Arabic) come out right.
use krilla::text::{Font, GlyphId, KrillaGlyph};
use og_core::{Error, Result};
use rustybuzz::ttf_parser::{self, Tag};
use std::cell::OnceCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::{Arc, OnceLock};

macro_rules! dejavu { ($n:literal) => { include_bytes!(concat!("../../../ui/vendor/pdffonts/", $n)) as &'static [u8] } }
static SANS: &[u8] = dejavu!("DejaVuSans.ttf"); static SANS_B: &[u8] = dejavu!("DejaVuSans-Bold.ttf"); static SERIF: &[u8] = dejavu!("DejaVuSerif.ttf"); static SERIF_B: &[u8] = dejavu!("DejaVuSerif-Bold.ttf"); static MONO: &[u8] = dejavu!("DejaVuSansMono.ttf"); static MONO_B: &[u8] = dejavu!("DejaVuSansMono-Bold.ttf");

const SLOTS: usize = 24;
/// Holds font files for as long as the shaping needs them.
#[derive(Default)]
pub struct Store { slots: [OnceCell<Arc<Vec<u8>>>; SLOTS] }
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Kind { Regular, Bold, Mono, MonoBold }
struct Face<'a> { rb: rustybuzz::Face<'a>, font: Font, upem: f32, mono: bool, bold: bool }
/// Glyphs from one font, in units of the text size.
#[derive(Clone, Debug)]
pub struct Seg { pub face: usize, pub text: String, pub glyphs: Vec<KrillaGlyph>, pub w: f32, pub rtl: bool }
#[derive(Clone, Debug, Default)]
pub struct Shaped { pub segs: Vec<Seg>, pub w: f32 }
pub struct Fonts<'a> { store: &'a Store, used: usize, faces: Vec<Face<'a>>, kinds: [usize; 4], fallback: HashMap<(char, bool), Option<usize>>, scans: usize, cache: HashMap<(Kind, String), Rc<Shaped>> }

fn ignorable(c: char) -> bool { matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2064}' | '\u{fe00}'..='\u{fe0f}' | '\u{feff}' | '\u{ad}') }
pub fn is_rtl(c: char) -> bool { matches!(c, '\u{590}'..='\u{8ff}' | '\u{fb1d}'..='\u{fdff}' | '\u{fe70}'..='\u{fefc}' | '\u{10800}'..='\u{10fff}' | '\u{1e800}'..='\u{1efff}') }

impl<'a> Fonts<'a> {
    /// `family`: sans, serif or mono. `own`: a font file the person chose, used for everything it covers.
    pub fn new(store: &'a Store, family: &str, own: Option<Vec<u8>>) -> Result<Self> {
        let mut f = Fonts { store, used: 0, faces: vec![], kinds: [0; 4], fallback: HashMap::new(), scans: 0, cache: HashMap::new() };
        if let Some(b) = own { let bad = || Error::new("That file is not a font this tool can use. Choose a .ttf or .otf file."); let i = f.load(b, 0).ok_or_else(bad)?; f.kinds = [i; 4]; }
        let (r, b) = match family { "serif" => (SERIF, SERIF_B), "mono" => (MONO, MONO_B), _ => (SANS, SANS_B) }; let start = f.faces.len();
        for (i, (d, mono)) in [(r, family == "mono"), (b, family == "mono"), (MONO, true), (MONO_B, true), (SANS, false), (SANS_B, false)].into_iter().enumerate() { let rb = rustybuzz::Face::from_slice(d, 0).ok_or("The app's own fonts are damaged. Install it again.")?; let font = Font::new(d.into(), 0).ok_or("The app's own fonts are damaged. Install it again.")?; let upem = rb.units_per_em() as f32; f.faces.push(Face { rb, font, upem, mono, bold: i % 2 == 1 }); }
        if start == 0 { f.kinds = [0, 1, 2, 3]; }
        Ok(f)
    }
    fn load(&mut self, bytes: Vec<u8>, index: u32) -> Option<usize> {
        let store: &'a Store = self.store; let slot = store.slots.get(self.used)?; let data = Arc::new(bytes); let font = Font::new(data.clone().into(), index)?; rustybuzz::Face::from_slice(&data, index)?; let kept = slot.get_or_init(|| data); self.used += 1;
        let rb = rustybuzz::Face::from_slice(kept, index)?; let upem = rb.units_per_em() as f32; if upem < 1.0 { return None; } self.faces.push(Face { rb, font, upem, mono: false, bold: false }); Some(self.faces.len() - 1)
    }
    pub fn font(&self, face: usize) -> &Font { &self.faces[face].font }
    fn has(&self, face: usize, c: char) -> bool { self.faces[face].rb.glyph_index(c).is_some_and(|g| g.0 != 0) }
    fn face_for(&mut self, kind: Kind, c: char) -> Option<usize> {
        let main = self.kinds[kind as usize]; if self.has(main, c) { return Some(main); } let bold = matches!(kind, Kind::Bold | Kind::MonoBold); if let Some(f) = self.fallback.get(&(c, bold)) { return *f; }
        let mut order: Vec<usize> = (0..self.faces.len()).collect(); order.sort_by_key(|&i| (self.faces[i].bold != bold, self.faces[i].mono)); let mut found = order.into_iter().find(|&i| self.has(i, c));
        if found.is_none() && !c.is_control() && self.scans < 400 { self.scans += 1; found = self.system(c, bold); }
        self.fallback.insert((c, bold), found); found
    }
    /// A font on this computer that has the character and allows being put in a document.
    fn system(&mut self, c: char, bold: bool) -> Option<usize> {
        static DB: OnceLock<fontdb::Database> = OnceLock::new(); let db = DB.get_or_init(|| { let mut d = fontdb::Database::new(); d.load_system_fonts(); d }); if self.used >= SLOTS { return None; }
        const GOOD: [&str; 26] = ["Nirmala UI", "Nirmala Text", "Microsoft YaHei", "Microsoft YaHei UI", "Yu Gothic", "Meiryo", "Malgun Gothic", "Microsoft JhengHei", "Segoe UI", "Segoe UI Symbol", "Segoe UI Emoji", "Segoe UI Historic", "Leelawadee UI", "Ebrima", "Gadugi", "Myanmar Text", "Himalaya", "Noto Sans", "Noto Sans CJK SC", "Noto Sans CJK JP", "Noto Sans Tamil", "Noto Sans Devanagari", "Noto Sans Arabic", "Noto Color Emoji", "SimSun", "Arial Unicode MS"];
        let rank = |f: &fontdb::FaceInfo| { let name = GOOD.iter().position(|g| f.families.iter().any(|x| x.0 == *g)).unwrap_or(GOOD.len()); (name, f.style != fontdb::Style::Normal, (f.weight.0 >= 600) != bold, f.weight.0.abs_diff(400)) };
        let mut list: Vec<&fontdb::FaceInfo> = db.faces().collect(); list.sort_by_key(|f| rank(f));
        for f in list { let hit = db.with_face_data(f.id, |d, i| ttf_parser::Face::parse(d, i).ok().filter(|t| t.glyph_index(c).is_some_and(|g| g.0 != 0) && !matches!(t.permissions(), Some(ttf_parser::Permissions::Restricted)) && t.tables().glyf.map(|_| ()).or(t.tables().cff.map(|_| ())).or(t.tables().cbdt.map(|_| ())).or(t.tables().sbix.map(|_| ())).or(t.tables().colr.map(|_| ())).is_some()).map(|_| (d.len() < 80 << 20).then(|| d.to_vec()))).flatten().flatten(); if let Some(d) = hit { if let Some(i) = self.load(d, f.index) { return Some(i); } } }
        None
    }
    pub fn space(&self, kind: Kind) -> f32 { let f = &self.faces[self.kinds[kind as usize]]; f.rb.glyph_index(' ').and_then(|g| f.rb.glyph_hor_advance(g)).map(|a| a as f32 / f.upem).unwrap_or(0.3) }
    /// Letters of one style, with a stand-in font where the main one has no glyph, and ? where nothing does.
    pub fn shape(&mut self, kind: Kind, text: &str) -> Rc<Shaped> {
        if let Some(s) = self.cache.get(&(kind, text.to_string())) { return s.clone(); }
        let main = self.kinds[kind as usize]; let mut parts: Vec<(usize, String)> = vec![];
        for c in text.chars() { if c.is_control() || c == '\u{ad}' || c == '\u{feff}' { continue; } let c = if matches!(c, '\u{2010}' | '\u{2011}') && !self.has(main, c) { '-' } else { c };
            let stick = ignorable(c) || (is_mark(c) && parts.last().is_some_and(|p| self.has(p.0, c))); let (face, c) = if stick { (parts.last().map(|p| p.0).unwrap_or(main), c) } else { match self.face_for(kind, c) { Some(f) => (f, c), None => (main, '?') } };
            match parts.last_mut() { Some(p) if p.0 == face && !(p.1.chars().any(is_rtl) != is_rtl(c) && c.is_alphanumeric()) => p.1.push(c), _ => parts.push((face, c.to_string())) } }
        let mut segs: Vec<Seg> = parts.into_iter().map(|(f, t)| self.shape_in(f, t)).collect(); if segs.len() > 1 && segs[0].rtl { segs.reverse(); }
        let s = Rc::new(Shaped { w: segs.iter().map(|s| s.w).sum(), segs }); if text.len() < 64 { if self.cache.len() > 60_000 { self.cache.clear(); } self.cache.insert((kind, text.to_string()), s.clone()); } s
    }
    fn shape_in(&self, face: usize, text: String) -> Seg {
        let f = &self.faces[face]; let mut buf = rustybuzz::UnicodeBuffer::new(); buf.push_str(&text); buf.guess_segment_properties(); let rtl = buf.direction() == rustybuzz::Direction::RightToLeft;
        let off: Vec<rustybuzz::Feature> = if f.mono { [b"liga", b"clig", b"calt"].iter().map(|t| rustybuzz::Feature::new(Tag::from_bytes(t), 0, ..)).collect() } else { vec![] };
        let out = rustybuzz::shape(&f.rb, &off, buf); let mut starts: Vec<usize> = out.glyph_infos().iter().map(|i| i.cluster as usize).collect(); starts.sort_unstable(); starts.dedup(); starts.push(text.len()); let mut w = 0.0;
        let glyphs = out.glyph_infos().iter().zip(out.glyph_positions()).map(|(i, p)| { let s = i.cluster as usize; let e = starts[starts.partition_point(|&x| x <= s).min(starts.len() - 1)]; let u = f.upem; w += p.x_advance as f32 / u; KrillaGlyph::new(GlyphId::new(i.glyph_id), p.x_advance as f32 / u, p.x_offset as f32 / u, p.y_offset as f32 / u, p.y_advance as f32 / u, s..e.max(s), None) }).collect();
        Seg { face, text, glyphs, w, rtl }
    }
    pub fn width(&mut self, kind: Kind, text: &str, size: f32) -> f32 { self.shape(kind, text).w * size }
    /// The longest start of `text` that fits in `room` (at least one letter), as a byte position.
    pub fn fit(&mut self, kind: Kind, text: &str, size: f32, room: f32) -> usize {
        let s = self.shape(kind, text); let mut stops: Vec<(usize, f32)> = vec![]; let mut base = 0; let mut x = 0.0;
        if s.segs.iter().any(|g| g.rtl) || s.segs.iter().map(|g| g.text.len()).sum::<usize>() != text.len() { let mut last = 0; let mut w = 0.0; for (i, c) in text.char_indices() { let cw = self.shape(kind, c.encode_utf8(&mut [0; 4])).w * size; if last > 0 && w + cw > room { return last; } w += cw; last = i + c.len_utf8(); } return last; }
        for g in &s.segs { for gl in &g.glyphs { x += gl.x_advance * size; let e = base + gl.text_range.end; match stops.last_mut() { Some(l) if l.0 == e => l.1 = x, _ => stops.push((e, x)) } } base += g.text.len(); }
        let first = stops.first().map(|s| s.0).unwrap_or(text.len()); stops.iter().take_while(|s| s.1 <= room).last().map(|s| s.0).unwrap_or(first).max(first)
    }
}
fn is_mark(c: char) -> bool { matches!(c, '\u{300}'..='\u{36f}' | '\u{483}'..='\u{489}' | '\u{591}'..='\u{5c7}' | '\u{610}'..='\u{61a}' | '\u{64b}'..='\u{65f}' | '\u{900}'..='\u{903}' | '\u{93a}'..='\u{94f}' | '\u{962}' | '\u{963}' | '\u{981}'..='\u{983}' | '\u{9bc}'..='\u{9cd}' | '\u{a3c}'..='\u{a4d}' | '\u{abc}'..='\u{acd}' | '\u{b3c}'..='\u{b57}' | '\u{b82}' | '\u{bbe}'..='\u{bcd}' | '\u{bd7}' | '\u{c3e}'..='\u{c56}' | '\u{cbc}'..='\u{cd6}' | '\u{d3e}'..='\u{d4d}' | '\u{e31}' | '\u{e34}'..='\u{e3a}' | '\u{e47}'..='\u{e4e}' | '\u{20d0}'..='\u{20ff}') || ignorable(c) }
