//! Making key pairs. The files come out byte for byte in the layouts that browsers, OpenSSL and OpenSSH write.
use crate::util::*;
use base64::{engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD}, Engine};
use crypto_bigint::BoxedUint;
use crypto_primes::{hazmat::{SetBits, SmallFactorsSieveFactory}, sieve_and_find, Flavor};
use og_core::*;
use rsa::{pkcs1::{EncodeRsaPrivateKey, EncodeRsaPublicKey}, pkcs8::{EncodePrivateKey, EncodePublicKey}, traits::{PrivateKeyParts, PublicKeyParts}, PrivateKey};
use sha2::{Digest, Sha256};
use std::sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc};

fn pem(label: &str, der: &[u8]) -> String { let b = STANDARD.encode(der); let mut s = format!("-----BEGIN {label}-----\n"); for l in b.as_bytes().chunks(64) { s.push_str(std::str::from_utf8(l).unwrap()); s.push('\n'); } s + &format!("-----END {label}-----\n") }
fn url(b: &[u8]) -> String { URL_SAFE_NO_PAD.encode(b) }
/// The operating system's random numbers. Its only failure is that there are none, and then nothing can be made.
struct Os;
impl rand_core::TryRng for Os { type Error = rand_core::Infallible; fn try_next_u32(&mut self) -> Result<u32, Self::Error> { let mut b = [0; 4]; self.try_fill_bytes(&mut b)?; Ok(u32::from_le_bytes(b)) } fn try_next_u64(&mut self) -> Result<u64, Self::Error> { let mut b = [0; 8]; self.try_fill_bytes(&mut b)?; Ok(u64::from_le_bytes(b)) } fn try_fill_bytes(&mut self, b: &mut [u8]) -> Result<(), Self::Error> { getrandom::fill(b).expect("no random numbers from the system"); Ok(()) } }
impl rand_core::TryCryptoRng for Os {}

/// An RSA key. The two primes are looked for on several threads at once, because that is nearly all of the work.
fn rsa_key(ctx: &Ctx, bits: u32) -> Result<PrivateKey> {
    if ![2048, 3072, 4096].contains(&bits) { bail!("Pick a key size of 2048, 3072 or 4096 bits."); }
    random::<1>()?; let stop = Arc::new(AtomicBool::new(false)); let (tx, rx) = mpsc::channel(); let cores = std::thread::available_parallelism().map_or(2, |n| n.get().clamp(2, 8));
    for _ in 0..cores { let (tx, stop) = (tx.clone(), stop.clone()); std::thread::spawn(move || while !stop.load(Ordering::Relaxed) {
        let Ok(sieve) = SmallFactorsSieveFactory::new(Flavor::Any, bits / 2, SetBits::TwoMsb) else { return };
        // When another thread has finished, the next candidate ends the search.
        let found = sieve_and_find(&mut Os, sieve, |_, c: &BoxedUint| stop.load(Ordering::Relaxed) || crypto_primes::is_prime(Flavor::Any, c));
        if stop.load(Ordering::Relaxed) { return; } match found { Ok(Some(p)) => if tx.send(p).is_err() { return; }, _ => return }
    }); }
    drop(tx); let mut first: Option<BoxedUint> = None;
    let r = loop {
        if let Err(e) = ctx.check() { break Err(e); }
        let p = match rx.recv_timeout(std::time::Duration::from_millis(100)) { Ok(p) => p, Err(mpsc::RecvTimeoutError::Timeout) => continue, Err(_) => break Err(Error::new("The key could not be made. Please try again.")) };
        match first.take() { None => first = Some(p), Some(q) if q == p => first = Some(q), Some(q) => { let (a, b) = if q > p { (q, p) } else { (p, q) }; match PrivateKey::from_p_q(a, b, BoxedUint::from(65537u64)) { Ok(k) if k.n().bit_width() == bits => break Ok(k), _ => {} } } }
    };
    stop.store(true, Ordering::Relaxed); r
}
/// The number's bytes with no leading zeros.
fn num(n: &BoxedUint) -> Vec<u8> { let b = n.to_be_bytes(); let i = b.iter().position(|x| *x != 0).unwrap_or(b.len() - 1); b[i..].to_vec() }
fn made<E: std::fmt::Display>(e: E) -> Error { Error::new(format!("The key could not be written out: {e}.")) }

