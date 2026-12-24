//! Making ZIP, TAR and TAR.GZ files.
use crate::util::*;
use og_core::*;
use serde::Deserialize;
use std::collections::HashSet;
use std::io::Write;
use zip::{write::SimpleFileOptions, CompressionMethod, DateTime, ZipWriter};

/// Already compressed, so squeezing them again costs time and saves almost nothing.
const PACKED: &[&str] = &["zip", "png", "jpg", "jpeg", "webp", "gif", "avif", "heic", "heif", "jxl", "pdf", "mp4", "m4v", "mov", "mkv", "webm", "mp3", "m4a", "aac", "ogg", "opus", "flac", "gz", "tgz", "bz2", "xz", "zst", "7z", "rar", "docx", "xlsx", "pptx", "odt", "ods", "odp", "epub", "jar", "apk", "woff", "woff2", "ogenc"];

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Params {
    /// 0 to 9. 0 stores without compressing.
    level: Option<u32>,
    /// Milliseconds since 1970 in the person's own time zone, one per file. Missing means `now`.
    times: Vec<Option<i64>>,
    now: Option<i64>,
    /// "zip", "tar" or "tgz"
    format: String,
    name: String,
}

/// A name for every file, with (1), (2) and so on where one repeats.
pub struct Names(HashSet<String>);
impl Names {
    pub fn new() -> Self { Names(HashSet::new()) }
    pub fn unique(&mut self, name: &str) -> String {
        if self.0.insert(name.to_string()) { return name.to_string(); }
        let (dir, file) = name.rsplit_once('/').map(|(d, f)| (format!("{d}/"), f)).unwrap_or((String::new(), name));
        let (stem, ext) = match file.rsplit_once('.') { Some((s, e)) if !e.is_empty() => (s, format!(".{e}")), _ => (file, String::new()) };
        (1..).map(|i| format!("{dir}{stem} ({i}){ext}")).find(|n| self.0.insert(n.clone())).unwrap()
    }
}
/// The name as an archive should hold it: forward slashes, nothing before the first folder.
pub fn entry_name(n: &str) -> String { let s = n.replace('\\', "/"); let s = s.trim_start_matches('/'); if s.is_empty() { "file".into() } else { s.into() } }

/// Year, month, day, hour, minute, second.
pub fn civil(ms: i64) -> (i64, u8, u8, u8, u8, u8) {
    let secs = ms.div_euclid(1000); let (days, s) = (secs.div_euclid(86400), secs.rem_euclid(86400));
    let z = days + 719468; let era = z.div_euclid(146097); let doe = z.rem_euclid(146097); let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365; let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u8; let m = if mp < 10 { mp + 3 } else { mp - 9 } as u8; (yoe + era * 400 + (m <= 2) as i64, m, d, (s / 3600) as u8, (s / 60 % 60) as u8, (s % 60) as u8)
}
fn stamp(ms: i64) -> DateTime { let (y, mo, d, h, mi, s) = civil(ms); if y < 1980 { return DateTime::default(); } if y > 2107 { return DateTime::from_date_and_time(2107, 12, 31, 23, 59, 58).unwrap_or_default(); } DateTime::from_date_and_time(y as u16, mo, d, h, mi, s).unwrap_or_default() }
pub fn zip_err(e: zip::result::ZipError) -> Error { use zip::result::ZipError::*; match e { Io(e) => disk(e), e => Error::new(format!("The ZIP could not be made: {e}.")) } }

/// One file at a time into a ZIP, for callers that stream their input.
pub struct ZipOut { w: ZipWriter<Sink>, names: Names, level: u32 }
impl ZipOut {
    pub fn new(ctx: &Ctx, expect: u64, level: u32) -> Result<Self> { Ok(ZipOut { w: ZipWriter::new(Sink::new(ctx, expect)?), names: Names::new(), level: level.min(9) }) }
    pub fn start(&mut self, name: &str, size: u64, time: i64) -> Result<()> {
        let name = self.names.unique(&entry_name(name)); let opt = SimpleFileOptions::default().last_modified_time(stamp(time)).unix_permissions(0o644);
        if name.ends_with('/') { return self.w.add_directory(name, opt.unix_permissions(0o755)).map_err(zip_err); }
        let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
        let opt = if self.level == 0 || size == 0 || PACKED.contains(&ext.as_str()) { opt.compression_method(CompressionMethod::Stored) } else { opt.compression_method(CompressionMethod::Deflated).compression_level(Some(self.level as i64)) };
        // Close to 4 GB and over needs ZIP64 (a little early, because data that won't compress grows slightly).
        self.w.start_file(name, opt.large_file(size >= 0xF000_0000)).map_err(zip_err)
    }
    pub fn out(&mut self) -> &mut dyn Write { &mut self.w }
    pub fn finish(self) -> Result<Data> { self.w.finish().map_err(zip_err)?.finish() }
}

