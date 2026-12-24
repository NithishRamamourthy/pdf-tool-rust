//! Sounds made from nothing: tones, noise, sweeps, binaural beats and phone keys. Playing them stays on the screen; this writes the file.
use crate::wave::{Enc, BLOCK};
use og_core::*;
use std::f64::consts::PI;

const RATE: f64 = 44100.0;
const TABLE: usize = 4096;
/// One turn of a wave with only as many overtones as fit under half the sample rate, so high notes don't squeal. Three versions per octave, blended.
struct Osc { tables: Vec<Vec<f32>>, phase: f64 }
const LOW: f64 = 20.0;
impl Osc {
    fn new(kind: &str) -> Result<Osc> {
        let part = |n: usize| -> f64 { let m = n as f64; match kind { "square" => if n % 2 == 1 { 4.0 / (PI * m) } else { 0.0 }, "sawtooth" => if n % 2 == 1 { 2.0 / (PI * m) } else { -2.0 / (PI * m) }, "triangle" => match n % 4 { 1 => 8.0 / (PI * PI * m * m), 3 => -8.0 / (PI * PI * m * m), _ => 0.0 }, _ => (n == 1) as u8 as f64 } };
        if !["sine", "square", "sawtooth", "triangle"].contains(&kind) { bail!("Choose a wave from the list."); }
        let sine: Vec<f64> = (0..TABLE).map(|i| (2.0 * PI * i as f64 / TABLE as f64).sin()).collect(); let mut tables: Vec<Vec<f64>> = vec![];
        for r in 0..if kind == "sine" { 1 } else { 34 } { let top = LOW * 2f64.powf((r + 1) as f64 / 3.0); let n = ((RATE / 2.0 / top) as usize).clamp(1, TABLE / 2 - 1); let mut t = vec![0f64; TABLE]; for h in 1..=n { let a = part(h); if a != 0.0 { for (i, v) in t.iter_mut().enumerate() { *v += a * sine[i * h % TABLE]; } } } tables.push(t); }
        let top = tables.iter().flatten().fold(0f64, |a, v| a.max(v.abs())); Ok(Osc { tables: tables.into_iter().map(|t| t.into_iter().map(|v| (v / top) as f32).collect()).collect(), phase: 0.0 })
    }
    fn next(&mut self, f: f64) -> f64 {
        let p = self.phase * TABLE as f64; let i = p as usize % TABLE; let x = p.fract(); let at = |t: &[f32]| t[i] as f64 * (1.0 - x) + t[(i + 1) % TABLE] as f64 * x;
        let v = if self.tables.len() == 1 { (2.0 * PI * self.phase).sin() } else { let r = (3.0 * (f / LOW).max(1.0).log2()).min((self.tables.len() - 1) as f64); let k = r as usize; let b = at(&self.tables[k]); match self.tables.get(k + 1) { Some(n) => { let y = r.fract(); b * (1.0 - y) + at(n) * y } None => b } };
        self.phase = (self.phase + f / RATE).fract(); v
    }
}
struct Rng(u64);
impl Rng { fn new() -> Rng { Rng(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |d| d.as_nanos() as u64) | 1) } fn next(&mut self) -> f64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; (self.0.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 11) as f64 / (1u64 << 52) as f64 - 1.0 } }
#[derive(Default)]
struct Noise { b: [f64; 7], last: f64 }
impl Noise {
    fn next(&mut self, kind: &str, w: f64) -> f64 {
        let b = &mut self.b;
        match kind {
            "white" => w * 0.5,
            "pink" => { b[0] = 0.99886 * b[0] + w * 0.0555179; b[1] = 0.99332 * b[1] + w * 0.0750759; b[2] = 0.969 * b[2] + w * 0.153852; b[3] = 0.8665 * b[3] + w * 0.3104856; b[4] = 0.55 * b[4] + w * 0.5329522; b[5] = -0.7616 * b[5] - w * 0.016898; let v = (b.iter().sum::<f64>() + w * 0.5362) * 0.11; b[6] = w * 0.115926; v }
            _ => { self.last = (self.last + 0.02 * w) / 1.02; self.last * 3.5 }
        }
    }
    /// The lighter pink noise that plays under binaural beats.
    fn soft(&mut self, w: f64) -> f64 { let b = &mut self.b; b[0] = 0.99765 * b[0] + w * 0.099046; b[1] = 0.963 * b[1] + w * 0.2965164; b[2] = 0.57 * b[2] + w * 1.0526913; (b[0] + b[1] + b[2] + w * 0.1848) * 0.05 }
}
fn key(c: char) -> Option<[f64; 2]> { let i = "123A456B789C*0#D".find(c)?; Some([[697.0, 770.0, 852.0, 941.0][i / 4], [1209.0, 1336.0, 1477.0, 1633.0][i % 4]]) }

