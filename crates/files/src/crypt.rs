//! Locking files and text with a password. The format is the one the web version of Offgrid writes, so files go both ways:
//! "OGENC1" | salt (16) | iv (12) | AES-256-GCM of [name length (2, big-endian) | name | data] | tag (16). Key: PBKDF2-HMAC-SHA256, 310,000 rounds.
//!
//! GCM is put together here from its two parts (counter mode and GHASH) because the ready-made crate needs the whole file in memory. The tests check it against
//! known answers, and a file is only handed over after its tag has been checked.
use crate::util::*;
use aes::cipher::{Block, BlockCipherEncrypt, KeyInit, KeyIvInit, StreamCipher};
use aes::Aes256;
use ghash::{universal_hash::UniversalHash, GHash};
use og_core::*;
use serde::Deserialize;
use std::io::{Read, Write};

const MAGIC: &[u8; 6] = b"OGENC1";
const ROUNDS: u32 = 310_000;
/// The most one key and iv may protect (NIST SP 800-38D).
const MAX: u64 = (1 << 36) - 32;
const PIECE: usize = 1 << 20;

struct Gcm { ctr: ctr::Ctr32BE<Aes256>, hash: GHash, mask: [u8; 16], len: u64, rest: Vec<u8> }
impl Gcm {
    fn new(key: &[u8; 32], iv: &[u8; 12]) -> Self {
        let aes = Aes256::new(key.into()); let mut h = Block::<Aes256>::default(); aes.encrypt_block(&mut h);
        let mut j = [0u8; 16]; j[..12].copy_from_slice(iv); j[15] = 1; let mut ctr = ctr::Ctr32BE::<Aes256>::new(key.into(), &j.into()); let mut mask = [0u8; 16]; ctr.apply_keystream(&mut mask);
        Gcm { ctr, hash: GHash::new(&h), mask, len: 0, rest: Vec::with_capacity(16) }
    }
    /// Take ciphertext into the tag.
    fn auth(&mut self, mut b: &[u8]) {
        self.len += b.len() as u64;
        if !self.rest.is_empty() { let k = b.len().min(16 - self.rest.len()); self.rest.extend_from_slice(&b[..k]); b = &b[k..]; if self.rest.len() == 16 { self.hash.update_padded(&self.rest); self.rest.clear(); } }
        if self.rest.is_empty() { let whole = b.len() / 16 * 16; self.hash.update_padded(&b[..whole]); self.rest.extend_from_slice(&b[whole..]); }
    }
    fn seal(&mut self, b: &mut [u8]) { self.ctr.apply_keystream(b); self.auth(b); }
    fn unseal(&mut self, b: &mut [u8]) { self.auth(b); self.ctr.apply_keystream(b); }
    fn tag(mut self) -> [u8; 16] {
        if !self.rest.is_empty() { let r = std::mem::take(&mut self.rest); self.hash.update_padded(&r); }
        let mut l = [0u8; 16]; l[8..].copy_from_slice(&(self.len * 8).to_be_bytes()); self.hash.update_padded(&l);
        let t = self.hash.finalize(); let mut out = [0u8; 16]; for i in 0..16 { out[i] = t[i] ^ self.mask[i]; } out
    }
}
fn key(password: &str, salt: &[u8]) -> [u8; 32] { pbkdf2::pbkdf2_hmac_array::<sha2::Sha256, 32>(password.as_bytes(), salt, ROUNDS) }

#[derive(Deserialize)]
struct Params { password: String, #[serde(default)] name: String }

/// Settings: `password`, and `name` to keep inside the locked file.
pub fn encrypt(ctx: &Ctx, p: Value, files: Vec<Input>) -> Result<Reply> {
    let p: Params = params(p)?; if p.password.is_empty() { bail!("Enter a password."); } let Some(f) = files.first() else { bail!("Choose a file first.") };
    let mut end = p.name.len().min(65535); while !p.name.is_char_boundary(end) { end -= 1; } let name = &p.name.as_bytes()[..end]; let size = f.len();
    if size + 2 + name.len() as u64 > MAX { bail!("This file is over 64 GB, more than this kind of encryption can protect safely. Split it first."); }
    let (salt, iv) = (random::<16>()?, random::<12>()?); let mut g = Gcm::new(&key(&p.password, &salt), &iv); let mut out = Sink::new(ctx, size + 100 + name.len() as u64)?;
    out.write_all(MAGIC)?; out.write_all(&salt)?; out.write_all(&iv)?; let mut head = (name.len() as u16).to_be_bytes().to_vec(); head.extend_from_slice(name); g.seal(&mut head); out.write_all(&head)?;
    let mut r = f.reader()?; let mut buf = vec![0u8; PIECE.min(size.max(1) as usize)]; let mut done = 0u64;
    loop { ctx.check()?; let n = r.read(&mut buf)?; if n == 0 { break; } g.seal(&mut buf[..n]); out.write_all(&buf[..n]).map_err(disk)?; done += n as u64; ctx.progress(done as f32 / size.max(1) as f32, "Encrypting"); }
    out.write_all(&g.tag()).map_err(disk)?; Ok(Reply::file(OutFile { name: format!("{}.ogenc", if p.name.is_empty() { "text" } else { &p.name }), mime: "application/octet-stream".into(), data: out.finish()? }))
}
/// Settings: `password`. Answers the file, with the name it had in `meta.name` (empty for text).
pub fn decrypt(ctx: &Ctx, p: Value, files: Vec<Input>) -> Result<Reply> {
    let p: Params = params(p)?; let Some(f) = files.first() else { bail!("Choose a file first.") }; let size = f.len(); let mut r = f.reader()?;
    let foreign = || Error::new("This was not encrypted with Offgrid (it has no OGENC1 header)."); let wrong = || Error::coded("password", "Wrong password, or the data was changed or damaged.");
    if size < 34 { return Err(foreign()); } let mut h = [0u8; 34]; r.read_exact(&mut h)?; if &h[..6] != MAGIC { return Err(foreign()); } if size < 34 + 2 + 16 { return Err(wrong()); }
    let mut g = Gcm::new(&key(&p.password, &h[6..22]), h[22..34].try_into().unwrap()); let mut left = size - 34 - 16; let total = left; let mut out = Sink::new(ctx, left)?; let mut buf = vec![0u8; PIECE.min(left as usize)];
    // The first bytes hold the name's length and the name, however the reads fall.
    let mut head: Vec<u8> = vec![]; let mut need = Some(2usize);
    while left > 0 {
        ctx.check()?; let want = (buf.len() as u64).min(left) as usize; r.read_exact(&mut buf[..want])?; g.unseal(&mut buf[..want]); left -= want as u64; let mut b = &buf[..want];
        while let Some(n) = need { let k = (n - head.len()).min(b.len()); head.extend_from_slice(&b[..k]); b = &b[k..]; if head.len() < n { break; } need = if n == 2 && head.len() == 2 { let l = u16::from_be_bytes([head[0], head[1]]) as usize; (l > 0).then_some(2 + l) } else { None }; }
        out.write_all(b).map_err(disk)?; ctx.progress((total - left) as f32 / total as f32, "Decrypting");
    }
    let mut tag = [0u8; 16]; r.read_exact(&mut tag)?; let ours = g.tag(); if ours.iter().zip(&tag).fold(0u8, |a, (x, y)| a | (x ^ y)) != 0 { return Err(wrong()); }
    let name = String::from_utf8_lossy(head.get(2..).unwrap_or_default()).into_owned(); Ok(Reply::file(OutFile { name: name.clone(), mime: "application/octet-stream".into(), data: out.finish()? }).with(json!({ "name": name })))
}
