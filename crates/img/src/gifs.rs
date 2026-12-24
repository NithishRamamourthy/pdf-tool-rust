//! Animated GIFs: choosing colours, writing and reading frames.

use image::RgbaImage;
use og_core::*;
use rayon::prelude::*;
use std::borrow::Cow;

pub struct Frame<'a> { pub img: Cow<'a, RgbaImage>, pub delay: u32 }
/// `loops`: 0 for ever, -1 once, or how many times. `dither` hides colour bands in photos.
pub fn write(frames: &[Frame], loops: i32, colors: usize, dither: bool) -> Result<Vec<u8>> {
    let bad = |e: gif::EncodingError| Error::new(format!("The GIF could not be made: {e}")); let (w, h) = frames.first().ok_or("Add images first.")?.img.dimensions();
    let done: Vec<gif::Frame<'static>> = frames.par_iter().enumerate().map(|(i, f)| {
        let see = f.img.par_chunks_exact(4).any(|p| p[3] < 128); let next_clear = frames.get(i + 1).is_some_and(|n| n.img.par_chunks_exact(4).any(|p| p[3] < 128)); let prev = (i > 0 && !see && !next_clear).then(|| &frames[i - 1].img).filter(|p| !p.par_chunks_exact(4).any(|p| p[3] < 128));
        let (x, y, cw, ch) = match prev { Some(p) => changed(p, &f.img), None => (0, 0, w, h) }; let part = if (cw, ch) == (w, h) { f.img.clone() } else { Cow::Owned(image::imageops::crop_imm(&*f.img, x, y, cw, ch).to_image()) };
        let (pal, idx, clear) = quantize(&part, colors, dither);
        let mut g = gif::Frame { delay: (f.delay as f64 / 10.0).round().clamp(2.0, 65535.0) as u16, left: x as u16, top: y as u16, width: cw as u16, height: ch as u16, palette: Some(pal), transparent: clear, buffer: Cow::Owned(idx), dispose: if see || next_clear { gif::DisposalMethod::Background } else { gif::DisposalMethod::Keep }, ..Default::default() }; g.make_lzw_pre_encoded(); g }).collect();
    let mut out = Vec::new(); { let mut e = gif::Encoder::new(&mut out, w as u16, h as u16, &[]).map_err(bad)?; if frames.len() > 1 && loops >= 0 { e.set_repeat(if loops == 0 { gif::Repeat::Infinite } else { gif::Repeat::Finite(loops as u16) }).map_err(bad)?; } for f in &done { e.write_lzw_pre_encoded_frame(f).map_err(bad)?; } } Ok(out)
}
/// The smallest box that holds every pixel that differs.
fn changed(a: &RgbaImage, b: &RgbaImage) -> (u32, u32, u32, u32) {
    let w = a.width() as usize * 4; let (mut x0, mut x1, mut y0, mut y1) = (usize::MAX, 0, usize::MAX, 0);
    for (y, (p, q)) in a.chunks_exact(w).zip(b.chunks_exact(w)).enumerate() { if p == q { continue; } y0 = y0.min(y); y1 = y; let s = p.iter().zip(q).position(|(a, b)| a != b).unwrap() / 4; let e = p.iter().zip(q).rposition(|(a, b)| a != b).unwrap() / 4; x0 = x0.min(s); x1 = x1.max(e); }
    if y0 == usize::MAX { return (0, 0, 1, 1); } (x0 as u32, y0 as u32, (x1 - x0 + 1) as u32, (y1 - y0 + 1) as u32)
}
/// Up to `colors` colours that suit the picture best, and each pixel's place in the list. Pictures with few colours keep them exactly.
pub fn quantize(img: &RgbaImage, colors: usize, dither: bool) -> (Vec<u8>, Vec<u8>, Option<u8>) {
    let see = img.par_chunks_exact(4).any(|p| p[3] < 128); let room = colors.clamp(2, 256) - see as usize; let clear = see.then_some(0u8); let base = see as usize; let mut pal: Vec<[u8; 3]> = vec![]; let mut exact = std::collections::HashMap::new();
    for p in img.chunks_exact(4) { if p[3] < 128 { continue; } let k = [p[0], p[1], p[2]]; if !exact.contains_key(&k) { if pal.len() == room { exact.clear(); break; } exact.insert(k, (pal.len() + base) as u8); pal.push(k); } }
    let flat = |pal: &[[u8; 3]]| { let mut v = vec![]; if see { v.extend([0, 0, 0]); } v.extend(pal.iter().flatten()); if v.is_empty() { v.extend([0, 0, 0]); } v };
    if !exact.is_empty() || pal.is_empty() { let idx = img.par_chunks_exact(4).map(|p| if p[3] < 128 { 0 } else { exact[&[p[0], p[1], p[2]]] }).collect(); return (flat(&pal), idx, clear); }
    // Count colours in 32 × 32 × 32 boxes, cut the most varied box again and again, then settle the averages.
    let mut hist = vec![[0f64; 4]; 32768]; for p in img.chunks_exact(4) { if p[3] < 128 { continue; } let h = &mut hist[(p[0] as usize >> 3) << 10 | (p[1] as usize >> 3) << 5 | p[2] as usize >> 3]; for k in 0..3 { h[k] += p[k] as f64; } h[3] += 1.0; }
    let mut pts: Vec<([f64; 3], f64)> = hist.iter().filter(|h| h[3] > 0.0).map(|h| ([h[0] / h[3], h[1] / h[3], h[2] / h[3]], h[3])).collect();
    const W: [f64; 3] = [0.5, 1.0, 0.35]; // the eye sees differences in green best
    let stat = |b: &[([f64; 3], f64)]| { let n: f64 = b.iter().map(|p| p.1).sum(); let mut best = (0.0, 0); for k in 0..3 { let m = b.iter().map(|p| p.0[k] * p.1).sum::<f64>() / n; let v = b.iter().map(|p| (p.0[k] - m).powi(2) * p.1).sum::<f64>() * W[k]; if v > best.0 { best = (v, k); } } best };
    let mut boxes = vec![(0, pts.len(), stat(&pts))];
    while boxes.len() < room { let Some(i) = (0..boxes.len()).filter(|i| boxes[*i].1 - boxes[*i].0 > 1 && boxes[*i].2.0 > 0.0).max_by(|a, b| boxes[*a].2.0.total_cmp(&boxes[*b].2.0)) else { break }; let (s, e, (_, k)) = boxes[i]; let b = &mut pts[s..e]; b.sort_by(|a, b| a.0[k].total_cmp(&b.0[k]));
        let n: f64 = b.iter().map(|p| p.1).sum(); let m = b.iter().map(|p| p.0[k] * p.1).sum::<f64>() / n; let c = b.iter().position(|p| p.0[k] > m).unwrap_or(1).clamp(1, b.len() - 1); let (l, r) = (stat(&b[..c]), stat(&b[c..])); boxes[i] = (s, s + c, l); boxes.push((s + c, e, r)); }
    let mut cen: Vec<[f64; 3]> = boxes.iter().map(|(s, e, _)| { let b = &pts[*s..*e]; let n: f64 = b.iter().map(|p| p.1).sum(); [0, 1, 2].map(|k| b.iter().map(|p| p.0[k] * p.1).sum::<f64>() / n) }).collect();
    let near = |c: &[[f64; 3]], p: [f64; 3]| { let mut b = (f64::MAX, 0); for (i, q) in c.iter().enumerate() { let d = (p[0] - q[0]).powi(2) * W[0] + (p[1] - q[1]).powi(2) * W[1] + (p[2] - q[2]).powi(2) * W[2]; if d < b.0 { b = (d, i); } } b.1 };
    for _ in 0..4 { let to: Vec<usize> = pts.par_iter().map(|p| near(&cen, p.0)).collect(); let mut acc = vec![[0f64; 4]; cen.len()]; for (p, i) in pts.iter().zip(to) { for k in 0..3 { acc[i][k] += p.0[k] * p.1; } acc[i][3] += p.1; } for (c, a) in cen.iter_mut().zip(acc) { if a[3] > 0.0 { *c = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; } } }
    let pal: Vec<[u8; 3]> = cen.iter().map(|c| c.map(|v| v.round() as u8)).collect(); let cen: Vec<[f64; 3]> = pal.iter().map(|c| c.map(|v| v as f64)).collect();
    let lut: Vec<u8> = (0..262144usize).into_par_iter().map(|i| near(&cen, [(i >> 12) as f64 * 4.0 + 2.0, (i >> 6 & 63) as f64 * 4.0 + 2.0, (i & 63) as f64 * 4.0 + 2.0]) as u8).collect(); let look = |r: u8, g: u8, b: u8| lut[(r as usize >> 2) << 12 | (g as usize >> 2) << 6 | b as usize >> 2];
    if !dither { let idx = img.par_chunks_exact(4).map(|p| if p[3] < 128 { 0 } else { look(p[0], p[1], p[2]) + base as u8 }).collect(); return (flat(&pal), idx, clear); }
    let w = img.width() as usize; let mut idx = vec![0u8; img.len() / 4]; let mut cur = vec![[0f32; 3]; w + 2]; let mut nxt = cur.clone();
    for (y, row) in img.chunks_exact(w * 4).enumerate() { let rev = y % 2 == 1; for n in 0..w { let x = if rev { w - 1 - n } else { n }; let p = &row[x * 4..x * 4 + 4]; if p[3] < 128 { continue; } let v = [0, 1, 2].map(|k| (p[k] as f32 + cur[x + 1][k]).clamp(0.0, 255.0)); let c = look(v[0] as u8, v[1] as u8, v[2] as u8); idx[y * w + x] = c + base as u8;
            for k in 0..3 { let e = (v[k] - pal[c as usize][k] as f32) * 0.85; let (f, b) = if rev { (x, x + 2) } else { (x + 2, x) }; cur[f][k] += e * 7.0 / 16.0; nxt[b][k] += e * 3.0 / 16.0; nxt[x + 1][k] += e * 5.0 / 16.0; nxt[f][k] += e / 16.0; } }
        std::mem::swap(&mut cur, &mut nxt); nxt.fill([0.0; 3]); }
    (flat(&pal), idx, clear)
}

