//! Opening pictures: every format to plain 8-bit sRGB RGBA, turned the right way up.
use image::{metadata::Orientation, DynamicImage, ImageDecoder, RgbaImage};
use moxcms::{ColorProfile, DataColorSpace, Layout, TransformOptions};
use og_core::*;
use rayon::prelude::*;
use std::io::Cursor;
use zune_core::{bytestream::ZCursor, colorspace::ColorSpace, options::DecoderOptions};

/// Bigger pictures than this are refused, so the computer never runs out of memory.
pub const MAX_PIXELS: u64 = 200_000_000;
pub fn check_size(w: f64, h: f64) -> Result<()> {
    if !w.is_finite() || !h.is_finite() { bail!("Type a size first."); }
    if w * h > MAX_PIXELS as f64 { bail!("That picture would be {:.0} × {:.0} px, which is {:.0} megapixels. The limit is {} megapixels, so choose a smaller size.", w, h, w * h / 1e6, MAX_PIXELS / 1_000_000); }
    Ok(())
}
fn check_input(name: &str, w: u32, h: u32) -> Result<()> {
    if w == 0 || h == 0 { return Err(damaged(name)); }
    if w as u64 * h as u64 > MAX_PIXELS { bail!("{} is {w} × {h} px, which is {} megapixels. The limit is {} megapixels.", show(name), w as u64 * h as u64 / 1_000_000, MAX_PIXELS / 1_000_000); }
    Ok(())
}
fn show(name: &str) -> &str { if name.is_empty() { "This picture" } else { name } }
pub fn damaged(name: &str) -> Error { Error::coded("damaged", format!("{} is damaged or cut short, so it can't be used.", show(name))) }
fn unsupported(name: &str) -> Error { Error::coded("unsupported", format!("{} is not a picture this tool can open.", show(name))) }

