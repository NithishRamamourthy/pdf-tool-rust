//! Starting ffmpeg, following its progress, stopping it, and putting its complaints into plain words.
use crate::guard;
use og_core::*;
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> { m.lock().unwrap_or_else(|e| e.into_inner()) }

/// The first and last lines ffmpeg printed. Damaged files can make it print millions.
#[derive(Default)]
pub struct Log { head: Vec<String>, tail: VecDeque<String> }
impl Log {
    fn push(&mut self, l: String) { if self.head.len() < 400 { self.head.push(l); } else { if self.tail.len() == 100 { self.tail.pop_front(); } self.tail.push_back(l); } }
    pub fn lines(&self) -> impl DoubleEndedIterator<Item = &str> { self.head.iter().chain(&self.tail).map(String::as_str) }
    pub fn text(&self) -> String { self.lines().collect::<Vec<_>>().join("\n") }
    pub fn has(&self, s: &str) -> bool { self.lines().any(|l| l.contains(s)) }
    /// Length of the first input that has one, in seconds.
    pub fn duration(&self) -> Option<f64> { self.lines().find_map(|l| clock(l.trim_start().strip_prefix("Duration: ")?.split(',').next()?)) }
}
/// "01:02:03.45" in seconds.
pub fn clock(s: &str) -> Option<f64> { let mut t = 0.0; for p in s.trim().split(':') { t = t * 60.0 + p.parse::<f64>().ok()?; } (t.is_finite() && t >= 0.0).then_some(t) }

static RUNNING: Mutex<Vec<(u64, Arc<Mutex<Child>>)>> = Mutex::new(Vec::new());
static NEXT: AtomicU64 = AtomicU64::new(0);
/// Stop every ffmpeg that is still working. For when the app closes in the middle of a job.
pub fn stop_all() { for (_, c) in lock(&RUNNING).iter() { let _ = lock(c).kill(); } }

