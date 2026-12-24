//! What every engine crate shares: the shape of an operation, its input and output files, and the error type.
//!
//! An operation is a plain function `fn(&Ctx, Value, Vec<Input>) -> Result<Reply>`. Each crate lists its own in `pub const OPS: &[Op]`.
use serde::de::DeserializeOwned;
pub use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

/// Shown to the person as is, so write it in plain words.
#[derive(Debug, Clone)]
pub struct Error { pub msg: String, pub code: Option<&'static str> }
pub type Result<T, E = Error> = std::result::Result<T, E>;
impl Error {
    pub fn new(msg: impl Into<String>) -> Self { Error { msg: msg.into(), code: None } }
    /// With a code the screens can test for, such as "password" or "unsupported".
    pub fn coded(code: &'static str, msg: impl Into<String>) -> Self { Error { msg: msg.into(), code: Some(code) } }
}
impl std::fmt::Display for Error { fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { f.write_str(&self.msg) } }
impl std::error::Error for Error {}
impl From<std::io::Error> for Error { fn from(e: std::io::Error) -> Self { Error::new(e.to_string()) } }
impl From<serde_json::Error> for Error { fn from(e: serde_json::Error) -> Self { Error::new(format!("Bad settings for this tool: {e}")) } }
impl From<String> for Error { fn from(e: String) -> Self { Error::new(e) } }
impl From<&str> for Error { fn from(e: &str) -> Self { Error::new(e) } }
/// `bail!("No pages match {range}.")`
#[macro_export]
macro_rules! bail { ($($t:tt)*) => { return Err($crate::Error::new(format!($($t)*))) } }

/// One file handed to an operation: in memory, or on disk when it is big.
pub struct Input { pub name: String, pub mime: String, pub data: Data }
pub enum Data { Mem(Vec<u8>), File(PathBuf) }
impl Input {
    pub fn mem(name: impl Into<String>, data: Vec<u8>) -> Self { Input { name: name.into(), mime: String::new(), data: Data::Mem(data) } }
    /// The whole file in memory.
    pub fn bytes(self) -> Result<Vec<u8>> { match self.data { Data::Mem(v) => Ok(v), Data::File(p) => Ok(std::fs::read(p)?) } }
    pub fn len(&self) -> u64 { match &self.data { Data::Mem(v) => v.len() as u64, Data::File(p) => std::fs::metadata(p).map(|m| m.len()).unwrap_or(0) } }
    pub fn is_empty(&self) -> bool { self.len() == 0 }
    /// Read it as a stream, for work that does not need it all at once (hashing, zipping).
    pub fn reader(&self) -> Result<Box<dyn ReadSeek + '_>> { Ok(match &self.data { Data::Mem(v) => Box::new(std::io::Cursor::new(v.as_slice())), Data::File(p) => Box::new(std::io::BufReader::new(std::fs::File::open(p)?)) }) }
    /// Put it at `path` on disk (for programs such as ffmpeg).
    pub fn write_to(&self, path: &Path) -> Result<()> { match &self.data { Data::Mem(v) => std::fs::write(path, v)?, Data::File(p) => { std::fs::copy(p, path)?; } } Ok(()) }
    pub fn ext(&self) -> String { Path::new(&self.name).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default() }
    pub fn stem(&self) -> String { Path::new(&self.name).file_stem().map(|e| e.to_string_lossy().into_owned()).unwrap_or_else(|| "file".into()) }
}
pub trait ReadSeek: std::io::Read + std::io::Seek {}
impl<T: std::io::Read + std::io::Seek> ReadSeek for T {}

/// One file an operation made. `File` hands over a temporary file (it is moved or deleted afterwards).
pub struct OutFile { pub name: String, pub mime: String, pub data: Data }
impl OutFile {
    pub fn new(name: impl Into<String>, mime: impl Into<String>, data: Vec<u8>) -> Self { OutFile { name: name.into(), mime: mime.into(), data: Data::Mem(data) } }
    pub fn pdf(name: impl Into<String>, data: Vec<u8>) -> Self { Self::new(name, "application/pdf", data) }
    pub fn temp(name: impl Into<String>, mime: impl Into<String>, path: PathBuf) -> Self { OutFile { name: name.into(), mime: mime.into(), data: Data::File(path) } }
}
/// What an operation answers: facts for the screen (`meta`) and files.
#[derive(Default)]
pub struct Reply { pub meta: Value, pub files: Vec<OutFile> }
impl Reply {
    pub fn meta(meta: Value) -> Self { Reply { meta, files: vec![] } }
    pub fn file(f: OutFile) -> Self { Reply { meta: Value::Null, files: vec![f] } }
    pub fn files(files: Vec<OutFile>) -> Self { Reply { meta: Value::Null, files } }
    pub fn with(mut self, meta: Value) -> Self { self.meta = meta; self }
}
pub type OpFn = fn(&Ctx, Value, Vec<Input>) -> Result<Reply>;
pub type Op = (&'static str, OpFn);
/// Read an operation's settings into a struct: `let p: Params = params(v)?;`
pub fn params<T: DeserializeOwned>(v: Value) -> Result<T> { Ok(serde_json::from_value(v)?) }

/// Given to every operation: progress, cancelling, scratch space and where the bundled programs are.
pub struct Ctx { pub job: Arc<Job>, pub scratch: PathBuf, pub ffmpeg: Option<PathBuf> }
#[derive(Default)]
pub struct Job { progress: Mutex<(f32, String)>, cancelled: AtomicBool }
impl Job {
    pub fn cancel(&self) { self.cancelled.store(true, Ordering::Relaxed) }
    pub fn progress(&self) -> (f32, String) { self.progress.lock().unwrap().clone() }
}
static COUNTER: AtomicU64 = AtomicU64::new(0);
impl Ctx {
    /// `fraction` from 0 to 1.
    pub fn progress(&self, fraction: f32, msg: impl Into<String>) { *self.job.progress.lock().unwrap() = (fraction.clamp(0.0, 1.0), msg.into()); }
    /// Call this between pages or files, so Cancel works: `ctx.check()?;`
    pub fn check(&self) -> Result<()> { if self.cancelled() { Err(Error::coded("cancelled", "Cancelled.")) } else { Ok(()) } }
    pub fn cancelled(&self) -> bool { self.job.cancelled.load(Ordering::Relaxed) }
    /// A new folder of its own for this job's temporary files. It is deleted when the value is dropped.
    pub fn temp_dir(&self) -> Result<TempDir> { let p = self.scratch.join(format!("job-{}-{}", std::process::id(), COUNTER.fetch_add(1, Ordering::Relaxed))); std::fs::create_dir_all(&p)?; Ok(TempDir(p)) }
    /// A path for one temporary output that outlives the operation (for `OutFile::temp`).
    pub fn temp_file(&self, ext: &str) -> PathBuf { self.scratch.join(format!("out-{}-{}.{ext}", std::process::id(), COUNTER.fetch_add(1, Ordering::Relaxed))) }
    /// For unit tests.
    pub fn test() -> Self { let scratch = std::env::temp_dir().join("offgrid-test-scratch"); std::fs::create_dir_all(&scratch).unwrap(); Ctx { job: Arc::default(), scratch, ffmpeg: std::env::var_os("OFFGRID_FFMPEG").map(Into::into).or_else(|| Some("ffmpeg".into())) } }
}
pub struct TempDir(PathBuf);
impl TempDir { pub fn path(&self) -> &Path { &self.0 } }
impl Drop for TempDir { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }
