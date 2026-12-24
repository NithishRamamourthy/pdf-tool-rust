//! Opening archives: ZIP (with or without a password), 7z, TAR and single packed files (GZ, BZ2, XZ, ZST).
//!
//! `arc_open` takes the file once and keeps it in the scratch folder, so looking at one entry after another never sends it again.
//! Compressed TARs and 7z are unpacked there once, which makes every entry quick to reach afterwards.
use crate::pack::ZipOut;
use crate::util::*;
use og_core::*;
use sevenz_rust2::{ArchiveReader, Error as SevenError, Password};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::{Arc, Mutex};
use zip::result::ZipError;
use zip::ZipArchive;

const MAX_ENTRIES: usize = 500_000;
/// A 7z file can ask for a dictionary of any size. This is enough for 7-Zip's own "Ultra" setting.
const MAX_DICT_KB: usize = 2 << 20;

#[derive(Clone, Copy, PartialEq)]
enum Store { Zip, Tar, Seven, /// The unpacked bytes of every entry, one after another.
    Flat }
struct Entry { name: String, size: u64, locked: bool, /// Its place in the archive's own order, or in a `Flat` file its first byte.
    at: u64 }
struct Arc_ { kind: String, store: Store, file: Temp, entries: Vec<Entry>, links: usize, fixed: usize, packed: u64 }
static OPEN: Mutex<Option<HashMap<String, Arc<Arc_>>>> = Mutex::new(None);
fn find(id: &str) -> Result<Arc<Arc_>> { OPEN.lock().unwrap().as_ref().and_then(|m| m.get(id).cloned()).ok_or_else(|| Error::new("This archive is no longer open. Choose the file again.")) }
fn put(id: &str, a: Arc_) -> Arc<Arc_> { let a = Arc::new(a); OPEN.lock().unwrap().get_or_insert_default().insert(id.into(), a.clone()); a }

/// A path that stays inside the folder it is unpacked to, and whether it had to be changed.
pub fn safe_path(raw: &str) -> (String, bool) {
    let s = raw.replace('\\', "/"); let mut bad = s.starts_with('/'); let mut out: Vec<&str> = vec![];
    for (i, c) in s.split('/').enumerate() {
        let c = if i == 0 && c.len() >= 2 && c.as_bytes()[1] == b':' && c.as_bytes()[0].is_ascii_alphabetic() { bad = true; &c[2..] } else { c };
        match c.trim() { "" | "." => {} ".." => bad = true, _ => out.push(c) }
    }
    if out.is_empty() { ("file".into(), true) } else { (out.join("/"), bad) }
}
/// Tiny files that unpack to something huge fill the disk, so they are refused before anything is written.
fn bomb(total: u64, packed: u64) -> Result<()> { if total > 2 << 30 && total / packed.max(1) > 500 { bail!("This archive says it unpacks to {} from only {}. Files like that are usually made to fill up a disk, so it was not opened.", human(total), human(packed)); } Ok(()) }
fn stream_cap(packed: u64) -> u64 { packed.saturating_mul(500).max(2 << 30) }
fn too_many(n: usize) -> Result<()> { if n > MAX_ENTRIES { bail!("This archive holds {n} entries, more than Offgrid opens ({MAX_ENTRIES})."); } Ok(()) }
fn need_password() -> Error { Error::coded("password", "This archive is locked with a password.") }
fn wrong_password() -> Error { Error::coded("password", "That password does not open this archive.") }
fn damaged(what: &str) -> Error { Error::new(format!("This {what} file is damaged or incomplete, so it could not be read.")) }

fn zip_err(e: ZipError) -> Error { match e {
    ZipError::InvalidPassword => wrong_password(), ZipError::UnsupportedArchive(m) if m == ZipError::PASSWORD_REQUIRED => need_password(),
    ZipError::CompressionMethodNotSupported(_) | ZipError::UnsupportedArchive(_) => Error::new("This ZIP uses a kind of compression or encryption that Offgrid cannot read."),
    ZipError::Io(e) if matches!(e.kind(), std::io::ErrorKind::StorageFull) => disk(e), _ => damaged("ZIP") } }
