//! The audio tools: facts, outline, spectrogram and every edit. Samples go through in blocks; only Reverse needs a temporary copy on disk.
use crate::{ff, wave::*};
use og_core::*;
use std::collections::VecDeque;
use std::f64::consts::PI;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;

/// Put the files in the job's folder as in0, in1...
fn stage(ctx: &Ctx, inputs: Vec<Input>) -> Result<(TempDir, Vec<String>, u64)> {
    if inputs.is_empty() { bail!("Choose a file first."); } let t = ctx.temp_dir()?; let mut names = vec![]; let mut size = 0;
    for (k, i) in inputs.into_iter().enumerate() { size += i.len(); let n = ff::in_name(&i).replacen("in", &format!("in{k}"), 1); ff::stage(i, &t.path().join(&n))?; names.push(n); } Ok((t, names, size))
}
/// Read a whole file, calling `each(block, first frame)`. Answers with channels, rate and frames.
fn scan(ctx: &Ctx, dir: &Path, name: &str, w: &Want, span: (f32, f32), mut each: impl FnMut(&[f32], u64, usize, u32)) -> Result<(usize, u32, u64, Option<f64>)> {
    let mut d = Dec::open(ctx, dir, name, w)?; let about = d.about(); let mut b = vec![]; let mut n = 0u64;
    while d.read(&mut b, BLOCK)? { each(&b, n, d.ch, d.rate); n += (b.len() / d.ch) as u64; if let Some(t) = about.filter(|t| *t > 0.0) { ctx.progress(span.0 + (span.1 - span.0) * (n as f64 / t).min(1.0) as f32, ""); } }
    if n == 0 { return Err(Error::coded("no_audio", "This file has no sound in it.")); } Ok((d.ch, d.rate, n, d.promised()))
}
fn short(promised: Option<f64>, frames: u64, rate: u32) -> bool { ff::cut_short(promised, frames as f64 / rate as f64) }

/// Length, level and quality figures, with the outline for the waveform.
pub fn info(ctx: &Ctx, _: Value, inputs: Vec<Input>) -> Result<Reply> {
    let (t, names, size) = stage(ctx, inputs)?; let mut pk: Option<Peaks> = None;
    let (mut top, mut sum, mut dc, mut clip) = (0f32, 0f64, 0f64, 0u64); let (mut quiet, mut blocks, mut bs, mut bn) = (0u64, 0u64, 0f64, 0usize);
    let (ch, rate, n, promised) = scan(ctx, t.path(), &names[0], &Want::default(), (0.0, 1.0), |b, _, ch, rate| {
        pk.get_or_insert_with(|| Peaks::new(ch)).add(b); let blk = (rate as f64 * 0.05) as usize * ch;
        for v in b { let a = v.abs(); if a > top { top = a; } if a >= 0.999 { clip += 1; } let d = *v as f64; dc += d; sum += d * d; bs += d * d; bn += 1; if bn == blk { blocks += 1; if (bs / blk as f64).sqrt() < 0.00316 { quiet += 1; } bs = 0.0; bn = 0; } }
    })?;
    // Silence is the share of 50 ms stretches under -50 dBFS.
    if bn > 0 { blocks += 1; if (bs / ((rate as f64 * 0.05) as usize * ch) as f64).sqrt() < 0.00316 { quiet += 1; } }
    let total = (n * ch as u64) as f64; let pk = pk.unwrap(); let mut m = pk.meta(rate); let (i, _) = crate::probe::probe(ctx, t.path(), &names[0])?;
    for (k, v) in [("size", json!(size)), ("peak", json!(top)), ("rms", json!((sum / total).sqrt())), ("dc", json!(dc / total)), ("clipped", json!(clip)), ("silence", json!(quiet as f64 / blocks as f64)), ("codec", json!(i.audio.as_ref().map(|a| a.codec.clone()))), ("container", json!(i.container)), ("short", json!(short(promised, n, rate)))] { m[k] = v; }
    Ok(Reply { meta: m, files: vec![OutFile::new("peaks", "application/octet-stream", pk.bytes())] })
}
/// The outline of one part in fine detail, for zooming in: `{ from, to }` in seconds.
pub fn peaks(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    #[derive(serde::Deserialize)] struct P { from: f64, to: f64 }
    let p: P = params(v)?; if !(p.from >= 0.0 && p.to > p.from) { bail!("Bad settings for this tool."); } let (t, names, _) = stage(ctx, inputs)?; let mut pk: Option<Peaks> = None;
    let w = Want { from: Some(p.from), secs: Some(p.to - p.from), ..Default::default() }; let (_, rate, ..) = scan(ctx, t.path(), &names[0], &w, (0.0, 1.0), |b, _, ch, _| pk.get_or_insert_with(|| Peaks::sized(ch, 1 << 16)).add(b))?;
    let pk = pk.unwrap(); let mut m = pk.meta(rate); m["from"] = json!(p.from); Ok(Reply { meta: m, files: vec![OutFile::new("peaks", "application/octet-stream", pk.bytes())] })
}

