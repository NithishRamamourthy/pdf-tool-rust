//! Reading and writing the ZIP files that Word, PowerPoint, Excel and e-books are.
use og_core::{Error, Result};
use std::collections::HashMap;
use std::io::{Cursor, Read, Write};

const MAX_PART: u64 = 800 << 20;
/// A ZIP opened for reading. Names are matched without case, as Office does.
pub struct Pack { zip: zip::ZipArchive<Cursor<Vec<u8>>>, names: HashMap<String, usize> }
impl Pack {
    pub fn open(b: Vec<u8>, what: &str) -> Result<Pack> {
        if b.starts_with(&[0xd0, 0xcf, 0x11, 0xe0]) { return Err(Error::coded("unsupported", format!("This is an older file or it is locked with a password, so it can't be read as {what}. Open it in the program that made it and save a copy without a password first."))); }
        let mut zip = zip::ZipArchive::new(Cursor::new(b)).map_err(|_| Error::new(format!("This does not look like {what}, or the file is damaged.")))?; let mut names = HashMap::new(); for i in 0..zip.len() { if let Ok(f) = zip.by_index_raw(i) { if let Ok(n) = f.name() { names.insert(n.replace('\\', "/").trim_start_matches('/').to_lowercase(), i); } } } Ok(Pack { zip, names })
    }
    pub fn has(&self, n: &str) -> bool { self.names.contains_key(&n.to_lowercase()) }
    pub fn get(&mut self, n: &str) -> Option<Vec<u8>> { let i = *self.names.get(&n.to_lowercase())?; let f = self.zip.by_index(i).ok()?; let mut out = Vec::with_capacity(f.size().min(1 << 24) as usize); f.take(MAX_PART + 1).read_to_end(&mut out).ok()?; (out.len() as u64 <= MAX_PART).then_some(out) }
    pub fn text(&mut self, n: &str) -> Option<String> { self.get(n).map(|b| crate::text::decode(&b)) }
}
/// "../media/a.png" seen from "word/document.xml". `#part` and %20 are taken care of.
pub fn resolve(base: &str, rel: &str) -> String {
    let rel = String::from_utf8_lossy(&crate::blocks::unescape(rel.split('#').next().unwrap_or(""))).into_owned(); if let Some(r) = rel.strip_prefix('/') { return r.to_string(); }
    let mut p: Vec<&str> = base.rsplit_once('/').map(|b| b.0.split('/').collect()).unwrap_or_default(); for s in rel.split('/') { match s { ".." => { p.pop(); } "." | "" => {} s => p.push(s) } } p.join("/")
}
pub struct Zip(zip::ZipWriter<Cursor<Vec<u8>>>);
impl Zip {
    pub fn new() -> Self { Zip(zip::ZipWriter::new(Cursor::new(vec![]))) }
    pub fn add(&mut self, name: &str, data: &[u8]) -> Result<()> {
        let low = name.to_lowercase(); let raw = name == "mimetype" || [".png", ".jpg", ".jpeg", ".zip", ".pdf"].iter().any(|e| low.ends_with(e)); let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) as i64; let (y, m, d) = crate::civil(t.div_euclid(86400)); let s = t.rem_euclid(86400);
        let o = zip::write::SimpleFileOptions::default().compression_method(if raw { zip::CompressionMethod::Stored } else { zip::CompressionMethod::Deflated }).last_modified_time(zip::DateTime::from_date_and_time(y as u16, m as u8, d as u8, (s / 3600) as u8, (s / 60 % 60) as u8, (s % 60) as u8).unwrap_or_default()).large_file(data.len() as u64 > 3 << 30);
        self.0.start_file(name, o).map_err(|e| Error::new(e.to_string()))?; self.0.write_all(data)?; Ok(())
    }
    pub fn done(self) -> Result<Vec<u8>> { Ok(self.0.finish().map_err(|e| Error::new(e.to_string()))?.into_inner()) }
}
