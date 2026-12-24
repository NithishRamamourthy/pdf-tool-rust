//! Pictures: reading them, turning them the way the camera was held, and putting them in PDFs. JPEG data goes in untouched, and so do simple PNGs.
use image::{DynamicImage, ImageDecoder, ImageReader, Limits};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use og_core::{Error, Result};
use std::io::Cursor;

/// Pictures bigger than this are refused: a damaged header can claim any size.
pub const MAX_PIXELS: u64 = 250_000_000;
/// No picture format packs pixels tighter than this, so a header that claims more is damaged.
pub fn plausible(unpacked: u64, packed: u64) -> Result<()> { if unpacked > (64 << 20) && unpacked / 3000 > packed { og_core::bail!("That picture looks damaged: it says it is far bigger than what is in the file."); } Ok(()) }
pub fn too_big() -> Error { Error::new("That picture is too big to work with here. Make it smaller first.") }

/// For each EXIF orientation, the matrix that maps the stored picture's unit square (y up) to the upright one.
pub fn turn(o: u8) -> [f32; 6] { match o { 2 => [-1., 0., 0., 1., 1., 0.], 3 => [-1., 0., 0., -1., 1., 1.], 4 => [1., 0., 0., -1., 0., 1.], 5 => [0., -1., -1., 0., 1., 1.], 6 => [0., -1., 1., 0., 0., 1.], 7 => [0., 1., 1., 0., 0., 0.], 8 => [0., 1., -1., 0., 1., 0.], _ => [1., 0., 0., 1., 0., 0.] } }

struct Jpeg { w: u32, h: u32, comps: u8, plain: bool, orient: u8, adobe: bool, icc: Option<Vec<u8>> }
fn jpeg_info(b: &[u8]) -> Option<Jpeg> {
    if !b.starts_with(&[0xff, 0xd8]) { return None; } let mut i = 2; let (mut orient, mut adobe, mut size) = (1, false, None); let mut icc: Vec<(u8, &[u8])> = vec![];
    while i + 4 <= b.len() {
        if b[i] != 0xff { i += 1; continue; } let m = b[i + 1]; if m == 0xff || m == 0 || (0xd0..=0xd8).contains(&m) || m == 1 { i += if m == 0xff { 1 } else { 2 }; continue; } if m == 0xd9 { break; }
        let len = u16::from_be_bytes([b[i + 2], b[i + 3]]) as usize; let seg = b.get(i + 4..i + 2 + len)?;
        match m { 0xe1 if seg.starts_with(b"Exif\0\0") => orient = image::metadata::Orientation::from_exif_chunk(&seg[6..]).map(|o| o.to_exif()).unwrap_or(1), 0xe2 if seg.starts_with(b"ICC_PROFILE\0") && seg.len() > 14 => icc.push((seg[12], &seg[14..])), 0xee if seg.starts_with(b"Adobe") => adobe = true,
            0xc0..=0xcf if !matches!(m, 0xc4 | 0xc8 | 0xcc) && seg.len() >= 6 => size = Some((u16::from_be_bytes([seg[3], seg[4]]) as u32, u16::from_be_bytes([seg[1], seg[2]]) as u32, seg[5], m <= 0xc2 && seg[0] == 8)), 0xda => break, _ => {} }
        i += 2 + len;
    }
    let (w, h, comps, plain) = size?; if w == 0 || h == 0 { return None; } icc.sort_by_key(|c| c.0); let icc: Vec<u8> = icc.into_iter().flat_map(|c| c.1.iter().copied()).collect();
    let fits = icc.len() > 128 && &icc[36..40] == b"acsp" && matches!((&icc[16..20], comps), (b"RGB ", 3) | (b"GRAY", 1) | (b"CMYK", 4)); Some(Jpeg { w, h, comps, plain: plain && matches!(comps, 1 | 3 | 4), orient, adobe, icc: fits.then_some(icc) })
}
/// Decode a picture of any kind this build knows. Gives the pixels (not turned) and the orientation.
pub fn decode(b: &[u8]) -> Result<(DynamicImage, u8)> {
    let bad = |e: image::ImageError| match e { image::ImageError::Limits(_) => too_big(), image::ImageError::Unsupported(_) => Error::coded("undecodable", "This picture's format can't be read here. Save it as PNG or JPG first."), _ => Error::coded("undecodable", "That picture looks damaged and can't be read.") };
    let r = ImageReader::new(Cursor::new(b)).with_guessed_format()?; let mut lim = Limits::default(); lim.max_alloc = Some(1 << 30); lim.max_image_width = Some(200_000); lim.max_image_height = Some(200_000); let mut r = r; r.limits(lim.clone());
    let mut d = r.into_decoder().map_err(bad)?; let (w, h) = d.dimensions(); if w as u64 * h as u64 > MAX_PIXELS || w == 0 || h == 0 { return Err(too_big()); } if !b.starts_with(b"RIFF") { plausible(d.total_bytes(), b.len() as u64)?; } let o = d.orientation().map(|o| o.to_exif()).unwrap_or(1); d.set_limits(lim).map_err(bad)?; Ok((DynamicImage::from_decoder(d).map_err(bad)?, o))
}
/// Colour (1 or 3 channels) and, if the picture is see-through anywhere, its alpha.
fn split(im: DynamicImage) -> (u32, u32, u8, Vec<u8>, Option<Vec<u8>>) {
    let (w, h) = (im.width(), im.height()); let (n, px) = match im { DynamicImage::ImageLuma8(i) => (1, i.into_raw()), DynamicImage::ImageLumaA8(i) => (2, i.into_raw()), DynamicImage::ImageRgb8(i) => (3, i.into_raw()), DynamicImage::ImageRgba8(i) => (4, i.into_raw()), DynamicImage::ImageLuma16(_) => (1, im.into_luma8().into_raw()), i if i.color().has_alpha() => (4, i.into_rgba8().into_raw()), i => (3, i.into_rgb8().into_raw()) };
    let c = if n < 3 { 1 } else { 3 }; let alpha = (n % 2 == 0).then(|| px.iter().skip(n - 1).step_by(n).copied().collect::<Vec<u8>>()).filter(|a| a.iter().any(|&v| v < 255));
    let grey = c == 3 && px.chunks_exact(n).all(|p| p[0] == p[1] && p[1] == p[2]); let color = if grey { px.iter().step_by(n).copied().collect() } else if n == c { px } else { px.chunks_exact(n).flat_map(|p| p[..c].iter().copied()).collect() };
    (w, h, if grey { 1 } else { c as u8 }, color, alpha)
}

