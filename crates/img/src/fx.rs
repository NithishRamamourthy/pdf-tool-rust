//! Every picture effect. The previews and the saved files both come from here, so they always match.
//! The sums are the ones the web version used, with the same rounding.
use crate::draw::{self, cover, hex, lum, over, u8c};
use image::RgbaImage;
use og_core::*;
use rayon::prelude::*;

pub struct P<'a>(pub &'a Value);
impl P<'_> {
    fn n(&self, k: &str, d: f64) -> f64 { match self.0.get(k) { Some(Value::String(s)) => s.parse().unwrap_or(d), Some(v) => v.as_f64().unwrap_or(d), None => d } }
    fn s<'b>(&'b self, k: &str, d: &'b str) -> &'b str { self.0.get(k).and_then(Value::as_str).unwrap_or(d) }
    fn b(&self, k: &str, d: bool) -> bool { self.0.get(k).and_then(Value::as_bool).unwrap_or(d) }
}
/// Run a list of [name, settings] steps. `amount` mixes the result with the original (0 to 1).
pub fn run(ctx: &Ctx, img: RgbaImage, steps: &[(String, Value)], amount: f64) -> Result<RgbaImage> {
    let orig = (amount < 1.0).then(|| img.clone()); let mut out = img; for (k, p) in steps { ctx.check()?; out = one(out, k, &P(p))?; }
    if let Some(o) = orig { let a = amount.clamp(0.0, 1.0) as f32; let top = out; out = o; out.par_chunks_exact_mut(4).zip(top.par_chunks_exact(4)).for_each(|(d, s)| if d[3] == 255 && s[3] == 255 { over(d, [s[0] as f32, s[1] as f32, s[2] as f32], a) } else { let (x, y) = (d[3] as f32 * (1.0 - a), s[3] as f32 * a); let t = x + y; if t > 0.0 { for c in 0..3 { d[c] = ((d[c] as f32 * x + s[c] as f32 * y) / t + 0.5) as u8; } } d[3] = (t + 0.5) as u8; }); } Ok(out)
}
fn each(img: &mut RgbaImage, f: impl Fn(&mut [u8]) + Sync + Send) { img.par_chunks_exact_mut(4).with_min_len(4096).for_each(f); }
fn rows(img: &mut RgbaImage, f: impl Fn(usize, &mut [u8]) + Sync) { let w = img.width() as usize * 4; img.par_chunks_mut(w).enumerate().for_each(|(y, r)| f(y, r)); }
/// new = old + (new - old) × amount
fn mix(img: &mut RgbaImage, amt: f64, f: impl Fn([f64; 3]) -> [u8; 3] + Sync + Send) { each(img, |d| { let o = [d[0] as f64, d[1] as f64, d[2] as f64]; let n = f(o); for k in 0..3 { d[k] = if amt >= 1.0 { n[k] } else { u8c(o[k] + (n[k] as f64 - o[k]) * amt) }; } }); }
fn lums(img: &RgbaImage) -> Vec<f32> { img.par_chunks_exact(4).map(|d| lum(d[0] as f64, d[1] as f64, d[2] as f64) as f32).collect() }
fn js_round(v: f64) -> f64 { (v + 0.5).floor() }

