//! Small things the operations share.
use og_core::*;
use std::fs::File;
use std::io::{self, BufWriter, Cursor, Read, Seek, SeekFrom, Write};
use std::path::PathBuf;

/// Results up to this size are built in memory, bigger ones in a temporary file.
pub const IN_MEMORY: u64 = 32 << 20;

/// An output being written: in memory, or in a temporary file that is deleted unless it is handed over.
pub enum Sink { Mem(Cursor<Vec<u8>>), File(BufWriter<File>, Temp) }
/// A temporary file that goes away when the value is dropped, unless `keep` was called.
pub struct Temp(Option<PathBuf>);
impl Temp {
    pub fn new(p: PathBuf) -> Self { Temp(Some(p)) }
    pub fn path(&self) -> &PathBuf { self.0.as_ref().unwrap() }
    pub fn keep(mut self) -> PathBuf { self.0.take().unwrap() }
}
impl Drop for Temp { fn drop(&mut self) { if let Some(p) = &self.0 { let _ = std::fs::remove_file(p); } } }
impl Sink {
    /// `expect` is the size the result may reach.
    pub fn new(ctx: &Ctx, expect: u64) -> Result<Self> {
        if expect <= IN_MEMORY { return Ok(Sink::Mem(Cursor::new(Vec::new()))); }
        let p = ctx.temp_file("tmp"); let f = File::options().read(true).write(true).create(true).truncate(true).open(&p)?; Ok(Sink::File(BufWriter::with_capacity(1 << 20, f), Temp::new(p)))
    }
    pub fn finish(self) -> Result<Data> { Ok(match self { Sink::Mem(c) => Data::Mem(c.into_inner()), Sink::File(w, t) => { w.into_inner().map_err(|e| disk(e.into_error()))?; Data::File(t.keep()) } }) }
}
impl Write for Sink {
    fn write(&mut self, b: &[u8]) -> io::Result<usize> { match self { Sink::Mem(c) => c.write(b), Sink::File(f, _) => f.write(b) } }
    fn flush(&mut self) -> io::Result<()> { match self { Sink::Mem(c) => c.flush(), Sink::File(f, _) => f.flush() } }
}
impl Seek for Sink { fn seek(&mut self, p: SeekFrom) -> io::Result<u64> { match self { Sink::Mem(c) => c.seek(p), Sink::File(f, _) => f.seek(p) } } }

/// Problems with the disk, in plain words.
pub fn disk(e: io::Error) -> Error { match e.kind() { io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => Error::new("There is not enough free space on the disk for this. Free some space and try again."), _ => Error::new(e.to_string()) } }

/// Copy everything, with progress from `done` out of `total` bytes, stopping when cancelled. Refuses to write more than `max` bytes.
pub fn copy(ctx: &Ctx, from: &mut dyn Read, to: &mut dyn Write, done: &mut u64, total: u64, msg: &str, max: u64) -> Result<u64> {
    let mut buf = vec![0u8; 256 << 10]; let mut n = 0u64;
    loop {
        ctx.check()?; let k = match from.read(&mut buf) { Ok(0) => return Ok(n), Ok(k) => k, Err(e) if e.kind() == io::ErrorKind::Interrupted => continue, Err(e) => return Err(e.into()) };
        n += k as u64; if n > max { return Err(Error::coded("too_big", "This holds more data than it says it does, so it was stopped.")); }
        to.write_all(&buf[..k]).map_err(disk)?; *done += k as u64; if total > 0 { ctx.progress(*done as f32 / total as f32, msg); }
    }
}
pub fn random<const N: usize>() -> Result<[u8; N]> { let mut b = [0u8; N]; getrandom::fill(&mut b).map_err(|_| Error::new("This computer could not give random numbers, so nothing was made."))?; Ok(b) }
pub fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
/// "1.5 MB", counted the way the screens do.
pub fn human(n: u64) -> String { let u = ["B", "KB", "MB", "GB", "TB", "PB", "EB"]; let (mut v, mut i) = (n as f64, 0); while v >= 1024.0 && i < 6 { v /= 1024.0; i += 1; } if i == 0 { format!("{n} B") } else { format!("{v:.1} {}", u[i]) } }