fn seven_err(e: SevenError, given: bool) -> Error { match e {
    SevenError::PasswordRequired => need_password(), SevenError::MaybeBadPassword(_) => if given { wrong_password() } else { need_password() },
    SevenError::MaxMemLimited { .. } => Error::new("This 7z file needs more memory to open than Offgrid allows (2 GB)."),
    SevenError::UnsupportedCompressionMethod(_) | SevenError::Unsupported(_) | SevenError::ExternalUnsupported => Error::new("This 7z file uses a kind of compression that Offgrid cannot read."),
    SevenError::Io(e, _) if matches!(e.kind(), std::io::ErrorKind::StorageFull) => disk(e), _ => damaged("7z") } }

fn head(p: &Path) -> Result<Vec<u8>> { let mut v = vec![]; File::open(p)?.take(512).read_to_end(&mut v)?; Ok(v) }
fn is_tar(h: &[u8]) -> bool { if h.len() < 512 { return false; } if &h[257..262] == b"ustar" { return true; } let Some(sum) = std::str::from_utf8(&h[148..156]).ok().and_then(|s| u32::from_str_radix(s.trim_matches(|c| c == '\0' || c == ' '), 8).ok()) else { return false }; h[0] != 0 && sum == h.iter().enumerate().map(|(i, b)| if (148..156).contains(&i) { 32 } else { *b as u32 }).sum::<u32>() }

/// Settings: `password`, and `id` when an archive opened before is being unlocked. Answers what is inside.
pub fn open(ctx: &Ctx, p: Value, mut files: Vec<Input>) -> Result<Reply> {
    let password = p["password"].as_str().unwrap_or_default().to_string(); let id = match p["id"].as_str() { Some(i) => i.to_string(), None => hex(&random::<12>()?) };
    if p["id"].is_null() {
        if files.is_empty() { bail!("Choose an archive."); } let f = files.remove(0); if f.is_empty() { bail!("This file is empty."); }
        let to = Temp::new(ctx.scratch.join(format!("arc-{id}"))); let name = f.name.clone();
        match f.data { Data::File(p) if std::fs::rename(&p, to.path()).is_ok() => {} Data::File(p) => { std::fs::copy(p, to.path()).map_err(disk)?; } Data::Mem(v) => std::fs::write(to.path(), v).map_err(disk)? }
        let a = unwrap(ctx, to, &name)?; put(&id, a);
    }
    let old = find(&id)?;
    let r = match old.store {
        Store::Seven => match list_7z(ctx, &old, &password) { Ok(a) => Ok(Some(a)), Err(e) => Err(e) },
        Store::Zip if !password.is_empty() => check_zip(ctx, &old, &password).map(|_| None),
        _ => Ok(None),
    };
    let a = match r { Ok(Some(a)) => put(&id, a), Ok(None) => old, Err(e) if e.code == Some("password") && password.is_empty() => old, Err(e) => { if password.is_empty() { drop_id(&id); } return Err(e); } };
    let locked = password.is_empty() && (a.entries.iter().any(|e| e.locked) || a.store == Store::Seven);
    Ok(Reply::meta(json!({ "id": id, "kind": a.kind, "locked": locked, "links": a.links, "fixed": a.fixed, "packed": a.packed, "entries": a.entries.iter().map(|e| json!({ "name": e.name, "size": e.size })).collect::<Vec<_>>() })))
}
fn drop_id(id: &str) { if let Some(m) = OPEN.lock().unwrap().as_mut() { m.remove(id); } }
pub fn close(_: &Ctx, p: Value, _: Vec<Input>) -> Result<Reply> { drop_id(p["id"].as_str().unwrap_or_default()); Ok(Reply::default()) }