/* ---------- for pages laid out with krilla ---------- */
#[derive(Clone, Debug)]
pub struct Pic { pub img: krilla::image::Image, pub w: u32, pub h: u32, pub orient: u8 }
#[derive(Clone)]
struct Pixels(std::sync::Arc<(u32, u32, u8, Vec<u8>, Option<Vec<u8>>)>);
impl std::hash::Hash for Pixels { fn hash<H: std::hash::Hasher>(&self, s: &mut H) { (self.0 .0, self.0 .1, &self.0 .3, &self.0 .4).hash(s) } }
impl krilla::image::CustomImage for Pixels {
    fn color_channel(&self) -> &[u8] { &self.0 .3 } fn alpha_channel(&self) -> Option<&[u8]> { self.0 .4.as_deref() } fn bits_per_component(&self) -> krilla::image::BitsPerComponent { krilla::image::BitsPerComponent::Eight }
    fn size(&self) -> (u32, u32) { (self.0 .0, self.0 .1) } fn icc_profile(&self) -> Option<&[u8]> { None } fn color_space(&self) -> krilla::image::ImageColorspace { if self.0 .2 == 1 { krilla::image::ImageColorspace::Luma } else { krilla::image::ImageColorspace::Rgb } }
}
impl Pic {
    pub fn load(b: &[u8]) -> Result<Pic> {
        let done = |img: krilla::image::Image, orient: u8| { let (w, h) = img.size(); let (w, h) = if orient >= 5 { (h, w) } else { (w, h) }; Pic { img, w, h, orient } };
        if let Some(j) = jpeg_info(b).filter(|j| j.plain) { if let Ok(img) = krilla::image::Image::from_jpeg(b.to_vec().into(), true) { return Ok(done(img, j.orient)); } }
        let (im, o) = decode(b)?; Ok(done(krilla::image::Image::from_custom(Pixels(std::sync::Arc::new(split(im))), true).map_err(Error::new)?, o))
    }
}