/// One running ffmpeg. It is killed when the job is cancelled or this value is dropped.
pub struct Proc { child: Arc<Mutex<Child>>, id: u64, pub log: Arc<Mutex<Log>>, done: Arc<AtomicBool>, reader: Option<JoinHandle<()>>, watcher: Option<JoinHandle<()>> }
impl Proc {
    pub fn start(ctx: &Ctx, dir: &Path, args: &[String], stdin: bool) -> Result<Proc> {
        let missing = || Error::coded("no_ffmpeg", "The ffmpeg program that comes with Offgrid is missing, and audio and video tools need it. Install Offgrid again to put it back.");
        let exe = ctx.ffmpeg.as_ref().ok_or_else(missing)?; let exe = if exe.components().count() > 1 { std::path::absolute(exe)? } else { exe.clone() };
        let mut c = Command::new(exe); c.current_dir(dir).env_remove("FFREPORT").env("AV_LOG_FORCE_NOCOLOR", "1").args(["-hide_banner", "-nostats"]);
        if !stdin { c.arg("-nostdin"); }
        c.args(args).stdin(if stdin { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)] { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); } // CREATE_NO_WINDOW
        let mut child = c.spawn().map_err(|e| if e.kind() == std::io::ErrorKind::NotFound { missing() } else { Error::new(format!("The ffmpeg program could not be started: {e}")) })?;
        let err = child.stderr.take().unwrap(); let log = Arc::new(Mutex::new(Log::default())); let l2 = log.clone();
        let reader = std::thread::spawn(move || read_lines(err, |l| lock(&l2).push(l)));
        let child = Arc::new(Mutex::new(child)); let id = NEXT.fetch_add(1, Relaxed); lock(&RUNNING).push((id, child.clone()));
        let done = Arc::new(AtomicBool::new(false)); let (d2, c2, me) = (done.clone(), child.clone(), Ctx { job: ctx.job.clone(), scratch: ctx.scratch.clone(), ffmpeg: None });
        let watcher = std::thread::spawn(move || while !d2.load(Relaxed) { if me.cancelled() { let _ = lock(&c2).kill(); return; } std::thread::park_timeout(Duration::from_millis(60)); });
        Ok(Proc { child, id, log, done, reader: Some(reader), watcher: Some(watcher) })
    }
    pub fn stdout(&self) -> std::process::ChildStdout { lock(&self.child).stdout.take().expect("stdout is taken once") }
    pub fn stdin(&self) -> std::process::ChildStdin { lock(&self.child).stdin.take().expect("stdin is taken once") }
    pub fn wait(&mut self) -> Result<ExitStatus> {
        let mut nap = 1; let st = loop { if let Some(s) = lock(&self.child).try_wait()? { break s; } std::thread::sleep(Duration::from_millis(nap)); nap = (nap + 1).min(20); };
        if let Some(r) = self.reader.take() { let _ = r.join(); } Ok(st)
    }
    /// Wait for it to end well, or say in plain words why it did not.
    pub fn finish(&mut self, ctx: &Ctx) -> Result<()> { let st = self.wait()?; ctx.check()?; if st.success() { Ok(()) } else { Err(explain(&lock(&self.log))) } }
}
impl Drop for Proc {
    fn drop(&mut self) {
        let _ = lock(&self.child).kill(); let _ = self.wait(); self.done.store(true, Relaxed);
        if let Some(w) = self.watcher.take() { w.thread().unpark(); let _ = w.join(); } lock(&RUNNING).retain(|(i, _)| *i != self.id);
    }
}
fn read_lines(r: impl Read, mut each: impl FnMut(String)) {
    let mut r = BufReader::new(r); let mut line = Vec::new(); let mut put = |b: &mut Vec<u8>| { if !b.is_empty() { each(String::from_utf8_lossy(b).into_owned()); b.clear(); } };
    loop { let n = match r.fill_buf() { Ok([]) => break, Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue, Err(_) => break, Ok(b) => { for &c in b { if c == b'\n' || c == b'\r' { put(&mut line) } else if line.len() < 2000 { line.push(c) } } b.len() } }; r.consume(n); }
    put(&mut line);
}
/// What went wrong, in words a person can act on.
pub fn explain(log: &Log) -> Error {
    let t = |s: &str| log.has(s);
    let msg = if t("No space left on device") || t("There is not enough space on the disk") { "The disk is full. Make some room and try again." }
        else if t("moov atom not found") { "This video is damaged or was cut short: the part that describes it is missing, so it can't be read." }
        else if t("not on the whitelist") || t("not in whitelist") || t("not on whitelist") { "This kind of file can't be used here. It is a playlist or script, not audio or video." }
        else if t("does not contain any stream") || t("matches no streams") { "This file has none of the sound or picture this tool needs." }
        else if t("Invalid data found when processing input") || t("Error opening input") { "This file could not be read. It may be damaged, or not be audio or video at all." }
        else if t("Unknown encoder") || t("No such filter") { "The ffmpeg program on this computer can't make this kind of file. Install Offgrid again to get the one that belongs with it." }
        else if t("Cannot allocate memory") { "There was not enough memory for this. Try a smaller size." }
        else { "" };
    if !msg.is_empty() { return Error::coded("media", msg); }
    let last: Vec<_> = log.lines().rev().filter(|l| !l.trim().is_empty()).take(4).collect(); Error::coded("media", format!("ffmpeg could not process this file.\n{}", last.into_iter().rev().collect::<Vec<_>>().join("\n")))
}
/// Settings that go before every input: only plain files, only real audio and video containers.
pub fn input_args(name: &str) -> Vec<String> { ["-protocol_whitelist", "file,pipe", "-format_whitelist", guard::DEMUXERS, "-i", name].map(String::from).to_vec() }
/// Put an input where ffmpeg can read it, without copying a big one.
pub fn stage(input: Input, to: &Path) -> Result<()> { if input.is_empty() { bail!("This file is empty."); } if let Data::File(p) = &input.data { if std::fs::hard_link(p, to).is_ok() { return Ok(()); } } input.write_to(to) }
/// "in" plus the file's ending, if it is a plain one (some raw formats are only recognised by it).
pub fn in_name(input: &Input) -> String { let e = input.ext(); if !e.is_empty() && e.len() <= 5 && e.bytes().all(|b| b.is_ascii_alphanumeric()) { format!("in.{e}") } else { "in".into() } }
/// Move a finished file out of the job's folder.
pub fn keep(ctx: &Ctx, path: &Path, ext: &str) -> Result<PathBuf> { let to = ctx.temp_file(ext); std::fs::rename(path, &to)?; Ok(to) }

/// Seconds left, once there is something to go by.
fn left(start: Instant, p: f64) -> String { let e = start.elapsed().as_secs_f64(); if e < 4.0 || p < 0.02 { return String::new(); } let s = e * (1.0 - p) / p; if s < 8.0 { String::new() } else if s < 90.0 { format!("about {} s left", (s / 5.0).ceil() as u32 * 5) } else if s < 5400.0 { format!("about {} min left", (s / 60.0).round() as u32) } else { format!("about {:.1} hours left", s / 3600.0) } }