/// Settings: `kind` (P-256, P-384, P-521, ECDH-P-256, Ed25519, X25519, RSA); for RSA also `bits` and `use` (RSASSA-PKCS1-v1_5, RSA-PSS, RSA-OAEP). Answers every format as text.
pub fn keypair(ctx: &Ctx, p: Value, _: Vec<Input>) -> Result<Reply> {
    let kind = p["kind"].as_str().unwrap_or("P-256"); let (spki, pk8, public, private);
    // JWKs list their members in alphabetical order, as Web Crypto does.
    macro_rules! ec { ($c:ident, $ecdh:expr) => {{
        let sk = loop { if let Ok(k) = $c::SecretKey::from_slice(&random::<{ std::mem::size_of::<$c::FieldBytes>() }>().map(|mut b| { if b.len() == 66 { b[0] &= 1; } b })?) { break k; } };
        use p256::elliptic_curve::sec1::ToSec1Point; let pt = sk.public_key().to_sec1_point(false); let (x, y) = (url(pt.x().unwrap()), url(pt.y().unwrap())); let crv = kind.trim_start_matches("ECDH-");
        let (a, b): (Vec<&str>, _) = if $ecdh { (vec![], "deriveBits") } else { (vec!["verify"], "sign") };
        public = json!({ "crv": crv, "ext": true, "key_ops": a, "kty": "EC", "x": x, "y": y }); private = json!({ "crv": crv, "d": url(&sk.to_bytes()), "ext": true, "key_ops": [b], "kty": "EC", "x": x, "y": y });
        spki = sk.public_key().to_public_key_der().map_err(made)?.as_bytes().to_vec(); pk8 = sk.to_pkcs8_der().map_err(made)?.as_bytes().to_vec();
    }}; }
    let mut more = json!({});
    match kind {
        "P-256" | "ECDH-P-256" => ec!(p256, kind != "P-256"), "P-384" => ec!(p384, false), "P-521" => ec!(p521, false),
        "Ed25519" | "X25519" => {
            let seed = random::<32>()?; let ed = kind == "Ed25519"; let pk: [u8; 32] = if ed { ed25519_dalek::SigningKey::from_bytes(&seed).verifying_key().to_bytes() } else { x25519_dalek::PublicKey::from(&x25519_dalek::StaticSecret::from(seed)).to_bytes() };
            let oid = if ed { 0x70 } else { 0x6e }; spki = [&[0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, oid, 0x03, 0x21, 0x00][..], &pk].concat(); pk8 = [&[0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, oid, 0x04, 0x22, 0x04, 0x20][..], &seed].concat();
            let (a, b) = if ed { (json!(["verify"]), json!(["sign"])) } else { (json!([]), json!(["deriveBits"])) };
            let (mut pu, mut pr) = (serde_json::Map::new(), serde_json::Map::new());
            for (m, d) in [(&mut pu, false), (&mut pr, true)] { if ed { m.insert("alg".into(), json!("Ed25519")); } m.insert("crv".into(), json!(kind)); if d { m.insert("d".into(), json!(url(&seed))); } m.insert("ext".into(), json!(true)); m.insert("key_ops".into(), if d { b.clone() } else { a.clone() }); m.insert("kty".into(), json!("OKP")); m.insert("x".into(), json!(url(&pk))); }
            public = pu.into(); private = pr.into();
        }
        "RSA" => {
            let k = rsa_key(ctx, p["bits"].as_u64().unwrap_or(2048) as u32)?; let pu = k.to_public_key(); let (alg, a, b) = match p["use"].as_str() { Some("RSA-PSS") => ("PS256", "verify", "sign"), Some("RSA-OAEP") => ("RSA-OAEP-256", "encrypt", "decrypt"), _ => ("RS256", "verify", "sign") };
            let u = |n: &BoxedUint| url(&num(n)); let (n, e) = (u(k.n().as_ref()), u(k.e())); let pr = k.primes();
            let (Some(dp), Some(dq), Some(qi)) = (k.dp(), k.dq(), k.crt_coefficient()) else { bail!("The key could not be made. Please try again.") };
            public = json!({ "alg": alg, "e": e, "ext": true, "key_ops": [a], "kty": "RSA", "n": n }); private = json!({ "alg": alg, "d": u(k.d()), "dp": u(dp), "dq": u(dq), "e": e, "ext": true, "key_ops": [b], "kty": "RSA", "n": n, "p": u(&pr[0]), "q": u(&pr[1]), "qi": u(&qi) });
            more = json!({ "publicPkcs1": pem("RSA PUBLIC KEY", pu.to_pkcs1_der().map_err(made)?.as_bytes()), "privatePkcs1": pem("RSA PRIVATE KEY", k.to_pkcs1_der().map_err(made)?.as_bytes()) });
            spki = pu.to_public_key_der().map_err(made)?.as_bytes().to_vec(); pk8 = k.to_pkcs8_der().map_err(made)?.as_bytes().to_vec();
        }
        k => bail!("Offgrid cannot make \"{k}\" keys."),
    }
    more["publicPem"] = json!(pem("PUBLIC KEY", &spki)); more["privatePem"] = json!(pem("PRIVATE KEY", &pk8)); more["publicJwk"] = public; more["privateJwk"] = private; more["fingerprint"] = json!(url(&Sha256::digest(&spki)));
    Ok(Reply::meta(more))
}