/* ---------- for PDFs made of pictures only, written with lopdf ---------- */
/// A picture ready to be an image in a PDF. `w` and `h` are the stored size; `size()` is upright.
pub struct Raw { pub w: u32, pub h: u32, pub orient: u8, dict: Dictionary, data: Vec<u8>, icc: Option<(Vec<u8>, i64)>, mask: Option<Raw2> }
type Raw2 = Box<Raw>;
impl Raw {
    pub fn size(&self) -> (f32, f32) { if self.orient >= 5 { (self.h as f32, self.w as f32) } else { (self.w as f32, self.h as f32) } }
    /// `quality`: when set, pictures without see-through parts that need converting become JPEG at this quality.
    pub fn load(b: &[u8], quality: Option<u8>) -> Result<Raw> {
        if let Some(j) = jpeg_info(b).filter(|j| j.plain) { return Ok(Self::jpeg(b.to_vec(), j)); }
        if let Some(p) = Self::png(b) { return Ok(p); } let (im, o) = decode(b)?; let mut r = Self::pixels(im, quality)?; r.orient = o; Ok(r)
    }
    fn jpeg(data: Vec<u8>, j: Jpeg) -> Raw {
        let mut d = dictionary! { "ColorSpace" => match j.comps { 1 => "DeviceGray", 3 => "DeviceRGB", _ => "DeviceCMYK" }, "BitsPerComponent" => 8, "Filter" => "DCTDecode" }; if j.comps == 4 && j.adobe { d.set("Decode", [1, 0, 1, 0, 1, 0, 1, 0].map(Object::Integer).to_vec()); } // Adobe stores CMYK upside down
        Raw { w: j.w, h: j.h, orient: j.orient, dict: d, data, icc: j.icc.map(|p| (p, j.comps as i64)), mask: None }
    }
    /// A PNG whose compressed data a PDF can hold as it is: no transparency, not interlaced, 8 bits or fewer.
    fn png(b: &[u8]) -> Option<Raw> {
        if !b.starts_with(b"\x89PNG\r\n\x1a\n") { return None; } let mut i = 8; let mut head: Option<(u32, u32, u8, u8)> = None; let (mut pal, mut data, mut end) = (vec![], vec![], false);
        while let Some(h) = b.get(i..i + 8) { let n = u32::from_be_bytes(h[..4].try_into().unwrap()) as usize; let body = b.get(i + 8..(i + 8).checked_add(n)?)?;
            match &h[4..] { b"IHDR" if n == 13 => { if body[12] != 0 || body[8] > 8 || !matches!(body[9], 0 | 2 | 3) { return None; } head = Some((u32::from_be_bytes(body[..4].try_into().unwrap()), u32::from_be_bytes(body[4..8].try_into().unwrap()), body[8], body[9])); } b"PLTE" => pal = body.to_vec(), b"tRNS" | b"eXIf" => return None, b"IDAT" => data.extend_from_slice(body), b"IEND" => { end = true; break; } _ => {} }
            i += 12 + n; }
        let (w, h, bpc, ct) = head?; if !end || w == 0 || h == 0 || w as u64 * h as u64 > MAX_PIXELS { return None; } let comps = if ct == 2 { 3u64 } else { 1 };
        let need = h as u64 * (1 + (w as u64 * comps * bpc as u64).div_ceil(8)); let got = std::io::copy(&mut std::io::Read::take(flate2::read::ZlibDecoder::new(&data[..]), need + 1), &mut std::io::sink()).ok()?; if got < need { return None; } // cut short: let the careful reader say so
        let cs: Object = match ct { 0 => "DeviceGray".into(), 2 => "DeviceRGB".into(), _ => { if pal.is_empty() || pal.len() % 3 != 0 { return None; } vec!["Indexed".into(), "DeviceRGB".into(), Object::Integer(pal.len() as i64 / 3 - 1), Object::String(pal, lopdf::StringFormat::Hexadecimal)].into() } };
        Some(Raw { w, h, orient: 1, dict: dictionary! { "ColorSpace" => cs, "BitsPerComponent" => bpc as i64, "Filter" => "FlateDecode", "DecodeParms" => dictionary! { "Predictor" => 15, "Colors" => comps as i64, "BitsPerComponent" => bpc as i64, "Columns" => w as i64 } }, data, icc: None, mask: None })
    }
    pub fn pixels(im: DynamicImage, quality: Option<u8>) -> Result<Raw> {
        let (w, h, n, color, alpha) = split(im);
        if let (Some(q), None) = (quality, &alpha) { if w < 65535 && h < 65535 { let j = encode_jpeg(&color, w, h, n, q)?; let i = jpeg_info(&j).ok_or("The picture could not be saved as JPG.")?; return Ok(Self::jpeg(j, i)); } }
        let mut r = Self::lossless(&color, w, h, n)?; if let Some(a) = alpha { r.mask = Some(Box::new(Self::lossless(&a, w, h, 1)?)); } Ok(r)
    }
    /// Compressed without loss, by way of a PNG with per-row filters (much smaller than plain Deflate).
    fn lossless(px: &[u8], w: u32, h: u32, n: u8) -> Result<Raw> { let mut png = vec![]; image::ImageEncoder::write_image(image::codecs::png::PngEncoder::new_with_quality(&mut png, image::codecs::png::CompressionType::Default, image::codecs::png::FilterType::Adaptive), px, w, h, if n == 1 { image::ExtendedColorType::L8 } else { image::ExtendedColorType::Rgb8 }).map_err(|_| too_big())?; Self::png(&png).ok_or_else(|| Error::new("The picture could not be stored.")) }
    /// One bit per pixel (1 = black), stored the way fax machines do (CCITT Group 4).
    pub fn g4(data: Vec<u8>, w: u32, h: u32) -> Raw { Raw { w, h, orient: 1, dict: dictionary! { "ColorSpace" => "DeviceGray", "BitsPerComponent" => 1, "Filter" => "CCITTFaxDecode", "DecodeParms" => dictionary! { "K" => -1, "Columns" => w as i64, "Rows" => h as i64 } }, data, icc: None, mask: None } }
    pub fn add_to(self, doc: &mut Document) -> ObjectId {
        let mut d = self.dict; d.set("Type", "XObject"); d.set("Subtype", "Image"); d.set("Width", self.w as i64); d.set("Height", self.h as i64);
        if let Some((p, n)) = self.icc { let mut z = Stream::new(dictionary! { "N" => n, "Alternate" => match n { 1 => "DeviceGray", 3 => "DeviceRGB", _ => "DeviceCMYK" } }, p); let _ = z.compress(); let id = doc.add_object(z); d.set("ColorSpace", vec!["ICCBased".into(), Object::Reference(id)]); }
        if let Some(m) = self.mask { let id = m.add_to(doc); d.set("SMask", id); } let mut s = Stream::new(d, self.data); s.allows_compression = false; doc.add_object(s)
    }
}
pub fn encode_jpeg(px: &[u8], w: u32, h: u32, n: u8, q: u8) -> Result<Vec<u8>> {
    if w > 65535 || h > 65535 { return Err(too_big()); } let mut out = vec![]; let mut e = jpeg_encoder::Encoder::new(&mut out, q.clamp(1, 100)); e.set_optimized_huffman_tables(true); e.set_sampling_factor(if q >= 90 { jpeg_encoder::SamplingFactor::F_1_1 } else { jpeg_encoder::SamplingFactor::F_2_2 });
    e.encode(px, w as u16, h as u16, if n == 1 { jpeg_encoder::ColorType::Luma } else { jpeg_encoder::ColorType::Rgb }).map_err(|_| Error::new("The picture could not be saved as JPG."))?; Ok(out)
}