/// Run a command to its end, reporting progress between `span.0` and `span.1`. `expect` is how long the result should be; without it the input's own length counts.
/// Answers with the log and the seconds made.
pub fn run(ctx: &Ctx, dir: &Path, args: &[String], expect: Option<f64>, span: (f32, f32)) -> Result<(Arc<Mutex<Log>>, f64)> {
    let mut all: Vec<String> = ["-y", "-progress", "pipe:1"].map(String::from).to_vec(); all.extend_from_slice(args);
    let mut p = Proc::start(ctx, dir, &all, false)?; let (log, start) = (p.log.clone(), Instant::now()); let (mut made, mut want) = (0f64, expect);
    read_lines(p.stdout(), |l| if let Some(us) = l.strip_prefix("out_time_us=").and_then(|v| v.trim().parse::<f64>().ok()) {
        made = made.max(us / 1e6); if want.is_none() { want = lock(&log).duration(); }
        if let Some(w) = want.filter(|w| *w > 0.0) { let f = (made / w).clamp(0.0, 1.0); ctx.progress(span.0 + (span.1 - span.0) * f as f32, left(start, f)); }
    });
    p.finish(ctx)?; ctx.progress(span.1, ""); Ok((log, made))
}

#[derive(serde::Deserialize)]
#[serde(default)]
struct P { args: Vec<String>, outputs: Vec<String>, expect: Option<f64>, passes: u32 }
impl Default for P { fn default() -> Self { P { args: vec![], outputs: vec![], expect: None, passes: 1 } } }

/// `{ args, outputs, expect?, passes? }` with inputs named as in `args`. With `passes: 2` the picture is measured first, so a target size is met closely.
pub fn op(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: P = params(v)?; let names: Vec<String> = inputs.iter().map(|i| i.name.clone()).collect(); guard::check(&p.args, &names, &p.outputs)?;
    let tmp = ctx.temp_dir()?; let dir = tmp.path(); for i in inputs { let to = dir.join(&i.name); stage(i, &to)?; }
    let mut args = Vec::new(); let mut it = p.args.iter(); while let Some(a) = it.next() { if a == "-i" { args.extend(input_args(it.next().unwrap())); } else { args.push(a.clone()); } }
    let expect = p.expect.or_else(|| span_of(&p.args)); let mut from = 0.0;
    if p.passes == 2 && args.last().is_some_and(|a| p.outputs.contains(a)) {
        let out = args.pop().unwrap(); let pass = |n: &str| ["-pass", n, "-passlogfile", "pass"].map(String::from);
        let mut first = args.clone(); first.extend(pass("1")); first.extend(["-an", "-sn", "-f", "null", "-"].map(String::from)); run(ctx, dir, &first, expect, (0.0, 0.4))?; from = 0.4;
        args.extend(pass("2")); args.push(out);
    }
    let (log, made) = run(ctx, dir, &args, expect, (from, 1.0))?; let log = lock(&log);
    let mut files = vec![]; for o in &p.outputs { let f = dir.join(o); if std::fs::metadata(&f).map(|m| m.len()).unwrap_or(0) == 0 { continue; } let e = o.rsplit_once('.').unwrap().1; files.push(OutFile::temp(o.clone(), guard::mime(e).unwrap(), keep(ctx, &f, e)?)); }
    if files.is_empty() { return Err(if log.has("Output file is empty") || log.has("nothing was encoded") { Error::coded("media", "Nothing was made: there is no sound or picture in the part you chose.") } else { explain(&log) }); }
    let want = p.expect.or_else(|| if p.args.iter().any(|a| a == "-t" || a == "-ss" || a == "-to") { None } else { log.duration() }); Ok(Reply::files(files).with(json!({ "seconds": made, "short": cut_short(want, made), "log": log.text() })))
}
/// The file promised clearly more than could be read, so it is probably damaged.
pub fn cut_short(want: Option<f64>, made: f64) -> bool { want.is_some_and(|w| made > 0.0 && made < w * 0.9 - 1.0) }
/// The length a `-t` asks for.
fn span_of(args: &[String]) -> Option<f64> { args.iter().position(|a| a == "-t").and_then(|i| clock(args.get(i + 1)?)) }
