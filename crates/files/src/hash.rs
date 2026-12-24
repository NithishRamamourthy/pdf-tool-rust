//! Checksums, and comparing two files byte by byte.
use crate::util::hex;
use hmac::{Hmac, KeyInit, Mac};
use md5::Md5;
use og_core::*;
use serde::Deserialize;
use sha1::Sha1;
use sha2::{Digest, Sha256, Sha384, Sha512};
use std::collections::HashMap;
use std::io::Read;
use std::sync::Mutex;

/// One running checksum.
trait Sum: Send { fn add(&mut self, b: &[u8]); fn end(self: Box<Self>) -> Vec<u8>; }
struct Plain<D>(D);
impl<D: Digest + Send> Sum for Plain<D> { fn add(&mut self, b: &[u8]) { self.0.update(b) } fn end(self: Box<Self>) -> Vec<u8> { self.0.finalize().to_vec() } }
struct Keyed<M>(M);
impl<M: Mac + Send> Sum for Keyed<M> { fn add(&mut self, b: &[u8]) { self.0.update(b) } fn end(self: Box<Self>) -> Vec<u8> { self.0.finalize().into_bytes().to_vec() } }
struct Crc(crc32fast::Hasher);
impl Sum for Crc { fn add(&mut self, b: &[u8]) { self.0.update(b) } fn end(self: Box<Self>) -> Vec<u8> { self.0.finalize().to_be_bytes().to_vec() } }

fn new(algo: &str, key: Option<&[u8]>) -> Result<Box<dyn Sum>> {
    macro_rules! make { ($d:ty) => { match key { Some(k) => Box::new(Keyed(Hmac::<$d>::new_from_slice(k).map_err(|_| Error::new("That key cannot be used."))?)), None => Box::new(Plain(<$d>::new())) } } }
    Ok(match algo { "MD5" => make!(Md5), "SHA-1" => make!(Sha1), "SHA-256" => make!(Sha256), "SHA-384" => make!(Sha384), "SHA-512" => make!(Sha512), "CRC32" if key.is_none() => Box::new(Crc(crc32fast::Hasher::new())), a => bail!("Offgrid does not know the \"{a}\" checksum.") })
}
struct Set(Vec<(String, Box<dyn Sum>)>);
impl Set {
    fn new(algos: &[String], key: Option<&[u8]>) -> Result<Self> { Ok(Set(algos.iter().map(|a| Ok((a.clone(), new(a, key)?))).collect::<Result<_>>()?)) }
    /// Big pieces go to every algorithm at the same time, one thread each.
    fn add(&mut self, b: &[u8]) { if b.len() < 1 << 20 || self.0.len() < 2 { for (_, s) in &mut self.0 { s.add(b); } } else { std::thread::scope(|t| for (_, s) in &mut self.0 { t.spawn(move || s.add(b)); }) } }
    fn end(self) -> Value { Value::Object(self.0.into_iter().map(|(n, s)| (n, json!(hex(&s.end())))).collect()) }
}
#[derive(Deserialize)]
struct Params { algos: Vec<String>, /// The HMAC key as hex.
    #[serde(default)] key: Option<String> }
/// Fill `buf` as far as the stream allows.
fn fill(r: &mut dyn Read, buf: &mut [u8]) -> Result<usize> { let mut n = 0; while n < buf.len() { match r.read(&mut buf[n..]) { Ok(0) => break, Ok(k) => n += k, Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {} Err(e) => return Err(e.into()) } } Ok(n) }

/// Every file given, with every algorithm asked for, in one pass. With `key`, HMACs.
pub fn hash(ctx: &Ctx, p: Value, files: Vec<Input>) -> Result<Reply> {
    let p: Params = params(p)?; let total: u64 = files.iter().map(Input::len).sum(); let mut done = 0u64; let mut buf = vec![0u8; total.clamp(1, 4 << 20) as usize]; let mut out = vec![];
    let key = p.key.map(|k| (0..k.len()).step_by(2).map(|i| k.get(i..i + 2).and_then(|x| u8::from_str_radix(x, 16).ok())).collect::<Option<Vec<u8>>>().ok_or_else(|| Error::new("That key cannot be used."))).transpose()?;
    for f in &files {
        ctx.check()?; let mut s = Set::new(&p.algos, key.as_deref())?; let mut r = f.reader()?;
        loop { ctx.check()?; let n = fill(&mut r, &mut buf)?; if n == 0 { break; } s.add(&buf[..n]); done += n as u64; ctx.progress(done as f32 / total as f32, "Hashing"); }
        out.push(s.end());
    }
    Ok(Reply::meta(json!(out)))
}
static RUNNING: Mutex<Option<HashMap<String, Set>>> = Mutex::new(None);
/// A file sent in pieces, so one of any size never has to be in memory or on disk twice. Settings: `id`, `algos` (used with the first piece), `last`, `drop`.
pub fn part(_: &Ctx, v: Value, files: Vec<Input>) -> Result<Reply> {
    let id = v["id"].as_str().unwrap_or_default().to_string(); let take = || RUNNING.lock().unwrap().as_mut().and_then(|m| m.remove(&id));
    if v["drop"] == true { take(); return Ok(Reply::default()); }
    let mut s = match take() { Some(s) => s, None if v["first"] == true => { let p: Params = params(v.clone())?; Set::new(&p.algos, None)? } None => bail!("This checksum was interrupted. Please try again.") };
    for f in files { s.add(&f.bytes()?); }
    if v["last"] == true { return Ok(Reply::meta(s.end())); }
    RUNNING.lock().unwrap().get_or_insert_default().insert(id, s); Ok(Reply::default())
}

/// Two files: their SHA-256, the first byte that differs and how many do.
pub fn compare(ctx: &Ctx, _: Value, files: Vec<Input>) -> Result<Reply> {
    let [a, b] = files.as_slice() else { bail!("Choose two files to compare.") }; let (la, lb) = (a.len(), b.len()); let max = la.max(lb).max(1);
    let (mut ra, mut rb) = (a.reader()?, b.reader()?); let (mut ha, mut hb) = (Sha256::new(), Sha256::new()); let size = max.min(1 << 20) as usize; let (mut ba, mut bb) = (vec![0u8; size], vec![0u8; size]);
    let (mut first, mut diff, mut at) = (None, 0u64, 0u64);
    loop {
        ctx.check()?; let (na, nb) = (fill(&mut ra, &mut ba)?, fill(&mut rb, &mut bb)?); if na == 0 && nb == 0 { break; }
        ha.update(&ba[..na]); hb.update(&bb[..nb]); let n = na.min(nb);
        if ba[..n] != bb[..n] { for i in 0..n { if ba[i] != bb[i] { diff += 1; first.get_or_insert(at + i as u64); } } }
        if na != nb { diff += na.abs_diff(nb) as u64; first.get_or_insert(at + n as u64); }
        at += na.max(nb) as u64; ctx.progress(at as f32 / max as f32, "Comparing");
    }
    Ok(Reply::meta(json!({ "same": diff == 0, "first": first, "diff": diff, "sizes": [la, lb], "sha": [hex(&ha.finalize()), hex(&hb.finalize())] })))
}
