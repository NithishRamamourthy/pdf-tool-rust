//! Hiding, removing and lifting parts of a picture.
use crate::draw::{self, hex, lum};
use crate::fx;
use image::{imageops::crop_imm, RgbaImage};
use rayon::prelude::*;

#[derive(serde::Deserialize, Clone)] pub struct Rect { pub x: f64, pub y: f64, pub w: f64, pub h: f64, #[serde(default)] pub kind: String, #[serde(default)] pub amt: f64 }
/// One covered area as its own picture, and where it goes. Always worked out from the original, so areas don't pile up.
pub fn cover(src: &RgbaImage, r: &Rect) -> Option<(RgbaImage, i64, i64)> {
    let (sw, sh) = (src.width() as f64, src.height() as f64); let (x0, y0) = (r.x.max(0.0).round(), r.y.max(0.0).round()); let (x1, y1) = ((r.x + r.w).min(sw).round(), (r.y + r.h).min(sh).round()); if x1 - x0 < 1.0 || y1 - y0 < 1.0 { return None; } let (w, h) = ((x1 - x0) as u32, (y1 - y0) as u32);
    let out = match r.kind.as_str() {
        "black" => draw::filled(w, h, Some([0, 0, 0])), "white" => draw::filled(w, h, Some([255, 255, 255])),
        "pixelate" => fx::pixelate(&crop_imm(src, x0 as u32, y0 as u32, w, h).to_image(), r.amt.round().max(2.0) as usize, false),
        _ => { let pad = (r.amt * 3.0).ceil(); let (a, b) = ((x0 - pad).max(0.0), (y0 - pad).max(0.0)); let (c, d) = ((x1 + pad).min(sw), (y1 + pad).min(sh)); let part = crop_imm(src, a as u32, b as u32, (c - a) as u32, (d - b) as u32).to_image(); crop_imm(&draw::blur(&part, r.amt.max(1.0)), (x0 - a) as u32, (y0 - b) as u32, w, h).to_image() }
    }; Some((out, x0 as i64, y0 as i64))
}
/// Fill the painted pixels (1 in `mask`) from the edge inwards, then smooth the filled part a little. `d` and `mask` are w × h.
pub fn inpaint(d: &mut [u8], mask: &[u8], w: usize, h: usize) {
    let mut m = mask.to_vec(); const N: [(i64, i64, f64); 8] = [(-1, 0, 1.0), (1, 0, 1.0), (0, -1, 1.0), (0, 1, 1.0), (-1, -1, 0.7), (1, 1, 0.7), (-1, 1, 0.7), (1, -1, 0.7)]; let mut todo: Vec<usize> = (0..m.len()).filter(|i| m[*i] != 0).collect(); let all = todo.clone();
    for _ in 0..4000 { if todo.is_empty() { break; } let fill: Vec<(usize, [u8; 3])> = todo.par_iter().filter_map(|&i| { let (x, y) = ((i % w) as i64, (i / w) as i64); let mut s = [0f64; 3]; let mut n = 0.0; for (dx, dy, k) in N { let (a, b) = (x + dx, y + dy); if a < 0 || b < 0 || a >= w as i64 || b >= h as i64 { continue; } let j = b as usize * w + a as usize; if m[j] != 0 { continue; } for c in 0..3 { s[c] += d[j * 4 + c] as f64 * k; } n += k; } (n >= 1.7).then(|| (i, s.map(|v| draw::u8c(v / n)))) }).collect();
        if fill.is_empty() { break; } for (i, c) in fill { d[i * 4..i * 4 + 3].copy_from_slice(&c); d[i * 4 + 3] = 255; m[i] = 0; } todo.retain(|i| m[*i] != 0); }
    for _ in 0..3 { for &i in &all { let (x, y) = (i % w, i / w); if x == 0 || y == 0 || x + 1 >= w || y + 1 >= h { continue; } for k in 0..3 { let g = |j: usize| d[j * 4 + k] as f64; let v = (g(i - 1) + g(i + 1) + g(i - w) + g(i + w) + g(i) * 2.0) / 6.0; d[i * 4 + k] = draw::u8c(v); } } }
}