#[derive(serde::Deserialize)]
#[serde(default)]
struct P { kind: String, seconds: f64, volume: f64, wave: String, color: String, freq: f64, to: f64, curve: String, beat: f64, noise: f64, keys: String, tone_ms: f64, gap_ms: f64, format: String, kbps: u32 }
impl Default for P { fn default() -> Self { P { kind: String::new(), seconds: 2.0, volume: 0.25, wave: "sine".into(), color: "pink".into(), freq: 440.0, to: 440.0, curve: "log".into(), beat: 10.0, noise: 0.0, keys: String::new(), tone_ms: 120.0, gap_ms: 80.0, format: "wav".into(), kbps: 192 } } }

/// `{ kind: "tone"|"noise"|"sweep"|"binaural"|"dtmf", seconds, volume (0 to 1), ... }`, saved as a sound file.
pub fn op(ctx: &Ctx, v: Value, _: Vec<Input>) -> Result<Reply> {
    let p: P = params(v)?; let hz = |f: f64| -> Result<f64> { if f.is_finite() && f > 0.0 && f <= 22000.0 { Ok(f) } else { bail!("Type a frequency between 1 and 22,000 Hz.") } };
    let mut secs = p.seconds; let td = p.tone_ms / 1000.0; let step = td + p.gap_ms / 1000.0; let keys: Vec<[f64; 2]> = p.keys.to_uppercase().chars().filter_map(key).collect();
    if p.kind == "dtmf" { if keys.is_empty() { bail!("Type some digits first."); } if !(td >= 0.01 && step >= td && step < 60.0) { bail!("Type a tone length and a gap in milliseconds."); } secs = (keys.len() as f64 * step).max(0.1); }
    if !(secs.is_finite() && secs > 0.0 && secs <= 7200.0) { bail!("Choose a length of up to 2 hours."); }
    let n = (RATE * secs).round() as u64; let vol = p.volume.clamp(0.0, 1.0); let ch = if p.kind == "binaural" { 2 } else { 1 };
    let mut rng = Rng::new(); let mut noise = [Noise::default(), Noise::default()]; let mut osc = Osc::new(if matches!(p.kind.as_str(), "tone" | "sweep") { &p.wave } else { "sine" })?; let mut second = Osc::new("sine")?;
    let mut sample: Box<dyn FnMut(u64, &mut Vec<f32>)> = match p.kind.as_str() {
        "tone" => { let f = hz(p.freq)?; Box::new(move |i, o| { let env = 1f64.min(i as f64 / 441.0).min((n - i) as f64 / 441.0); o.push((osc.next(f) * vol * 0.8 * env) as f32) }) }
        "noise" => { if !["white", "pink", "brown"].contains(&p.color.as_str()) { bail!("Choose a noise from the list."); } let c = p.color.clone(); Box::new(move |_, o| o.push((noise[0].next(&c, rng.next()) * vol) as f32)) }
        "sweep" => { let (a, b) = (hz(p.freq)?, hz(p.to)?); let log = p.curve != "lin"; Box::new(move |i, o| { let x = i as f64 / n as f64; let f = if log { a * (b / a).powf(x) } else { a + (b - a) * x }; o.push((osc.next(f) * vol) as f32) }) }
        "binaural" => { let (l, r) = (hz(p.freq)?, hz(p.freq + p.beat)?); let mix = p.noise.clamp(0.0, 1.0); Box::new(move |_, o| for (k, v) in [osc.next(l), second.next(r)].into_iter().enumerate() { let x = if mix > 0.0 { noise[k].soft(rng.next()) * mix } else { 0.0 }; o.push(((v + x) * vol) as f32) }) }
        "dtmf" => Box::new(move |i, o| { let t = i as f64 / RATE; let k = ((t / step) as usize).min(keys.len() - 1); let x = t - k as f64 * step; let g = if x < td { 0.25 * (x / 0.004).min((td - x) / 0.004).clamp(0.0, 1.0) } else { 0.0 }; o.push(keys[k].iter().map(|f| (2.0 * PI * f * x).sin() * g).sum::<f64>() as f32) }),
        k => bail!("This build can't make \"{k}\" sounds."),
    };
    let t = ctx.temp_dir()?; let mut e = Enc::new(ctx, t.path(), &p.format, p.kbps, ch, RATE as u32)?; let mut b = Vec::with_capacity(BLOCK * ch); let mut i = 0;
    while i < n { ctx.check()?; b.clear(); let z = (i + BLOCK as u64).min(n); while i < z { sample(i, &mut b); i += 1; } e.write(&b)?; ctx.progress(i as f32 / n as f32, ""); }
    e.end(&p.kind)
}
