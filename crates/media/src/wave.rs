//! Samples in and out: decoding through ffmpeg, encoding through ffmpeg or straight to WAV, and the outline that is drawn on screen.
use crate::{ff, guard};
use og_core::*;
use std::io::{BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::{ChildStdin, ChildStdout};

pub const BLOCK: usize = 16384;

/// Mix many channels down to two without getting louder (ffmpeg's plain `-ac 2` lets floats go past full scale).
const STEREO: &str = "aresample=ochl=stereo:rematrix_maxval=1";
/// What to ask of the decoder. The default is the first sound track as it is.
#[derive(Default, Clone)]
pub struct Want { pub rate: Option<u32>, pub stereo: bool, pub filter: Option<String>, pub from: Option<f64>, pub secs: Option<f64> }
/// A sound file being read, as interleaved floats.
pub struct Dec<'a> { ctx: &'a Ctx, p: ff::Proc, r: BufReader<ChildStdout>, pub ch: usize, pub rate: u32, bytes: Vec<u8>, ended: bool }
impl<'a> Dec<'a> {
    pub fn open(ctx: &'a Ctx, dir: &Path, name: &str, w: &Want) -> Result<Self> {
        let mut a = vec![]; if let Some(s) = w.from { a.extend(["-ss".to_string(), format!("{s:.6}")]); } if let Some(s) = w.secs { a.extend(["-t".to_string(), format!("{s:.6}")]); }
        a.extend(ff::input_args(name)); a.extend(["-map", "0:a:0", "-vn", "-sn", "-dn"].map(String::from)); if let Some(f) = w.filter.as_deref().or(w.stereo.then_some(STEREO)) { a.extend(["-af".to_string(), f.to_string()]); } if let Some(r) = w.rate { a.extend(["-ar".to_string(), r.to_string()]); }
        a.extend(["-c:a", "pcm_f32le", "-fflags", "+bitexact", "-map_metadata", "-1", "-f", "wav", "pipe:1"].map(String::from));
        let p = ff::Proc::start(ctx, dir, &a, false)?; let r = BufReader::with_capacity(1 << 18, p.stdout()); let mut d = Dec { ctx, p, r, ch: 0, rate: 0, bytes: vec![], ended: false };
        if d.header().is_err() { let r = d.p.finish(ctx); return Err(match r { Err(e) if e.code == Some("cancelled") || !d.no_audio() => e, _ => Error::coded("no_audio", "This file has no sound in it.") }); }
        if d.ch == 0 || d.ch > 64 || d.rate == 0 { bail!("The sound in this file could not be read."); }
        Ok(d)
    }
    /// The WAV header ffmpeg writes says how many channels there are and how fast they run.
    fn header(&mut self) -> std::io::Result<()> {
        let mut h = [0u8; 12]; self.r.read_exact(&mut h)?;
        loop { let mut c = [0u8; 8]; self.r.read_exact(&mut c)?; let n = u32::from_le_bytes(c[4..].try_into().unwrap()) as u64; if &c[..4] == b"data" { return Ok(()); }
            let mut b = vec![]; (&mut self.r).take(n + (n & 1)).read_to_end(&mut b)?; if &c[..4] == b"fmt " && b.len() >= 16 { self.ch = u16::from_le_bytes([b[2], b[3]]) as usize; self.rate = u32::from_le_bytes(b[4..8].try_into().unwrap()); } }
    }
    fn no_audio(&self) -> bool { let l = self.p.log.lock().unwrap_or_else(|e| e.into_inner()); l.has("matches no streams") || (l.has("Stream #0:0") && !l.has(": Audio: ")) }
    /// About how many frames there will be, for progress.
    pub fn about(&self) -> Option<f64> { self.p.log.lock().unwrap_or_else(|e| e.into_inner()).duration().map(|d| d * self.rate as f64) }
    /// Seconds the file says it lasts.
    pub fn promised(&self) -> Option<f64> { self.p.log.lock().unwrap_or_else(|e| e.into_inner()).duration() }
    /// Up to `max` more frames into `out` (which is cleared). False at the end.
    pub fn read(&mut self, out: &mut Vec<f32>, max: usize) -> Result<bool> {
        out.clear(); if self.ended { return Ok(false); } self.ctx.check()?; let want = max * self.ch * 4; self.bytes.resize(want, 0); let mut n = 0;
        while n < want { match self.r.read(&mut self.bytes[n..want]) { Ok(0) => break, Ok(k) => n += k, Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {} Err(e) => return Err(e.into()) } }
        out.extend(self.bytes[..n - n % (self.ch * 4)].chunks_exact(4).map(|b| { let v = f32::from_le_bytes([b[0], b[1], b[2], b[3]]); if v.is_finite() { v } else { 0.0 } }));
        if n < want { self.ended = true; self.p.finish(self.ctx)?; } Ok(!out.is_empty())
    }
}