/// Work out what the file is, undo an outer GZ, BZ2, XZ or ZST layer, and list what is inside.
fn unwrap(ctx: &Ctx, file: Temp, name: &str) -> Result<Arc_> {
    let packed = std::fs::metadata(file.path())?.len(); let h = head(file.path())?; let low = name.to_lowercase();
    if h.starts_with(b"7z\xbc\xaf\x27\x1c") { return Ok(Arc_ { kind: "7Z".into(), store: Store::Seven, file, entries: vec![], links: 0, fixed: 0, packed }); }
    if h.starts_with(b"Rar!") { bail!("RAR archive files are not supported. Offgrid opens ZIP, 7z, TAR, TAR.GZ and GZ."); }
    if is_tar(&h) { let (entries, links, fixed) = list_tar(ctx, file.path(), packed)?; return Ok(Arc_ { kind: "TAR".into(), store: Store::Tar, file, entries, links, fixed, packed }); }
    let layer = if h.starts_with(&[0x1f, 0x8b]) { Some(("GZ", "GZIP", ".gz")) } else if h.starts_with(b"BZh") { Some(("BZ2", "BZIP2", ".bz2")) } else if h.starts_with(&[0xfd, b'7', b'z', b'X', b'Z', 0]) { Some(("XZ", "XZ", ".xz")) } else if h.starts_with(&[0x28, 0xb5, 0x2f, 0xfd]) { Some(("ZST", "ZSTD", ".zst")) } else { None };
    if let Some((short, alone, ext)) = layer {
        let src = BufReader::with_capacity(1 << 20, File::open(file.path())?); let raw = Temp::new(file.path().with_extension("raw")); let mut out = std::io::BufWriter::with_capacity(1 << 20, File::create(raw.path())?);
        let mut r: Box<dyn Read> = match short { "GZ" => Box::new(flate2::read::MultiGzDecoder::new(src)), "BZ2" => Box::new(bzip2::read::MultiBzDecoder::new(src)), "XZ" => Box::new(lzma_rust2::XzReader::new(src, true)), _ => Box::new(zstd::stream::read::Decoder::new(src).map_err(|_| damaged(short))?) };
        let size = copy(ctx, &mut r, &mut out, &mut 0, 0, "", stream_cap(packed)).map_err(|e| match e.code { Some("too_big") => Error::new(format!("This file unpacks to more than {} from only {}. Files like that are usually made to fill up a disk, so it was stopped.", human(stream_cap(packed)), human(packed))), Some(_) => e, None if e.msg.contains("free space") => e, None => damaged(short) })?;
        out.into_inner().map_err(|e| disk(e.into_error()))?; drop(r);
        if is_tar(&head(raw.path())?) { let (entries, links, fixed) = list_tar(ctx, raw.path(), size)?; return Ok(Arc_ { kind: format!("TAR.{short}"), store: Store::Tar, file: raw, entries, links, fixed, packed }); }
        let cut = low.len().saturating_sub(ext.len()); let inner = if low.ends_with(ext) && cut > 0 && name.is_char_boundary(cut) { &name[..cut] } else if low.ends_with(ext) || name.is_empty() { "file" } else { name };
        return Ok(Arc_ { kind: alone.into(), store: Store::Flat, file: raw, entries: vec![Entry { name: safe_path(inner).0, size, locked: false, at: 0 }], links: 0, fixed: 0, packed });
    }
    if h.starts_with(b"PK") || low.ends_with(".zip") {
        let mut z = match open_zip(file.path()) { Ok(z) => z, Err(_) if !h.starts_with(b"PK") => bail!("This does not look like a ZIP, 7z, TAR or GZ archive."), Err(e) => return Err(e) };
        too_many(z.len())?; let (mut entries, mut links, mut fixed, mut total) = (vec![], 0, 0, 0u64);
        for i in 0..z.len() {
            let e = z.by_index_raw(i).map_err(zip_err)?; let raw = match e.name() { Ok(n) => n.into_owned(), Err(_) => String::from_utf8_lossy(e.name_raw()).into_owned() };
            if e.is_dir() || raw.ends_with(['/', '\\']) { continue; } if e.is_symlink() { links += 1; continue; }
            let (name, bad) = safe_path(&raw); fixed += bad as usize; total = total.saturating_add(e.size()); entries.push(Entry { name, size: e.size(), locked: e.encrypted(), at: i as u64 });
        }
        bomb(total, packed)?; if z.has_overlapping_entries().unwrap_or(true) { return Err(Error::new("The files inside this ZIP overlap each other, which only happens in damaged ZIPs and in ones made to fill up a disk, so it was not opened.")); }
        return Ok(Arc_ { kind: "ZIP".into(), store: Store::Zip, file, entries, links, fixed, packed });
    }
    bail!("This does not look like a ZIP, 7z, TAR or GZ archive.")
}

