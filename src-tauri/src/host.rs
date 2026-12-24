//! What only the desktop can do: folders, the save and folder windows, Explorer, and finding the bundled ffmpeg.
use og_engine::Host;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, WebviewWindow, Wry};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};

pub struct Desktop(pub AppHandle);
impl Desktop {
    fn window(&self) -> Option<WebviewWindow> { self.0.get_webview_window("main") }
    fn dialog(&self) -> FileDialogBuilder<Wry> { let d = self.0.dialog().file(); match self.window() { Some(w) => d.set_parent(&w), None => d } }
}
// The engine calls these on a worker thread, never on the window's own, so waiting for an answer here is fine.
impl Host for Desktop {
    fn default_dir(&self) -> PathBuf { let p = self.0.path(); p.download_dir().or_else(|_| p.home_dir()).unwrap_or_else(|_| std::env::temp_dir()) }
    fn ask_save(&self, name: &str, dir: &Path) -> Option<PathBuf> {
        let mut d = self.dialog().set_title("Save file").set_file_name(name).set_directory(dir);
        // With a file type set, Windows adds the ending when someone types a name without one.
        if let Some(e) = Path::new(name).extension().and_then(|e| e.to_str()) { d = d.add_filter(format!("{} file", e.to_uppercase()), &[e]).add_filter("All files", &["*"]); }
        d.blocking_save_file()?.into_path().ok()
    }
    fn pick_folder(&self) -> Option<PathBuf> { self.dialog().set_title("Choose a folder").blocking_pick_folder()?.into_path().ok() }
    fn reveal(&self, path: &Path) { if tauri_plugin_opener::reveal_item_in_dir(path).is_err() { if let Some(d) = path.parent() { let _ = tauri_plugin_opener::open_path(d, None::<&str>); } } }
    /// Programs and scripts (say, out of someone's ZIP) are shown in their folder, not started.
    fn open(&self, path: &Path) { if runs(path) || tauri_plugin_opener::open_path(path, None::<&str>).is_err() { self.reveal(path) } }
}
/// File types Windows would run instead of showing.
fn runs(path: &Path) -> bool {
    const RUN: &[&str] = &["exe", "com", "scr", "pif", "bat", "cmd", "ps1", "psm1", "msi", "msp", "msix", "appx", "vbs", "vbe", "js", "jse", "mjs", "wsf", "wsh", "hta", "lnk", "url", "reg", "cpl", "dll", "jar", "py", "pyw", "sh", "application", "appref-ms", "settingcontent-ms", "chm", "inf", "scf", "iso", "img", "vhd", "vhdx", "desktop"];
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| RUN.contains(&e.to_ascii_lowercase().as_str()))
}
/// ffmpeg is installed next to the program. While developing, OFFGRID_FFMPEG or the one on the PATH will do.
pub fn ffmpeg() -> Option<PathBuf> {
    let name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
    let beside = std::env::current_exe().ok().and_then(|e| e.parent().map(|d| d.join(name))).filter(|p| p.is_file());
    if beside.is_some() || !(cfg!(debug_assertions) || cfg!(not(windows))) { return beside; }
    std::env::var_os("OFFGRID_FFMPEG").map(PathBuf::from).or_else(|| std::env::split_paths(&std::env::var_os("PATH")?).map(|d| d.join(name)).find(|p| p.is_file()))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn programs_are_not_started() { assert!(runs(Path::new("a/setup.EXE"))); assert!(runs(Path::new("x.lnk"))); assert!(!runs(Path::new("report.pdf"))); assert!(!runs(Path::new("README"))); }
}