fn ssh_str(out: &mut Vec<u8>, b: &[u8]) { out.extend((b.len() as u32).to_be_bytes()); out.extend_from_slice(b); }
fn ssh_num(out: &mut Vec<u8>, n: &BoxedUint) { let mut b = num(n); if b[0] & 0x80 != 0 { b.insert(0, 0); } ssh_str(out, &b); }
/// Settings: `kind` (ed25519 or rsa), `bits`, `comment`. Answers the two files of an SSH key.
pub fn ssh(ctx: &Ctx, p: Value, _: Vec<Input>) -> Result<Reply> {
    // One line only: a line break would start a second entry in authorized_keys.
    let comment = p["comment"].as_str().unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" "); let mut blob = vec![];
    let (kind, private, name) = if p["kind"] == "rsa" {
        let k = rsa_key(ctx, p["bits"].as_u64().unwrap_or(4096) as u32)?; ssh_str(&mut blob, b"ssh-rsa"); ssh_num(&mut blob, k.e()); ssh_num(&mut blob, k.n().as_ref()); ("ssh-rsa", pem("RSA PRIVATE KEY", k.to_pkcs1_der().map_err(made)?.as_bytes()), "id_rsa")
    } else {
        let seed = random::<32>()?; let pk = ed25519_dalek::SigningKey::from_bytes(&seed).verifying_key().to_bytes(); ssh_str(&mut blob, b"ssh-ed25519"); ssh_str(&mut blob, &pk); let chk = random::<4>()?;
        let mut inner = [chk, chk].concat(); ssh_str(&mut inner, b"ssh-ed25519"); ssh_str(&mut inner, &pk); ssh_str(&mut inner, &[seed, pk].concat()); ssh_str(&mut inner, comment.as_bytes()); let mut i = 1u8; while inner.len() % 8 != 0 { inner.push(i); i += 1; }
        let mut f = b"openssh-key-v1\0".to_vec(); ssh_str(&mut f, b"none"); ssh_str(&mut f, b"none"); ssh_str(&mut f, b""); f.extend(1u32.to_be_bytes()); ssh_str(&mut f, &blob); ssh_str(&mut f, &inner); ("ssh-ed25519", pem("OPENSSH PRIVATE KEY", &f), "id_ed25519")
    };
    let public = format!("{kind} {}{}{comment}", STANDARD.encode(&blob), if comment.is_empty() { "" } else { " " }); Ok(Reply::meta(json!({ "public": public, "private": private, "name": name, "fingerprint": format!("SHA256:{}", STANDARD.encode(Sha256::digest(&blob)).trim_end_matches('=')) })))
}