fn open_zip(p: &Path) -> Result<ZipArchive<BufReader<File>>> { ZipArchive::new(BufReader::with_capacity(64 << 10, File::open(p)?)).map_err(zip_err) }
/// Read one locked entry to its end, which proves the password (the smallest one, to be quick).
fn check_zip(ctx: &Ctx, a: &Arc_, password: &str) -> Result<()> {
    let Some(e) = a.entries.iter().filter(|e| e.locked).min_by_key(|e| (e.size == 0, e.size)) else { return Ok(()) };
    let mut z = open_zip(a.file.path())?; let mut r = z.by_index_decrypt(e.at as usize, password.as_bytes()).map_err(zip_err)?;
    copy(ctx, &mut r, &mut std::io::sink(), &mut 0, 0, "", e.size).map_err(|e| if e.code == Some("cancelled") { e } else { wrong_password() }).map(|_| ())
}
type Listed = (Vec<Entry>, usize, usize);
fn list_tar(ctx: &Ctx, p: &Path, packed: u64) -> Result<Listed> {
    let mut t = tar::Archive::new(BufReader::new(File::open(p)?)); let (mut entries, mut links, mut fixed) = (vec![], 0, 0);
    for (i, e) in t.entries_with_seek().map_err(|_| damaged("TAR"))?.enumerate() {
        let e = e.map_err(|_| damaged("TAR"))?; if i % 1000 == 0 { ctx.check()?; } too_many(i)?; let k = e.header().entry_type(); let raw = String::from_utf8_lossy(&e.path_bytes()).into_owned();
        if k.is_symlink() || k.is_hard_link() { links += 1; continue; } if k.is_dir() || raw.ends_with('/') || !(k.is_file() || k.is_contiguous() || k.is_gnu_sparse()) { continue; }
        let (name, bad) = safe_path(&raw); fixed += bad as usize; let size = e.size(); if !k.is_gnu_sparse() && size > packed { return Err(damaged("TAR")); } entries.push(Entry { name, size, locked: false, at: i as u64 });
    }
    bomb(entries.iter().fold(0u64, |a, e| a.saturating_add(e.size)), packed)?; Ok((entries, links, fixed))
}
/// List a 7z and unpack it to one flat file, so every entry can be read on its own afterwards (7z packs files together, and reaching one means unpacking those before it).
fn list_7z(ctx: &Ctx, a: &Arc_, password: &str) -> Result<Arc_> {
    let err = |e| seven_err(e, !password.is_empty()); let src = BufReader::with_capacity(1 << 20, File::open(a.file.path())?);
    let mut z = ArchiveReader::new_with_memory_limit(src, Password::from(password), MAX_DICT_KB).map_err(err)?; let arc = z.archive(); too_many(arc.files.len())?;
    let total = arc.files.iter().fold(0u64, |a, f| a.saturating_add(f.size())); bomb(total, a.packed)?;
    if password.is_empty() && (0..arc.files.len()).any(|i| arc.is_file_encrypted(i)) { return Err(need_password()); }
    let raw = Temp::new(a.file.path().with_extension("flat")); let mut out = std::io::BufWriter::with_capacity(1 << 20, File::create(raw.path())?);
    let (mut entries, mut links, mut fixed, mut done, mut stop) = (vec![], 0, 0, 0u64, None);
    let r = z.for_each_entries(|f, r| {
        if f.is_directory() || f.is_anti_item() { return Ok(true); }
        // 7-Zip keeps Unix file modes in the top half: 0xA000 is a symbolic link.
        if (f.windows_attributes() >> 16) & 0xF000 == 0xA000 && f.windows_attributes() & 0x8000 != 0 { links += 1; return Ok(true); }
        let at = done; let (name, bad) = safe_path(f.name());
        match copy(ctx, r, &mut out, &mut done, total, "Unpacking", f.size()) { Ok(size) if size == f.size() => { fixed += bad as usize; entries.push(Entry { name, size, locked: false, at }); Ok(true) } Ok(_) => Err(SevenError::ChecksumVerificationFailed), Err(e) => { stop = Some(e.clone()); Err(SevenError::Other(e.msg.into())) } }
    });
    if let Err(e) = r { return Err(match stop { Some(s) if s.code == Some("cancelled") || s.msg.contains("free space") => s, _ if !password.is_empty() => wrong_password(), _ => err(e) }); }
    out.into_inner().map_err(|e| disk(e.into_error()))?; entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(Arc_ { kind: "7Z".into(), store: Store::Flat, file: raw, entries, links, fixed, packed: a.packed })
}

