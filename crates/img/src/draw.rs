//! Drawing on pixels: resizing, turning, corners, frames, blur and putting one picture on another.
use fast_image_resize as fir;
use image::RgbaImage;
use og_core::*;
use rayon::prelude::*;

pub type Rgb = [u8; 3];
/// Round and clamp as a browser canvas does.
#[inline(always)] pub fn u8c(v: f64) -> u8 { v.clamp(0.0, 255.0).round_ties_even() as u8 }
#[inline(always)] fn u8f(v: f32) -> u8 { (v + 0.5).clamp(0.0, 255.0) as u8 }
#[inline(always)] pub fn lum(r: f64, g: f64, b: f64) -> f64 { 0.299 * r + 0.587 * g + 0.114 * b }
pub fn hex(s: &str) -> Rgb { let t = s.trim_start_matches('#'); let t = if t.len() == 3 { t.chars().flat_map(|c| [c, c]).collect() } else { t.to_string() }; let n = u32::from_str_radix(t.get(..6).unwrap_or("0"), 16).unwrap_or(0); [(n >> 16) as u8, (n >> 8) as u8, n as u8] }
pub fn filled(w: u32, h: u32, bg: Option<Rgb>) -> RgbaImage { let mut i = RgbaImage::new(w, h); if let Some(c) = bg { i.par_chunks_exact_mut(4).for_each(|p| p.copy_from_slice(&[c[0], c[1], c[2], 255])); } i }
pub fn flatten(img: &RgbaImage, bg: Rgb) -> RgbaImage { let mut o = img.clone(); flatten_in(&mut o, bg); o }
pub fn flatten_in(img: &mut RgbaImage, bg: Rgb) { img.par_chunks_exact_mut(4).for_each(|p| if p[3] < 255 { let a = p[3] as u32; for k in 0..3 { p[k] = ((p[k] as u32 * a + bg[k] as u32 * (255 - a) + 127) / 255) as u8; } p[3] = 255; }); }

/// Put colour `s` with opacity `a` (0 to 1) on top of pixel `d`.
#[inline(always)] pub fn over(d: &mut [u8], s: [f32; 3], a: f32) {
    if a <= 0.0 { return; } if d[3] == 255 { for k in 0..3 { d[k] = u8f(d[k] as f32 + (s[k] - d[k] as f32) * a); } return; }
    let da = d[3] as f32 / 255.0; let oa = a + da * (1.0 - a); for k in 0..3 { d[k] = u8f((s[k] * a + d[k] as f32 * da * (1.0 - a)) / oa); } d[3] = u8f(oa * 255.0);
}
/// Draw `src` at x, y (may hang over the edges).
pub fn put(dst: &mut RgbaImage, src: &RgbaImage, x: i64, y: i64) {
    let (dw, dh, sw, sh) = (dst.width() as i64, dst.height() as i64, src.width() as i64, src.height() as i64);
    let (x0, x1, y0, y1) = (x.max(0), (x + sw).min(dw), y.max(0), (y + sh).min(dh)); if x0 >= x1 || y0 >= y1 { return; } let sp = src.as_raw();
    let rows = &mut dst.as_flat_samples_mut().samples[(y0 * dw * 4) as usize..(y1 * dw * 4) as usize];
    rows.par_chunks_mut(dw as usize * 4).enumerate().for_each(|(i, row)| { let sy = (y0 + i as i64 - y) as usize; let s = &sp[(sy * sw as usize + (x0 - x) as usize) * 4..][..(x1 - x0) as usize * 4]; let d = &mut row[x0 as usize * 4..x1 as usize * 4];
        for (d, s) in d.chunks_exact_mut(4).zip(s.chunks_exact(4)) { match s[3] { 255 => d.copy_from_slice(s), 0 => {} a => over(d, [s[0] as f32, s[1] as f32, s[2] as f32], a as f32 / 255.0) } } });
}
/// Lay a colour over every pixel, as strong as `cov(x, y)` says at the pixel's middle.
pub fn paint(img: &mut RgbaImage, c: Rgb, cov: impl Fn(f32, f32) -> f32 + Sync) { let w = img.width() as usize * 4; let s = [c[0] as f32, c[1] as f32, c[2] as f32]; img.par_chunks_mut(w).enumerate().for_each(|(y, row)| for (x, p) in row.chunks_exact_mut(4).enumerate() { over(p, s, cov(x as f32 + 0.5, y as f32 + 0.5)); }); }
/// Keep the picture only where `cov` is 1.
pub fn mask(img: &mut RgbaImage, cov: impl Fn(f32, f32) -> f32 + Sync) { let w = img.width() as usize * 4; img.par_chunks_mut(w).enumerate().for_each(|(y, row)| for (x, p) in row.chunks_exact_mut(4).enumerate() { let c = cov(x as f32 + 0.5, y as f32 + 0.5); if c < 1.0 { p[3] = u8f(p[3] as f32 * c.max(0.0)); } }); }
/// Signed distance to a rounded rectangle: negative inside.
pub fn rrect(px: f32, py: f32, x: f32, y: f32, w: f32, h: f32, r: f32) -> f32 { let r = r.clamp(0.0, w.min(h) / 2.0); let (qx, qy) = ((px - x - w / 2.0).abs() - w / 2.0 + r, (py - y - h / 2.0).abs() - h / 2.0 + r); qx.max(0.0).hypot(qy.max(0.0)) + qx.max(qy).min(0.0) - r }
#[inline(always)] pub fn cover(sd: f32) -> f32 { (0.5 - sd).clamp(0.0, 1.0) }
/// Distance to an ellipse centred in a w × h box, close enough for a smooth edge.
pub fn ellipse(px: f32, py: f32, w: f32, h: f32) -> f32 { let (a, b, x, y) = (w / 2.0, h / 2.0, px - w / 2.0, py - h / 2.0); let f = (x / a).hypot(y / b); if f < 1e-4 { return -a.min(b); } let g = (x / (a * a * f)).hypot(y / (b * b * f)); (f - 1.0) / g }

