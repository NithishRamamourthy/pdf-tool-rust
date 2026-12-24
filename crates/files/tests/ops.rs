//! The operations as the screens call them, checked with independent programs (unzip, Python's zipfile, tarfile and cryptography, openssl).
use og_core::*;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;

fn try_op(ctx: &Ctx, name: &str, p: Value, f: Vec<Input>) -> Result<Reply> { og_files::OPS.iter().find(|(n, _)| *n == name).expect(name).1(ctx, p, f) }
fn op(name: &str, p: Value, f: Vec<Input>) -> Reply { try_op(&Ctx::test(), name, p, f).unwrap_or_else(|e| panic!("{name}: {e}")) }
fn fails(name: &str, p: Value, f: Vec<Input>) -> Error { match try_op(&Ctx::test(), name, p, f) { Ok(_) => panic!("{name} should have failed"), Err(e) => e } }
fn bytes(d: Data) -> Vec<u8> { match d { Data::Mem(v) => v, Data::File(p) => { let v = std::fs::read(&p).unwrap(); let _ = std::fs::remove_file(p); v } } }
fn first(r: Reply) -> Vec<u8> { bytes(r.files.into_iter().next().unwrap().data) }
fn fixture(n: &str) -> Vec<u8> { std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/og/fixtures").join(n)).unwrap() }
fn dir() -> PathBuf { use std::sync::atomic::{AtomicU32, Ordering}; static N: AtomicU32 = AtomicU32::new(0); let d = std::env::temp_dir().join(format!("og-files-{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed))); std::fs::create_dir_all(&d).unwrap(); d }
fn run(cmd: &str, args: &[&str], cwd: &Path) -> String { let o = Command::new(cmd).args(args).current_dir(cwd).output().unwrap_or_else(|e| panic!("{cmd}: {e}")); assert!(o.status.success(), "{cmd} {args:?}: {}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr)); String::from_utf8_lossy(&o.stdout).trim().to_string() }
fn py(code: &str, args: &[&str], cwd: &Path) -> String { run("python3", &[&["-I", "-c", code], args].concat(), cwd) }
fn noise(n: usize) -> Vec<u8> { let mut x = 0x9E3779B97F4A7C15u64; (0..n).map(|_| { x ^= x << 13; x ^= x >> 7; x ^= x << 17; x as u8 }).collect() }
fn names(m: &Value) -> Vec<String> { m["entries"].as_array().unwrap().iter().map(|e| e["name"].as_str().unwrap().to_string()).collect() }
fn read_all(m: &Value, pw: &str) -> Vec<(String, Vec<u8>)> { let n = m["entries"].as_array().unwrap().len(); op("files.arc_read", json!({ "id": m["id"], "password": pw, "items": (0..n).collect::<Vec<_>>() }), vec![]).files.into_iter().map(|f| (f.name, bytes(f.data))).collect() }

#[test] fn zip_names_and_bytes() {
    let d = dir(); let big = vec![b'x'; 5000]; let f = vec![Input::mem("a.txt", b"one".to_vec()), Input::mem("a.txt", b"two".to_vec()), Input::mem("sub.d/é ✓.txt", big.clone()), Input::mem("sub.d/é ✓.txt", b"3".to_vec()), Input::mem("p.png", fixture("photo.png")), Input::mem("none", vec![])];
    let z = first(op("files.zip", json!({ "times": [1700000000000i64], "now": 1766577600000i64 }), f)); std::fs::write(d.join("t.zip"), &z).unwrap();
    let out = py("import zipfile,json\nz=zipfile.ZipFile('t.zip'); assert z.testzip() is None\nprint(json.dumps([[i.filename,i.file_size,i.compress_type,list(i.date_time),i.flag_bits&0x800] for i in z.infolist()]))", &[], &d); let v: Value = serde_json::from_str(&out).unwrap();
    assert_eq!(v[0], json!(["a.txt", 3, 8, [2023, 11, 14, 22, 13, 20], 0])); assert_eq!(v[1][0], "a (1).txt"); assert_eq!(v[1][3], json!([2025, 12, 24, 12, 0, 0])); assert_eq!(v[2][0], "sub.d/é ✓.txt"); assert_eq!(v[2][4], 0x800); assert_eq!(v[3][0], "sub.d/é ✓ (1).txt"); assert_eq!(v[4][2], 0, "pictures are stored"); assert_eq!(v[5][1], 0);
    run("unzip", &["-tq", "t.zip"], &d); assert!(z.len() < 5000 + fixture("photo.png").len());
}
#[test] fn tar_and_tgz() {
    let d = dir(); let long = format!("{}/{}.txt", "deep".repeat(30), "name".repeat(30));
    for (k, mode) in [("tar", "r:"), ("tgz", "r:gz")] {
        let b = op("files.pack", json!({ "format": k, "name": "x", "level": 9, "times": [1700000000000i64] }), vec![Input::mem("a.txt", b"one".to_vec()), Input::mem(long.clone(), b"two".to_vec()), Input::mem("ü/b.bin", noise(3000))]); assert!(b.files[0].name.starts_with("x.tar")); std::fs::write(d.join(k), first(b)).unwrap();
        let v: Value = serde_json::from_str(&py(&format!("import tarfile,json\nt=tarfile.open('{k}','{mode}')\nprint(json.dumps([[m.name,m.size,m.mtime,m.isfile()] for m in t.getmembers()]))"), &[], &d)).unwrap(); assert_eq!(v, json!([["a.txt", 3, 1700000000, true], [long, 3, 0, true], ["ü/b.bin", 3000, 0, true]]));
        let m = op("files.arc_open", json!({}), vec![Input::mem(k, std::fs::read(d.join(k)).unwrap())]).meta; assert_eq!(m["kind"], if k == "tar" { "TAR" } else { "TAR.GZ" }); let r = read_all(&m, ""); assert_eq!(r[1], (long.clone(), b"two".to_vec())); assert_eq!(r[2].1, noise(3000));
    }
}
#[test] fn opens_what_other_programs_make() {
    let d = dir(); std::fs::create_dir_all(d.join("in/sub")).unwrap(); std::fs::write(d.join("in/a.txt"), "alpha\n".repeat(500)).unwrap(); std::fs::write(d.join("in/sub/ü.bin"), noise(70000)).unwrap();
    py("import tarfile,zipfile,gzip,bz2,lzma,os\nfor n,m in (('t.tar','w'),('t.tgz','w:gz'),('t.tbz','w:bz2'),('t.txz','w:xz')):\n  t=tarfile.open(n,m); t.add('in'); t.close()\nfor n,m in (('d.zip',8),('b.zip',12),('l.zip',14),('s.zip',0)):\n  z=zipfile.ZipFile(n,'w',m); z.write('in/a.txt'); z.write('in/sub/ü.bin'); z.close()\nb=open('in/a.txt','rb').read()\nopen('a.txt.gz','wb').write(gzip.compress(b)); open('a.txt.bz2','wb').write(bz2.compress(b)); open('a.txt.xz','wb').write(lzma.compress(b))", &[], &d);
    for (f, kind) in [("t.tar", "TAR"), ("t.tgz", "TAR.GZ"), ("t.tbz", "TAR.BZ2"), ("t.txz", "TAR.XZ"), ("d.zip", "ZIP"), ("b.zip", "ZIP"), ("l.zip", "ZIP"), ("s.zip", "ZIP"), ("a.txt.gz", "GZIP"), ("a.txt.bz2", "BZIP2"), ("a.txt.xz", "XZ")] {
        let m = op("files.arc_open", json!({}), vec![Input::mem(f, std::fs::read(d.join(f)).unwrap())]).meta; assert_eq!(m["kind"], kind, "{f}"); assert_eq!(m["locked"], false); let r = read_all(&m, "");
        let a = r.iter().find(|x| x.0.ends_with("a.txt")).unwrap(); assert_eq!(a.1, std::fs::read(d.join("in/a.txt")).unwrap(), "{f}"); if r.len() == 2 { assert_eq!(r.iter().find(|x| x.0 == "in/sub/ü.bin").unwrap().1, noise(70000), "{f}"); } else { assert_eq!(a.0, "a.txt"); }
        // One at a time, out of order, and just the start.
        let last = r.len() - 1; let one = op("files.arc_read", json!({ "id": m["id"], "items": [last], "max": 10 }), vec![]).files; assert_eq!(one.len(), 1); assert_eq!(bytes(one.into_iter().next().unwrap().data), r[last].1[..10]);
        let z = first(op("files.arc_zip", json!({ "id": m["id"], "now": 0 }), vec![])); std::fs::write(d.join("again.zip"), z).unwrap(); run("unzip", &["-tq", "again.zip"], &d);
        op("files.arc_close", json!({ "id": m["id"] }), vec![]); assert!(fails("files.arc_read", json!({ "id": m["id"], "items": [0] }), vec![]).msg.contains("no longer open"));
    }
}
/// A WinZip AES-256 ZIP put together by hand in Python, from the published description, so this crate's reader is checked against something else.
const AES_ZIP: &str = r#"
import struct,os,hmac,hashlib,zlib,sys
from cryptography.hazmat.primitives.ciphers import Cipher,algorithms,modes
pw=b'open sesame'; data=open(sys.argv[1],'rb').read(); c=zlib.compressobj(6,8,-15); z=c.compress(data)+c.flush()
salt=os.urandom(16); k=hashlib.pbkdf2_hmac('sha1',pw,salt,1000,66); e=Cipher(algorithms.AES(k[:32]),modes.ECB()).encryptor()
ks=b''.join(e.update((i+1).to_bytes(16,'little')) for i in range(len(z)//16+1)); ct=bytes(a^b for a,b in zip(z,ks)); body=salt+k[64:]+ct+hmac.new(k[32:64],ct,'sha1').digest()[:10]
name=b'secret/data.txt'; ex=struct.pack('<HHH2sBH',0x9901,7,2,b'AE',3,8)
lh=struct.pack('<IHHHHHIIIHH',0x04034b50,51,1,99,0,0x5a21,0,len(body),len(data),len(name),len(ex))+name+ex
cd=struct.pack('<IHHHHHHIIIHHHHHII',0x02014b50,51,51,1,99,0,0x5a21,0,len(body),len(data),len(name),len(ex),0,0,0,0,0)+name+ex
open('aes.zip','wb').write(lh+body+cd+struct.pack('<IHHHHIIH',0x06054b50,0,0,1,1,len(cd),len(lh+body),0))
"#;
#[test] fn locked_zips() {
    let d = dir(); std::fs::write(d.join("data.txt"), "top secret line\n".repeat(400)).unwrap(); run("zip", &["-q", "-P", "open sesame", "old.zip", "data.txt"], &d); py(AES_ZIP, &["data.txt"], &d);
    for f in ["old.zip", "aes.zip"] {
        let m = op("files.arc_open", json!({}), vec![Input::mem(f, std::fs::read(d.join(f)).unwrap())]).meta; assert_eq!(m["locked"], true, "{f}"); assert_eq!(m["entries"].as_array().unwrap().len(), 1);
        assert_eq!(fails("files.arc_read", json!({ "id": m["id"], "items": [0] }), vec![]).code, Some("password")); for bad in ["wrong", "open sesame ", "x"] { assert_eq!(fails("files.arc_open", json!({ "id": m["id"], "password": bad }), vec![]).code, Some("password"), "{f} {bad}"); }
        let u = op("files.arc_open", json!({ "id": m["id"], "password": "open sesame" }), vec![]).meta; assert_eq!(u["locked"], false); assert_eq!(read_all(&u, "open sesame")[0].1, std::fs::read(d.join("data.txt")).unwrap(), "{f}");
        let z = first(op("files.arc_zip", json!({ "id": m["id"], "password": "open sesame" }), vec![])); std::fs::write(d.join("plain.zip"), z).unwrap(); run("unzip", &["-tq", "plain.zip"], &d);
    }
}
#[test] fn seven_zip() {
    use sevenz_rust2::*; let d = dir(); std::fs::create_dir_all(d.join("in/sub")).unwrap(); std::fs::write(d.join("in/a.txt"), "alpha\n".repeat(500)).unwrap(); std::fs::write(d.join("in/sub/b.bin"), noise(70000)).unwrap(); std::fs::write(d.join("in/empty.txt"), "").unwrap();
    for (pw, hide) in [("", false), ("pä55", false), ("pä55", true)] {
        let mut w = ArchiveWriter::new(std::io::Cursor::new(vec![])).unwrap(); if !pw.is_empty() { w.set_content_methods(vec![encoder_options::AesEncoderOptions::new(pw.into()).into(), EncoderMethod::LZMA2.into()]); w.set_encrypt_header(hide); }
        for n in ["a.txt", "sub/b.bin", "empty.txt"] { w.push_archive_entry(ArchiveEntry::from_path(d.join("in").join(n), n.into()), Some(std::fs::File::open(d.join("in").join(n)).unwrap())).unwrap(); } let b = w.finish().unwrap().into_inner();
        let mut m = op("files.arc_open", json!({}), vec![Input::mem("t.7z", b)]).meta; assert_eq!(m["kind"], "7Z"); assert_eq!(m["locked"], !pw.is_empty(), "{pw} {hide}");
        if !pw.is_empty() { assert_eq!(fails("files.arc_open", json!({ "id": m["id"], "password": "no" }), vec![]).code, Some("password")); m = op("files.arc_open", json!({ "id": m["id"], "password": pw }), vec![]).meta; assert_eq!(m["locked"], false); }
        assert_eq!(names(&m), ["a.txt", "empty.txt", "sub/b.bin"]); let r = read_all(&m, pw); assert_eq!(r[0].1, "alpha\n".repeat(500).into_bytes()); assert_eq!(r[1].1.len(), 0); assert_eq!(r[2].1, noise(70000));
    }
}
#[test] fn hostile_archives() {
    let d = dir(); py(r#"
import zipfile,tarfile,io,zlib,struct
z=zipfile.ZipFile('slip.zip','w')
for n in ('../../evil.txt','/abs.txt','C:\\Windows\\x.txt','ok/../../y.txt','fine.txt','..'): z.writestr(n,b'hi')
i=zipfile.ZipInfo('link'); i.create_system=3; i.external_attr=0o120777<<16; z.writestr(i,'/etc/passwd'); z.close()
t=tarfile.open('slip.tar','w')
for n in ('../up.txt','/root.txt'):
  i=tarfile.TarInfo(n); i.size=2; t.addfile(i,io.BytesIO(b'hi'))
i=tarfile.TarInfo('s'); i.type=tarfile.SYMTYPE; i.linkname='/etc'; t.addfile(i); t.close()
# A ZIP whose entry claims 3 bytes but holds far more, and one that claims far more than it holds.
def one(n,data,size):
  c=zlib.compressobj(9,8,-15); b=c.compress(data)+c.flush(); crc=zlib.crc32(data)
  lh=struct.pack('<IHHHHHIIIHH',0x04034b50,20,0,8,0,0x5a21,crc,len(b),size,1,0)+b'x'; cd=struct.pack('<IHHHHHHIIIHHHHHII',0x02014b50,20,20,0,8,0,0x5a21,crc,len(b),size,1,0,0,0,0,0,0)+b'x'
  open(n,'wb').write(lh+b+cd+struct.pack('<IHHHHIIH',0x06054b50,0,0,1,1,len(cd),len(lh+b),0))
one('liar.zip',b'0'*5000000,3); one('bomb.zip',b'0'*100000,4000000000); one('short.zip',b'0'*10,5000)
"#, &[], &d);
    let open = |f: &str| try_op(&Ctx::test(), "files.arc_open", json!({}), vec![Input::mem(f, std::fs::read(d.join(f)).unwrap())]).map(|r| r.meta);
    let m = open("slip.zip").unwrap(); assert_eq!(names(&m), ["evil.txt", "abs.txt", "Windows/x.txt", "ok/y.txt", "fine.txt", "file"]); assert_eq!(m["fixed"], 5); assert_eq!(m["links"], 1);
    let m = open("slip.tar").unwrap(); assert_eq!(names(&m), ["up.txt", "root.txt"]); assert_eq!(m["links"], 1); assert_eq!(read_all(&m, "")[1].1, b"hi");
    for f in ["liar.zip", "short.zip"] { let m = open(f).unwrap(); let e = fails("files.arc_read", json!({ "id": m["id"], "items": [0] }), vec![]); assert!(e.msg.contains("damaged"), "{f}: {e}"); }
    assert!(open("bomb.zip").unwrap_err().msg.contains("fill up a disk"));
    for (n, b) in [("cut.zip", fixture("arch.zip")[..200].to_vec()), ("cut.tgz", fixture("arch.tgz")[..100].to_vec()), ("fake.zip", fixture("photo.png")), ("x.7z", b"7z\xbc\xaf\x27\x1cjunkjunkjunkjunkjunkjunkjunk".to_vec()), ("x.rar", b"Rar!\x1a\x07\x01\x00".to_vec()), ("x.gz", b"\x1f\x8bnonsense".to_vec()), ("empty.zip", vec![]), ("tiny", b"PK".to_vec())] { let e = fails("files.arc_open", json!({}), vec![Input::mem(n, b)]); assert!(e.msg.ends_with('.') && e.msg.len() < 200, "{n}: {e}"); println!("{n}: {e}"); }
}
#[test] fn hashes() {
    let d = dir(); let b = noise(3_000_001); std::fs::write(d.join("f"), &b).unwrap(); let algos = ["MD5", "SHA-1", "SHA-256", "SHA-384", "SHA-512", "CRC32"];
    let want: Value = serde_json::from_str(&py("import hashlib,zlib,json\nb=open('f','rb').read(); r={n:hashlib.new(n.replace('-','').lower(),b).hexdigest() for n in ('MD5','SHA-1','SHA-256','SHA-384','SHA-512')}; r['CRC32']='%08x'%zlib.crc32(b); print(json.dumps(r))", &[], &d)).unwrap();
    let r = op("files.hash", json!({ "algos": algos }), vec![Input::mem("f", b.clone()), Input { name: "g".into(), mime: "".into(), data: Data::File(d.join("f")) }, Input::mem("e", vec![])]).meta; assert_eq!(r[0], want); assert_eq!(r[1], want); assert_eq!(r[2]["MD5"], "d41d8cd98f00b204e9800998ecf8427e"); assert_eq!(r[2]["CRC32"], "00000000");
    let n = b.chunks(1_100_000).count(); let mut last = Value::Null; for (i, c) in b.chunks(1_100_000).enumerate() { last = op("files.hash_part", json!({ "id": "t1", "algos": algos, "first": i == 0, "last": i + 1 == n }), vec![Input::mem("", c.to_vec())]).meta; } assert_eq!(last, want);
    fails("files.hash_part", json!({ "id": "gone", "algos": algos }), vec![]);
    let h = op("files.hash", json!({ "algos": ["SHA-256", "MD5"], "key": "6b6579" }), vec![Input::mem("", b"The quick brown fox jumps over the lazy dog".to_vec())]).meta; assert_eq!(h[0]["SHA-256"], "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8"); assert_eq!(h[0]["MD5"], "80070713463e7749b90c2dc24911e275");
}
#[test] fn compares() {
    let mut a = noise(2_500_000); let m = op("files.compare", json!({}), vec![Input::mem("a", a.clone()), Input::mem("b", a.clone())]).meta; assert_eq!((&m["same"], &m["diff"]), (&json!(true), &json!(0)));
    let b = a.clone(); a[2_000_000] ^= 1; a[7] ^= 1; a.extend([1, 2, 3]); let m = op("files.compare", json!({}), vec![Input::mem("a", a), Input::mem("b", b)]).meta; assert_eq!((&m["same"], &m["first"], &m["diff"]), (&json!(false), &json!(7), &json!(5)));
    let m = op("files.compare", json!({}), vec![Input::mem("a", vec![]), Input::mem("b", b"x".to_vec())]).meta; assert_eq!((&m["same"], &m["first"], &m["diff"]), (&json!(false), &json!(0), &json!(1)));
}
#[test] fn encryption() {
    use base64::Engine; let web = base64::engine::general_purpose::STANDARD.decode("T0dFTkMxDc2qLozpjJQTZVDixhRnPEIxyqCpLl6cDwdXdHfAZs75Tc//XOHRM7MIFf6DqL1Jh8cVWGk3NQS+xdJuQGbnF1BnFv8uCOOD5Eiol9nhBEwkr1LtCS1DSnEb+h08n4CCmbC2DP7FGA==").unwrap();
    // Made by the web version of Offgrid.
    let r = op("files.decrypt", json!({ "password": "pässword" }), vec![Input::mem("x.ogenc", web.clone())]); assert_eq!(r.meta["name"], "nötes.txt"); assert_eq!(first(r), "Meet at seven ✓ — bring the map, 0123456789".as_bytes());
    let d = dir(); let check = "import sys\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\nimport hashlib\nb=open('e','rb').read(); assert b[:6]==b'OGENC1'; k=hashlib.pbkdf2_hmac('sha256','pw ✓'.encode(),b[6:22],310000,32); p=AESGCM(k).decrypt(b[22:34],b[34:],None); n=int.from_bytes(p[:2],'big'); assert p[2:2+n].decode()=='é.bin'; open('p','wb').write(p[2+n:])";
    for n in [0usize, 1, 7, 8, 9, 16, 1000, (1 << 20) - 7, 1 << 20, 3_000_017] {
        let b = noise(n); let e = first(op("files.encrypt", json!({ "password": "pw ✓", "name": "é.bin" }), vec![Input::mem("", b.clone())])); std::fs::write(d.join("e"), &e).unwrap(); py(check, &[], &d); assert!(std::fs::read(d.join("p")).unwrap() == b, "{n} read by Python");
        let r = op("files.decrypt", json!({ "password": "pw ✓" }), vec![Input::mem("", e.clone())]); assert_eq!(r.meta["name"], "é.bin"); assert!(first(r) == b, "{n} round trip");
        for at in [6, 30, 40, e.len() - 1] { let mut x = e.clone(); x[at] ^= 1; assert_eq!(fails("files.decrypt", json!({ "password": "pw ✓" }), vec![Input::mem("", x)]).code, Some("password")); }
    }
    assert!(fails("files.decrypt", json!({ "password": "x" }), vec![Input::mem("", b"hello, this is not one of ours at all".to_vec())]).msg.contains("OGENC1")); fails("files.decrypt", json!({ "password": "x" }), vec![Input::mem("", web[..40].to_vec())]); fails("files.encrypt", json!({ "password": "" }), vec![Input::mem("", vec![1])]);
}
#[test] fn key_pairs() {
    let d = dir();
    for (kind, text) in [("P-256", "prime256v1"), ("P-384", "secp384r1"), ("P-521", "secp521r1"), ("ECDH-P-256", "prime256v1"), ("Ed25519", "ED25519"), ("X25519", "X25519"), ("RSA", "Private-Key: (2048 bit")] {
        let m = op("files.keypair", json!({ "kind": kind, "bits": 2048, "use": "RSA-PSS" }), vec![]).meta; std::fs::write(d.join("k"), m["privatePem"].as_str().unwrap()).unwrap(); std::fs::write(d.join("p"), m["publicPem"].as_str().unwrap()).unwrap(); std::fs::write(d.join("j"), m["privateJwk"].to_string()).unwrap();
        assert!(run("openssl", &["pkey", "-in", "k", "-noout", "-text"], &d).contains(text), "{kind}"); assert_eq!(run("openssl", &["pkey", "-in", "k", "-pubout"], &d).replace('\r', ""), m["publicPem"].as_str().unwrap().trim(), "{kind}");
        if kind == "RSA" { run("openssl", &["rsa", "-in", "k", "-check", "-noout"], &d); std::fs::write(d.join("k1"), m["privatePkcs1"].as_str().unwrap()).unwrap(); std::fs::write(d.join("p1"), m["publicPkcs1"].as_str().unwrap()).unwrap(); run("openssl", &["rsa", "-in", "k1", "-check", "-noout"], &d); assert_eq!(run("openssl", &["rsa", "-RSAPublicKey_in", "-in", "p1", "-pubout"], &d), m["publicPem"].as_str().unwrap().trim()); }
        else if kind.contains("P-") { run("openssl", &["ec", "-in", "k", "-check", "-noout"], &d); }
        // The JWK holds the same private number as the PEM.
        py("import json,base64\nfrom cryptography.hazmat.primitives.serialization import *\nk=load_pem_private_key(open('k','rb').read(),None); j=json.load(open('j')); assert list(j)==sorted(j)\nb=lambda s:base64.urlsafe_b64decode(s+'='*(-len(s)%4)); n=lambda s:int.from_bytes(b(s),'big')\nif j['kty']=='RSA':\n  v=k.private_numbers(); assert (v.d,v.p,v.q,v.dmp1,v.dmq1,v.iqmp,v.public_numbers.n)==tuple(n(j[x]) for x in ('d','p','q','dp','dq','qi','n')) or n(j['d'])!=v.d and False\nelif j['kty']=='EC':\n  v=k.private_numbers(); assert v.private_value==n(j['d']) and v.public_numbers.x==n(j['x']) and v.public_numbers.y==n(j['y']); assert len(b(j['x']))==(k.key_size+7)//8==len(b(j['d']))\nelse: assert k.private_bytes_raw()==b(j['d']) and k.public_key().public_bytes_raw()==b(j['x'])", &[], &d);
    }
    fails("files.keypair", json!({ "kind": "RSA", "bits": 512 }), vec![]); fails("files.keypair", json!({ "kind": "DSA" }), vec![]);
}
#[test] fn ssh_keys() {
    let d = dir();
    for (kind, bits) in [("ed25519", 0), ("rsa", 2048), ("rsa", 3072)] { let m = op("files.ssh_key", json!({ "kind": kind, "bits": bits, "comment": "me@laptop\nssh-rsa AAAA" }), vec![]).meta; std::fs::write(d.join("k"), m["private"].as_str().unwrap()).unwrap(); let p = m["public"].as_str().unwrap(); assert_eq!(p.lines().count(), 1); std::fs::write(d.join("p"), p).unwrap(); std::fs::write(d.join("f"), m["fingerprint"].as_str().unwrap()).unwrap();
        py("import base64,hashlib\nfrom cryptography.hazmat.primitives.serialization import *\nb=open('k','rb').read(); k=(load_ssh_private_key if b'OPENSSH' in b else load_pem_private_key)(b,None); p=open('p').read(); q=k.public_key().public_bytes(Encoding.OpenSSH,PublicFormat.OpenSSH).decode(); assert p==q+' me@laptop ssh-rsa AAAA',(p,q); assert open('f').read()=='SHA256:'+base64.b64encode(hashlib.sha256(base64.b64decode(q.split()[1])).digest()).decode().rstrip('=')", &[], &d); }
}
#[test] fn rsa_speed() { for bits in [2048, 3072, 4096] { let mut t = vec![]; for _ in 0..4 { let s = std::time::Instant::now(); op("files.keypair", json!({ "kind": "RSA", "bits": bits }), vec![]); t.push(s.elapsed().as_millis()); } println!("RSA {bits}: {t:?} ms"); } }
#[test] fn cancel_stops() { let c = Ctx::test(); c.job.cancel(); for (o, p) in [("files.zip", json!({})), ("files.hash", json!({ "algos": ["MD5"] })), ("files.keypair", json!({ "kind": "RSA", "bits": 4096 })), ("files.encrypt", json!({ "password": "x" })), ("files.arc_open", json!({}))] { let f = if o == "files.arc_open" { fixture("arch.tgz") } else { noise(9999) }; assert_eq!(try_op(&c, o, p, vec![Input::mem("a", f)]).err().and_then(|e| e.code), Some("cancelled"), "{o}"); } }
#[test] fn excel() {
    let d = dir(); let j = json!([{ "name": "Sheet1", "rows": [["id", "name", "n"], [1, "é ✓", 92.5], ["007", "", -3e10]] }]); let b = first(op("files.xlsx", json!({}), vec![Input::mem("", j.to_string().into_bytes())])); std::fs::write(d.join("t.xlsx"), b).unwrap();
    assert_eq!(py("import openpyxl,json\nprint(json.dumps(list(openpyxl.load_workbook('t.xlsx')['Sheet1'].iter_rows(values_only=True))))", &[], &d).parse::<Value>().unwrap(), json!([["id", "name", "n"], [1, "é ✓", 92.5], ["007", null, -3e10 as i64]]));
    let wide = json!([{ "name": "S", "rows": [vec![1; 16385]] }]); assert!(fails("files.xlsx", json!({}), vec![Input::mem("", wide.to_string().into_bytes())]).msg.contains("too big for Excel"));
}
#[test] fn system() { let m = op("files.system", json!({}), vec![]).meta; println!("{m}"); assert!(m["memory"].as_u64().unwrap() > 1 << 28 && m["threads"].as_u64().unwrap() > 0 && m["os"].is_string()); println!("{} fonts", op("files.fonts", json!({}), vec![]).meta.as_array().unwrap().len()); println!("{}", op("files.addresses", json!({}), vec![]).meta); }
/// A tiny server that answers as told, and hands back what it was sent.
fn serve(answers: Vec<Vec<u8>>) -> (u16, std::thread::JoinHandle<Vec<String>>) {
    use std::io::Read; let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap(); let port = l.local_addr().unwrap().port();
    (port, std::thread::spawn(move || answers.into_iter().map(|a| { let (mut s, _) = l.accept().unwrap(); s.set_read_timeout(Some(std::time::Duration::from_millis(400))).unwrap(); let mut b = vec![]; let mut t = [0u8; 4096]; loop { match s.read(&mut t) { Ok(0) | Err(_) => break, Ok(n) => { b.extend_from_slice(&t[..n]); let x = String::from_utf8_lossy(&b).to_lowercase(); if let Some(i) = x.find("\r\n\r\n") { let need: usize = x.split("content-length: ").nth(1).and_then(|v| v.split("\r\n").next()?.parse().ok()).unwrap_or(0); if b.len() >= i + 4 + need { break; } } } } } let _ = s.write_all(&a); String::from_utf8_lossy(&b).into_owned() }).collect()))
}
#[test] fn http() {
    for v in ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"] { std::env::remove_var(v); }
    let ok = |h: &str, b: &str| format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n{h}\r\n{b}", b.len()).into_bytes();
    let (p, t) = serve(vec![ok("Content-Type: text/plain\r\nSet-Cookie: a=1\r\nSet-Cookie: b=2\r\n", "hi ✓")]); let r = op("files.http", json!({ "method": "PATCH", "url": format!("http://127.0.0.1:{p}/x?q=1#frag"), "headers": [["Cookie", "s=1"], ["Origin", "http://a"], ["User-Agent", "me"], ["Content-Length", "99"]] }), vec![Input::mem("", b"{\"a\":1}".to_vec())]);
    assert_eq!((&r.meta["status"], &r.meta["statusText"], &r.meta["type"]), (&json!(200), &json!("OK"), &json!("text/plain"))); assert_eq!(r.meta["headers"].as_array().unwrap().iter().filter(|h| h[0] == "set-cookie").count(), 2); assert_eq!(first(r), "hi ✓".as_bytes());
    let sent = t.join().unwrap().remove(0); let low = sent.to_lowercase(); assert!(sent.starts_with("PATCH /x?q=1 HTTP/1.1\r\n") && low.contains("\r\ncookie: s=1") && low.contains("\r\nuser-agent: me") && low.contains("\r\ncontent-length: 7\r\n") && sent.ends_with("{\"a\":1}"), "{sent}");
    // Redirects: followed, or shown as they are.
    let go = || b"HTTP/1.1 302 Found\r\nLocation: /next\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_vec(); let (p, t) = serve(vec![go(), ok("", "there")]); let r = op("files.http", json!({ "method": "GET", "url": format!("http://127.0.0.1:{p}/") }), vec![]); assert_eq!(r.meta["url"], format!("http://127.0.0.1:{p}/next")); assert_eq!(r.meta["hops"].as_array().unwrap().len(), 2); assert_eq!(first(r), b"there"); t.join().unwrap();
    let (p, t) = serve(vec![go()]); let r = op("files.http", json!({ "method": "GET", "url": format!("http://127.0.0.1:{p}/"), "redirects": false }), vec![]); assert_eq!(r.meta["status"], 302); t.join().unwrap();
    // GET with a body, DELETE without one, a body cut at the limit, and errors as plain answers.
    let (p, t) = serve(vec![ok("", "x")]); op("files.http", json!({ "method": "GET", "url": format!("http://127.0.0.1:{p}/") }), vec![Input::mem("", b"body".to_vec())]); assert!(t.join().unwrap()[0].ends_with("body")); let (p, t) = serve(vec![ok("", "x")]); op("files.http", json!({ "method": "DELETE", "url": format!("http://127.0.0.1:{p}/") }), vec![]); t.join().unwrap(); let (p, t) = serve(vec![ok("", "x")]); op("files.http", json!({ "method": "POST", "url": format!("http://127.0.0.1:{p}/") }), vec![]); t.join().unwrap();
    let (p, t) = serve(vec![ok("", &"z".repeat(9000))]); let r = op("files.http", json!({ "method": "GET", "url": format!("http://127.0.0.1:{p}/"), "max": 5000 }), vec![]); assert_eq!((&r.meta["cut"], &r.meta["size"]), (&json!(true), &json!(5000))); t.join().unwrap();
    let (p, t) = serve(vec![b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_vec()]); assert_eq!(op("files.http", json!({ "method": "HEAD", "url": format!("http://127.0.0.1:{p}/") }), vec![]).meta["status"], 503); t.join().unwrap();
    for (u, w) in [("http://127.0.0.1:9/", "Nothing is answering"), ("http://no-such-name.invalid/", "could not be found"), ("file:///etc/passwd", "http://"), ("ftp://x", "http://"), ("http://", "address"), ("http://a b/", "address")] { let e = fails("files.http", json!({ "method": "GET", "url": u, "timeout": 5 }), vec![]); println!("{u}: {e}"); assert!(e.msg.contains(w), "{u}: {e}"); }
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap(); let e = fails("files.http", json!({ "method": "GET", "url": format!("http://{}/", l.local_addr().unwrap()), "timeout": 1 }), vec![]); assert!(e.msg.contains("within 1 second."), "{e}");
}
/// Over 4 GB, where ZIP needs its larger format. Slow and needs 15 GB of disk: cargo test --release -p og-files -- --ignored
#[test] #[ignore] fn over_4_gb() {
    let d = dir(); let big = || { let p = d.join(format!("big-{}", std::process::id())); let f = std::fs::File::create(&p).unwrap(); f.set_len(4_600_000_000).unwrap(); drop(f); let mut f = std::fs::OpenOptions::new().append(true).open(&p).unwrap(); f.write_all(b"the end").unwrap(); Input { name: "big.png".into(), mime: "".into(), data: Data::File(p) } };
    let r = op("files.zip", json!({}), vec![big(), Input::mem("b.txt", b"small".to_vec())]); let Data::File(p) = &r.files[0].data else { panic!() }; let p = p.to_str().unwrap();
    assert_eq!(py("import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1]); f=z.open('big.png'); n=0\nwhile b:=f.read(1<<24): n+=len(b); e=b\nprint(n,e[-7:],z.read('b.txt'))", &[p], &d), "4600000007 b'the end' b'small'"); std::fs::remove_file(p).unwrap();
    let e = op("files.encrypt", json!({ "password": "x", "name": "big" }), vec![big()]).files.remove(0); let r = op("files.decrypt", json!({ "password": "x" }), vec![Input { name: "".into(), mime: "".into(), data: e.data }]).files.remove(0); let Data::File(p) = &r.data else { panic!() }; use std::io::{Read, Seek, SeekFrom}; let mut f = std::fs::File::open(p).unwrap(); assert_eq!(f.seek(SeekFrom::End(-7)).unwrap(), 4_600_000_000); let mut t = String::new(); f.read_to_string(&mut t).unwrap(); assert_eq!(t, "the end"); std::fs::remove_file(p).unwrap();
}
