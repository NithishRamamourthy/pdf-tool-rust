//! Photos of paper: find the page, straighten it and clean it up.
use crate::{clean::otsu, draw, draw::lum};
use image::RgbaImage;
use rayon::prelude::*;

type Pt = [f64; 2];
/// The largest bright area's four corners (top left, top right, bottom right, bottom left), or the whole photo when no page stands out.
pub fn corners(img: &RgbaImage) -> [Pt; 4] {
    let (w0, h0) = (img.width() as f64, img.height() as f64); let t = draw::fit_in(img.clone(), 400); let (w, h) = (t.width() as usize, t.height() as usize); let s = w as f64 / w0; let g: Vec<u8> = t.chunks_exact(4).map(|p| lum(p[0] as f64, p[1] as f64, p[2] as f64) as u8).collect(); let mut hist = [0u32; 256]; for v in &g { hist[*v as usize] += 1; } let th = otsu(&hist) as u8;
    let mut lab = vec![-1i32; w * h]; let (mut best, mut id) = ((0usize, -1), 0); let mut q = Vec::new();
    for i in 0..w * h { if g[i] <= th || lab[i] >= 0 { continue; } q.clear(); q.push(i); lab[i] = id; let mut n = 0; while n < q.len() { let p = q[n]; n += 1; let x = p % w; let mut go = |k: usize| if lab[k] < 0 && g[k] > th { lab[k] = id; q.push(k); }; if x + 1 < w { go(p + 1); } if x > 0 { go(p - 1); } if p + w < w * h { go(p + w); } if p >= w { go(p - w); } } if n > best.0 { best = (n, id); } id += 1; }
    if (best.0 as f64) < (w * h) as f64 * 0.15 || best.0 as f64 > (w * h) as f64 * 0.985 { return [[0.0, 0.0], [w0, 0.0], [w0, h0], [0.0, h0]]; }
    let mut c = [(0i64, 0i64, i64::MAX), (0, 0, i64::MIN), (0, 0, i64::MIN), (0, 0, i64::MAX)]; for (i, l) in lab.iter().enumerate() { if *l != best.1 { continue; } let (x, y) = ((i % w) as i64, (i / w) as i64); if x + y < c[0].2 { c[0] = (x, y, x + y); } if x + y > c[2].2 { c[2] = (x, y, x + y); } if x - y > c[1].2 { c[1] = (x, y, x - y); } if x - y < c[3].2 { c[3] = (x, y, x - y); } }
    c.map(|(x, y, _)| [(x as f64 + 0.5) / s, (y as f64 + 0.5) / s])
}
const MAXW: f64 = 2200.0;
/// Pull the four corners out to a straight page. `aspect` is height ÷ width of the paper size, or 0.
pub fn warp(img: &RgbaImage, c: &[Pt; 4], aspect: f64) -> RgbaImage {
    let d = |a: Pt, b: Pt| (a[0] - b[0]).hypot(a[1] - b[1]); let [tl, tr, br, bl] = *c; let (mut w, mut h) = (d(tl, tr).max(d(bl, br)).round(), d(tl, bl).max(d(tr, br)).round());
    if aspect > 0.0 { let a = if w > h { 1.0 / aspect } else { aspect }; h = h.max(w * a).round(); w = (h / a).round(); } let k = (MAXW / w.max(h)).min(1.0); let (w, h) = ((w * k).round().max(8.0), (h * k).round().max(8.0));
    // The projective transform from the unit square to the four corners.
    let (dx1, dx2, dy1, dy2, sx, sy) = (tr[0] - br[0], bl[0] - br[0], tr[1] - br[1], bl[1] - br[1], tl[0] - tr[0] + br[0] - bl[0], tl[1] - tr[1] + br[1] - bl[1]); let den = dx1 * dy2 - dx2 * dy1; let (g, i) = if (sx != 0.0 || sy != 0.0) && den.abs() > 1e-9 { ((sx * dy2 - dx2 * sy) / den, (dx1 * sy - sx * dy1) / den) } else { (0.0, 0.0) };
    let m = [tr[0] - tl[0] + g * tr[0], bl[0] - tl[0] + i * bl[0], tl[0], tr[1] - tl[1] + g * tr[1], bl[1] - tl[1] + i * bl[1], tl[1]]; let (iw, ih) = (img.width() as usize, img.height() as usize); let px = img.as_raw(); let mut o = RgbaImage::new(w as u32, h as u32);
    o.par_chunks_mut(w as usize * 4).enumerate().for_each(|(y, row)| { let v = (y as f64 + 0.5) / h; for (x, p) in row.chunks_exact_mut(4).enumerate() { let u = (x as f64 + 0.5) / w; let z = g * u + i * v + 1.0; let fx = ((m[0] * u + m[1] * v + m[2]) / z - 0.5).max(0.0).min(iw as f64 - 1.001).max(0.0); let fy = ((m[3] * u + m[4] * v + m[5]) / z - 0.5).max(0.0).min(ih as f64 - 1.001).max(0.0);
        let (x0, y0) = (fx as usize, fy as usize); let (x1, y1) = ((x0 + 1).min(iw - 1), (y0 + 1).min(ih - 1)); let (a, b) = (fx - x0 as f64, fy - y0 as f64); for c in 0..3 { let s = |x: usize, y: usize| px[(y * iw + x) * 4 + c] as f64; p[c] = draw::u8c((s(x0, y0) * (1.0 - a) + s(x1, y0) * a) * (1.0 - b) + (s(x0, y1) * (1.0 - a) + s(x1, y1) * a) * b); } p[3] = 255; } }); o
}
/// Even out the light, then colour, grey or black and white.
pub fn enhance(img: &mut RgbaImage, mode: &str) {
    if mode == "original" { return; } let (w, h) = img.dimensions(); let small = draw::resize(img, ((w as f64 / 24.0).round() as u32).max(8), ((h as f64 / 24.0).round() as u32).max(8)); let bg = draw::resize(&draw::blur(&small, 2.0), w, h); let (gray, bw) = (mode == "gray", mode == "bw"); let u = |v: f64| draw::u8c(v) as f64;
    img.par_chunks_exact_mut(4).zip(bg.par_chunks_exact(4)).for_each(|(d, b)| { let c = [0, 1, 2].map(|k| u((d[k] as f64 / (b[k] as f64 * 1.04).max(40.0) * 255.0).min(255.0))); if gray || bw { let v = lum(c[0], c[1], c[2]); d[..3].fill(if bw { if v < 175.0 { 0 } else { 255 } } else { draw::u8c((v - 30.0) * 1.15) }); } else { for k in 0..3 { d[k] = draw::u8c((c[k] - 20.0) * 1.1); } } });
}