pub fn resize(img: &RgbaImage, w: u32, h: u32) -> RgbaImage { let (sw, sh) = img.dimensions(); resize_part(img, 0.0, 0.0, sw as f64, sh as f64, w, h) }
/// Scale a part of the picture to w × h: Lanczos when shrinking, a softer cubic when enlarging.
pub fn resize_part(img: &RgbaImage, x: f64, y: f64, pw: f64, ph: f64, w: u32, h: u32) -> RgbaImage {
    let (sw, sh) = img.dimensions(); let (w, h) = (w.max(1), h.max(1)); let x = x.clamp(0.0, sw as f64 - 1.0); let y = y.clamp(0.0, sh as f64 - 1.0); let pw = pw.min(sw as f64 - x).max(1e-3); let ph = ph.min(sh as f64 - y).max(1e-3);
    if (w, h) == (sw, sh) && pw == sw as f64 && ph == sh as f64 { return img.clone(); }
    if pw == w as f64 && ph == h as f64 && x.fract() == 0.0 && y.fract() == 0.0 { return image::imageops::crop_imm(img, x as u32, y as u32, w, h).to_image(); }
    let f = if w as f64 > pw || h as f64 > ph { fir::FilterType::CatmullRom } else { fir::FilterType::Lanczos3 };
    let src = fir::images::ImageRef::new(sw, sh, img.as_raw(), fir::PixelType::U8x4).unwrap(); let mut dst = fir::images::Image::new(w, h, fir::PixelType::U8x4);
    let see = !crate::enc::opaque(img); fir::Resizer::new().resize(&src, &mut dst, &fir::ResizeOptions::new().resize_alg(fir::ResizeAlg::Convolution(f)).crop(x, y, pw, ph).use_alpha(see)).expect("resize"); RgbaImage::from_raw(w, h, dst.into_vec()).unwrap()
}
pub fn fit_in(img: RgbaImage, max: u32) -> RgbaImage { let (w, h) = img.dimensions(); let m = w.max(h); if max == 0 || m <= max { return img; } let k = max as f64 / m as f64; resize(&img, (w as f64 * k).round() as u32, (h as f64 * k).round() as u32) }

