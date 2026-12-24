//! Temporary files. Every running copy of the app has a folder of its own, with a lock that lives exactly as long as the copy does,
//! so a second copy never deletes files the first one is using, and what a crash left behind goes at the next start.
use std::fs::{self, File, TryLockError};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

pub struct RunFolder { dir: PathBuf, lock: Mutex<Option<File>> }
impl RunFolder {
    pub fn new(root: &Path) -> io::Result<Self> {
        fs::create_dir_all(root)?; clear_old(root);
        let t = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_nanos();
        let dir = root.join(format!("run-{}-{t}", std::process::id())); fs::create_dir(&dir)?;
        let lock = File::create(dir.join("lock"))?; lock.lock()?;
        Ok(RunFolder { dir, lock: Mutex::new(Some(lock)) })
    }
    pub fn files(&self) -> PathBuf { self.dir.join("files") }
    /// On the way out. A job that is still stopping can hold a file open on Windows, so try for a moment; the next start gets the rest.
    pub fn remove(&self) {
        *self.lock.lock().unwrap_or_else(|e| e.into_inner()) = None;
        for _ in 0..10 { if fs::remove_dir_all(&self.dir).is_ok() || !self.dir.exists() { return; } std::thread::sleep(Duration::from_millis(150)); }
    }
}

fn clear_old(root: &Path) {
    for e in fs::read_dir(root).into_iter().flatten().flatten() {
        let dir = e.path(); if !e.file_name().to_string_lossy().starts_with("run-") || !dir.is_dir() { continue; }
        // A folder this young may belong to a copy that is just starting and has not locked it yet.
        let young = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| SystemTime::now().duration_since(t).ok()).is_none_or(|a| a < Duration::from_secs(20));
        let free = match File::options().write(true).open(dir.join("lock")) { Ok(f) => match f.try_lock() { Ok(()) => true, Err(TryLockError::WouldBlock) => false, Err(TryLockError::Error(_)) => !young }, Err(_) => true };
        if free && !young { let _ = fs::remove_dir_all(&dir); }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn age(p: &Path) { File::open(p).unwrap().set_modified(SystemTime::now() - Duration::from_secs(60)).unwrap(); }
    #[test] fn copies_do_not_disturb_each_other() {
        let root = std::env::temp_dir().join(format!("offgrid-scratch-test-{}", std::process::id())); let _ = fs::remove_dir_all(&root);
        let a = RunFolder::new(&root).unwrap(); fs::create_dir(a.files()).unwrap(); fs::write(a.files().join("x"), b"x").unwrap();
        let dead = root.join("run-1-1"); fs::create_dir(&dead).unwrap(); fs::write(dead.join("lock"), b"").unwrap(); fs::write(dead.join("big"), b"x").unwrap();
        #[cfg(unix)] { age(&a.dir); age(&dead); }
        let b = RunFolder::new(&root).unwrap();
        assert!(a.files().join("x").exists(), "the running copy's files are still there"); #[cfg(unix)] assert!(!dead.exists(), "a crashed copy's files are gone");
        let (pa, pb) = (a.dir.clone(), b.dir.clone()); a.remove(); assert!(!pa.exists() && pb.exists()); b.remove(); assert!(!pb.exists()); let _ = fs::remove_dir_all(&root); let _ = age;
    }
}
