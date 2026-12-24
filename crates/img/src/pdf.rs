//! A small PDF writer for pages that are one picture each.
use std::io::Write;
pub enum Data { Jpeg(Vec<u8>), Rgb(Vec<u8>) }
pub struct Page { pub w: f64, pub h: f64, /** x, y (from the bottom), width, height */ pub at: [f64; 4], pub iw: u32, pub ih: u32, pub gray: bool, pub data: Data }

pub fn write(pages: Vec<Page>) -> Vec<u8> {
    let mut o = b"%PDF-1.5\n%\xe2\xe3\xcf\xd3\n".to_vec(); let mut at = vec![]; let n = pages.len(); let f = |v: f64| { let s = format!("{v:.3}"); s.trim_end_matches('0').trim_end_matches('.').to_string() };
    let mut obj = |o: &mut Vec<u8>, head: String, body: Option<&[u8]>| { at.push(o.len()); let _ = write!(o, "{} 0 obj\n{head}", at.len()); if let Some(b) = body { o.extend(b"\nstream\n"); o.extend(b); o.extend(b"\nendstream"); } o.extend(b"\nendobj\n"); };
    obj(&mut o, "<< /Type /Catalog /Pages 2 0 R >>".into(), None); obj(&mut o, format!("<< /Type /Pages /Count {n} /Kids [{}] >>", (0..n).map(|i| format!("{} 0 R", 3 + i * 3)).collect::<Vec<_>>().join(" ")), None);
    for (i, p) in pages.into_iter().enumerate() { let id = 3 + i * 3;
        obj(&mut o, format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {} {}] /Resources << /XObject << /Im0 {} 0 R >> >> /Contents {} 0 R >>", f(p.w), f(p.h), id + 2, id + 1), None);
        let c = format!("q {} 0 0 {} {} {} cm /Im0 Do Q", f(p.at[2]), f(p.at[3]), f(p.at[0]), f(p.at[1])); obj(&mut o, format!("<< /Length {} >>", c.len()), Some(c.as_bytes()));
        let (filter, data) = match p.data { Data::Jpeg(b) => ("/DCTDecode", b), Data::Rgb(b) => { let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default()); let _ = z.write_all(&b); ("/FlateDecode", z.finish().unwrap_or_default()) } };
        obj(&mut o, format!("<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace /{} /BitsPerComponent 8 /Filter {filter} /Length {} >>", p.iw, p.ih, if p.gray { "DeviceGray" } else { "DeviceRGB" }, data.len()), Some(&data)); }
    let x = o.len(); let _ = write!(o, "xref\n0 {}\n0000000000 65535 f \n", at.len() + 1); for a in &at { let _ = write!(o, "{a:010} 00000 n \n"); } let _ = write!(o, "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n", at.len() + 1); o
}