enum To { Wav(BufWriter<std::fs::File>), Ff(ff::Proc, Option<BufWriter<ChildStdin>>) }
/// A sound file being made. It keeps the outline of what goes through.
pub struct Enc<'a> { ctx: &'a Ctx, to: To, path: PathBuf, ext: String, pub ch: usize, pub rate: u32, pub frames: u64, pub peaks: Peaks, buf: Vec<u8> }
impl<'a> Enc<'a> {
    pub fn new(ctx: &'a Ctx, dir: &Path, format: &str, kbps: u32, ch: usize, rate: u32) -> Result<Self> {
        let kbps = kbps.clamp(32, 320); let (ext, codec): (&str, Vec<String>) = match format { "wav" => ("wav", vec![]), "mp3" => ("mp3", vec!["libmp3lame".into(), "-b:a".into(), format!("{kbps}k")]), "ogg" => ("ogg", ["libvorbis", "-q:a", "5"].map(String::from).to_vec()), "opus" => ("opus", vec!["libopus".into(), "-b:a".into(), format!("{}k", kbps.min(256))]), "flac" => ("flac", vec!["flac".into(), "-sample_fmt".into(), "s16".into()]), "m4a" => ("m4a", vec!["aac".into(), "-b:a".into(), format!("{kbps}k"), "-movflags".into(), "+faststart".into()]), f => bail!("Offgrid can't save sound as \"{f}\".") };
        let path = dir.join(format!("made.{ext}"));
        let to = if ext == "wav" { let mut f = BufWriter::with_capacity(1 << 18, std::fs::File::create(&path)?); f.write_all(&wav_header(ch, rate, 0))?; To::Wav(f) } else {
            let mut a = vec!["-y".to_string(), "-f".into(), "f32le".into(), "-ar".into(), rate.to_string(), "-ac".into(), ch.to_string(), "-i".into(), "pipe:0".into()]; if ext == "mp3" && ch > 2 { a.extend(["-af", STEREO].map(String::from)); } a.push("-c:a".into()); a.extend(codec); a.push(format!("made.{ext}"));
            let p = ff::Proc::start(ctx, dir, &a, true)?; let i = BufWriter::with_capacity(1 << 18, p.stdin()); To::Ff(p, Some(i)) };
        Ok(Enc { ctx, to, path, ext: ext.into(), ch, rate, frames: 0, peaks: Peaks::new(ch), buf: vec![] })
    }
    pub fn write(&mut self, s: &[f32]) -> Result<()> {
        if s.is_empty() { return Ok(()); } self.peaks.add(s); self.frames += (s.len() / self.ch) as u64; self.buf.clear();
        match &mut self.to {
            To::Wav(f) => { if self.frames * self.ch as u64 * 2 > u32::MAX as u64 - 64 { bail!("A WAV file can't be bigger than 4 GB. Save as FLAC instead: it keeps the same quality."); } self.buf.extend(s.iter().flat_map(|v| pcm16(*v).to_le_bytes())); f.write_all(&self.buf)?; }
            To::Ff(p, i) => { self.buf.extend(s.iter().flat_map(|v| v.clamp(-1.0, 1.0).to_le_bytes())); if let Err(e) = i.as_mut().unwrap().write_all(&self.buf) { let r = p.finish(self.ctx); return Err(r.err().unwrap_or(e.into())); } }
        }
        Ok(())
    }
    /// The finished file, its outline, and what a screen shows about it.
    pub fn end(mut self, name: &str) -> Result<Reply> {
        if self.frames == 0 { bail!("Nothing is left to save: the result has no sound in it."); }
        match &mut self.to { To::Wav(f) => { f.flush()?; let f = f.get_mut(); f.seek(SeekFrom::Start(0))?; f.write_all(&wav_header(self.ch, self.rate, self.frames))?; } To::Ff(p, i) => { let w = i.take().unwrap(); if let Err(e) = w.into_inner() { drop(e); } p.finish(self.ctx)?; } }
        drop(self.to); let size = std::fs::metadata(&self.path)?.len(); let mut meta = self.peaks.meta(self.rate); meta["size"] = json!(size);
        Ok(Reply { meta, files: vec![OutFile::temp(format!("{name}.{}", self.ext), guard::mime(&self.ext).unwrap(), ff::keep(self.ctx, &self.path, &self.ext)?), OutFile::new("peaks", "application/octet-stream", self.peaks.bytes())] })
    }
}
fn pcm16(v: f32) -> i16 { (v.clamp(-1.0, 1.0) * if v < 0.0 { 32768.0 } else { 32767.0 }).round() as i16 }
fn wav_header(ch: usize, rate: u32, frames: u64) -> Vec<u8> {
    let data = (frames * ch as u64 * 2) as u32; let mut h = b"RIFF".to_vec(); h.extend((data + 36).to_le_bytes()); h.extend(b"WAVEfmt "); h.extend(16u32.to_le_bytes()); h.extend(1u16.to_le_bytes()); h.extend((ch as u16).to_le_bytes()); h.extend(rate.to_le_bytes()); h.extend((rate * ch as u32 * 2).to_le_bytes()); h.extend((ch as u16 * 2).to_le_bytes()); h.extend(16u16.to_le_bytes()); h.extend(b"data"); h.extend(data.to_le_bytes()); h
}