fn fft(re: &mut [f64], im: &mut [f64], cos: &[f64], sin: &[f64]) {
    let n = re.len(); let mut j = 0; for i in 1..n { let mut bit = n >> 1; while j & bit != 0 { j ^= bit; bit >>= 1; } j ^= bit; if i < j { re.swap(i, j); im.swap(i, j); } }
    let mut len = 2; while len <= n { let step = n / len; for i in (0..n).step_by(len) { for k in 0..len / 2 { let (c, s) = (cos[k * step], sin[k * step]); let (a, b) = (i + k, i + k + len / 2); let (tr, ti) = (re[b] * c - im[b] * s, re[b] * s + im[b] * c); re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; } } len <<= 1; }
}
/// How loud every pitch is over time, first channel: `cols` columns of `size / 2` bytes, where 0 is -100 dB and 255 is -10 dB.
pub fn spectrogram(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    #[derive(serde::Deserialize)] struct P { size: usize, cols: usize }
    let p: P = params(v)?; if ![256, 512, 1024, 2048, 4096].contains(&p.size) || !(1..=8000).contains(&p.cols) { bail!("Bad settings for this tool."); }
    let (t, names, _) = stage(ctx, inputs)?; let raw = t.path().join("first.f32"); let mut f = std::io::BufWriter::new(std::fs::File::create(&raw)?); let mut err = None;
    let (_, rate, n, _) = scan(ctx, t.path(), &names[0], &Want::default(), (0.0, 0.8), |b, _, ch, _| { let mut o = Vec::with_capacity(b.len() / ch * 4); for v in b.iter().step_by(ch) { o.extend(v.to_le_bytes()); } if let Err(e) = f.write_all(&o) { err.get_or_insert(e); } })?;
    if let Some(e) = err { return Err(e.into()); } f.flush()?; drop(f); let mut f = std::fs::File::open(&raw)?;
    let size = p.size; let half = size / 2; let ang = |k: usize| -2.0 * PI * k as f64 / size as f64; let (cos, sin): (Vec<_>, Vec<_>) = (0..half).map(|k| (ang(k).cos(), ang(k).sin())).unzip(); let win: Vec<f64> = (0..size).map(|i| 0.5 - 0.5 * (2.0 * PI * i as f64 / (size - 1) as f64).cos()).collect();
    let step = ((n as f64 - size as f64) / p.cols as f64).max(1.0); let looks = ((step / half as f64).round() as usize).clamp(1, 12); // a long file has many windows per column, so take several and average them
    let mut out = Vec::with_capacity(p.cols * half); let (mut re, mut im, mut pw, mut raw) = (vec![0f64; size], vec![0f64; size], vec![0f64; half], vec![0u8; size * 4]);
    for c in 0..p.cols { ctx.check()?; pw.fill(0.0);
        for l in 0..looks { let s = ((c as f64 + l as f64 / looks as f64) * step) as u64; f.seek(SeekFrom::Start(s * 4))?; let mut k = 0; while k < raw.len() { match f.read(&mut raw[k..])? { 0 => break, m => k += m } } raw[k..].fill(0);
            for i in 0..size { re[i] = f32::from_le_bytes(raw[i * 4..i * 4 + 4].try_into().unwrap()) as f64 * win[i]; } im.fill(0.0); fft(&mut re, &mut im, &cos, &sin); for i in 0..half { pw[i] += re[i] * re[i] + im[i] * im[i]; } }
        out.extend(pw.iter().map(|q| { let mag = (q / looks as f64).sqrt() / size as f64 * 4.0; ((20.0 * (mag + 1e-9).log10() + 100.0) / 90.0 * 255.0).round().clamp(0.0, 255.0) as u8 })); ctx.progress(0.8 + 0.2 * c as f32 / p.cols as f32, ""); }
    Ok(Reply { meta: json!({ "rate": rate, "frames": n, "duration": n as f64 / rate as f64, "cols": p.cols, "bins": half, "size": size }), files: vec![OutFile::new("levels", "application/octet-stream", out)] })
}