pub struct Facts { pub w: u32, pub h: u32, pub cut: bool }
/// Give every frame, drawn in full with what earlier frames left behind, to `f` (stop early by returning false).
pub fn read(b: &[u8], mut f: impl FnMut(usize, &RgbaImage, u32) -> Result<bool>) -> Result<Facts> {
    let bad = || Error::coded("damaged", "That GIF could not be read."); let mut o = gif::DecodeOptions::new(); o.set_color_output(gif::ColorOutput::RGBA); o.set_memory_limit(gif::MemoryLimit::Unlimited); let mut d = o.read_info(std::io::Cursor::new(b)).map_err(|_| bad())?;
    let (w, h) = (d.width() as u32, d.height() as u32); if w == 0 || h == 0 { return Err(bad()); } crate::dec::check_size(w as f64, h as f64)?; let mut full = RgbaImage::new(w, h); let mut n = 0; let mut cut = false;
    loop { let fr = match d.read_next_frame() { Ok(Some(f)) => f, Ok(None) => break, Err(_) => { cut = true; break; } }; let save = (fr.dispose == gif::DisposalMethod::Previous).then(|| full.clone());
        let (l, t, fw, fh) = (fr.left as u32, fr.top as u32, fr.width as u32, fr.height as u32); for y in 0..fh.min(h.saturating_sub(t)) { for x in 0..fw.min(w.saturating_sub(l)) { let i = ((y * fw + x) * 4) as usize; if fr.buffer[i + 3] > 0 { let j = (((y + t) * w + x + l) * 4) as usize; full.as_flat_samples_mut().samples[j..j + 4].copy_from_slice(&fr.buffer[i..i + 4]); } } }
        let ms = if fr.delay == 0 { 100 } else { fr.delay as u32 * 10 }; let dis = fr.dispose; let go = f(n, &full, ms)?; n += 1; if !go { break; }
        if let Some(s) = save { full = s; } else if dis == gif::DisposalMethod::Background { for y in t..(t + fh).min(h) { let j = ((y * w + l.min(w)) * 4) as usize; full.as_flat_samples_mut().samples[j..j + (fw.min(w.saturating_sub(l)) * 4) as usize].fill(0); } } }
    if n == 0 { return Err(bad()); } Ok(Facts { w, h, cut })
}