/// The highest and lowest sample of every short stretch. Stretches double in length as the file goes on, so the result stays small.
pub struct Peaks { ch: usize, per: u64, cap: usize, lohi: Vec<Vec<[f32; 2]>>, cur: Vec<[f32; 2]>, fill: u64, pub frames: u64 }
const NONE: [f32; 2] = [f32::MAX, f32::MIN];
impl Peaks {
    pub fn new(ch: usize) -> Self { Self::sized(ch, 1 << 18) }
    pub fn sized(ch: usize, cap: usize) -> Self { Peaks { ch, per: 1, cap, lohi: vec![vec![]; ch], cur: vec![NONE; ch], fill: 0, frames: 0 } }
    pub fn add(&mut self, s: &[f32]) {
        for f in s.chunks_exact(self.ch) { for (c, v) in self.cur.iter_mut().zip(f) { c[0] = c[0].min(*v); c[1] = c[1].max(*v); } self.fill += 1; self.frames += 1; if self.fill == self.per { self.close(); } }
    }
    fn close(&mut self) { for (l, c) in self.lohi.iter_mut().zip(&mut self.cur) { l.push(std::mem::replace(c, NONE)); } self.fill = 0;
        if self.lohi[0].len() >= self.cap { for l in &mut self.lohi { for i in 0..l.len() / 2 { l[i] = [l[2 * i][0].min(l[2 * i + 1][0]), l[2 * i][1].max(l[2 * i + 1][1])]; } l.truncate(self.cap / 2); } self.per *= 2; } }
    pub fn meta(&self, rate: u32) -> Value { json!({ "channels": self.ch, "rate": rate, "frames": self.frames, "duration": self.frames as f64 / rate as f64, "per": self.per, "buckets": self.lohi[0].len() + (self.fill > 0) as usize }) }
    /// For each channel, for each stretch: lowest and highest as 16-bit numbers.
    pub fn bytes(&self) -> Vec<u8> { let mut o = vec![]; for (l, c) in self.lohi.iter().zip(&self.cur) { for p in l.iter().chain((self.fill > 0).then_some(c)) { for v in p { o.extend(((v.clamp(-1.0, 1.0) * 32767.0).round() as i16).to_le_bytes()); } } } o }
}