/// Hand the wanted entries to `f`, each as a stream that ends at its declared size.
fn each(ctx: &Ctx, a: &Arc_, password: &str, want: Option<&HashSet<usize>>, mut f: impl FnMut(usize, &Entry, &mut dyn Read) -> Result<()>) -> Result<()> {
    let wanted = |i: usize| want.is_none_or(|w| w.contains(&i));
    match a.store {
        Store::Zip => { let mut z = open_zip(a.file.path())?; for (i, e) in a.entries.iter().enumerate() { if !wanted(i) { continue; } ctx.check()?;
            if e.locked && password.is_empty() { return Err(need_password()); }
            let mut r = if e.locked { z.by_index_decrypt(e.at as usize, password.as_bytes()) } else { z.by_index(e.at as usize) }.map_err(zip_err)?; f(i, e, &mut r)?; } }
        Store::Tar => { let by: HashMap<u64, usize> = a.entries.iter().enumerate().filter(|(i, _)| wanted(*i)).map(|(i, e)| (e.at, i)).collect(); let last = by.keys().max().copied(); let mut t = tar::Archive::new(BufReader::new(File::open(a.file.path())?));
            for (k, e) in t.entries_with_seek().map_err(|_| damaged("TAR"))?.enumerate() { if last.is_none_or(|l| k as u64 > l) { break; } let mut e = e.map_err(|_| damaged("TAR"))?; if let Some(&i) = by.get(&(k as u64)) { ctx.check()?; f(i, &a.entries[i], &mut e)?; } } }
        Store::Flat => { let mut r = BufReader::with_capacity(256 << 10, File::open(a.file.path())?); for (i, e) in a.entries.iter().enumerate() { if !wanted(i) { continue; } ctx.check()?; r.seek(SeekFrom::Start(e.at))?; f(i, e, &mut (&mut r).take(e.size))?; } }
        Store::Seven => return Err(need_password()),
    }
    Ok(())
}
fn entry_err(name: &str, e: Error) -> Error { if e.code == Some("too_big") || (e.code.is_none() && !e.msg.contains("free space")) { Error::new(format!("\"{name}\" is damaged inside the archive, so it could not be unpacked.")) } else { e } }

/// Settings: `id`, `password`, `items` (places in the list), and `max` to get only the first bytes of each. Answers the files, in that order of the list.
pub fn read(ctx: &Ctx, p: Value, _: Vec<Input>) -> Result<Reply> {
    let a = find(p["id"].as_str().unwrap_or_default())?; let items: HashSet<usize> = p["items"].as_array().map(|v| v.iter().filter_map(|x| x.as_u64().map(|x| x as usize)).collect()).unwrap_or_default(); let max = p["max"].as_u64();
    let total: u64 = items.iter().filter_map(|i| a.entries.get(*i)).map(|e| e.size).sum(); let mut done = 0; let mut out = vec![];
    each(ctx, &a, p["password"].as_str().unwrap_or_default(), Some(&items), |_, e, r| {
        let mut w = Sink::new(ctx, max.unwrap_or(e.size).min(e.size))?;
        match max { Some(m) if m < e.size => { copy(ctx, &mut r.take(m), &mut w, &mut done, total, "Unpacking", m) } _ => copy(ctx, r, &mut w, &mut done, total, "Unpacking", e.size).and_then(|n| if n == e.size { Ok(n) } else { Err(Error::new("short")) }) }.map_err(|x| entry_err(&e.name, x))?;
        out.push(OutFile { name: e.name.clone(), mime: String::new(), data: w.finish()? }); Ok(())
    })?;
    Ok(Reply::files(out))
}
/// Everything inside as one new, plain ZIP.
pub fn rezip(ctx: &Ctx, p: Value, _: Vec<Input>) -> Result<Reply> {
    let a = find(p["id"].as_str().unwrap_or_default())?; let total: u64 = a.entries.iter().map(|e| e.size).sum(); let mut z = ZipOut::new(ctx, total + a.entries.len() as u64 * 400, 6)?; let mut done = 0; let now = p["now"].as_i64().unwrap_or(0);
    if a.entries.is_empty() { bail!("There are no files in this archive."); }
    each(ctx, &a, p["password"].as_str().unwrap_or_default(), None, |_, e, r| { z.start(&e.name, e.size, now)?; copy(ctx, r, z.out(), &mut done, total, "Repacking", e.size).and_then(|n| if n == e.size { Ok(()) } else { Err(Error::new("short")) }).map_err(|x| entry_err(&e.name, x)) })?;
    Ok(Reply::file(OutFile { name: "files.zip".into(), mime: "application/zip".into(), data: z.finish()? }))
}