/// What the file really is, from its first bytes. Names can be wrong.
pub fn sniff(b: &[u8]) -> &'static str {
    let at = |o: usize, s: &[u8]| b.get(o..o + s.len()) == Some(s);
    if at(0, &[0xff, 0xd8, 0xff]) { "jpeg" } else if at(0, b"\x89PNG\r\n\x1a\n") { "png" } else if at(0, b"GIF87a") || at(0, b"GIF89a") { "gif" }
    else if at(0, b"RIFF") && at(8, b"WEBP") { "webp" } else if at(0, b"BM") { "bmp" } else if at(0, &[0, 0, 1, 0]) || at(0, &[0, 0, 2, 0]) { "ico" }
    else if at(0, b"II*\0") || at(0, b"MM\0*") { "tiff" } else if at(4, b"ftypavi") { "avif" } else if at(4, b"ftyp") { "heic" } else { "" }
}
#[derive(Debug, Clone, serde::Serialize)]
pub struct Info { pub w: u32, pub h: u32, pub fmt: &'static str, pub turned: bool }
pub struct Pic { pub img: RgbaImage, pub fmt: &'static str, pub turned: bool }

/// Pixels sent straight from the page: mime "application/x-rgba", name "640x480".
fn raw_size(i: &Input) -> Option<(u32, u32)> { if i.mime != "application/x-rgba" { return None; } let (a, b) = i.name.split_once('x')?; Some((a.parse().ok()?, b.parse().ok()?)) }

/// Size and kind without reading the pixels.
pub fn info(input: Input) -> Result<Info> {
    if let Some((w, h)) = raw_size(&input) { return Ok(Info { w, h, fmt: "", turned: false }); }
    let name = input.name.clone(); let b = input.bytes()?; let fmt = sniff(&b);
    let (w, h, o) = match fmt {
        "jpeg" => { let mut d = zune_jpeg::JpegDecoder::new(ZCursor::new(&b[..])); d.decode_headers().map_err(|_| damaged(&name))?; let (w, h) = d.dimensions().ok_or_else(|| damaged(&name))?; (w as u32, h as u32, d.exif().and_then(|e| Orientation::from_exif_chunk(e)).unwrap_or(Orientation::NoTransforms)) }
        "" | "avif" | "heic" => return Err(unsupported(&name)),
        "tiff" if matches!(decoder(&b, fmt), Err(image::ImageError::Unsupported(_))) => { let i = rare_tiff(&name, &b)?; (i.width(), i.height(), Orientation::NoTransforms) }
        _ => { let mut d = decoder(&b, fmt).map_err(|_| damaged(&name))?; let (w, h) = d.dimensions(); (w, h, turn(&mut *d, fmt)) }
    };
    let turned = o != Orientation::NoTransforms; let swap = matches!(o, Orientation::Rotate90 | Orientation::Rotate270 | Orientation::Rotate90FlipH | Orientation::Rotate270FlipH);
    Ok(Info { w: if swap { h } else { w }, h: if swap { w } else { h }, fmt, turned })
}
/// Which way up. WebP photos are shown as they are stored, as the rest of the app (and Edge and Chrome) shows them.
fn turn(d: &mut dyn ImageDecoder, fmt: &str) -> Orientation { if fmt == "webp" { Orientation::NoTransforms } else { d.orientation().unwrap_or(Orientation::NoTransforms) } }
fn decoder<'a>(b: &'a [u8], fmt: &str) -> image::ImageResult<Box<dyn ImageDecoder + 'a>> {
    use image::codecs::*; let c = Cursor::new(b);
    Ok(match fmt { "png" => Box::new(png::PngDecoder::new(c)?), "gif" => Box::new(gif::GifDecoder::new(c)?), "webp" => Box::new(webp::WebPDecoder::new(c)?), "bmp" => Box::new(bmp::BmpDecoder::new(c)?), "ico" => Box::new(ico::IcoDecoder::new(c)?), _ => Box::new(tiff::TiffDecoder::new(c)?) })
}
pub fn decode(input: Input) -> Result<Pic> {
    if let Some((w, h)) = raw_size(&input) { check_input("", w, h)?; let b = input.bytes()?; let img = RgbaImage::from_raw(w, h, b).ok_or("The picture did not arrive in one piece.")?; return Ok(Pic { img, fmt: "", turned: false }); }
    let name = input.name.clone(); let b = input.bytes()?; decode_bytes(&name, &b)
}
pub fn decode_bytes(name: &str, b: &[u8]) -> Result<Pic> {
    let fmt = sniff(b);
    match fmt {
        "" | "avif" | "heic" => Err(unsupported(name)),
        "jpeg" => { let (img, o) = jpeg(name, b)?; Ok(finish(img, o, fmt)) }
        _ => {
            let mut d = match decoder(b, fmt) { Ok(d) => d, Err(image::ImageError::Unsupported(_)) if fmt == "tiff" => return Ok(finish(rare_tiff(name, b)?, Orientation::NoTransforms, fmt)), Err(image::ImageError::Unsupported(_)) => return Err(unsupported(name)), Err(_) => return Err(damaged(name)) }; let (w, h) = d.dimensions(); check_input(name, w, h)?;
            let o = turn(&mut *d, fmt); let icc = d.icc_profile().ok().flatten(); let mut lim = image::Limits::no_limits(); lim.max_alloc = Some(MAX_PIXELS * 9); let _ = d.set_limits(lim);
            let dy = DynamicImage::from_decoder(d).map_err(|e| match e { image::ImageError::Unsupported(_) => unsupported(name), _ => damaged(name) })?;
            let gray = matches!(dy.color(), image::ColorType::L8 | image::ColorType::L16 | image::ColorType::La8 | image::ColorType::La16); let mut img = dy.into_rgba8();
            match icc { Some(p) => to_srgb(&mut img, &p, gray), None if fmt == "png" => png_gamma(&mut img, b), None => {} }
            Ok(finish(img, o, fmt))
        }
    }
}
/// The kinds of TIFF scanners make that the image crate leaves out: colour lists, 2 and 4-bit grey, and JPEG inside TIFF.
fn rare_tiff(name: &str, b: &[u8]) -> Result<RgbaImage> {
    use tiff::{decoder::{Decoder, DecodingResult, Limits}, tags::Tag, ColorType}; let bad = |_| damaged(name); // The reader refuses colour lists, so it is told the numbers are greys and the list is applied here.
    let list = photometric(b).filter(|(_, v)| *v == 3).map(|(o, _)| { let mut c = b.to_vec(); let be = b[0] == b'M'; c[o..o + 2].copy_from_slice(if be { &[0, 1] } else { &[1, 0] }); c }); let mut d = Decoder::new(Cursor::new(list.as_deref().unwrap_or(b))).map_err(bad)?.with_limits(Limits::unlimited()); let (w, h) = d.dimensions().map_err(bad)?; check_input(name, w, h)?; let ct = d.colortype().map_err(bad)?; let white = d.find_tag_unsigned::<u16>(Tag::PhotometricInterpretation).ok().flatten() == Some(0);
    let map = if list.is_some() { Some(d.get_tag_u16_vec(Tag::ColorMap).map_err(bad)?) } else { None }; let v = match d.read_image() { Ok(DecodingResult::U8(v)) => v, Ok(_) => return Err(unsupported(name)), Err(tiff::TiffError::UnsupportedError(_)) => return Err(unsupported(name)), Err(_) => return Err(damaged(name)) }; let (wu, hu) = (w as usize, h as usize); let mut o = RgbaImage::new(w, h);
    match (ct, map) {
        (ColorType::Gray(n @ (1 | 2 | 4 | 8)), Some(m)) if m.len() >= 3 << n => { let k = 1usize << n; indexed(&mut o, &v, wu, hu, n, |i| [m[i] >> 8, m[k + i] >> 8, m[2 * k + i] >> 8].map(|v| v as u8)).ok_or_else(|| damaged(name))?; }
        (ColorType::Gray(n @ (2 | 4)), _) => { let top = (1usize << n) - 1; indexed(&mut o, &v, wu, hu, n, |i| [((if white { top - i } else { i }) * 255 / top) as u8; 3]).ok_or_else(|| damaged(name))?; }
        (ColorType::YCbCr(8), _) if v.len() == wu * hu * 3 => { for (d, s) in o.chunks_exact_mut(4).zip(v.chunks_exact(3)) { let (y, cb, cr) = (s[0] as f32, s[1] as f32 - 128.0, s[2] as f32 - 128.0); d.copy_from_slice(&[(y + 1.402 * cr + 0.5) as u8, (y - 0.344136 * cb - 0.714136 * cr + 0.5) as u8, (y + 1.772 * cb + 0.5) as u8, 255]); } }
        _ => return Err(unsupported(name)) }
    Ok(o)
}
/// Where the first page says what its numbers mean, and what it says.
fn photometric(b: &[u8]) -> Option<(usize, u16)> { let be = b.first()? == &b'M'; let u16_ = |o: usize| { let v: [u8; 2] = b.get(o..o + 2)?.try_into().ok()?; Some(if be { u16::from_be_bytes(v) } else { u16::from_le_bytes(v) }) }; let v: [u8; 4] = b.get(4..8)?.try_into().ok()?; let o = if be { u32::from_be_bytes(v) } else { u32::from_le_bytes(v) } as usize; (0..u16_(o)? as usize).map(|i| o + 2 + i * 12).find(|e| u16_(*e) == Some(262)).and_then(|e| Some((e + 8, u16_(e + 8)?))) }
/// Rows of n-bit numbers, each row starting on a new byte.
fn indexed(o: &mut RgbaImage, v: &[u8], w: usize, h: usize, n: u8, c: impl Fn(usize) -> [u8; 3]) -> Option<()> { let n = n as usize; let row = (w * n).div_ceil(8); if v.len() < row * h { return None; } for (y, r) in o.chunks_exact_mut(w * 4).enumerate() { for (x, p) in r.chunks_exact_mut(4).enumerate() { let bit = x * n; let i = (v[y * row + bit / 8] >> (8 - n - bit % 8)) as usize & ((1 << n) - 1); p[..3].copy_from_slice(&c(i)); p[3] = 255; } } Some(()) }
fn finish(img: RgbaImage, o: Orientation, fmt: &'static str) -> Pic { let turned = o != Orientation::NoTransforms; let img = if turned { let mut d = DynamicImage::ImageRgba8(img); d.apply_orientation(o); d.into_rgba8() } else { img }; Pic { img, fmt, turned } }

fn jpeg(name: &str, b: &[u8]) -> Result<(RgbaImage, Orientation)> {
    let opt = DecoderOptions::default().set_strict_mode(false).set_max_width(65535).set_max_height(65535);
    let mut d = zune_jpeg::JpegDecoder::new_with_options(ZCursor::new(b), opt); d.decode_headers().map_err(|_| damaged(name))?;
    let (w, h) = d.dimensions().ok_or_else(|| damaged(name))?; check_input(name, w as u32, h as u32)?;
    let ink = matches!(d.input_colorspace(), Some(ColorSpace::CMYK | ColorSpace::YCCK)); let gray = matches!(d.input_colorspace(), Some(ColorSpace::Luma));
    d.set_options(opt.jpeg_set_out_colorspace(if ink { ColorSpace::CMYK } else { ColorSpace::RGBA })); d.set_incremental_mode(true);
    let o = d.exif().and_then(|e| Orientation::from_exif_chunk(e)).unwrap_or(Orientation::NoTransforms);
    let mut px = d.decode().map_err(|_| damaged(name))?; let icc = d.icc_profile();
    if px.len() != w * h * 4 { return Err(damaged(name)); }
    if ink { // stored upside down (0 = full ink), as Adobe programs write it and as web browsers read it
        let done = icc.as_deref().and_then(|p| ColorProfile::new_from_slice(p).ok()).filter(|p| p.color_space == DataColorSpace::Cmyk).and_then(|p| p.create_transform_8bit(Layout::Rgba, &ColorProfile::new_srgb(), Layout::Rgba, TransformOptions::default()).ok()).map(|t| {
            px.par_chunks_mut(w * 4).all(|row| { let src: Vec<u8> = row.iter().map(|v| 255 - v).collect(); let ok = t.transform(&src, row).is_ok(); for p in row.chunks_exact_mut(4) { p[3] = 255; } ok }) });
        if done != Some(true) { px.par_chunks_exact_mut(4).for_each(|p| { let k = p[3] as u32; for v in &mut p[..3] { *v = ((*v as u32 * k + 127) / 255) as u8; } p[3] = 255; }); }
    }
    let mut img = RgbaImage::from_raw(w as u32, h as u32, px).unwrap(); if !ink { if let Some(p) = icc { to_srgb(&mut img, &p, gray); } } Ok((img, o))
}
/// Convert from the picture's own colour profile. A profile that can't be read is ignored, as browsers do.
fn to_srgb(img: &mut RgbaImage, icc: &[u8], gray: bool) {
    let Ok(p) = ColorProfile::new_from_slice(icc) else { return }; let srgb = ColorProfile::new_srgb(); let w = img.width() as usize * 4;
    match p.color_space {
        DataColorSpace::Rgb => { let Ok(t) = p.create_transform_8bit(Layout::Rgba, &srgb, Layout::Rgba, TransformOptions::default()) else { return };
            let probe: Vec<u8> = (0..125u32).flat_map(|i| [(i % 5 * 63) as u8, (i / 5 % 5 * 63) as u8, (i / 25 * 63) as u8, 255]).collect(); let mut got = vec![0; probe.len()]; if t.transform(&probe, &mut got).is_err() || probe.iter().zip(&got).all(|(a, b)| a.abs_diff(*b) <= 2) { return; } // already sRGB: leave every value alone
            img.par_chunks_mut(w).for_each(|row| { let src = row.to_vec(); let _ = t.transform(&src, row); for (d, s) in row.chunks_exact_mut(4).zip(src.chunks_exact(4)) { d[3] = s[3]; } }); }
        DataColorSpace::Gray if gray => { let Ok(t) = p.create_transform_8bit(Layout::Gray, &srgb, Layout::Rgb, TransformOptions::default()) else { return }; let src: Vec<u8> = (0..=255).collect(); let mut l = vec![0; 768]; if t.transform(&src, &mut l).is_err() { return; }
            img.par_chunks_exact_mut(4).for_each(|p| { let i = p[0] as usize * 3; p[..3].copy_from_slice(&l[i..i + 3]); }); }
        _ => {}
    }
}
/// A PNG may say which gamma it was made for instead of carrying a profile.
fn png_gamma(img: &mut RgbaImage, b: &[u8]) {
    let mut o = 8; let mut g = None; while let Some(h) = b.get(o..o + 8) { let n = u32::from_be_bytes(h[..4].try_into().unwrap()) as usize; match &h[4..8] { b"sRGB" | b"iCCP" | b"cICP" => return, b"gAMA" => g = b.get(o + 8..o + 12).map(|v| u32::from_be_bytes(v.try_into().unwrap())), b"IDAT" => break, _ => {} } o = match o.checked_add(12).and_then(|x| x.checked_add(n)) { Some(x) => x, None => return }; }
    let Some(g) = g.filter(|g| (10000..=300000).contains(g) && g.abs_diff(45455) > 2000) else { return };
    let l: Vec<u8> = (0..256).map(|i| { let lin = (i as f64 / 255.0).powf(100000.0 / g as f64); let v = if lin <= 0.0031308 { lin * 12.92 } else { 1.055 * lin.powf(1.0 / 2.4) - 0.055 }; (v * 255.0).round() as u8 }).collect();
    img.par_chunks_exact_mut(4).for_each(|p| for v in &mut p[..3] { *v = l[*v as usize]; });
}