#[derive(serde::Deserialize)]
#[serde(default)]
struct P {
    mode: String, format: String, kbps: u32,
    start: f64, end: f64, keep: bool, fade_ms: f64, // trim
    gain_db: f64, limit: bool, // volume
    fade_in: f64, fade_out: f64, curve: String, // fade
    percent: f64, semitones: f64, // speed, tempo, pitch
    by: String, target: f64, // normalize
    threshold: f64, shortest: f64, leave: f64, // silence
    change: String, rate: u32, mono: bool, // channels, convert
    crossfade: f64, gap: f64, // join
}
impl Default for P { fn default() -> Self { P { mode: String::new(), format: "wav".into(), kbps: 192, start: 0.0, end: 0.0, keep: true, fade_ms: 10.0, gain_db: 0.0, limit: true, fade_in: 0.0, fade_out: 0.0, curve: "exp".into(), percent: 100.0, semitones: 0.0, by: "peak".into(), target: -1.0, threshold: -45.0, shortest: 0.5, leave: 0.15, change: "mono".into(), rate: 0, mono: false, crossfade: 0.0, gap: 0.0 } } }

/// Decode, change each block in place (or replace it), encode.
#[allow(clippy::too_many_arguments)]
fn pipe<'a>(ctx: &'a Ctx, dir: &Path, name: &str, w: &Want, p: &P, out_ch: Option<usize>, span: (f32, f32), mut each: impl FnMut(&mut Vec<f32>, u64, usize, u32)) -> Result<(Enc<'a>, bool)> {
    let mut d = Dec::open(ctx, dir, name, w)?; let mut e = Enc::new(ctx, dir, &p.format, p.kbps, out_ch.unwrap_or(d.ch), d.rate)?; let about = d.about(); let mut b = vec![]; let mut n = 0u64;
    while d.read(&mut b, BLOCK)? { let k = (b.len() / d.ch) as u64; each(&mut b, n, d.ch, d.rate); e.write(&b)?; n += k; if let Some(t) = about.filter(|t| *t > 0.0) { ctx.progress(span.0 + (span.1 - span.0) * (n as f64 / t).min(1.0) as f32, ""); } }
    let s = w.filter.is_none() && short(d.promised(), n, d.rate); Ok((e, s))
}
/// ffmpeg's atempo sounds best between half and double speed, so bigger changes go in steps.
fn tempo(mut k: f64) -> String { let mut v = vec![]; while k > 2.0 { v.push(2.0); k /= 2.0; } while k < 0.5 { v.push(0.5); k *= 2.0; } v.push(k); v.iter().map(|x| format!("atempo={x:.6}")).collect::<Vec<_>>().join(",") }
fn secs(v: f64) -> Result<f64> { if v.is_finite() && v.abs() < 1e7 { Ok(v.max(0.0)) } else { bail!("Type a time in seconds.") } }

