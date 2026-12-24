//! Saving pictures: JPG, PNG, WebP, AVIF, GIF, BMP, ICO and TIFF.
use crate::{draw, gifs};
use image::RgbaImage;
use og_core::*;
use rayon::prelude::*;

pub fn mime(fmt: &str) -> &'static str { match fmt { "jpeg" => "image/jpeg", "png" => "image/png", "webp" => "image/webp", "avif" => "image/avif", "gif" => "image/gif", "bmp" => "image/bmp", "ico" => "image/x-icon", "tiff" => "image/tiff", _ => "application/x-rgba" } }
pub fn ext(fmt: &str) -> &str { match fmt { "jpeg" => "jpg", "tiff" => "tif", f => f } }

/// `q` runs from 0 to 1, as in the screens. `small` spends more time for a smaller file.
pub fn encode(img: &RgbaImage, fmt: &str, q: f64, small: bool) -> Result<Vec<u8>> {
    let a = encode_one(img, fmt, q, small)?; if fmt == "jpeg" && small && img.len() < 6_000_000 { let b = encode_one(img, fmt, q, false)?; if b.len() < a.len() { return Ok(b); } } Ok(a) // small pictures are often smaller without the progressive steps
}
fn encode_one(img: &RgbaImage, fmt: &str, q: f64, small: bool) -> Result<Vec<u8>> {
    let (w, h) = img.dimensions(); let q100 = (q * 100.0).round().clamp(1.0, 100.0);
    let too_big = |max: u32, name: &str| -> Result<()> { if w > max || h > max { bail!("{name} pictures can be at most {max} px on a side, and this one is {w} × {h}. Pick another format or make it smaller."); } Ok(()) };
    Ok(match fmt {
        "jpeg" => { too_big(65535, "JPG")?; let gray = is_gray(img); let flat; let img = if opaque(img) { img } else { flat = draw::flatten(img, [255, 255, 255]); &flat };
            let mut out = Vec::new(); let mut e = jpeg_encoder::Encoder::new(&mut out, q100 as u8); e.set_sampling_factor(if q100 >= 98.0 { jpeg_encoder::SamplingFactor::F_1_1 } else { jpeg_encoder::SamplingFactor::F_2_2 }); e.set_optimized_huffman_tables(true); e.set_progressive(small);
            let bad = |e: jpeg_encoder::EncodingError| Error::new(format!("The JPG could not be made: {e}"));
            if gray { let l: Vec<u8> = img.par_chunks_exact(4).map(|p| p[0]).collect(); e.encode(&l, w as u16, h as u16, jpeg_encoder::ColorType::Luma).map_err(bad)?; } else { e.encode(img, w as u16, h as u16, jpeg_encoder::ColorType::Rgba).map_err(bad)?; } out }
        "png" => { let small = small && w as u64 * (h as u64) < 40_000_000; let b = png(img, small)?; if small { oxi(&b, 2).unwrap_or(b) } else { b } }
        "webp" => { too_big(16383, "WebP")?; let mut c = webp::WebPConfig::new().map_err(|_| "The WebP could not be made.")?; if q100 >= 100.0 { c.lossless = 1; c.quality = 75.0; } else { c.quality = q100 as f32; } c.method = 4; c.thread_level = 1; c.alpha_compression = 1;
            let rgb; let e = if opaque(img) { rgb = strip_alpha(img); webp::Encoder::from_rgb(&rgb, w, h) } else { webp::Encoder::from_rgba(img, w, h) }; e.encode_advanced(&c).map_err(|e| Error::new(format!("The WebP could not be made ({e:?}).")))?.to_vec() }
        "avif" => { too_big(32767, "AVIF")?; let mp = w as f64 * h as f64 / 1e6; let e = ravif::Encoder::new().with_quality(q100 as f32).with_alpha_quality((q100 as f32 + 5.0).min(100.0)).with_speed(if mp < 1.0 { 6 } else if mp < 20.0 { 8 } else { 10 }).with_bit_depth(ravif::BitDepth::Eight);
            let bad = |e: ravif::Error| Error::new(format!("The AVIF could not be made: {e}"));
            if opaque(img) { let px: Vec<ravif::RGB8> = img.par_chunks_exact(4).map(|p| ravif::RGB8::new(p[0], p[1], p[2])).collect(); e.encode_rgb(ravif::Img::new(&px, w as usize, h as usize)).map_err(bad)?.avif_file }
            else { let px: Vec<ravif::RGBA8> = img.par_chunks_exact(4).map(|p| ravif::RGBA8::new(p[0], p[1], p[2], p[3])).collect(); e.encode_rgba(ravif::Img::new(&px, w as usize, h as usize)).map_err(bad)?.avif_file } }
        "gif" => { too_big(65535, "GIF")?; gifs::write(&[gifs::Frame { img: std::borrow::Cow::Borrowed(img), delay: 100 }], 0, 256, false)? }
        "bmp" => bmp(img),
        "ico" => { let m = w.max(h); let sizes: Vec<u32> = [16, 32, 48, 64, 128, 256].into_iter().filter(|s| *s <= m || *s <= 48).collect(); ico(&sizes.iter().map(|s| draw::square(img, &draw::Square { size: *s, ..Default::default() })).collect::<Vec<_>>())? }
        "tiff" => { use tiff::encoder::{colortype, Compression, Predictor, TiffEncoder}; let mut out = std::io::Cursor::new(Vec::new()); let bad = |e| Error::new(format!("The TIFF could not be made: {e}")); let mut e = TiffEncoder::new(&mut out).map_err(bad)?.with_compression(Compression::Lzw).with_predictor(Predictor::Horizontal); if opaque(img) { e.write_image::<colortype::RGB8>(w, h, &strip_alpha(img)) } else { e.write_image::<colortype::RGBA8>(w, h, img) }.map_err(bad)?; drop(e); out.into_inner() }
        "raw" => img.as_raw().clone(),
        _ => bail!("This tool can't save {} files.", fmt.to_uppercase()),
    })
}
pub fn opaque(img: &RgbaImage) -> bool { img.par_chunks_exact(4).all(|p| p[3] == 255) }
fn is_gray(img: &RgbaImage) -> bool { img.par_chunks_exact(4).all(|p| p[3] == 255 && p[0] == p[1] && p[1] == p[2]) }
pub fn strip_alpha(img: &RgbaImage) -> Vec<u8> { let mut v = vec![0; img.len() / 4 * 3]; v.par_chunks_exact_mut(3).zip(img.par_chunks_exact(4)).for_each(|(d, s)| d.copy_from_slice(&s[..3])); v }
fn png(img: &RgbaImage, plain: bool) -> Result<Vec<u8>> {
    let mut out = Vec::new(); let (w, h) = img.dimensions(); let bad = |e: png::EncodingError| Error::new(format!("The PNG could not be made: {e}"));
    let (ct, data): (_, std::borrow::Cow<[u8]>) = if is_gray(img) { (png::ColorType::Grayscale, img.par_chunks_exact(4).map(|p| p[0]).collect::<Vec<_>>().into()) } else if opaque(img) { (png::ColorType::Rgb, strip_alpha(img).into()) } else { (png::ColorType::Rgba, img.as_raw().as_slice().into()) };
    let mut e = png::Encoder::new(&mut out, w, h); e.set_color(ct); e.set_depth(png::BitDepth::Eight); e.set_compression(if plain { png::Compression::Fast } else { png::Compression::Balanced }); let mut wr = e.write_header().map_err(bad)?; wr.write_image_data(&data).map_err(bad)?; wr.finish().map_err(bad)?; Ok(out)
}
/// Smaller PNG with exactly the same pixels.
pub fn oxi(b: &[u8], level: u8) -> Option<Vec<u8>> { let mut o = oxipng::Options::from_preset(level); o.strip = oxipng::StripChunks::Safe; o.timeout = Some(std::time::Duration::from_secs(25)); oxipng::optimize_from_memory(b, &o).ok().filter(|r| r.len() < b.len()) }