/// Turn by any angle (clockwise) after flipping. Right angles keep every pixel.
pub fn rotate(img: RgbaImage, deg: f64, fh: bool, fv: bool, bg: Option<Rgb>) -> Result<RgbaImage> {
    use image::imageops as op; let mut img = img; let d = deg.rem_euclid(360.0);
    if d % 90.0 == 0.0 { if fh { op::flip_horizontal_in_place(&mut img); } if fv { op::flip_vertical_in_place(&mut img); } let mut o = match d as u32 { 90 => op::rotate90(&img), 180 => { op::rotate180_in_place(&mut img); img } 270 => op::rotate270(&img), _ => img }; if let Some(c) = bg { flatten_in(&mut o, c); } return Ok(o); }
    let (w, h) = (img.width() as f64, img.height() as f64); let (sn, cs) = d.to_radians().sin_cos(); let (ow, oh) = ((w * cs.abs() + h * sn.abs()).round().max(1.0), (w * sn.abs() + h * cs.abs()).round().max(1.0)); crate::dec::check_size(ow, oh)?;
    let mut out = RgbaImage::new(ow as u32, oh as u32); let px = img.as_raw(); let (iw, ih) = (w as i64, h as i64);
    out.par_chunks_mut(ow as usize * 4).enumerate().for_each(|(y, row)| { let dy = y as f64 + 0.5 - oh / 2.0; for (x, p) in row.chunks_exact_mut(4).enumerate() { let dx = x as f64 + 0.5 - ow / 2.0;
        let (mut u, mut v) = (dx * cs + dy * sn, -dx * sn + dy * cs); if fh { u = -u; } if fv { v = -v; } u += w / 2.0 - 0.5; v += h / 2.0 - 0.5; let (x0, y0) = (u.floor(), v.floor()); if x0 < -1.0 || y0 < -1.0 || x0 >= w || y0 >= h { continue; }
        let (fx, fy) = ((u - x0) as f32, (v - y0) as f32); let mut s = [0f32; 4]; for (ox, oy, k) in [(0, 0, (1.0 - fx) * (1.0 - fy)), (1, 0, fx * (1.0 - fy)), (0, 1, (1.0 - fx) * fy), (1, 1, fx * fy)] { let (sx, sy) = (x0 as i64 + ox, y0 as i64 + oy); if sx < 0 || sy < 0 || sx >= iw || sy >= ih { continue; } let i = (sy * iw + sx) as usize * 4; let a = px[i + 3] as f32 * k; for c in 0..3 { s[c] += px[i + c] as f32 * a; } s[3] += a; }
        if s[3] > 0.0 { for c in 0..3 { p[c] = u8f(s[c] / s[3]); } p[3] = u8f(s[3]); } } });
    if let Some(c) = bg { flatten_in(&mut out, c); } Ok(out)
}
/// Where a w × h piece goes on a W × H sheet: "c", "tl", "t", "r" and so on, `m` from the edge.
pub fn place(p: &str, bw: f64, bh: f64, w: f64, h: f64, m: f64) -> (f64, f64) { (if p.contains('l') { m } else if p.contains('r') { bw - w - m } else { (bw - w) / 2.0 }, if p.starts_with('t') { m } else if p.starts_with('b') { bh - h - m } else { (bh - h) / 2.0 }) }

pub struct Square { pub size: u32, pub pad: f64, pub bg: Option<Rgb>, pub radius: f64, pub cover: bool, pub circle: bool }
impl Default for Square { fn default() -> Self { Square { size: 16, pad: 0.0, bg: None, radius: 0.0, cover: false, circle: false } } }
/// One icon: the picture fitted in a square, with padding, background and corners.
pub fn square(src: &RgbaImage, s: &Square) -> RgbaImage {
    let z = s.size as f64; let mut o = filled(s.size, s.size, s.bg); let inner = z * (1.0 - s.pad / 50.0); let (sw, sh) = (src.width() as f64, src.height() as f64); let (kx, ky) = (inner / sw, inner / sh); let k = if s.cover { kx.max(ky) } else { kx.min(ky) };
    if s.cover { let (pw, ph) = ((inner / k).min(sw), (inner / k).min(sh)); let n = (inner.round() as u32).max(1); let t = resize_part(src, (sw - pw) / 2.0, (sh - ph) / 2.0, pw, ph, n, n); let at = ((z - n as f64) / 2.0).floor() as i64; put(&mut o, &t, at, at); }
    else { let (w, h) = ((sw * k).round().max(1.0), (sh * k).round().max(1.0)); let t = resize(src, w as u32, h as u32); put(&mut o, &t, ((z - w) / 2.0).round() as i64, ((z - h) / 2.0).round() as i64); }
    let zf = z as f32; if s.circle { mask(&mut o, |x, y| cover(ellipse(x, y, zf, zf))); } else if s.radius > 0.0 { let r = (z * s.radius / 100.0) as f32; mask(&mut o, |x, y| cover(rrect(x, y, 0.0, 0.0, zf, zf, r))); } o
}

