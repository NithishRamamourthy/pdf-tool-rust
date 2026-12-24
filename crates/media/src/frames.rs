//! Still pictures from a video, at given times.
use crate::{ff, probe};
use og_core::*;
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(serde::Deserialize)]
#[serde(default)]
struct P { times: Vec<f64>, names: Vec<String>, width: u32, format: String, zip: bool, thumbs: usize }
impl Default for P { fn default() -> Self { P { times: vec![], names: vec![], width: 0, format: "jpeg".into(), zip: false, thumbs: 0 } } }

/// The picture settings. JPEG readers expect BT.601 colours at full range, whatever the video used, and a video without a label is BT.709 when it is HD.
fn look(i: &probe::Video, w: u32, h: u32, width: u32, jpeg: bool) -> String {
    let mut f = String::new();
    if i.hdr { f += &format!("zscale=tin={}:pin=bt2020:min=bt2020nc:rin=limited:t=linear:npl=100,", if i.text.contains("smpte2084") { "smpte2084" } else { "arib-std-b67" }); f += "format=gbrpf32le,zscale=p=bt709,tonemap=mobius:param=0.7:desat=0,zscale=t=bt709:m=bt709:r=limited,format=yuv444p,"; }
    let from = if i.hdr { "bt709" } else if !i.matrix.is_empty() { &i.matrix } else if h.max(w) >= 1280 { "bt709" } else { "bt601" }; let from = if from == "bt2020nc" { "bt2020" } else { from };
    let (w, h) = if width > 0 { (width, ((h as f64 * width as f64 / w.max(1) as f64).round() as u32).max(1)) } else { (w, h) };
    f += &format!("scale={w}:{h}:flags=lanczos+accurate_rnd+full_chroma_int:in_color_matrix={from}"); f += if jpeg { ":out_color_matrix=bt601:out_range=full,format=yuvj444p,setsar=1" } else { ",format=rgb24,setsar=1" }; f
}
struct Job<'a> { ctx: &'a Ctx, dir: &'a Path, name: &'a str, full: String, small: Option<String>, ext: &'a str }
impl Job<'_> {
    fn outputs(&self, tag: &str, pre: &str) -> Vec<String> {
        let mut a = vec![]; let mut add = |vf: String, file: String, jpg: bool| { a.extend(["-map", "0:v:0", "-an", "-sn", "-dn", "-vf"].map(String::from)); a.push(vf); if jpg { a.extend(["-c:v", "mjpeg", "-q:v", "2"].map(String::from)); } else { a.extend(["-c:v", "png"].map(String::from)); } a.extend(["-fps_mode", "passthrough", "-f", "image2"].map(String::from)); a.push(file); };
        let n = if tag.is_empty() { "%d" } else { tag }; add(format!("{pre}{}", self.full), format!("f{n}.{}", self.ext), self.ext == "jpg"); if let Some(s) = &self.small { add(format!("{pre}{s}"), format!("t{n}.jpg"), true); } a
    }
    /// Jump to one time and take the frame that is on screen there.
    fn seek(&self, k: usize, t: f64, frame: f64) -> Result<bool> {
        let tag = format!("s{k}"); let f = self.dir.join(format!("f{tag}.{}", self.ext)); let ok = || std::fs::metadata(&f).is_ok_and(|m| m.len() > 0);
        // First just inside the frame before `t`, then further back for the very end or a long still frame, keeping the last picture before `t`.
        let from = (t - frame * 0.999).max(0.0); let mut a = vec!["-ss".to_string(), format!("{from:.6}")]; a.extend(ff::input_args(self.name)); let mut o = self.outputs(&tag, ""); let mut i = 0; while i < o.len() { if o[i] == "-f" { o.splice(i..i, ["-frames:v", "1", "-update", "1"].map(String::from)); i += 4; } i += 1; } a.extend(o);
        let mut p = ff::Proc::start(self.ctx, self.dir, &[vec!["-y".into()], a].concat(), false)?; p.finish(self.ctx)?; drop(p); if ok() { return Ok(true); }
        for back in [2.0, 15.0] { let from = (t - back).max(0.0); let mut a = vec!["-y".to_string(), "-ss".into(), format!("{from:.6}")]; a.extend(ff::input_args(self.name)); let mut o = self.outputs(&tag, ""); let mut i = 0; while i < o.len() { if o[i] == "-f" { o.splice(i..i, ["-t".to_string(), format!("{:.6}", t - from + frame), "-update".into(), "1".into()]); i += 4; } i += 1; } a.extend(o); ff::Proc::start(self.ctx, self.dir, &a, false)?.finish(self.ctx)?; if ok() { return Ok(true); } }
        Ok(false)
    }
}
/// `{ times, width?, format: "jpeg"|"png", names?, zip?, thumbs? }`. Without `zip`: one picture per time. With it: a ZIP of all of them, then small previews of the first `thumbs`.
pub fn op(ctx: &Ctx, v: Value, mut inputs: Vec<Input>) -> Result<Reply> {
    let p: P = params(v)?; if inputs.is_empty() { bail!("Choose a video first."); } if p.times.is_empty() { bail!("Type at least one time."); } if p.times.len() > 5000 { bail!("That is more than 5,000 frames. Choose a longer gap between them."); }
    if p.times.iter().any(|t| !t.is_finite() || *t < 0.0) || p.width > 16384 { bail!("Bad settings for this tool."); }
    let tmp = ctx.temp_dir()?; let dir = tmp.path(); let name = ff::in_name(&inputs[0]); ff::stage(inputs.remove(0), &dir.join(&name))?;
    let (info, _) = probe::probe(ctx, dir, &name)?; let Some(vid) = info.video.clone().filter(|v| v.w > 0) else { bail!("This file has no picture to take frames from.") };
    let jpeg = p.format != "png"; let ext = if jpeg { "jpg" } else { "png" }; let frame = if vid.fps > 0.0 && vid.fps <= 1000.0 { 1.0 / vid.fps } else { 0.04 };
    let end = info.duration.unwrap_or(f64::MAX); let times: Vec<f64> = p.times.iter().map(|t| t.min((end - 0.01).max(0.0))).collect();
    let job = Job { ctx, dir, name: &name, full: look(&vid, info.w, info.h, p.width, jpeg), small: (p.zip && p.thumbs > 0).then(|| look(&vid, info.w, info.h, 320.min(info.w.max(1)), true)), ext };
    // Which file holds the picture for each time.
    let mut got: Vec<Option<String>> = vec![None; times.len()];
    // Many frames close together: read the video once. Few or far apart: jump to each.
    let mut order: Vec<usize> = (0..times.len()).collect(); order.sort_by(|a, b| times[*a].total_cmp(&times[*b])); let (first, last) = (times[order[0]], times[*order.last().unwrap()]);
    if times.len() > 8 && (last - first) / (times.len() as f64) < 4.0 {
        // A frame is wanted when one of the times falls while it is on screen. Regular times get a formula, others a list.
        let gap = (last - first) / (times.len() - 1) as f64; let regular = gap > 0.0 && order.iter().enumerate().all(|(k, i)| (times[*i] - first - gap * k as f64).abs() < 1e-3); let (e, d) = (0.0005, frame); let off = (first - 1.0).max(0.0);
        let pick = if regular { format!("gte(t,{:.6})*gt(floor((t-{f:.6}+{:.6})/{gap:.9}),floor((t-{f:.6}-{e})/{gap:.9}))", first - off - d, d - e, f = first - off) } else { order.iter().map(|i| format!("between(t,{:.6},{:.6})", times[*i] - off - d + e, times[*i] - off + e)).collect::<Vec<_>>().join("+") };
        if regular || times.len() <= 80 {
            // The files are named by their time in milliseconds, so each can be matched to what was asked for.
            let mut a = vec!["-ss".to_string(), format!("{off:.6}"), "-t".into(), format!("{:.6}", last - off + 2.0 * d)]; a.extend(ff::input_args(&name)); let mut o = job.outputs("", &format!("select='{pick}',settb=1/1000,")); let mut i = 0;
            while i < o.len() { if o[i] == "-f" { o.splice(i..i, ["-enc_time_base", "1:1000", "-frame_pts", "1"].map(String::from)); i += 4; } i += 1; } a.extend(o); ff::run(ctx, dir, &a, Some(last - off), (0.0, 0.9))?;
            let mut shown: Vec<u64> = std::fs::read_dir(dir)?.flatten().filter_map(|f| f.file_name().to_str()?.strip_prefix('f')?.strip_suffix(&format!(".{ext}"))?.parse().ok()).collect(); shown.sort();
            for (k, t) in times.iter().enumerate() { if let Some(ms) = shown.iter().rev().find(|ms| **ms as f64 / 1000.0 + off <= t + 2.0 * e) { if t - (*ms as f64 / 1000.0 + off) < d * 1.5 + 2.0 * e { got[k] = Some(format!("f{ms}.{ext}")); } } }
        }
    }
    let todo: Vec<usize> = (0..times.len()).filter(|k| got[*k].is_none()).collect(); let next = std::sync::atomic::AtomicUsize::new(0); let done: std::sync::Mutex<Vec<(usize, Result<bool>)>> = Default::default();
    let hands = std::thread::available_parallelism().map_or(2, |n| n.get()).div_ceil(2).clamp(1, 4).min(todo.len());
    std::thread::scope(|s| for _ in 0..hands { s.spawn(|| loop { let n = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed); let Some(&k) = todo.get(n) else { break }; if ctx.cancelled() { break; } let r = job.seek(k, times[k], frame); let stop = r.is_err(); let mut d = done.lock().unwrap(); d.push((k, r)); ctx.progress(0.9 * (d.len() as f32 / todo.len() as f32), ""); if stop { next.store(todo.len(), std::sync::atomic::Ordering::Relaxed); } }); });
    ctx.check()?; let mut why = None; for (k, r) in done.into_inner().unwrap() { match r { Ok(true) => got[k] = Some(format!("fs{k}.{ext}")), Ok(false) => {} Err(e) => why = Some(e) } }
    if got.iter().all(Option::is_none) { return Err(why.unwrap_or_else(|| Error::new("No frame could be read at those times. The video may be damaged."))); }
    let missing = got.iter().filter(|g| g.is_none()).count(); let label = |k: usize| p.names.get(k).cloned().unwrap_or_else(|| format!("frame-{:.2}s.{ext}", p.times[k]));
    let meta = json!({ "taken": got.iter().map(Option::is_some).collect::<Vec<_>>(), "missing": missing }); let mime = if jpeg { "image/jpeg" } else { "image/png" };
    let mut files = vec![];
    if p.zip {
        let to = ctx.temp_file("zip"); let mut z = zip::ZipWriter::new(std::io::BufWriter::new(std::fs::File::create(&to)?)); let bad = |e: zip::result::ZipError| Error::new(format!("The ZIP could not be written: {e}")); let mut used = std::collections::HashSet::new();
        for (k, f) in got.iter().enumerate() { let Some(f) = f else { continue }; ctx.check()?; let n = clean(&label(k)); let (a, b) = n.rsplit_once('.').unwrap_or((&n, ext)); let mut m = n.clone(); let mut i = 1; while !used.insert(m.clone()) { m = format!("{a} ({i}).{b}"); i += 1; }
            z.start_file(m, zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)).map_err(bad)?; std::io::copy(&mut std::fs::File::open(dir.join(f))?, &mut z)?; ctx.progress(0.9 + 0.1 * k as f32 / got.len() as f32, ""); }
        z.finish().map_err(bad)?.flush()?; files.push(OutFile::temp("frames.zip", "application/zip", to));
        for (k, f) in got.iter().enumerate().take(p.thumbs) { let Some(f) = f else { continue }; let t = f.replacen('f', "t", 1).replace(".png", ".jpg"); files.push(OutFile::new(label(k), "image/jpeg", std::fs::read(dir.join(t))?)); }
    } else {
        let mut taken: std::collections::HashMap<&String, PathBuf> = Default::default();
        for (k, f) in got.iter().enumerate() { let Some(f) = f else { continue }; let to = ctx.temp_file(ext); match taken.get(f) { Some(p) => { std::fs::copy(p, &to)?; } None => { std::fs::copy(dir.join(f), &to)?; taken.insert(f, to.clone()); } } files.push(OutFile::temp(label(k), mime, to)); }
    }
    Ok(Reply::files(files).with(meta))
}
fn clean(n: &str) -> String { n.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c }).collect() }