/// 32 bits with transparency, top row first, and a header that says so (what the web version wrote).
fn bmp(img: &RgbaImage) -> Vec<u8> {
    let (w, h) = img.dimensions(); let body = img.len(); let mut o = Vec::with_capacity(138 + body); o.extend(b"BM");
    for v in [(138 + body) as u32, 0, 138, 124, w, (h as i32).wrapping_neg() as u32, 1 | 32 << 16, 3, body as u32, 2835, 2835, 0, 0, 0x00ff_0000, 0xff00, 0xff, 0xff00_0000, 0x7352_4742] { o.extend(v.to_le_bytes()); } o.resize(138, 0);
    let mut px = vec![0; body]; px.par_chunks_exact_mut(4).zip(img.par_chunks_exact(4)).for_each(|(d, s)| d.copy_from_slice(&[s[2], s[1], s[0], s[3]])); o.extend(px); o
}
/// PNG pictures inside an ICO, which Windows and every browser read.
pub fn ico(sizes: &[RgbaImage]) -> Result<Vec<u8>> {
    let pngs: Vec<Vec<u8>> = sizes.par_iter().map(|i| { let mut out = Vec::new(); let mut e = png::Encoder::new(&mut out, i.width(), i.height()); e.set_color(png::ColorType::Rgba); e.set_depth(png::BitDepth::Eight); e.set_compression(png::Compression::High); let mut w = e.write_header().map_err(|e| Error::new(e.to_string()))?; w.write_image_data(i).map_err(|e| Error::new(e.to_string()))?; w.finish().map_err(|e| Error::new(e.to_string()))?; Ok(out) }).collect::<Result<_>>()?;
    let mut o = vec![0, 0, 1, 0]; o.extend((sizes.len() as u16).to_le_bytes()); let mut off = 6 + 16 * sizes.len() as u32; let side = |v: u32| if v >= 256 { 0 } else { v as u8 };
    for (i, p) in sizes.iter().zip(&pngs) { o.extend([side(i.width()), side(i.height()), 0, 0, 1, 0, 32, 0]); o.extend((p.len() as u32).to_le_bytes()); o.extend(off.to_le_bytes()); off += p.len() as u32; } for p in pngs { o.extend(p); } Ok(o)
}
/// The best quality that fits in `max` bytes. The flag is false when even the lowest quality is too big.
pub fn to_target(ctx: &Ctx, img: &RgbaImage, fmt: &str, max: usize) -> Result<(Vec<u8>, bool)> {
    if fmt == "png" { let b = encode(img, fmt, 1.0, true)?; let ok = b.len() <= max; return Ok((b, ok)); }
    let (mut lo, mut hi, mut best) = (0.05, 0.95, None);
    for i in 0..8 { ctx.check()?; ctx.progress(0.2 + i as f32 * 0.1, "Finding the best quality that fits"); let q = (lo + hi) / 2.0; let b = encode(img, fmt, q, true)?; if b.len() <= max { best = Some(b); lo = q; } else { hi = q; } }
    match best { Some(b) => Ok((b, true)), None => { let b = encode(img, fmt, 0.05, true)?; let ok = b.len() <= max; Ok((b, ok)) } }
}