/// Gaussian blur. Edge pixels are repeated outwards, so the border doesn't fade or darken.
pub fn blur(img: &RgbaImage, sigma: f64) -> RgbaImage {
    if sigma <= 0.0 { return img.clone(); } let see = !crate::enc::opaque(img); let (w, h) = img.dimensions(); let mut buf = img.as_raw().clone();
    if see { buf.par_chunks_exact_mut(4).for_each(|p| { let a = p[3] as u32; for v in &mut p[..3] { *v = ((*v as u32 * a + 127) / 255) as u8; } }); }
    let mut out = if sigma < 9.0 { gauss(&buf, w as usize, h as usize, sigma) } else { // shrink, blur a little, enlarge: the same result for a fraction of the work
        let f = (sigma / 4.0).floor(); let (sw, sh) = ((w as f64 / f).ceil() as usize, (h as f64 / f).ceil() as usize); let fi = f as usize; let (wu, hu) = (w as usize, h as usize); let mut small = vec![0u8; sw * sh * 4];
        small.par_chunks_mut(sw * 4).enumerate().for_each(|(y, row)| for (x, p) in row.chunks_exact_mut(4).enumerate() { let mut s = [0u32; 4]; for yy in y * fi..(y + 1) * fi { let yy = yy.min(hu - 1); for xx in x * fi..(x + 1) * fi { let i = (yy * wu + xx.min(wu - 1)) * 4; for c in 0..4 { s[c] += buf[i + c] as u32; } } } let n = (fi * fi) as u32; for c in 0..4 { p[c] = ((s[c] + n / 2) / n) as u8; } });
        let rest = ((sigma * sigma - (f * f - 1.0) / 12.0 - f * f / 6.0).max(0.25)).sqrt() / f; let small = gauss_f(&small, sw, sh, rest); let mut out = vec![0u8; buf.len()];
        let at = |v: usize, n: usize| { let p = ((v as f32 + 0.5) / f as f32 - 0.5).clamp(0.0, n as f32 - 1.0); let i = p as usize; (i, (i + 1).min(n - 1), p - i as f32) }; let xs: Vec<_> = (0..wu).map(|x| at(x, sw)).collect();
        out.par_chunks_mut(wu * 4).enumerate().for_each(|(y, row)| { let (y0, y1, fy) = at(y, sh); for (p, &(x0, x1, fx)) in row.chunks_exact_mut(4).zip(&xs) { for c in 0..4 { let g = |x: usize, y: usize| small[(y * sw + x) * 4 + c]; let a = g(x0, y0) + (g(x1, y0) - g(x0, y0)) * fx; let b = g(x0, y1) + (g(x1, y1) - g(x0, y1)) * fx; p[c] = u8f(a + (b - a) * fy); } } }); out };
    if see { out.par_chunks_exact_mut(4).for_each(|p| { let a = p[3] as f32; if a > 0.0 { for v in &mut p[..3] { *v = u8f(*v as f32 * 255.0 / a); } } }); } RgbaImage::from_raw(w, h, out).unwrap()
}
fn kernel(sigma: f64) -> Vec<f32> { let r = (sigma * 3.0).ceil().max(1.0) as i64; let k: Vec<f64> = (-r..=r).map(|i| (-(i * i) as f64 / (2.0 * sigma * sigma)).exp()).collect(); let s: f64 = k.iter().sum(); k.iter().map(|v| (v / s) as f32).collect() }
fn gauss(b: &[u8], w: usize, h: usize, sigma: f64) -> Vec<u8> { let k = kernel(sigma); let t = across(b, w, &k); let mut o = vec![0u8; b.len()]; down(&t, w, h, &k, &mut o, |v| u8f(v / 256.0)); o }
fn gauss_f(b: &[u8], w: usize, h: usize, sigma: f64) -> Vec<f32> { let k = kernel(sigma); let t = across(b, w, &k); let mut o = vec![0f32; b.len()]; down(&t, w, h, &k, &mut o, |v| v / 256.0); o }
fn across(b: &[u8], w: usize, k: &[f32]) -> Vec<u16> {
    let r = k.len() / 2; let mut o = vec![0u16; b.len()];
    o.par_chunks_mut(w * 4).zip(b.par_chunks(w * 4)).for_each_init(|| vec![0f32; (w + 2 * r) * 4], |pad, (out, src)| { for x in 0..w + 2 * r { let i = x.saturating_sub(r).min(w - 1) * 4; for c in 0..4 { pad[x * 4 + c] = src[i + c] as f32 * 256.0; } }
        for (x, p) in out.chunks_exact_mut(4).enumerate() { let mut s = [0f32; 4]; for (v, k) in pad[x * 4..(x + 2 * r + 1) * 4].chunks_exact(4).zip(k) { for c in 0..4 { s[c] += v[c] * k; } } for c in 0..4 { p[c] = (s[c] + 0.5) as u16; } } }); o
}
fn down<T: Send>(t: &[u16], w: usize, h: usize, k: &[f32], o: &mut [T], fin: impl Fn(f32) -> T + Sync) {
    let r = k.len() / 2; o.par_chunks_mut(w * 4).enumerate().for_each_init(|| vec![0f32; w * 4], |acc, (y, out)| { acc.fill(0.0); for (i, k) in k.iter().enumerate() { let yy = (y + i).saturating_sub(r).min(h - 1); for (a, v) in acc.iter_mut().zip(&t[yy * w * 4..(yy + 1) * w * 4]) { *a += *v as f32 * k; } } for (d, a) in out.iter_mut().zip(acc.iter()) { *d = fin(*a); } });
}