/// One edit, chosen by `mode`, saved in the chosen format. Answers with the file and its outline.
pub fn edit(ctx: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> {
    let p: P = params(v)?; if p.mode == "join" && inputs.len() < 2 { bail!("Choose two or more files."); }
    let stem = inputs.first().map(Input::stem).unwrap_or_default(); let (t, names, _) = stage(ctx, inputs)?; let dir = t.path(); let name = &names[0]; let any = Want::default(); let mut extra = json!({});
    let count = || scan(ctx, dir, name, &any, (0.0, 0.4), |_, _, _, _| {}); // more than two channels are mixed down to stereo first
    let (enc, short) = match p.mode.as_str() {
        "trim" => {
            let (_, rate, n, _) = count()?; let sr = rate as f64; let (a, z) = (secs(p.start)?, secs(p.end)?); let f = (p.fade_ms.clamp(0.0, 60000.0) / 1000.0 * sr).round() as u64;
            let s0 = ((a * sr).round() as u64).min(n); let s1 = if z > 0.0 { ((z * sr).round() as u64).min(n) } else { n }; if s1 <= s0 { bail!("The end must be after the start."); }
            let ramp = |d: u64| if d < f { d as f32 / f as f32 } else { 1.0 };
            pipe(ctx, dir, name, &any, &p, None, (0.4, 1.0), |b, at, ch, _| {
                let mut o = 0; for k in 0..b.len() / ch { let i = at + k as u64;
                    let g = if p.keep { if i < s0 || i >= s1 { continue; } ramp(i - s0) * ramp(s1 - 1 - i) } else if i < s0 { ramp(s0 - 1 - i) } else if i >= s1 { ramp(i - s1) } else { continue };
                    for c in 0..ch { b[o] = b[k * ch + c] * g; o += 1; } }
                b.truncate(o);
            })?
        }
        "volume" => { let k = 10f32.powf(p.gain_db as f32 / 20.0); pipe(ctx, dir, name, &any, &p, None, (0.0, 1.0), |b, _, _, _| for v in b { let y = *v * k; let a = y.abs(); *v = if !p.limit { y.clamp(-1.0, 1.0) } else if a <= 0.9 { y } else { y.signum() * (0.9 + 0.1 * ((a - 0.9) / 0.1).tanh()) }; })? }
        "fade" => {
            let (_, rate, n, _) = count()?; let (a, z) = ((secs(p.fade_in)? * rate as f64).round(), (secs(p.fade_out)? * rate as f64).round()); let n = n as f64;
            let shape = |g: f64| match p.curve.as_str() { "exp" => (g * PI / 2.0).sin(), "log" => g.sqrt(), _ => g };
            pipe(ctx, dir, name, &any, &p, None, (0.4, 1.0), |b, at, ch, _| for (k, fr) in b.chunks_exact_mut(ch).enumerate() { let i = (at + k as u64) as f64; let mut g = 1.0; if i < a { g *= shape(i / a); } if i > n - z { g *= shape((n - i) / z); } if g != 1.0 { for v in fr { *v *= g as f32; } } })?
        }
        "speed" => { let (r, k) = (Dec::open(ctx, dir, name, &any)?.rate, (p.percent / 100.0).clamp(0.05, 20.0)); pipe(ctx, dir, name, &Want { filter: Some(format!("asetrate={},aresample={r}", (r as f64 * k).round())), ..Default::default() }, &p, None, (0.0, 1.0), |_, _, _, _| {})? }
        "tempo" => pipe(ctx, dir, name, &Want { filter: Some(tempo((p.percent / 100.0).clamp(0.05, 20.0))), ..Default::default() }, &p, None, (0.0, 1.0), |_, _, _, _| {})?,
        "pitch" => { let r = Dec::open(ctx, dir, name, &any)?.rate; let k = 2f64.powf(p.semitones.clamp(-36.0, 36.0) / 12.0); pipe(ctx, dir, name, &Want { filter: Some(format!("asetrate={},aresample={r},{}", (r as f64 * k).round(), tempo(1.0 / k))), ..Default::default() }, &p, None, (0.0, 1.0), |_, _, _, _| {})? }
        "reverse" => {
            let raw = dir.join("all.f32"); let mut f = std::io::BufWriter::with_capacity(1 << 20, std::fs::File::create(&raw)?); let mut err = None;
            let (ch, rate, n, promised) = scan(ctx, dir, name, &any, (0.0, 0.5), |b, _, _, _| { let o: Vec<u8> = b.iter().flat_map(|v| v.to_le_bytes()).collect(); if let Err(e) = f.write_all(&o) { err.get_or_insert(e); } })?; if let Some(e) = err { return Err(e.into()); } f.flush()?; drop(f);
            let mut f = std::fs::File::open(&raw)?; let mut e = Enc::new(ctx, dir, &p.format, p.kbps, ch, rate)?; let mut at = n; let mut b = vec![]; let mut o = Vec::new();
            while at > 0 { ctx.check()?; let k = at.min(BLOCK as u64); at -= k; f.seek(SeekFrom::Start(at * ch as u64 * 4))?; b.resize(k as usize * ch * 4, 0); f.read_exact(&mut b)?; o.clear(); for fr in b.chunks_exact(ch * 4).rev() { o.extend(fr.chunks_exact(4).map(|x| f32::from_le_bytes(x.try_into().unwrap()))); } e.write(&o)?; ctx.progress(0.5 + 0.5 * (1.0 - at as f32 / n as f32), ""); }
            (e, short(promised, n, rate))
        }
        "normalize" => {
            let (mut top, mut sum) = (0f32, 0f64); let (ch, _, n, _) = scan(ctx, dir, name, &any, (0.0, 0.4), |b, _, _, _| for v in b { top = top.max(v.abs()); sum += *v as f64 * *v as f64; })?;
            let now = if p.by == "peak" { top as f64 } else { (sum / (n * ch as u64) as f64).sqrt() }; if now < 1e-7 { bail!("The audio is silent."); } let k = (10f64.powf(p.target.clamp(-90.0, 0.0) / 20.0) / now) as f32; extra = json!({ "clipped": top * k > 1.0 });
            pipe(ctx, dir, name, &any, &p, None, (0.4, 1.0), |b, _, _, _| for v in b { *v = (*v * k).clamp(-1.0, 1.0); })?
        }
        "silence" => {
            // Stretches of 10 ms are loud or quiet; long enough quiet runs shrink to the pause that should stay.
            let lim = 10f32.powf(p.threshold as f32 / 20.0); let (mut loud, mut top, mut fill) = (vec![], 0f32, 0usize);
            let (_, rate, n, _) = scan(ctx, dir, name, &any, (0.0, 0.4), |b, _, ch, r| { let w = (r as f64 * 0.01).round() as usize; for f in b.chunks_exact(ch) { for v in f { top = top.max(v.abs()); } fill += 1; if fill == w { loud.push(top >= lim); top = 0.0; fill = 0; } } })?; if fill > 0 { loud.push(top >= lim); }
            let win = (rate as f64 * 0.01).round() as u64; let (len, shortest, pad) = (loud.len(), ((p.shortest / 0.01).round() as usize).max(1), (p.leave.max(0.0) / 2.0 / 0.01).round() as usize); let mut parts: Vec<(u64, u64)> = vec![]; let (mut w, mut from) = (0, 0);
            while w < len { if loud[w] { w += 1; continue; } let mut e = w; while e < len && !loud[e] { e += 1; } if e - w >= shortest { parts.push((from as u64, len.min(w + pad) as u64)); from = (w + pad).max(e.saturating_sub(pad)); } w = e; }
            parts.push((from as u64, len as u64)); let parts: Vec<_> = parts.into_iter().map(|(a, b)| ((a * win).min(n), (b * win).min(n))).filter(|(a, b)| b > a).collect(); let left: u64 = parts.iter().map(|(a, b)| b - a).sum(); let cuts = parts.windows(2).filter(|w| w[1].0 > w[0].1).count() + (parts.first().is_some_and(|x| x.0 > 0)) as usize + (parts.last().is_some_and(|x| x.1 < n)) as usize;
            extra = json!({ "removed": (n - left) as f64 / rate as f64, "places": cuts }); let mut k = 0;
            pipe(ctx, dir, name, &any, &p, None, (0.4, 1.0), |b, at, ch, _| { let mut o = 0; for i in 0..b.len() / ch { let x = at + i as u64; while k < parts.len() && x >= parts[k].1 { k += 1; } if k < parts.len() && x >= parts[k].0 { for c in 0..ch { b[o] = b[i * ch + c]; o += 1; } } } b.truncate(o); })?
        }
        "channels" => {
            let ch = Dec::open(ctx, dir, name, &any)?.ch; let w = Want { stereo: ch > 2, ..Default::default() }; let out = if matches!(p.change.as_str(), "stereo" | "swap") { 2 } else { 1 };
            pipe(ctx, dir, name, &w, &p, Some(out), (0.0, 1.0), |b, _, ch, _| { let r = ch.min(2) - 1; let mut o = Vec::with_capacity(b.len() / ch * out); for f in b.chunks_exact(ch) { let (l, r) = (f[0], f[r]); match p.change.as_str() { "stereo" => o.extend(if ch > 1 { [l, r] } else { [l, l] }), "left" => o.push(l), "right" => o.push(r), "swap" => o.extend([r, l]), _ => o.push((l + r) / 2.0) } } *b = o; })?
        }
        "convert" => {
            let ch = Dec::open(ctx, dir, name, &any)?.ch; let mix = p.mono && ch > 1; if p.rate != 0 && !(4000..=192000).contains(&p.rate) { bail!("Choose a sample rate from the list."); }
            let w = Want { rate: (p.rate > 0).then_some(p.rate), stereo: mix && ch > 2, ..Default::default() };
            pipe(ctx, dir, name, &w, &p, mix.then_some(1), (0.0, 1.0), |b, _, ch, _| if mix { *b = b.chunks_exact(ch).map(|f| (f[0] + f[1]) / 2.0).collect(); })?
        }
        "join" => join(ctx, dir, &names, &p)?,
        m => bail!("This build has no \"{m}\" audio edit."),
    };
    let mut r = enc.end(&stem)?; r.meta["short"] = json!(short); if let Value::Object(e) = extra { for (k, v) in e { r.meta[&k] = v; } } Ok(r)
}
/// One after another in stereo at the first file's rate, with a gap or a crossfade.
fn join<'a>(ctx: &'a Ctx, dir: &Path, names: &[String], p: &P) -> Result<(Enc<'a>, bool)> {
    let rate = Dec::open(ctx, dir, &names[0], &Want::default())?.rate; let mut e = Enc::new(ctx, dir, &p.format, p.kbps, 2, rate)?; let gap = (secs(p.gap)?.min(600.0) * rate as f64).round() as usize; let x = if gap > 0 { 0 } else { (secs(p.crossfade)?.min(60.0) * rate as f64).round() as usize };
    // The end of what is joined so far is held back, because the next file may fade into it.
    let mut held: VecDeque<f32> = VecDeque::new(); let mut cut = false; let mut b = vec![];
    for (i, name) in names.iter().enumerate() {
        let native = Dec::open(ctx, dir, name, &Want::default())?.ch; let mut d = Dec::open(ctx, dir, name, &Want { rate: Some(rate), stereo: native > 2, ..Default::default() })?; let ch = d.ch; let n = std::cell::Cell::new(0u64);
        let mut stereo = |d: &mut Dec, out: &mut Vec<f32>| -> Result<bool> { let more = d.read(&mut b, BLOCK)?; out.extend(b.chunks_exact(ch).flat_map(|f| [f[0], f[ch - 1]])); n.set(n.get() + (b.len() / ch) as u64); Ok(more) };
        let mut o = vec![]; if i > 0 { while o.len() < x * 2 && stereo(&mut d, &mut o)? {} if gap > 0 { let zeros = vec![0f32; BLOCK * 2]; let mut left = gap * 2; while left > 0 { let k = left.min(zeros.len()); e.write(&zeros[..k])?; left -= k; } }
            let xs = (x * 2).min(o.len()).min(held.len()) / 2; let start = held.len() - xs * 2; for k in 0..xs { let g = k as f32 / xs as f32; for c in 0..2 { o[k * 2 + c] = held[start + k * 2 + c] * (1.0 - g) + o[k * 2 + c] * g; } } held.truncate(start); }
        loop { held.extend(&o); o.clear(); if held.len() > x * 2 { let k = held.len() - x * 2; let w: Vec<f32> = held.drain(..k).collect(); e.write(&w)?; } if !stereo(&mut d, &mut o)? { break; } let part = d.promised().filter(|s| *s > 0.0).map_or(0.5, |s| (n.get() as f64 / rate as f64 / s).min(1.0)); ctx.progress((i as f32 + part as f32) / names.len() as f32, ""); }
        cut |= short(d.promised(), n.get(), rate);
    }
    let w: Vec<f32> = held.into_iter().collect(); e.write(&w)?; Ok((e, cut))
}