/// `files.zip`: every "Download all as ZIP" button.
pub fn zip(ctx: &Ctx, p: Value, files: Vec<Input>) -> Result<Reply> { make(ctx, Params { format: "zip".into(), ..params(p)? }, files) }
/// `files.pack`: the ZIP Creator, which can also make TAR and TAR.GZ.
pub fn pack(ctx: &Ctx, p: Value, files: Vec<Input>) -> Result<Reply> { make(ctx, params(p)?, files) }

fn make(ctx: &Ctx, p: Params, files: Vec<Input>) -> Result<Reply> {
    if files.is_empty() { bail!("Add at least one file."); }
    let total: u64 = files.iter().map(Input::len).sum(); let level = p.level.unwrap_or(6); let mut done = 0; let n = files.len();
    let time = |i: usize| p.times.get(i).copied().flatten().or(p.now).unwrap_or(0);
    let expect = total + files.iter().map(|f| f.name.len() as u64 * 2 + 1200).sum::<u64>();
    let (data, ext, mime) = match p.format.as_str() {
        "zip" | "" => {
            let mut z = ZipOut::new(ctx, expect, level)?;
            for (i, f) in files.iter().enumerate() { z.start(&f.name, f.len(), time(i))?; if !f.name.ends_with('/') { copy(ctx, &mut f.reader()?, z.out(), &mut done, total, &format!("Packing {} of {n}", i + 1), u64::MAX)?; } }
            (z.finish()?, "zip", "application/zip")
        }
        f @ ("tar" | "tgz") => {
            let sink = Sink::new(ctx, expect)?; let gz = f == "tgz";
            let out: Box<dyn Finish> = if gz { Box::new(flate2::write::GzEncoder::new(sink, flate2::Compression::new(level.min(9)))) } else { Box::new(sink) };
            let mut t = tar::Builder::new(out); let mut names = Names::new();
            for (i, f) in files.iter().enumerate() {
                let name = names.unique(&entry_name(&f.name)); let mut hd = tar::Header::new_gnu(); hd.set_mode(0o644); hd.set_mtime(time(i).max(0) as u64 / 1000); hd.set_size(f.len()); hd.set_entry_type(tar::EntryType::Regular);
                let mut r = Watched { ctx, inner: f.reader()?, done: &mut done, total, msg: format!("Packing {} of {n}", i + 1) };
                t.append_data(&mut hd, &name, &mut r).map_err(|e| if ctx.cancelled() { Error::coded("cancelled", "Cancelled.") } else { disk(e) })?;
            }
            (t.into_inner().map_err(disk)?.end()?, if gz { "tar.gz" } else { "tar" }, if gz { "application/gzip" } else { "application/x-tar" })
        }
        other => bail!("\"{other}\" is not a kind of archive this tool makes."),
    };
    let name = if p.name.is_empty() { format!("files.{ext}") } else { format!("{}.{ext}", p.name) };
    Ok(Reply::file(OutFile { name, mime: mime.into(), data }))
}
trait Finish: Write { fn end(self: Box<Self>) -> Result<Data>; }
impl Finish for Sink { fn end(self: Box<Self>) -> Result<Data> { self.finish() } }
impl Finish for flate2::write::GzEncoder<Sink> { fn end(self: Box<Self>) -> Result<Data> { (*self).finish().map_err(disk)?.finish() } }
struct Watched<'a, R> { ctx: &'a Ctx, inner: R, done: &'a mut u64, total: u64, msg: String }
impl<R: std::io::Read> std::io::Read for Watched<'_, R> { fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> { if self.ctx.cancelled() { return Err(std::io::Error::other("cancelled")); } let n = self.inner.read(b)?; *self.done += n as u64; if self.total > 0 { self.ctx.progress(*self.done as f32 / self.total as f32, self.msg.clone()); } Ok(n) } }