pub fn page_size(name: &str) -> (f32, f32) { match name { "A3" => (841.89, 1190.55), "A5" => (419.53, 595.28), "A6" => (297.64, 419.53), "B5" => (498.9, 708.66), "Letter" => (612., 792.), "Legal" => (612., 1008.), "Tabloid" => (792., 1224.), "Executive" => (521.86, 756.), _ => (595.28, 841.89) } }
pub fn mm(v: f32) -> f32 { v * 72.0 / 25.4 }

/// A PDF being built from pictures.
pub struct Album { doc: Document, tree: ObjectId, pages: Vec<Object> }
/// A box on a page, y up from the bottom.
pub struct Spot { pub x: f32, pub y: f32, pub w: f32, pub h: f32 }
impl Album {
    pub fn new() -> Self { let mut doc = Document::with_version("1.7"); let tree = doc.new_object_id(); Album { doc, tree, pages: vec![] } }
    pub fn len(&self) -> usize { self.pages.len() }
    pub fn add(&mut self, raw: Raw, page: (f32, f32), at: Spot, clip: Option<Spot>) {
        let m = turn(raw.orient); let id = raw.add_to(&mut self.doc); let n = num; let mut c = String::from("q\n"); if let Some(k) = clip { c += &format!("{} {} {} {} re W n\n", n(k.x), n(k.y), n(k.w), n(k.h)); }
        c += &format!("{} {} {} {} {} {} cm /Im Do Q", n(m[0] * at.w), n(m[1] * at.h), n(m[2] * at.w), n(m[3] * at.h), n(m[4] * at.w + at.x), n(m[5] * at.h + at.y));
        let body = self.doc.add_object(Stream::new(dictionary! {}, c.into_bytes())); let p = self.doc.add_object(dictionary! { "Type" => "Page", "Parent" => self.tree, "MediaBox" => vec![0.into(), 0.into(), pt(page.0), pt(page.1)], "Contents" => body, "Resources" => dictionary! { "XObject" => dictionary! { "Im" => id } } }); self.pages.push(p.into());
    }
    pub fn save(mut self, title: &str) -> Result<Vec<u8>> {
        if self.pages.is_empty() { og_core::bail!("There is nothing to put in the PDF."); } let n = self.pages.len() as i64; self.doc.objects.insert(self.tree, Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => self.pages, "Count" => n })); let cat = self.doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => self.tree }); self.doc.trailer.set("Root", cat); stamp(&mut self.doc, Some(title)); finish(&mut self.doc)
    }
}
fn pt(v: f32) -> Object { Object::Real((v as f64 * 100.0).round() / 100.0) }
/// A number for a content stream.
pub fn num(v: f32) -> String { let s = format!("{v:.4}"); let s = s.trim_end_matches('0').trim_end_matches('.'); if s.is_empty() || s == "-0" { "0".into() } else { s.into() } }
/// Say in the PDF's properties that Offgrid made it.
pub fn stamp(doc: &mut Document, title: Option<&str>) {
    let mut info = doc.trailer.get(b"Info").ok().and_then(|o| o.as_reference().ok()).and_then(|r| doc.get_dictionary(r).ok()).cloned().unwrap_or_default(); let text = |s: &str| lopdf::text_string(s); info.set("Producer", text("Offgrid")); if title.is_some() { info.set("Creator", text("Offgrid")); }
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) as i64; let (y, m, d) = crate::civil(t.div_euclid(86400)); let s = t.rem_euclid(86400); let when = Object::string_literal(format!("D:{y:04}{m:02}{d:02}{:02}{:02}{:02}Z", s / 3600, s / 60 % 60, s % 60)); if title.is_some() { info.set("CreationDate", when.clone()); } info.set("ModDate", when);
    if let Some(t) = title.filter(|t| !t.is_empty()) { info.set("Title", text(t)); } let id = doc.add_object(info); doc.trailer.set("Info", id);
}
pub fn finish(doc: &mut Document) -> Result<Vec<u8>> {
    let mut out = vec![]; doc.compress(); let o = lopdf::SaveOptions::builder().use_object_streams(true).use_xref_streams(true).compression_level(6).build(); doc.save_with_options(&mut out, o).map_err(|e| Error::new(format!("The PDF could not be written ({e}).")))?; Ok(out)
}