fn one(mut img: RgbaImage, k: &str, p: &P) -> Result<RgbaImage> {
    let (w, h) = (img.width() as usize, img.height() as usize);
    match k {
        "adjust" => { let (br, ct, sat, ex) = (p.n("brightness", 0.0) * 1.28, (100.0 + p.n("contrast", 0.0)) / 100.0, (100.0 + p.n("saturation", 0.0)) / 100.0, 2f64.powf(p.n("exposure", 0.0) / 50.0)); let (wm, tn, hi, sh) = (p.n("warmth", 0.0) * 0.4, p.n("tint", 0.0) * 0.4, p.n("highlights", 0.0), p.n("shadows", 0.0));
            each(&mut img, |d| { let mut c = [d[0] as f64 * ex + (br + wm), d[1] as f64 * ex + (br + tn), d[2] as f64 * ex + (br - wm)]; for v in &mut c { *v = (*v - 128.0) * ct + 128.0; } let l = lum(c[0], c[1], c[2]); for v in &mut c { *v = l + (*v - l) * sat; } let l2 = l / 255.0;
                if hi != 0.0 { let k = (l2 - 0.5).max(0.0) * 2.0 * hi * 0.6; for v in &mut c { *v += k; } } if sh != 0.0 { let k = (0.5 - l2).max(0.0) * 2.0 * sh * 0.6; for v in &mut c { *v += k; } } for i in 0..3 { d[i] = u8c(c[i]); } }); }
        "grayscale" => { let m = p.s("mode", "luma").to_string(); mix(&mut img, p.n("amount", 100.0) / 100.0, |c| { let v = u8c(match m.as_str() { "avg" => (c[0] + c[1] + c[2]) / 3.0, "red" => c[0], "green" => c[1], "blue" => c[2], _ => lum(c[0], c[1], c[2]) }); [v, v, v] }); }
        "sepia" => mix(&mut img, p.n("amount", 100.0) / 100.0, |[r, g, b]| [u8c(r * 0.393 + g * 0.769 + b * 0.189), u8c(r * 0.349 + g * 0.686 + b * 0.168), u8c(r * 0.272 + g * 0.534 + b * 0.131)]),
        "invert" => mix(&mut img, p.n("amount", 100.0) / 100.0, |c| c.map(|v| 255 - v as u8)),
        "duotone" => { let (a, b, ct) = (hex(p.s("dark", "#1e1b4b")).map(|v| v as f64), hex(p.s("light", "#fde047")).map(|v| v as f64), (100.0 + p.n("contrast", 10.0)) / 100.0); each(&mut img, |d| { let t = (((lum(d[0] as f64, d[1] as f64, d[2] as f64) - 128.0) * ct + 128.0) / 255.0).clamp(0.0, 1.0); for i in 0..3 { d[i] = u8c(a[i] + (b[i] - a[i]) * t); } }); }
        "posterize" => { let n = p.n("levels", 4.0) - 1.0; let l: Vec<u8> = (0..256).map(|v| u8c(js_round(js_round(v as f64 / 255.0 * n) / n * 255.0))).collect(); each(&mut img, |d| for v in &mut d[..3] { *v = l[*v as usize]; }); }
        "threshold" => threshold(&mut img, p.n("t", 128.0), p.s("dither", "none")),
        "emboss" => { let (s, col) = (p.n("strength", 2.0), p.b("color", false)); let src = img.clone(); let k = [-s, -s / 2.0, 0.0, -s / 2.0, if col { 1.0 } else { 0.0 }, s / 2.0, 0.0, s / 2.0, s];
            rows(&mut img, |y, row| for (x, d) in row.chunks_exact_mut(4).enumerate() { let mut c = [0f64; 3]; for ky in 0..3 { let yy = (y + ky).saturating_sub(1).min(h - 1); for kx in 0..3 { let q = k[ky * 3 + kx]; if q == 0.0 { continue; } let i = (yy * w + (x + kx).saturating_sub(1).min(w - 1)) * 4; for n in 0..3 { c[n] += src.as_raw()[i + n] as f64 * q; } } } if col { for n in 0..3 { d[n] = u8c(c[n]); } } else { let v = u8c(lum(c[0], c[1], c[2]) + 128.0); d[..3].fill(v); } }); }
        "edges" => { let g = lums(&img); let (lap, inv, boost) = (p.s("mode", "sobel") == "laplace", p.b("invert", true), p.n("boost", 2.0));
            rows(&mut img, |y, row| { let r = [&g[y.saturating_sub(1) * w..][..w], &g[y * w..][..w], &g[(y + 1).min(h - 1) * w..][..w]]; for (x, d) in row.chunks_exact_mut(4).enumerate() { let (l, m) = (x.saturating_sub(1), (x + 1).min(w - 1)); let a = |j: usize, i: usize| r[j][i] as f64;
                let mut v = if lap { (4.0 * a(1, x) - a(1, l) - a(1, m) - a(0, x) - a(2, x)).abs() * 2.0 } else { let gx = -a(0, l) - 2.0 * a(1, l) - a(2, l) + a(0, m) + 2.0 * a(1, m) + a(2, m); let gy = -a(0, l) - 2.0 * a(0, x) - a(0, m) + a(2, l) + 2.0 * a(2, x) + a(2, m); (gx * gx + gy * gy).sqrt() / 4.0 };
                v = (v * boost).clamp(0.0, 255.0); if inv { v = 255.0 - v; } d[..3].fill(u8c(v)); } }); }
        "sketch" => { let (rad, dk, col) = (p.n("radius", 8.0), 1.0 + p.n("darkness", 40.0) / 50.0, p.b("color", false)); let mut inv = img.clone(); mix(&mut inv, 1.0, |[r, g, b]| { let v = 255 - u8c(lum(r, g, b)); [v, v, v] }); let bl = draw::blur(&inv, rad); drop(inv);
            img.par_chunks_exact_mut(4).zip(bl.par_chunks_exact(4)).for_each(|(d, b)| { let o = [d[0] as f64, d[1] as f64, d[2] as f64]; let base = u8c(lum(o[0], o[1], o[2])) as f64; let top = b[0] as f64; let v = if top >= 255.0 { 255.0 } else { (base * 255.0 / (255.0 - top)).min(255.0) }; let v = (255.0 - (255.0 - v) * dk).clamp(0.0, 255.0); if col { let k = v / 255.0; for i in 0..3 { d[i] = u8c((o[i] * 0.35 + 255.0 * 0.65).clamp(0.0, 255.0) * k); } } else { d[..3].fill(u8c(v)); } }); }
        "halftone" => return Ok(halftone(&img, p)),
        "pixelate" => return Ok(pixelate(&img, p.n("size", 12.0).round().max(1.0) as usize, p.s("shape", "square") == "circle")),
        "colorize" => { let c = hex(p.s("color", "#2563eb")).map(|v| v as f64); mix(&mut img, p.n("amount", 70.0) / 100.0, |[r, g, b]| { let t = lum(r, g, b) / 255.0; c.map(|c| u8c(if t < 0.5 { c * t * 2.0 } else { c + (255.0 - c) * (t - 0.5) * 2.0 })) }); }
        "vignette" => { let (wf, hf) = (w as f32, h as f32); let r = wf.hypot(hf) / 2.0; let r0 = r * p.n("size", 55.0) as f32 / 100.0 * 0.9; let a = p.n("amount", 60.0) as f32 / 100.0; let (mut sx, mut sy) = (1.0, 1.0); if p.b("round", false) { let m = wf.min(hf) / wf.max(hf); if w > h { sy = m; } else { sx = m; } } draw::paint(&mut img, hex(p.s("color", "#000000")), |x, y| { let d = ((x - wf / 2.0) / sx).hypot((y - hf / 2.0) / sy); ((d - r0) / (r - r0)).clamp(0.0, 1.0) * a }); }
        "grain" => { let (amt, s, mono) = (p.n("amount", 30.0) * 1.4, p.n("size", 1.0).round().max(1.0) as usize, p.b("mono", true)); rows(&mut img, |y, row| { let mut n = [0f64; 3]; let mut rng = Rng::new((y / s) as u64); for (x, d) in row.chunks_exact_mut(4).enumerate() { if x % s == 0 { for v in &mut n { *v = (rng.f() + rng.f() + rng.f() - 1.5) * amt; } } for k in 0..3 { d[k] = u8c(d[k] as f64 + n[if mono { 0 } else { k }]); } } }); }
        "blur" => return Ok(draw::blur(&img, p.n("radius", 6.0))),
        "sharpen" => { let a = p.n("amount", 80.0) / 100.0; let b = draw::blur(&img, p.n("radius", 2.0)); img.par_chunks_exact_mut(4).zip(b.par_chunks_exact(4)).for_each(|(d, b)| for k in 0..3 { let v = d[k] as f64; d[k] = u8c(v + (v - b[k] as f64) * a); }); }
        "gamma" => { let g = 100.0 / p.n("gamma", 100.0).max(1.0); let l: Vec<u8> = (0..256).map(|i| u8c(255.0 * (i as f64 / 255.0).powf(g))).collect(); each(&mut img, |d| for v in &mut d[..3] { *v = l[*v as usize]; }); }
        "hue" => { let (si, co) = p.n("deg", 90.0).to_radians().sin_cos(); let m = [0.213 + co * 0.787 - si * 0.213, 0.715 - co * 0.715 - si * 0.715, 0.072 - co * 0.072 + si * 0.928, 0.213 - co * 0.213 + si * 0.143, 0.715 + co * 0.285 + si * 0.14, 0.072 - co * 0.072 - si * 0.283, 0.213 - co * 0.213 - si * 0.787, 0.715 - co * 0.715 + si * 0.715, 0.072 + co * 0.928 + si * 0.072]; matrix(&mut img, &m); }
        "solarize" => { let t = p.n("t", 128.0); let l: Vec<u8> = (0..=255u8).map(|v| if v as f64 > t { 255 - v } else { v }).collect(); each(&mut img, |d| for v in &mut d[..3] { *v = l[*v as usize]; }); }
        "cvd" => colour_blind(&mut img, p.s("kind", "deuteranopia"), p.n("amount", 1.0)),
        _ => bail!("There is no effect called \"{k}\"."),
    }
    Ok(img)
}
fn matrix(img: &mut RgbaImage, m: &[f64; 9]) { each(img, |d| { let (r, g, b) = (d[0] as f64, d[1] as f64, d[2] as f64); for i in 0..3 { d[i] = u8c(m[i * 3] * r + m[i * 3 + 1] * g + m[i * 3 + 2] * b); } }); }
fn threshold(img: &mut RgbaImage, t: f64, dither: &str) {
    const B: [f64; 16] = [0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0]; let (w, h) = (img.width() as usize, img.height() as usize);
    if dither != "fs" && dither != "atk" { let bayer = dither == "bayer"; rows(img, |y, row| for (x, d) in row.chunks_exact_mut(4).enumerate() { let t = if bayer { t + (B[(y % 4) * 4 + x % 4] / 16.0 - 0.5) * 128.0 } else { t }; let v = if (lum(d[0] as f64, d[1] as f64, d[2] as f64) as f32) as f64 >= t { 255 } else { 0 }; d[..3].fill(v); }); return; }
    let mut g = lums(img); let fs = dither == "fs";
    for y in 0..h { for x in 0..w { let i = y * w + x; let old = g[i] as f64; let nv = if old >= t { 255.0 } else { 0.0 }; g[i] = nv as f32; let e = old - nv; let mut add = |j: usize, v: f64| g[j] = (g[j] as f64 + v) as f32;
        if fs { if x + 1 < w { add(i + 1, e * 7.0 / 16.0); } if y + 1 < h { if x > 0 { add(i + w - 1, e * 3.0 / 16.0); } add(i + w, e * 5.0 / 16.0); if x + 1 < w { add(i + w + 1, e / 16.0); } } }
        else { let f = e / 8.0; if x + 1 < w { add(i + 1, f); } if x + 2 < w { add(i + 2, f); } if y + 1 < h { if x > 0 { add(i + w - 1, f); } add(i + w, f); if x + 1 < w { add(i + w + 1, f); } } if y + 2 < h { add(i + 2 * w, f); } } } }
    img.par_chunks_exact_mut(4).zip(g.par_iter()).for_each(|(d, v)| d[..3].fill(*v as u8));
}
fn halftone(img: &RgbaImage, p: &P) -> RgbaImage {
    let (w, h) = (img.width() as usize, img.height() as usize); let (wf, hf) = (w as f64, h as f64); let sz = p.n("size", 10.0).max(2.0); let src = img.as_raw(); let cmyk = p.b("cmyk", false); let mut out = draw::filled(w as u32, h as u32, Some(hex(p.s("paper", "#ffffff"))));
    let sample = |px: f64, py: f64, ch: Option<usize>| { let i = ((py.max(0.0) as usize).min(h - 1) * w + (px.max(0.0) as usize).min(w - 1)) * 4; let c = [src[i] as f64 / 255.0, src[i + 1] as f64 / 255.0, src[i + 2] as f64 / 255.0]; let Some(ch) = ch else { return 1.0 - lum(c[0], c[1], c[2]) }; let k = 1.0 - c[0].max(c[1]).max(c[2]); if ch == 3 { k } else if k >= 1.0 { 0.0 } else { (1.0 - c[ch] - k) / (1.0 - k) } };
    let layers: Vec<(Option<usize>, f64, [u8; 3], f32)> = if cmyk { vec![(Some(0), 15.0, [0, 174, 239], 0.85), (Some(1), 75.0, [236, 0, 140], 0.85), (Some(2), 0.0, [255, 242, 0], 0.85), (Some(3), 45.0, [0, 0, 0], 0.9)] } else { vec![(None, p.n("angle", 45.0), hex(p.s("ink", "#111111")), 1.0)] };
    let band = 64usize.max(sz as usize * 2);
    for (ch, ang, col, alpha) in layers { let (sa, ca) = ang.to_radians().sin_cos(); let big = wf.hypot(hf); let n = (2.0 * big / sz).ceil() as i64; // the grid starts at -big in both directions, as before
        out.par_chunks_mut(w * 4 * band).enumerate().for_each(|(b, rows)| { let y0 = (b * band) as f64; let y1 = y0 + (rows.len() / (w * 4)) as f64;
            let us = [(-wf / 2.0 - sz, y0 - hf / 2.0 - sz), (wf / 2.0 + sz, y0 - hf / 2.0 - sz), (-wf / 2.0 - sz, y1 - hf / 2.0 + sz), (wf / 2.0 + sz, y1 - hf / 2.0 + sz)]; let (mut u0, mut u1, mut v0, mut v1) = (f64::MAX, f64::MIN, f64::MAX, f64::MIN); for (dx, dy) in us { let (u, v) = (dx * ca + dy * sa, -dx * sa + dy * ca); u0 = u0.min(u); u1 = u1.max(u); v0 = v0.min(v); v1 = v1.max(v); }
            let idx = |t: f64| ((t + big) / sz).floor() as i64;
            for vi in idx(v0).max(0)..=(idx(v1) + 1).min(n) { let v = -big + vi as f64 * sz; if v >= big { continue; } for ui in idx(u0).max(0)..=(idx(u1) + 1).min(n) { let u = -big + ui as f64 * sz; if u >= big { continue; }
                let (px, py) = (wf / 2.0 + u * ca - v * sa, hf / 2.0 + u * sa + v * ca); if px < -sz || py < -sz || px > wf + sz || py > hf + sz { continue; } let r = sample(px, py, ch).max(0.0).sqrt() * sz * 0.62; if r < 0.3 || py + r < y0 || py - r > y1 { continue; }
                dot(rows, w, y0 as i64, px as f32, py as f32, r as f32, |d, c| { let a = alpha * c; if cmyk { for k in 0..3 { let v = d[k] as f32; d[k] = (v * (1.0 - a) + a * v * col[k] as f32 / 255.0 + 0.5) as u8; } } else { over(d, col.map(|v| v as f32), a) } }); } } }); }
    out
}
/// A filled circle with smooth edges, on a band of rows that starts at `y0`.
fn dot(rows: &mut [u8], w: usize, y0: i64, cx: f32, cy: f32, r: f32, mut f: impl FnMut(&mut [u8], f32)) {
    let hh = (rows.len() / (w * 4)) as i64; let (a, b) = (((cy - r - 1.0).floor() as i64 - y0).max(0), ((cy + r + 1.0).ceil() as i64 - y0).min(hh)); let (l, m) = ((cx - r - 1.0).floor().max(0.0) as usize, ((cx + r + 1.0).ceil().max(0.0) as usize).min(w));
    for y in a..b { let py = (y + y0) as f32 + 0.5 - cy; for x in l..m { let px = x as f32 + 0.5 - cx; let d = px.hypot(py); let c = if d < r - 0.71 { 1.0 } else if d > r + 0.71 { continue } else { let mut n = 0; for j in 0..4 { for i in 0..4 { if (px + i as f32 / 4.0 - 0.375).hypot(py + j as f32 / 4.0 - 0.375) <= r { n += 1; } } } n as f32 / 16.0 }; if c > 0.0 { let i = (y as usize * w + x) * 4; f(&mut rows[i..i + 4], c); } } }
}
/// Every block becomes the average of the pixels under it.
pub fn pixelate(img: &RgbaImage, s: usize, circles: bool) -> RgbaImage {
    let (w, h) = (img.width() as usize, img.height() as usize); let src = img.as_raw(); let mut out = RgbaImage::new(w as u32, h as u32);
    out.par_chunks_mut(w * 4 * s).enumerate().for_each(|(b, rows)| { let n = rows.len() / (w * 4); for bx in 0..w.div_ceil(s) { let (x0, x1) = (bx * s, (bx * s + s).min(w)); let mut t = [0u64; 4]; for y in b * s..b * s + n { for p in src[(y * w + x0) * 4..(y * w + x1) * 4].chunks_exact(4) { let a = p[3] as u64; for k in 0..3 { t[k] += p[k] as u64 * a; } t[3] += a; } } if t[3] == 0 { continue; }
        let cnt = (n * (x1 - x0)) as u64; let c = [((t[0] + t[3] / 2) / t[3]) as u8, ((t[1] + t[3] / 2) / t[3]) as u8, ((t[2] + t[3] / 2) / t[3]) as u8, ((t[3] + cnt / 2) / cnt) as u8];
        for y in 0..n { for x in x0..x1 { let d = &mut rows[(y * w + x) * 4..][..4]; d.copy_from_slice(&c); if circles { let (hx, hy, r) = (x as f32 + 0.5 - x0 as f32 - s as f32 / 2.0, y as f32 + 0.5 - s as f32 / 2.0, s as f32 / 2.0); d[3] = (c[3] as f32 * cover(hx.hypot(hy) - r) + 0.5) as u8; } } } } }); out
}
fn colour_blind(img: &mut RgbaImage, kind: &str, amount: f64) {
    let m: [f64; 9] = match kind { "protanopia" => [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998], "tritanopia" => [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039], "achromatopsia" => [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722], _ => [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881] };
    let l: Vec<f64> = (0..256).map(|v| { let v = v as f64 / 255.0; if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) } }).collect(); let e: Vec<f64> = (0..4096).map(|i| { let v = i as f64 / 4095.0; js_round((if v <= 0.0031308 { 12.92 * v } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 }).clamp(0.0, 1.0) * 255.0) }).collect();
    each(img, |d| { let c = [l[d[0] as usize], l[d[1] as usize], l[d[2] as usize]]; for i in 0..3 { let v = e[js_round((m[i * 3] * c[0] + m[i * 3 + 1] * c[1] + m[i * 3 + 2] * c[2]).clamp(0.0, 1.0) * 4095.0) as usize]; let o = d[i] as f64; d[i] = u8c(o + (v - o) * amount); } });
}
/// Small, fast random numbers. Seeded, so a preview and its saved file get the same grain.
pub struct Rng(u64);
impl Rng { pub fn new(s: u64) -> Self { Rng(s.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ 0x5851_f42d_4c95_7f2d) } pub fn f(&mut self) -> f64 { self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15); let mut z = self.0; z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9); z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb); (z ^ (z >> 31)) as f64 / u64::MAX as f64 } }