#[derive(serde::Deserialize, Clone)] pub struct Bg { /** empty: take it from the edges */ #[serde(default)] pub key: String, pub tol: f64, pub feather: f64, #[serde(default)] pub despill: bool, #[serde(default)] pub chroma: bool, #[serde(default)] pub flood: bool, #[serde(default)] pub fill: Option<String> }
/// The usual colour along the four edges.
fn border_color(img: &RgbaImage) -> [u8; 3] { let (w, h) = img.dimensions(); let st = ((w + h) / 400).max(1) as usize; let mut c: [Vec<u8>; 3] = Default::default(); let mut add = |x, y| { let p = img.get_pixel(x, y); for k in 0..3 { c[k].push(p[k]); } }; for x in (0..w).step_by(st) { add(x, 0); add(x, h - 1); } for y in (0..h).step_by(st) { add(0, y); add(w - 1, y); } c.map(|mut v| { v.sort_unstable(); v[v.len() >> 1] }) }
pub fn remove_bg(img: &mut RgbaImage, o: &Bg) {
    let (w, h) = (img.width() as usize, img.height() as usize); let [kr, kg, kb] = if o.key.is_empty() { border_color(img) } else { hex(&o.key) }.map(|v| v as f64); let t0 = o.tol * 4.42; let t1 = t0 + o.feather * 2.2 + 0.001; let gk = kg >= kr && kg >= kb; let kd = if gk { kg - kr.max(kb) } else { kb - kr.max(kg) };
    let mut alpha: Vec<f32> = img.par_chunks_exact(4).map(|p| { let (r, g, b) = (p[0] as f64, p[1] as f64, p[2] as f64); let dist = if o.chroma { let dom = if gk { g - r.max(b) } else { b - r.max(g) }; (kd - dom).max(0.0) * 2.2 + if dom < 8.0 { 300.0 } else { 0.0 } } else { ((r - kr).powi(2) * 0.3 + (g - kg).powi(2) * 0.59 + (b - kb).powi(2) * 0.11).sqrt() * 1.7 }; if dist <= t0 { 0.0 } else if dist >= t1 { 1.0 } else { ((dist - t0) / (t1 - t0)) as f32 } }).collect();
    if o.flood { let mut seen = vec![false; w * h]; let mut st: Vec<usize> = (0..w).flat_map(|x| [x, (h - 1) * w + x]).chain((0..h).flat_map(|y| [y * w, y * w + w - 1])).collect(); while let Some(p) = st.pop() { if seen[p] || alpha[p] >= 1.0 { continue; } seen[p] = true; let x = p % w; if x > 0 { st.push(p - 1); } if x + 1 < w { st.push(p + 1); } if p >= w { st.push(p - w); } if p + w < w * h { st.push(p + w); } } alpha.par_iter_mut().zip(&seen).for_each(|(a, s)| if !s { *a = 1.0; }); }
    img.par_chunks_exact_mut(4).zip(&alpha).for_each(|(d, a)| { d[3] = (d[3] as f64 * *a as f64 + 0.5) as u8; if o.despill && o.chroma && *a > 0.0 { if gk { d[1] = d[1].min(d[0].max(d[2])); } else { d[2] = d[2].min(d[0].max(d[1])); } } });
    if let Some(c) = &o.fill { draw::flatten_in(img, hex(c)); }
}

pub fn otsu(hist: &[u32; 256]) -> u32 { let total: f64 = hist.iter().map(|v| *v as f64).sum(); let sum: f64 = hist.iter().enumerate().map(|(i, v)| i as f64 * *v as f64).sum(); let (mut sb, mut wb, mut best, mut th) = (0.0, 0.0, 0.0, 128); for (i, v) in hist.iter().enumerate() { wb += *v as f64; if wb == 0.0 { continue; } let wf = total - wb; if wf == 0.0 { break; } sb += i as f64 * *v as f64; let d = sb / wb - (sum - sb) / wf; let q = wb * wf * d * d; if q > best { best = q; th = i as u32; } } th }
#[derive(serde::Deserialize)] pub struct Sign { pub thresh: Option<f64>, pub soft: f64, pub ink: String, pub crop: bool }
/// Lift dark ink off light paper, shadows and all.
pub fn signature(src: &RgbaImage, s: &Sign) -> (RgbaImage, f64) {
    let (w, h) = (src.width() as usize, src.height() as usize); let l: Vec<f32> = src.par_chunks_exact(4).map(|p| lum(p[0] as f64, p[1] as f64, p[2] as f64) as f32).collect(); const B: usize = 32; let (bw, bh) = (w.div_ceil(B), h.div_ceil(B)); // how bright the paper is in each 32 px block
    let bg: Vec<f32> = (0..bw * bh).into_par_iter().map(|i| { let (bx, by) = (i % bw, i / bw); let mut v = vec![]; for y in (by * B..h.min(by * B + B)).step_by(2) { for x in (bx * B..w.min(bx * B + B)).step_by(2) { v.push(l[y * w + x]); } } v.sort_by(f32::total_cmp); let q = v[((v.len() as f64 * 0.9) as usize).min(v.len() - 1)]; if q == 0.0 { 255.0 } else { q } }).collect();
    let n: Vec<u8> = l.par_iter().enumerate().map(|(i, v)| draw::u8c((*v as f64 / (bg[(i / w / B) * bw + i % w / B] as f64).max(1.0) * 255.0).min(255.0))).collect(); let mut hist = [0u32; 256]; for v in &n { hist[*v as usize] += 1; }
    let th = s.thresh.unwrap_or_else(|| (otsu(&hist) as f64 + 10.0).min(220.0)); let ink = match s.ink.as_str() { "black" => Some([20, 20, 24]), "blue" => Some([16, 48, 150]), "navy" => Some([18, 30, 80]), _ => None };
    let mut out = src.clone(); out.par_chunks_exact_mut(4).zip(&n).for_each(|(d, v)| { let v = *v as f64; let a = if v <= th - s.soft { 255.0 } else if v >= th { 0.0 } else { (255.0 * (th - v) / s.soft).round() }; let c = ink.unwrap_or([d[0].saturating_sub(30), d[1].saturating_sub(30), d[2].saturating_sub(30)]); d[..3].copy_from_slice(&c); d[3] = if a < 10.0 { 0 } else { a as u8 }; });
    if s.crop { let (mut x0, mut y0, mut x1, mut y1) = (w, h, 0, 0); for (i, p) in out.chunks_exact(4).enumerate() { if p[3] > 0 { let (x, y) = (i % w, i / w); x0 = x0.min(x); x1 = x1.max(x); y0 = y0.min(y); y1 = y1.max(y); } } if x0 <= x1 && y0 <= y1 { let (a, b) = (x0.saturating_sub(12), y0.saturating_sub(12)); let (c, d) = ((x1 + 12).min(w), (y1 + 12).min(h)); out = crop_imm(&out, a as u32, b as u32, (c - a).max(1) as u32, (d - b).max(1) as u32).to_image(); } }
    (out, th)
}
