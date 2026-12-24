//! Turns one request frame from the screens into one reply frame (see ui/assets/js/native.js for the format).
//! `core.*` operations live here; everything else comes from the area crates' `OPS` lists.
use og_core::*;
use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};

const INLINE_MAX: u64 = 24 * 1024 * 1024;

/// What only the desktop shell can do. The test bridge has its own, without windows.
pub trait Host: Send + Sync {
    fn default_dir(&self) -> PathBuf;
    /// Ask where to save. None when cancelled.
    fn ask_save(&self, name: &str, dir: &Path) -> Option<PathBuf>;
    fn pick_folder(&self) -> Option<PathBuf>;
    /// Show the file in its folder.
    fn reveal(&self, path: &Path);
    fn open(&self, path: &Path);
}
pub struct Engine { ops: HashMap<&'static str, OpFn>, jobs: Mutex<HashMap<String, Arc<Job>>>, saved: Mutex<Vec<PathBuf>>, picked: Mutex<Vec<PathBuf>>, scratch: PathBuf, config: PathBuf, ffmpeg: Option<PathBuf>, host: Box<dyn Host> }

fn all_ops() -> Vec<&'static [Op]> {
    vec![
        #[cfg(feature = "pdf")] og_pdf::OPS,
        #[cfg(feature = "pdfx")] og_pdfx::OPS,
        #[cfg(feature = "docs")] og_docs::OPS,
        #[cfg(feature = "img")] og_img::OPS,
        #[cfg(feature = "files")] og_files::OPS,
        #[cfg(feature = "media")] og_media::OPS,
    ]
}
#[derive(serde::Deserialize)]
struct Head { op: String, #[serde(default)] params: Value, #[serde(default)] job: Option<String>, #[serde(default)] inputs: Vec<InHead> }
#[derive(serde::Deserialize)]
struct InHead { #[serde(default)] name: String, #[serde(default)] mime: String, #[serde(default)] size: usize, #[serde(default)] spool: Option<String> }
struct Drops(Vec<PathBuf>);
impl Drop for Drops { fn drop(&mut self) { for p in &self.0 { let _ = std::fs::remove_file(p); } } }

impl Engine {
    /// `scratch` is emptied on start. `config` is the settings file.
    pub fn new(scratch: PathBuf, config: PathBuf, ffmpeg: Option<PathBuf>, host: Box<dyn Host>) -> Self {
        let _ = std::fs::remove_dir_all(&scratch); let _ = std::fs::create_dir_all(&scratch);
        let mut ops = HashMap::new(); for list in all_ops() { for (n, f) in list { if ops.insert(*n, *f).is_some() { panic!("operation {n} is defined twice"); } } }
        Engine { ops, jobs: Mutex::default(), saved: Mutex::default(), picked: Mutex::default(), scratch, config, ffmpeg, host }
    }
    pub fn op_names(&self) -> Vec<&'static str> { let mut v: Vec<_> = self.ops.keys().copied().collect(); v.sort(); v }
    /// Stop everything that is running (the window is closing).
    pub fn stop_jobs(&self) { for j in self.jobs.lock().unwrap_or_else(|e| e.into_inner()).values() { j.cancel(); } #[cfg(feature = "media")] og_media::stop_all(); }
    pub fn clean_up(&self) { let _ = std::fs::remove_dir_all(&self.scratch); }

    /// One request in, one reply out. Never panics and never fails: problems come back as `{ error }`.
    pub fn handle(&self, frame: &[u8]) -> Vec<u8> {
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.run(frame)));
        let r = match r { Ok(r) => r, Err(p) => { let why = p.downcast_ref::<String>().cloned().or_else(|| p.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default(); eprintln!("engine panic: {why}"); Err(Error::coded("crash", "Something in this file tripped the tool up, so it stopped. Your file is unchanged.")) } };
        match r.and_then(|r| self.pack(r)) { Ok(b) => b, Err(e) => frame_of(&json!({ "error": e.msg, "code": e.code }), &[]) }
    }
    fn run(&self, frame: &[u8]) -> Result<Reply> {
        let short = || Error::new("The request was cut short.");
        let len = u32::from_le_bytes(frame.get(..4).ok_or_else(short)?.try_into().unwrap()) as usize;
        let head: Head = serde_json::from_slice(frame.get(4..4 + len).ok_or_else(short)?)?; let mut rest = &frame[4 + len..];
        let mut inputs = Vec::new(); let mut drops = Drops(vec![]);
        for h in head.inputs {
            let data = match h.spool { Some(id) => { let p = self.spool(&id)?; drops.0.push(p.clone()); Data::File(p) } None => { if rest.len() < h.size { return Err(short()); } let (a, b) = rest.split_at(h.size); rest = b; Data::Mem(a.to_vec()) } };
            inputs.push(Input { name: h.name, mime: h.mime, data });
        }
        if let Some(name) = head.op.strip_prefix("core.") { return self.core(name, head.params, inputs); }
        let f = *self.ops.get(head.op.as_str()).ok_or_else(|| Error::coded("unknown_op", format!("This build has no \"{}\" tool.", head.op)))?;
        let job: Arc<Job> = Arc::default(); let id = head.job.unwrap_or_default(); self.jobs.lock().unwrap().insert(id.clone(), job.clone());
        struct Done<'a>(&'a Engine, String); impl Drop for Done<'_> { fn drop(&mut self) { self.0.jobs.lock().unwrap_or_else(|e| e.into_inner()).remove(&self.1); } }
        let _done = Done(self, id);
        f(&Ctx { job, scratch: self.scratch.clone(), ffmpeg: self.ffmpeg.clone() }, head.params, inputs)
    }
    fn spool(&self, id: &str) -> Result<PathBuf> { if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') { bail!("Bad file handle."); } Ok(self.scratch.join(format!("spool-{id}"))) }
    fn pack(&self, r: Reply) -> Result<Vec<u8>> {
        let mut heads = vec![]; let mut parts: Vec<Vec<u8>> = vec![]; let mut room = INLINE_MAX; static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        for f in r.files {
            let size = match &f.data { Data::Mem(v) => v.len() as u64, Data::File(p) => std::fs::metadata(p)?.len() };
            if size <= room { room -= size; let b = match f.data { Data::Mem(v) => v, Data::File(p) => { let v = std::fs::read(&p)?; let _ = std::fs::remove_file(&p); v } }; heads.push(json!({ "name": f.name, "mime": f.mime, "size": size })); parts.push(b); }
            else { let id = format!("out-{}", N.fetch_add(1, std::sync::atomic::Ordering::Relaxed)); let to = self.spool(&id)?; match f.data { Data::Mem(v) => std::fs::write(&to, v)?, Data::File(p) => if std::fs::rename(&p, &to).is_err() { std::fs::copy(&p, &to)?; let _ = std::fs::remove_file(&p); } } heads.push(json!({ "name": f.name, "mime": f.mime, "size": size, "spool": id })); }
        }
        Ok(frame_of(&json!({ "meta": r.meta, "files": heads }), &parts))
    }
    fn settings(&self) -> Value { std::fs::read(&self.config).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_else(|| json!({})) }
    fn core(&self, op: &str, p: Value, mut inputs: Vec<Input>) -> Result<Reply> {
        let s = |k: &str| p.get(k).and_then(Value::as_str).unwrap_or_default().to_string(); let n = |k: &str| p.get(k).and_then(Value::as_u64).unwrap_or(0);
        Ok(match op {
            "spool_put" => { let path = self.spool(&s("id"))?; let mut f = std::fs::OpenOptions::new().create(true).truncate(false).write(true).open(path)?; f.seek(SeekFrom::Start(n("offset")))?; f.write_all(&inputs.remove(0).bytes()?)?; Reply::default() }
            "spool_get" => { let mut f = std::fs::File::open(self.spool(&s("id"))?)?; f.seek(SeekFrom::Start(n("offset")))?; let mut b = Vec::new(); f.take(n("len").min(INLINE_MAX)).read_to_end(&mut b)?; Reply::file(OutFile::new("", "", b)) }
            "spool_drop" => { let _ = std::fs::remove_file(self.spool(&s("id"))?); Reply::default() }
            "progress" => Reply::meta(self.jobs.lock().unwrap().get(&s("job")).map(|j| { let (p, m) = j.progress(); json!({ "p": p, "msg": m }) }).unwrap_or(Value::Null)),
            "cancel" => { if let Some(j) = self.jobs.lock().unwrap().get(&s("job")) { j.cancel(); } Reply::default() }
            "ops" => Reply::meta(json!(self.op_names())),
            "settings_get" => { let mut v = self.settings(); v["defaultDir"] = json!(self.host.default_dir()); v["version"] = json!(env!("CARGO_PKG_VERSION")); v["ffmpeg"] = json!(self.ffmpeg.is_some()); Reply::meta(v) }
            "settings_set" => { let mut v = self.settings(); for k in ["saveMode", "saveDir"] { if let Some(x) = p.get(k) { v[k] = x.clone(); } } if let Some(d) = self.config.parent() { std::fs::create_dir_all(d)?; } std::fs::write(&self.config, serde_json::to_vec_pretty(&v)?)?; return self.core("settings_get", Value::Null, vec![]); }
            "save" => { let set = self.settings(); let name = clean_name(&s("name")); let mut dir = set["saveDir"].as_str().map(PathBuf::from).filter(|d| d.is_dir()).unwrap_or_else(|| self.host.default_dir()); if !dir.is_dir() { let _ = std::fs::create_dir_all(&dir); if !dir.is_dir() { dir = std::env::temp_dir(); } }
                let path = if set["saveMode"] == "ask" { match self.host.ask_save(&name, &dir) { Some(p) => p, None => return Ok(Reply::meta(Value::Null)) } } else { unused(&dir, &name) };
                put(inputs.remove(0), &path)?; self.saved.lock().unwrap().push(path.clone()); Reply::meta(json!({ "path": path, "name": path.file_name().map(|n| n.to_string_lossy()), "asked": name })) }
            "save_many" => { let dir = PathBuf::from(s("dir")); if !self.picked.lock().unwrap().contains(&dir) { bail!("Choose the folder first."); } let mut count = 0; for f in inputs { let rel = f.name.replace('\\', "/"); let mut to = dir.clone(); for c in Path::new(&rel).components() { match c { Component::Normal(x) => to.push(clean_name(&x.to_string_lossy())), Component::CurDir => {} _ => bail!("{rel} points outside the folder, so nothing more was written.") } } if to == dir { continue; } if let Some(d) = to.parent() { std::fs::create_dir_all(d)?; } let to = if to.exists() { unused(to.parent().unwrap(), &to.file_name().unwrap().to_string_lossy()) } else { to }; put(f, &to)?; count += 1; } Reply::meta(json!({ "count": count })) }
            "pick_folder" => match self.host.pick_folder() { Some(d) => { self.picked.lock().unwrap().push(d.clone()); Reply::meta(json!({ "path": d })) } None => Reply::default() },
            // Only files this app has just saved can be shown or opened, so a page can't ask for anything else.
            "reveal" | "open" => { let path = PathBuf::from(s("path")); if !self.saved.lock().unwrap().contains(&path) { bail!("Only files saved from here can be opened."); } if op == "open" { self.host.open(&path) } else { self.host.reveal(&path) } Reply::default() }
            _ => bail!("This build has no \"core.{op}\" step."),
        })
    }
}
fn put(f: Input, to: &Path) -> Result<()> { match f.data { Data::Mem(v) => std::fs::write(to, v).map_err(|e| Error::new(format!("{} ({e})", to.display())))?, Data::File(p) => if std::fs::rename(&p, to).is_err() { std::fs::copy(&p, to).map_err(|e| Error::new(format!("{} ({e})", to.display())))?; } } Ok(()) }
fn frame_of(head: &Value, parts: &[Vec<u8>]) -> Vec<u8> { let h = serde_json::to_vec(head).unwrap(); let mut out = Vec::with_capacity(4 + h.len() + parts.iter().map(Vec::len).sum::<usize>()); out.extend((h.len() as u32).to_le_bytes()); out.extend(h); for p in parts { out.extend_from_slice(p); } out }
/// A file name Windows accepts, with nothing in it that could point to another folder.
pub fn clean_name(n: &str) -> String {
    let mut s: String = n.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c }).collect(); while s.ends_with(['.', ' ']) { s.pop(); } let s = s.trim_start().to_string();
    let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase(); let dev = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.as_bytes()[3].is_ascii_digit());
    let s = if s.is_empty() || s.chars().all(|c| c == '.') { "file".to_string() } else if dev { format!("_{s}") } else { s };
    if s.len() <= 200 { return s; } let (a, e) = s.rsplit_once('.').filter(|(_, e)| e.len() < 12).map(|(a, e)| (a, format!(".{e}"))).unwrap_or((&s, String::new())); let mut k = 200 - e.len(); while !a.is_char_boundary(k) { k -= 1; } format!("{}{e}", &a[..k])
}
/// `name`, or `name (1)` and so on when it is taken.
fn unused(dir: &Path, name: &str) -> PathBuf {
    let p = dir.join(name); if !p.exists() { return p; } let (a, e) = match name.rsplit_once('.') { Some((a, e)) if !a.is_empty() => (a.to_string(), format!(".{e}")), _ => (name.to_string(), String::new()) };
    (1..).map(|i| dir.join(format!("{a} ({i}){e}"))).find(|p| !p.exists()).unwrap()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn names() { assert_eq!(clean_name("a/b:c?.pdf"), "a_b_c_.pdf"); assert_eq!(clean_name("..\\x"), ".._x"); assert_eq!(clean_name("con.txt"), "_con.txt"); assert_eq!(clean_name("... "), "file"); assert!(clean_name(&("é".repeat(300) + ".pdf")).ends_with(".pdf")); }
}
