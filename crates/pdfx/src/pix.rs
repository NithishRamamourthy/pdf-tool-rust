//! Pictures: encoding, cropping and simple drawing on RGB pixels.
use og_core::*;

/// More pixels than this in one picture is refused or scaled down.
pub const MAX_PIXELS: u64 = 150_000_000;

/// An 8-bit RGB picture.
pub struct Pic { pub w: u32, pub h: u32, pub rgb: Vec<u8> }
impl Pic {
    pub fn new(w: u32, h: u32, rgb: Vec<u8>) -> Result<Self> {
        if w == 0 || h == 0 || rgb.len() as u64 != w as u64 * h as u64 * 3 { bail!("The picture data does not match its size."); }
        Ok(Pic { w, h, rgb })
    }
    /// From RGBA (straight alpha), on white.
    pub fn from_rgba(w: u32, h: u32, d: &[u8]) -> Result<Self> {
        if w == 0 || h == 0 || d.len() as u64 != w as u64 * h as u64 * 4 { bail!("The picture data does not match its size."); }
        let mut rgb = Vec::with_capacity(d.len() / 4 * 3);
        for p in d.chunks_exact(4) { if p[3] == 255 { rgb.extend_from_slice(&p[..3]); } else { let a = p[3] as u32; rgb.extend(p[..3].iter().map(|c| ((*c as u32 * a + 255 * (255 - a) + 127) / 255) as u8)); } }
        Pic::new(w, h, rgb)
    }
    pub fn crop(self, x: u32, y: u32, w: u32, h: u32) -> Self {
        let x = x.min(self.w - 1); let y = y.min(self.h - 1); let w = w.clamp(1, self.w - x); let h = h.clamp(1, self.h - y);
        if (x, y, w, h) == (0, 0, self.w, self.h) { return self; }
        let mut rgb = Vec::with_capacity(w as usize * h as usize * 3);
        for r in y..y + h { let o = (r as usize * self.w as usize + x as usize) * 3; rgb.extend_from_slice(&self.rgb[o..o + w as usize * 3]); }
        Pic { w, h, rgb }
    }
    /// Fill a box given in pixels (fractions are rounded outwards, so nothing shows at the edge).
    pub fn black_box(&mut self, x: f64, y: f64, w: f64, h: f64) {
        let (x, w) = if w < 0.0 { (x + w, -w) } else { (x, w) }; let (y, h) = if h < 0.0 { (y + h, -h) } else { (y, h) };
        let x0 = x.floor().clamp(0.0, self.w as f64) as usize; let x1 = (x + w).ceil().clamp(0.0, self.w as f64) as usize;
        let y0 = y.floor().clamp(0.0, self.h as f64) as usize; let y1 = (y + h).ceil().clamp(0.0, self.h as f64) as usize;
        if x1 <= x0 { return; }
        for r in y0..y1 { let o = r * self.w as usize * 3; self.rgb[o + x0 * 3..o + x1 * 3].fill(0); }
    }
    fn is_grey(&self) -> bool { self.rgb.chunks_exact(3).all(|p| p[0] == p[1] && p[1] == p[2]) }
    fn to_grey(&self) -> Vec<u8> { self.rgb.chunks_exact(3).map(|p| p[0]).collect() }
}

pub fn ext(fmt: &str) -> &'static str { match fmt { "jpeg" | "jpg" => "jpg", "webp" => "webp", _ => "png" } }
pub fn mime(fmt: &str) -> &'static str { match fmt { "jpeg" | "jpg" => "image/jpeg", "webp" => "image/webp", _ => "image/png" } }

/// `quality` is 1 to 100 (JPG and WebP). `dpi` is written into the file, so a print keeps the right size.
pub fn encode(p: &Pic, fmt: &str, quality: f32, dpi: Option<f64>) -> Result<Vec<u8>> {
    let grey = fmt != "webp" && p.is_grey(); let buf; let data: &[u8] = if grey { buf = p.to_grey(); &buf } else { &p.rgb };
    encode_raw(p.w, p.h, data, if grey { 1 } else { 3 }, fmt, quality, dpi)
}
/// `channels`: 1 grey, 3 RGB, 4 RGBA (PNG and WebP keep the see-through parts).
pub fn encode_raw(w: u32, h: u32, data: &[u8], channels: u8, fmt: &str, quality: f32, dpi: Option<f64>) -> Result<Vec<u8>> {
    let q = quality.clamp(1.0, 100.0); let bad = |e: &dyn std::fmt::Display| Error::new(format!("The picture could not be saved ({e})."));
    Ok(match fmt {
        "png" => { let mut out = Vec::new(); { let mut e = png::Encoder::new(&mut out, w, h); e.set_depth(png::BitDepth::Eight); e.set_color(match channels { 1 => png::ColorType::Grayscale, 3 => png::ColorType::Rgb, _ => png::ColorType::Rgba });
            e.set_compression(if data.len() > 40_000_000 { png::Compression::Fast } else { png::Compression::Balanced });
            if let Some(d) = dpi { let ppm = (d / 0.0254).round() as u32; e.set_pixel_dims(Some(png::PixelDimensions { xppu: ppm, yppu: ppm, unit: png::Unit::Meter })); }
            let mut wr = e.write_header().map_err(|e| bad(&e))?; wr.write_image_data(data).map_err(|e| bad(&e))?; wr.finish().map_err(|e| bad(&e))?; } out }
        "jpeg" | "jpg" => { if w > 65500 || h > 65500 { bail!("JPG pictures can be at most 65,500 pixels wide or tall. Pick PNG or a lower resolution."); }
            let mut out = Vec::new(); let mut e = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, q.round() as u8);
            if let Some(d) = dpi { let d = d.round().clamp(1.0, 65535.0) as u16; e.set_pixel_density(image::codecs::jpeg::PixelDensity { density: (d, d), unit: image::codecs::jpeg::PixelDensityUnit::Inches }); }
            let flat; let (data, ct) = match channels { 1 => (data, image::ExtendedColorType::L8), 3 => (data, image::ExtendedColorType::Rgb8), _ => { flat = Pic::from_rgba(w, h, data)?; (&flat.rgb[..], image::ExtendedColorType::Rgb8) } };
            e.encode(data, w, h, ct).map_err(|e| bad(&e))?; out }
        "webp" => { if w > 16383 || h > 16383 { bail!("WebP pictures can be at most 16,383 pixels wide or tall. Pick PNG or JPG, or a lower resolution."); }
            let wide; let (data, layout) = match channels { 1 => { wide = data.iter().flat_map(|g| [*g, *g, *g]).collect::<Vec<u8>>(); (&wide[..], webp::PixelLayout::Rgb) } 3 => (data, webp::PixelLayout::Rgb), _ => (data, webp::PixelLayout::Rgba) };
            let e = webp::Encoder::new(data, layout, w, h); if q >= 100.0 { e.encode_lossless().to_vec() } else { e.encode(q).to_vec() } }
        _ => bail!("{fmt} is not a picture format this tool can save."),
    })
}
/// Read a PNG, JPG or WebP that the screen sent, refusing absurd sizes. Gives RGBA.
pub fn decode(bytes: &[u8]) -> Result<image::RgbaImage> {
    let oops = |_| Error::new("One of the pictures could not be read. Try saving it as PNG or JPG first.");
    let mut r = image::ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format().map_err(|_| Error::new("One of the pictures could not be read."))?;
    let mut l = image::Limits::default(); l.max_image_width = Some(30_000); l.max_image_height = Some(30_000); l.max_alloc = Some(1 << 30); r.limits(l);
    Ok(r.decode().map_err(oops)?.into_rgba8())
}
