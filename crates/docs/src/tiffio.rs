//! TIFF files: reading every page (fax, LZW, Deflate, PackBits, JPEG; 1 to 32 bits; strips or tiles), and writing multi-page files.
use fax::{maps, slice_reader, BitReader, BitWriter, Color, VecWriter};
use image::{DynamicImage, GrayImage, RgbImage, RgbaImage};
use og_core::{bail, Error, Result};
use std::collections::HashMap;

pub enum Pixels { /** packed rows, 1 = black */ Bits(Vec<u8>), Full(DynamicImage) }
pub struct Page { pub w: u32, pub h: u32, pub px: Pixels, /** dots per inch across and down, 0 when not given */ pub dpi: (f32, f32), pub orient: u8, pub lossy: bool }
pub struct Tiff<'a> { b: &'a [u8], le: bool, big: bool, dirs: Vec<HashMap<u16, (u16, usize, usize)>> }
fn unread(what: &str) -> Error { Error::coded("undecodable", format!("This TIFF is stored in a way that can't be read here ({what}).")) }

impl<'a> Tiff<'a> {
    pub fn open(b: &'a [u8]) -> Result<Tiff<'a>> {
        let bad = || Error::new("This does not look like a TIFF file, or it is damaged."); let le = match b.get(..2) { Some(b"II") => true, Some(b"MM") => false, _ => return Err(bad()) }; let mut t = Tiff { b, le, big: false, dirs: vec![] }; t.big = match t.n(2, 2) { 42 => false, 43 => true, _ => return Err(bad()) };
        let mut at = if t.big { t.n(8, 8) } else { t.n(4, 4) }; let mut seen = std::collections::HashSet::new();
        while at > 0 && at < b.len() && seen.insert(at) && t.dirs.len() < 20_000 { let (c, step, head) = if t.big { (t.n(at, 8), 20, 8) } else { (t.n(at, 2), 12, 2) }; if c > 5000 { break; } let mut d = HashMap::new();
            for i in 0..c { let e = at + head + i * step; let (tag, ty) = (t.n(e, 2) as u16, t.n(e + 2, 2) as u16); let (n, room, val) = if t.big { (t.n(e + 4, 8), 8, e + 12) } else { (t.n(e + 4, 4), 4, e + 8) }; let bytes = n.saturating_mul(size(ty)); let pos = if bytes <= room { val } else { t.n(val, room) }; if pos.saturating_add(bytes) <= b.len() { d.insert(tag, (ty, n, pos)); } }
            if d.contains_key(&256) && d.contains_key(&257) { t.dirs.push(d); } at = t.n(at + head + c * step, if t.big { 8 } else { 4 }); }
        if t.dirs.is_empty() { return Err(bad()); } Ok(t)
    }
    pub fn len(&self) -> usize { self.dirs.len() }
    fn n(&self, at: usize, len: usize) -> usize { let Some(s) = at.checked_add(len).and_then(|e| self.b.get(at..e)) else { return 0 }; let f = |a: u64, x: &u8| (a << 8) | *x as u64; (if self.le { s.iter().rev().fold(0, f) } else { s.iter().fold(0, f) }) as usize }
    fn list(&self, p: usize, tag: u16) -> Vec<usize> { let Some(&(ty, n, at)) = self.dirs[p].get(&tag) else { return vec![] }; let s = size(ty); (0..n).map(|i| self.n(at + i * s, s)).collect() }
    fn one(&self, p: usize, tag: u16, or: usize) -> usize { self.list(p, tag).first().copied().unwrap_or(or) }
    fn ratio(&self, p: usize, tag: u16) -> f32 { let Some(&(ty, _, at)) = self.dirs[p].get(&tag) else { return 0.0 }; if ty == 5 { let d = self.n(at + 4, 4); if d == 0 { 0.0 } else { self.n(at, 4) as f32 / d as f32 } } else { self.n(at, size(ty)) as f32 } }
    pub fn page(&self, p: usize) -> Result<Page> {
        let one = |t, o| self.one(p, t, o); let (w, h) = (one(256, 0), one(257, 0)); if w == 0 || h == 0 { bail!("A page of this TIFF has no size, so the file is damaged."); } if w > 200_000 || h > 200_000 || (w as u64 * h as u64) > crate::pics::MAX_PIXELS { return Err(crate::pics::too_big()); }
        let (comp, photo, spp, planar, pred, fill) = (one(259, 1), one(262, 0), one(277, 1).max(1), one(284, 1), one(317, 1), one(266, 1)); let bits = self.list(p, 258); let bps = bits.first().copied().unwrap_or(1); if bits.iter().any(|b| *b != bps) || spp > 16 { return Err(unread("mixed colour depths")); }
        if !matches!(bps, 1 | 2 | 4 | 8 | 16 | 32) { return Err(unread(&format!("{bps} bits per colour"))); } if matches!(comp, 2..=4) && (bps != 1 || spp != 1) { bail!("A page of this TIFF is damaged."); } if (w * h) as u64 * (spp * bps) as u64 > 12 << 30 { return Err(crate::pics::too_big()); }
        let unit = one(296, 2); let k = if unit == 3 { 2.54 } else { 1.0 }; let (mut dx, mut dy) = (self.ratio(p, 282) * k, self.ratio(p, 283) * k); if dy < 1.0 { dy = dx; } if dx < 1.0 { dx = dy; } if unit == 1 && dx > 0.0 && dx < 10.0 { (dx, dy) = (0.0, 0.0); } let orient = one(274, 1).clamp(1, 8) as u8;
        let done = |px, lossy| Ok(Page { w: w as u32, h: h as u32, px, dpi: (dx, dy), orient, lossy });
        if comp == 6 { let (o, l) = (one(513, 0), one(514, 0)); let j = if o > 0 { self.b.get(o..if l > 0 { (o + l).min(self.b.len()) } else { self.b.len() }) } else { None }; return match j.map(crate::pics::decode) { Some(Ok((im, _))) if im.width() as usize == w && im.height() as usize == h => done(Pixels::Full(im), true), _ => Err(unread("old-style JPEG")) }; }
        // where the pieces are
        let tiled = self.dirs[p].contains_key(&322); let (cw, ch) = if tiled { (one(322, 0), one(323, 0)) } else { (w, one(278, h).min(h)) }; if cw == 0 || ch == 0 || cw > 200_000 || ch > 200_000 || cw as u64 * ch as u64 > crate::pics::MAX_PIXELS { bail!("A page of this TIFF is damaged."); } let across = w.div_ceil(cw); let down = h.div_ceil(ch); let planes = if planar == 2 { spp } else { 1 }; let per = if planar == 2 { 1 } else { spp };
        let (off, mut len) = if tiled { (self.list(p, 324), self.list(p, 325)) } else { (self.list(p, 273), self.list(p, 279)) }; if off.len() < across * down * planes { bail!("A page of this TIFF is damaged: part of the picture is missing."); } if len.is_empty() && off.len() == 1 { len = vec![self.b.len().saturating_sub(off[0])]; }
        let row = (w * per * bps).div_ceil(8); let crow = (cw * per * bps).div_ceil(8); if !matches!(comp, 2..=4) { let packed: usize = len.iter().fold(0, |a: usize, b| a.saturating_add(*b)); let packed = packed.min(self.b.len().saturating_mul(4)) as u64; crate::pics::plausible((row * h * planes) as u64, packed)?; crate::pics::plausible((crow * ch) as u64, packed)?; } let mut data = vec![0u8; row * h * planes]; let mut rgb: Option<Vec<u8>> = None; let tables = self.dirs[p].get(&347).map(|&(_, n, at)| &self.b[at..at + n]); let mut good = 0;
        for pl in 0..planes { for cy in 0..down { for cx in 0..across { let i = pl * across * down + cy * across + cx; let rows = if tiled { ch } else { ch.min(h - cy * ch) }; let raw = off.get(i).and_then(|&o| { let l = len.get(i).copied().unwrap_or(0); self.b.get(o..(o + l).min(self.b.len())) }).unwrap_or(&[]); if raw.is_empty() { continue; } let flip; let raw = if fill == 2 && !matches!(comp, 7) { flip = raw.iter().map(|b| b.reverse_bits()).collect::<Vec<u8>>(); &flip[..] } else { raw };
            let need = crow * rows; let mut out = match comp { 1 => raw.to_vec(), 5 => lzw(raw, need), 8 | 32946 => inflate(raw, need), 32773 => unpack_bits(raw, need), 2 => fax_rows(raw, cw, rows, Fax::Mh), 3 => fax_rows(raw, cw, rows, if one(292, 0) & 1 == 1 { Fax::Two } else { Fax::One }), 4 => fax_rows(raw, cw, rows, Fax::G4),
                7 => { let (im, _) = crate::pics::decode(&with_tables(raw, tables, photo == 2))?; if per == 1 { im.into_luma8().into_raw() } else if per == 3 { let n = im.to_rgb8(); if n.width() as usize != cw { return Err(unread("odd JPEG pieces")); } n.into_raw() } else { return Err(unread("JPEG with extra channels")); } } c => return Err(unread(&format!("compression {c}"))) };
            if out.is_empty() { continue; } good += 1; out.resize(need, 0); if pred == 2 && matches!(comp, 5 | 8 | 32946) { self.unpredict(&mut out, crow, per, bps)?; } else if pred == 3 { return Err(unread("floating point")); }
            let x0 = cx * crow; for r in 0..rows { let y = cy * ch + r; if y >= h { break; } let n = crow.min(row.saturating_sub(x0)); let to = (pl * h + y) * row + x0; data[to..to + n].copy_from_slice(&out[r * crow..r * crow + n]); } } } }
        if good == 0 { bail!("A page of this TIFF is damaged: its picture data can't be read."); } if comp == 7 { rgb = (per == 3).then(|| std::mem::take(&mut data)); }
        if let Some(d) = rgb { return done(Pixels::Full(RgbImage::from_raw(w as u32, h as u32, d).ok_or_else(|| unread("size"))?.into()), true); }
        if bps == 1 && spp == 1 && photo != 3 { if photo == 1 { for b in &mut data { *b = !*b; } } return done(Pixels::Bits(data), false); } // 1 = black
        // everything else as 8 bits per channel
        let fmt = self.one(p, 339, 1); let max = ((1u64 << bps.min(63)) - 1) as f32; let sample = |pl: usize, x: usize, y: usize, s: usize| -> u32 { let (row0, i) = if planes > 1 { ((pl + s) * h * row + y * row, x) } else { (y * row, x * per + s) }; match bps { 8 => data[row0 + i] as u32, 16 => self.at(&data, row0 + i * 2, 2), 32 => self.at(&data, row0 + i * 4, 4), b if b < 8 => { let bit = i * b; let v = data[row0 + bit / 8]; ((v >> (8 - b - bit % 8)) & ((1 << b) - 1)) as u32 } _ => 0 } };
        let to8 = |v: u32| -> u8 { if bps == 32 && fmt == 3 { (f32::from_bits(v).clamp(0.0, 1.0) * 255.0) as u8 } else if bps == 8 { v as u8 } else if bps == 16 { (v >> 8) as u8 } else { (v as f32 / max * 255.0 + 0.5) as u8 } };
        let extra = self.list(p, 338); let alpha = |n: usize| spp > n && matches!(extra.first(), Some(1 | 2)); let (wu, hu) = (w as u32, h as u32); let size_err = || unread("size");
        let im: DynamicImage = match photo {
            0 | 1 => { let inv = photo == 0; let g = |x, y| { let v = to8(sample(0, x, y, 0)); if inv { 255 - v } else { v } }; if alpha(1) { let mut o = Vec::with_capacity(w * h * 4); for y in 0..h { for x in 0..w { let v = g(x, y); o.extend([v, v, v, to8(sample(0, x, y, 1))]); } } RgbaImage::from_raw(wu, hu, o).ok_or_else(size_err)?.into() } else { let mut o = Vec::with_capacity(w * h); for y in 0..h { for x in 0..w { o.push(g(x, y)); } } GrayImage::from_raw(wu, hu, o).ok_or_else(size_err)?.into() } }
            2 if spp >= 3 => { let a = alpha(3); let pre = extra.first() == Some(&1); let mut o = Vec::with_capacity(w * h * if a { 4 } else { 3 }); for y in 0..h { for x in 0..w { let mut c = [0u8; 3]; for (s, c) in c.iter_mut().enumerate() { *c = to8(sample(0, x, y, s)); } if a { let al = to8(sample(0, x, y, 3)); if pre && al > 0 { for v in &mut c { *v = (*v as u32 * 255 / al as u32).min(255) as u8; } } o.extend(c); o.push(al); } else { o.extend(c); } } } if a { RgbaImage::from_raw(wu, hu, o).ok_or_else(size_err)?.into() } else { RgbImage::from_raw(wu, hu, o).ok_or_else(size_err)?.into() } }
            3 if bps <= 8 => { let map = self.list(p, 320); let n = 1usize << bps; if map.len() < n * 3 { return Err(unread("no colour table")); } let wide = map.iter().any(|v| *v > 255); let c = |v: usize| if wide { (map[v] >> 8) as u8 } else { map[v] as u8 }; let mut o = Vec::with_capacity(w * h * 3); for y in 0..h { for x in 0..w { let i = sample(0, x, y, 0) as usize; o.extend([c(i), c(n + i), c(2 * n + i)]); } } RgbImage::from_raw(wu, hu, o).ok_or_else(size_err)?.into() }
            5 if spp >= 4 => { let mut o = Vec::with_capacity(w * h * 3); for y in 0..h { for x in 0..w { let k = 255 - to8(sample(0, x, y, 3)) as u32; for s in 0..3 { o.push(((255 - to8(sample(0, x, y, s)) as u32) * k / 255) as u8); } } } RgbImage::from_raw(wu, hu, o).ok_or_else(size_err)?.into() }
            v => return Err(unread(&format!("colour type {v}"))),
        };
        done(Pixels::Full(im), false)
    }
    fn at(&self, d: &[u8], i: usize, n: usize) -> u32 { let s = &d[i..i + n]; if self.le { s.iter().rev().fold(0, |a, x| (a << 8) | *x as u32) } else { s.iter().fold(0, |a, x| (a << 8) | *x as u32) } }
    /// Undo "each sample is stored as the difference from the one to its left".
    fn unpredict(&self, d: &mut [u8], row: usize, per: usize, bps: usize) -> Result<()> {
        match bps { 8 => for r in d.chunks_mut(row) { for i in per..r.len() { r[i] = r[i].wrapping_add(r[i - per]); } }, 16 => for r in d.chunks_mut(row) { for i in per..r.len() / 2 { let a = self.at(r, i * 2, 2) as u16; let b = self.at(r, (i - per) * 2, 2) as u16; let v = a.wrapping_add(b); r[i * 2..i * 2 + 2].copy_from_slice(&if self.le { v.to_le_bytes() } else { v.to_be_bytes() }); } }, _ => return Err(unread("unusual prediction")) } Ok(())
    }
}
fn size(t: u16) -> usize { match t { 3 | 8 => 2, 4 | 9 | 11 | 13 => 4, 5 | 10 | 12 | 16 | 17 | 18 => 8, _ => 1 } }
fn inflate(b: &[u8], need: usize) -> Vec<u8> { let mut o = Vec::with_capacity(need); let _ = std::io::copy(&mut std::io::Read::take(flate2::read::ZlibDecoder::new(b), need as u64), &mut o); o }
fn lzw(b: &[u8], need: usize) -> Vec<u8> {
    let mut o = Vec::with_capacity(need); let old = b.len() > 1 && b[0] == 0 && b[1] & 1 == 1; let mut d = if old { weezl::decode::Decoder::new(weezl::BitOrder::Lsb, 8) } else { weezl::decode::Decoder::with_tiff_size_switch(weezl::BitOrder::Msb, 8) };
    let mut buf = vec![0; 1 << 15]; let mut src = b; while o.len() < need { let r = d.decode_bytes(src, &mut buf); src = &src[r.consumed_in..]; o.extend_from_slice(&buf[..r.consumed_out]); match r.status { Ok(weezl::LzwStatus::Ok) if r.consumed_in + r.consumed_out > 0 => {} _ => break } } o.truncate(need); o
}
fn unpack_bits(b: &[u8], need: usize) -> Vec<u8> { let mut o = Vec::with_capacity(need); let mut i = 0; while i < b.len() && o.len() < need { let c = b[i] as i8; i += 1; if c >= 0 { let e = (i + c as usize + 1).min(b.len()); o.extend_from_slice(&b[i..e]); i = e; } else if c != -128 { let Some(v) = b.get(i) else { break }; o.extend(std::iter::repeat_n(*v, (1 - c as i32) as usize)); i += 1; } } o.truncate(need); o }
/// JPEG pieces share their tables: put them back in front. `rgb` marks data that was stored without the usual colour change.
fn with_tables(raw: &[u8], tables: Option<&[u8]>, rgb: bool) -> Vec<u8> {
    let Some(rest) = raw.strip_prefix(&[0xff, 0xd8]) else { return raw.to_vec() }; let mut v = vec![0xff, 0xd8]; if rgb { v.extend_from_slice(b"\xff\xee\x00\x0eAdobe\x00\x64\x00\x00\x00\x00\x00"); }
    if let Some(t) = tables.and_then(|t| t.strip_prefix(&[0xff, 0xd8])) { v.extend_from_slice(t.strip_suffix(&[0xff, 0xd9]).unwrap_or(t)); } v.extend_from_slice(rest); v
}

#[derive(PartialEq, Clone, Copy)]
enum Fax { Mh, One, Two, G4 }
/// Fax data (CCITT T.4 and T.6) as packed rows, 1 = black. Rows after a fault repeat the last good one, as fax machines do.
fn fax_rows(b: &[u8], w: usize, h: usize, kind: Fax) -> Vec<u8> {
    let padded = [b, &[0; 8]].concat(); let mut r = slice_reader(&padded); let stride = w.div_ceil(8); let mut out = vec![0u8; stride * h]; let mut refl: Vec<usize> = vec![]; let mut done = 0;
    fn run(r: &mut impl BitReader, black: bool) -> Option<usize> { let mut n = 0usize; loop { let v = if black { maps::black::decode(r) } else { maps::white::decode(r) }? as usize; n += v; if v < 64 { return Some(n); } if n > 1 << 20 { return None; } } }
    // the line end mark: eleven or more zeros, then a one
    fn eol(r: &mut impl BitReader) -> bool { if r.peek(11) != Some(0) { return false; } while r.peek(1) == Some(0) { if r.consume(1).is_err() { return false; } } let ok = r.peek(1) == Some(1); let _ = r.consume(1); ok }
    fn find_eol(r: &mut impl BitReader) -> bool { while let Some(v) = r.peek(12) { if v == 1 { let _ = r.consume(12); return true; } if r.consume(1).is_err() { return false; } } false }
    for y in 0..h {
        let mut two = kind == Fax::G4; if kind == Fax::Mh { let k = r.bits_to_byte_boundary(); if k > 0 && y > 0 { let _ = r.consume(k); } } if matches!(kind, Fax::One | Fax::Two) { let mut n = 0; while eol(&mut r) { n += 1; if kind == Fax::Two { two = r.peek(1) == Some(0); let _ = r.consume(1); } if n > 5 { break; } } if n > 5 { break; } }
        let mut cur: Vec<usize> = vec![]; let mut a0 = 0usize; let mut black = false; let mut ok = true; let mut start = true;
        while a0 < w {
            if !two { let Some(n) = run(&mut r, black) else { ok = false; break }; a0 += n; cur.push(a0.min(w)); black = !black; continue; }
            // b1: the first change on the line above that is right of a0 and to the other colour
            let k = refl.iter().enumerate().position(|(i, &x)| (x > a0 || (start && x == 0)) && (i % 2 == 1) == black).unwrap_or(refl.len()); let b1 = refl.get(k).copied().unwrap_or(w); let b2 = refl.get(k + 1).copied().unwrap_or(w);
            match maps::mode::decode(&mut r) { Some(maps::Mode::Pass) => a0 = b2, Some(maps::Mode::Vertical(d)) => { let a1 = b1 as isize + d as isize; if a1 < a0 as isize || a1 > w as isize { ok = false; break; } a0 = a1 as usize; cur.push(a0); black = !black; } Some(maps::Mode::Horizontal) => { let (Some(p), Some(q)) = (run(&mut r, black), run(&mut r, !black)) else { ok = false; break }; let a1 = (a0 + p).min(w); a0 = (a1 + q).min(w); cur.push(a1); cur.push(a0); } _ => { ok = false; break; } } start = false;
        }
        if ok { refl = cur; } else if kind == Fax::G4 || kind == Fax::Mh || !find_eol(&mut r) { break; } else if kind == Fax::Two { let _ = r.consume(1); }
        done += 1; let line = &mut out[y * stride..(y + 1) * stride]; let mut i = 0; while i < refl.len() { let (a, z) = (refl[i].min(w), refl.get(i + 1).copied().unwrap_or(w).min(w)); for x in a..z { line[x / 8] |= 0x80 >> (x % 8); } i += 2; }
    }
    if done == 0 { vec![] } else { out }
}
/// Pack rows (1 = black) as CCITT Group 4. None when the picture is too wide for the format.
pub fn g4(bits: &[u8], w: u32, h: u32) -> Option<Vec<u8>> {
    if w == 0 || w >= 65535 { return None; } let stride = (w as usize).div_ceil(8); let mut e = fax::encoder::Encoder::new(VecWriter::new()); for y in 0..h as usize { let r = &bits[y * stride..(y + 1) * stride]; let _ = e.encode_line((0..w as usize).map(|x| if r[x / 8] >> (7 - x % 8) & 1 == 1 { Color::Black } else { Color::White }), w as u16); }
    let mut v = e.finish().ok()?; let _ = &mut v as &mut dyn BitWriter<Error = std::convert::Infallible>; Some(v.finish())
}

/* ---------- writing ---------- */
#[derive(Clone, Copy, PartialEq)]
pub enum Mode { Rgb, Gray, /** black and white, PackBits */ Bw, /** black and white, fax Group 4 */ G4 }
fn pack_bits(src: &[u8], out: &mut Vec<u8>) { let mut i = 0; let n = src.len(); while i < n { let mut run = 1; while i + run < n && run < 128 && src[i + run] == src[i] { run += 1; } if run > 1 { out.push((257 - run) as u8); out.push(src[i]); i += run; continue; } let mut j = i + 1; while j < n && j - i < 128 && !(j + 1 < n && src[j] == src[j + 1]) { j += 1; } out.push((j - i - 1) as u8); out.extend_from_slice(&src[i..j]); i = j; } }
/// Black where a pixel is darker than `cut`.
pub fn threshold(g: &GrayImage, cut: u8) -> Vec<u8> { let (w, h) = (g.width() as usize, g.height() as usize); let s = w.div_ceil(8); let mut o = vec![0; s * h]; for (y, r) in g.as_raw().chunks(w).enumerate() { for (x, v) in r.iter().enumerate() { if *v < cut { o[y * s + x / 8] |= 0x80 >> (x % 8); } } } o }
/// Lay a see-through picture on white.
pub fn on_white(im: DynamicImage) -> RgbImage { if !im.color().has_alpha() { return im.into_rgb8(); } let a = im.into_rgba8(); let (w, h) = a.dimensions(); let px = a.into_raw().chunks_exact(4).flat_map(|p| { let k = p[3] as u32; [0, 1, 2].map(|i| ((p[i] as u32 * k + 255 * (255 - k) + 127) / 255) as u8) }).collect(); RgbImage::from_raw(w, h, px).unwrap() }
pub fn gray(im: &RgbImage) -> GrayImage { GrayImage::from_raw(im.width(), im.height(), im.as_raw().chunks_exact(3).map(|p| ((p[0] as u32 * 299 + p[1] as u32 * 587 + p[2] as u32 * 114 + 500) / 1000) as u8).collect()).unwrap() }
pub struct Writer { out: Vec<u8>, mode: Mode, compress: bool, dpi: u32, total: usize, n: usize, link: usize }
impl Writer {
    pub fn new(mode: Mode, compress: bool, dpi: u32, total: usize) -> Self { Writer { out: vec![b'I', b'I', 42, 0, 0, 0, 0, 0], mode, compress, dpi, total, n: 0, link: 4 } }
    pub fn add(&mut self, im: RgbImage) -> Result<()> {
        let (w, h) = im.dimensions(); let (spp, bps, comp, data) = match self.mode {
            Mode::Rgb | Mode::Gray => { let (spp, raw) = if self.mode == Mode::Rgb { (3, im.into_raw()) } else { (1, gray(&im).into_raw()) }; if self.compress { use std::io::Write; let mut e = flate2::write::ZlibEncoder::new(vec![], flate2::Compression::new(6)); let row = w as usize * spp; let mut buf = vec![0; row]; for r in raw.chunks(row) { buf[..spp].copy_from_slice(&r[..spp]); for i in spp..row { buf[i] = r[i].wrapping_sub(r[i - spp]); } e.write_all(&buf)?; } (spp, 8, 8u32, e.finish()?) } else { (spp, 8, 1, raw) } }
            Mode::Bw | Mode::G4 => { let b = threshold(&gray(&im), 160); if !self.compress { (1, 1, 1, b) } else { match (self.mode == Mode::G4).then(|| g4(&b, w, h)).flatten() { Some(d) => (1, 1, 4, d), None => { let mut o = vec![]; for r in b.chunks((w as usize).div_ceil(8)) { pack_bits(r, &mut o); } (1, 1, 32773, o) } } } } };
        if self.out.len() as u64 + data.len() as u64 + 1000 > u32::MAX as u64 { bail!("That would make a TIFF bigger than 4 GB, which the format can't hold. Use a lower resolution, fewer pages or one file per page."); }
        let at = self.push(&data); let bits = if spp == 3 { self.push(&[8, 0, 8, 0, 8, 0]) } else { bps }; let mut res = vec![]; for v in [self.dpi, 1, self.dpi, 1] { res.extend(v.to_le_bytes()); } let res = self.push(&res);
        let mut tags: Vec<(u16, u16, u32, u32)> = vec![(256, 4, 1, w), (257, 4, 1, h), (258, 3, spp as u32, bits), (259, 3, 1, comp), (262, 3, 1, if spp == 3 { 2 } else if bps == 1 { 0 } else { 1 }), (273, 4, 1, at), (277, 3, 1, spp as u32), (278, 4, 1, h), (279, 4, 1, data.len() as u32), (282, 5, 1, res), (283, 5, 1, res + 8), (284, 3, 1, 1)]; if comp == 4 { tags.push((293, 4, 1, 0)); } tags.push((296, 3, 1, 2)); tags.push((297, 3, 2, (self.n as u32 & 0xffff) | (self.total as u32 & 0xffff) << 16)); if comp == 8 { tags.push((317, 3, 1, 2)); }
        let sw = self.push(b"Offgrid\0"); let i = tags.iter().position(|t| t.0 > 305).unwrap_or(tags.len()); tags.insert(i, (305, 2, 8, sw)); let mut ifd = (tags.len() as u16).to_le_bytes().to_vec(); for (t, ty, n, v) in &tags { ifd.extend(t.to_le_bytes()); ifd.extend(ty.to_le_bytes()); ifd.extend(n.to_le_bytes()); ifd.extend(v.to_le_bytes()); } ifd.extend([0; 4]); let len = ifd.len(); let at = self.push(&ifd);
        self.out[self.link..self.link + 4].copy_from_slice(&at.to_le_bytes()); self.link = at as usize + len - 4; self.n += 1; Ok(())
    }
    fn push(&mut self, b: &[u8]) -> u32 { let at = self.out.len(); self.out.extend_from_slice(b); if self.out.len() % 2 == 1 { self.out.push(0); } at as u32 }
    pub fn done(self) -> Vec<u8> { self.out }
}
