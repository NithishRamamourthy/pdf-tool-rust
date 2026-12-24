//! Facts about a file, read from what `ffmpeg -i` prints (so ffprobe does not have to be shipped as well).
use crate::ff::{self, Log};
use og_core::*;
use std::io::{Seek, SeekFrom, Write};
use std::path::Path;

#[derive(Default, Debug, Clone, serde::Serialize)]
pub struct Video { pub codec: String, pub text: String, pub w: u32, pub h: u32, pub fps: f64, pub rotation: f64, pub sar: f64, pub hdr: bool, pub matrix: String, pub kbps: u32 }
#[derive(Default, Debug, Clone, serde::Serialize)]
pub struct Audio { pub codec: String, pub text: String, pub rate: u32, pub layout: String, pub kbps: u32 }
#[derive(Default, Debug, Clone, serde::Serialize)]
pub struct Info { pub container: String, pub duration: Option<f64>, pub kbps: Option<u32>, pub video: Option<Video>, pub audio: Option<Audio>, pub streams: Vec<String>, pub tags: Vec<(String, String)>, pub w: u32, pub h: u32 }

/// Split at commas that are not inside brackets: "h264 (High) (avc1 / 0x31), yuv420p(tv, bt709), 320x240".
fn fields(s: &str) -> Vec<&str> { let (mut d, mut from, mut v) = (0i32, 0, vec![]); for (i, c) in s.char_indices() { match c { '(' | '[' => d += 1, ')' | ']' => d -= 1, ',' if d <= 0 => { v.push(s[from..i].trim()); from = i + 1; } _ => {} } } v.push(s[from..].trim()); v }
fn before<T: std::str::FromStr>(fs: &[&str], unit: &str) -> Option<T> { fs.iter().find_map(|f| f.split(" (").next()?.trim().strip_suffix(unit)?.trim().parse().ok()) }
/// "25" or "29.97", or "1k" for 1000.
fn fps(fs: &[&str], unit: &str) -> Option<f64> { fs.iter().find_map(|f| { let n = f.split(" (").next()?.trim().strip_suffix(unit)?.trim(); match n.strip_suffix('k') { Some(k) => k.parse::<f64>().ok().map(|x| x * 1000.0), None => n.parse().ok() } }) }
fn video(text: &str) -> Video {
    let fs = fields(text); let mut v = Video { codec: fs[0].split(' ').next().unwrap_or("").into(), text: text.into(), sar: 1.0, ..Default::default() };
    for f in &fs { if let Some((w, h)) = f.split(' ').next().and_then(|d| d.split_once('x')) { if let (Ok(w), Ok(h)) = (w.parse(), h.parse()) { v.w = w; v.h = h;
        if let Some((a, b)) = f.split("SAR ").nth(1).and_then(|s| s.split([' ', ']']).next()?.split_once(':')) { if let (Ok(a), Ok(b)) = (a.parse::<f64>(), b.parse::<f64>()) { if a > 0.0 && b > 0.0 { v.sar = a / b; } } } break; } } }
    // The aspect can also stand in a field of its own: "720x576, SAR 16:15 DAR 4:3".
    if v.sar == 1.0 { if let Some((a, b)) = fs.iter().find_map(|f| f.strip_prefix("SAR ")?.split(' ').next()?.split_once(':')) { if let (Ok(a), Ok(b)) = (a.parse::<f64>(), b.parse::<f64>()) { if a > 0.0 && b > 0.0 { v.sar = a / b; } } } }
    v.fps = fps(&fs, " fps").or_else(|| fps(&fs, " tbr")).unwrap_or(0.0); v.kbps = before(&fs, " kb/s").unwrap_or(0);
    v.hdr = text.contains("smpte2084") || text.contains("arib-std-b67");
    // yuv420p(tv, bt709, progressive) or yuv420p(tv, bt709/bt709/iec61966-2-1): the matrix comes first.
    v.matrix = ["bt709", "bt2020nc", "smpte170m", "bt470bg", "smpte240m"].iter().filter_map(|m| text.find(m).map(|i| (i, *m))).min().map(|(_, m)| m.to_string()).unwrap_or_default(); v
}
pub fn parse(log: &Log) -> Info {
    let mut i = Info { duration: log.duration(), ..Default::default() }; let mut top = false; let mut last_video = false;
    for l in log.lines() {
        let t = l.trim_start(); let indent = l.len() - t.len();
        if let Some(r) = l.strip_prefix("Input #0, ") { i.container = r.split(", from '").next().unwrap_or(r).into(); continue; }
        if let Some(r) = t.strip_prefix("Duration: ") { top = false; i.kbps = r.split("bitrate: ").nth(1).and_then(|b| b.split(' ').next()?.parse().ok()); continue; }
        if indent == 2 && t == "Metadata:" { top = true; continue; }
        if t.starts_with("Stream #0:") {
            top = false; last_video = false; i.streams.push(t.into());
            if let Some((_, r)) = t.split_once(": Video: ") { if i.video.is_none() && !r.contains("(attached pic)") { i.video = Some(video(r)); last_video = true; } }
            else if let Some((_, r)) = t.split_once(": Audio: ") { if i.audio.is_none() { let fs = fields(r); i.audio = Some(Audio { codec: fs[0].split(' ').next().unwrap_or("").into(), text: r.into(), rate: before(&fs, " Hz").unwrap_or(0), layout: fs.iter().position(|f| f.ends_with(" Hz")).and_then(|k| fs.get(k + 1)).unwrap_or(&"").to_string(), kbps: before(&fs, " kb/s").unwrap_or(0) }); } }
            continue;
        }
        if last_video { if let Some(d) = t.split("rotation of ").nth(1).and_then(|r| r.split(' ').next()?.parse::<f64>().ok()) { if let Some(v) = &mut i.video { v.rotation = d; } } }
        if top && indent == 4 { if let Some((k, v)) = t.split_once(':') { let k = k.trim(); if !k.is_empty() && !matches!(k, "major_brand" | "minor_version" | "compatible_brands") && i.tags.len() < 60 { i.tags.push((k.into(), v.trim().into())); } } }
        if indent < 4 && !t.is_empty() { top = false; }
    }
    if let Some(v) = &i.video { let (mut w, mut h) = (((v.w as f64 * v.sar).round()) as u32, v.h); if (v.rotation.abs() - 90.0).abs() < 45.0 { (w, h) = (h, w); } i.w = w; i.h = h; }
    i
}
/// What is in the file at `dir/name`.
pub fn probe(ctx: &Ctx, dir: &Path, name: &str) -> Result<(Info, String)> {
    let mut p = ff::Proc::start(ctx, dir, &ff::input_args(name), false)?; p.wait()?; ctx.check()?; let log = p.log.lock().unwrap_or_else(|e| e.into_inner());
    let i = parse(&log); if i.container.is_empty() || i.streams.is_empty() { return Err(ff::explain(&log)); }
    let text: Vec<_> = log.lines().filter(|l| !l.starts_with("At least one output file") && !l.starts_with("Error opening output file")).collect(); Ok((i, text.join("\n")))
}
/// Without this, Windows would fill the gap in a big file with real zeros.
#[cfg(windows)]
fn sparse(f: &std::fs::File) {
    use std::{ffi::c_void, os::windows::io::AsRawHandle, ptr::null_mut};
    #[link(name = "kernel32")] extern "system" { fn DeviceIoControl(h: *mut c_void, code: u32, inp: *mut c_void, in_len: u32, out: *mut c_void, out_len: u32, got: *mut u32, over: *mut c_void) -> i32; }
    const FSCTL_SET_SPARSE: u32 = 0x0009_00C4; let mut got = 0u32;
    // SAFETY: the handle belongs to an open file, no buffers are passed, and `got` outlives the call. If it fails the file simply is not sparse.
    unsafe { DeviceIoControl(f.as_raw_handle(), FSCTL_SET_SPARSE, null_mut(), 0, null_mut(), 0, &mut got, null_mut()); }
}
#[cfg(not(windows))]
fn sparse(_: &std::fs::File) {}

#[derive(serde::Deserialize, Default)]
#[serde(default)]
struct P { size: u64, offsets: Vec<u64> }
/// One whole file, or `{ size, offsets }` with the start and end of a big one as separate inputs: the middle is never needed to describe it.
pub fn op(ctx: &Ctx, v: Value, mut inputs: Vec<Input>) -> Result<Reply> {
    let p: P = params(v)?; if inputs.is_empty() { bail!("Choose a file first."); } let tmp = ctx.temp_dir()?; let name = ff::in_name(&inputs[0]); let to = tmp.path().join(&name);
    if p.offsets.is_empty() { ff::stage(inputs.remove(0), &to)?; } else {
        if p.offsets.len() != inputs.len() || p.size > 1 << 46 { bail!("Bad settings for this tool."); }
        let mut f = std::fs::File::create(&to)?; sparse(&f); f.set_len(p.size)?; for (o, i) in p.offsets.iter().zip(inputs) { if o + i.len() > p.size { bail!("Bad settings for this tool."); } f.seek(SeekFrom::Start(*o))?; f.write_all(&i.bytes()?)?; }
    }
    let (i, log) = probe(ctx, tmp.path(), &name)?; let mut m = serde_json::to_value(i)?; m["log"] = json!(log); Ok(Reply::meta(m))
}
