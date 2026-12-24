//! For tests only, never shipped: serves ui/ and the Rust engine over HTTP, so the browser tests can run the real screens on the real engine without a window.
//! Usage: testbridge [port] [ui folder]   Saved files go to $OFFGRID_SAVE_DIR.
//! With OFFGRID_CSP=1 the pages also get the real app's Content-Security-Policy, so a screen that breaks it fails here and not first on Windows.
use og_engine::{Engine, Host};
use std::path::{Path, PathBuf};
use std::sync::Arc;
struct TestHost(PathBuf);
impl Host for TestHost {
    fn default_dir(&self) -> PathBuf { self.0.clone() }
    fn ask_save(&self, name: &str, _: &Path) -> Option<PathBuf> { Some(self.0.join(name)) }
    fn pick_folder(&self) -> Option<PathBuf> { let p = self.0.join("picked"); std::fs::create_dir_all(&p).ok()?; Some(p) }
    fn reveal(&self, _: &Path) {}
    fn open(&self, _: &Path) {}
}
fn mime(p: &Path) -> &'static str { match p.extension().and_then(|e| e.to_str()).unwrap_or("") { "html" => "text/html; charset=utf-8", "js" | "mjs" => "text/javascript; charset=utf-8", "css" => "text/css; charset=utf-8", "json" => "application/json", "svg" => "image/svg+xml", "png" => "image/png", "jpg" => "image/jpeg", "wasm" => "application/wasm", "woff2" => "font/woff2", "woff" => "font/woff", "ttf" => "font/ttf", "txt" | "md" => "text/plain; charset=utf-8", _ => "application/octet-stream" } }
/// The app's own policy from tauri.conf.json. Tauri allows the inline script in index.html by its hash; here a nonce does the same.
fn app_csp() -> Option<String> {
    if std::env::var("OFFGRID_CSP").as_deref() != Ok("1") { return None; }
    let conf: serde_json::Value = serde_json::from_str(include_str!("../../../src-tauri/tauri.conf.json")).unwrap();
    Some(conf["app"]["security"]["csp"].as_object().expect("a policy in tauri.conf.json").iter().map(|(k, v)| format!("{k} {}{}", v.as_str().unwrap(), if k == "script-src" { " 'nonce-bridge'" } else { "" })).collect::<Vec<_>>().join("; "))
}
fn main() {
    let mut a = std::env::args().skip(1); let port = a.next().unwrap_or("8790".into()); let ui = PathBuf::from(a.next().unwrap_or("ui".into())).canonicalize().expect("ui folder");
    let save = PathBuf::from(std::env::var("OFFGRID_SAVE_DIR").unwrap_or_else(|_| std::env::temp_dir().join(format!("offgrid-saves-{port}")).to_string_lossy().into())); std::fs::create_dir_all(&save).unwrap();
    let ff = std::env::var_os("OFFGRID_FFMPEG").map(PathBuf::from).unwrap_or("ffmpeg".into());
    let tmp = std::env::temp_dir().join(format!("offgrid-bridge-{port}")); let eng = Arc::new(Engine::new(tmp.join("scratch"), tmp.join("settings.json"), Some(ff), Box::new(TestHost(save.clone()))));
    let csp = Arc::new(app_csp());
    let srv = Arc::new(tiny_http::Server::http(format!("127.0.0.1:{port}")).unwrap()); println!("ready on http://127.0.0.1:{port}  saves in {}  {} operations", save.display(), eng.op_names().len());
    let ts: Vec<_> = (0..12).map(|_| { let (srv, eng, ui, csp) = (srv.clone(), eng.clone(), ui.clone(), csp.clone()); std::thread::spawn(move || while let Ok(mut rq) = srv.recv() {
        let hdr = |k: &str, v: &str| tiny_http::Header::from_bytes(k.as_bytes(), v.as_bytes()).unwrap();
        if rq.url() == "/__native" { let mut b = Vec::new(); if rq.as_reader().read_to_end(&mut b).is_err() { continue; } let _ = rq.respond(tiny_http::Response::from_data(eng.handle(&b)).with_header(hdr("Content-Type", "application/octet-stream"))); continue; }
        // The playground's frame, as the app serves it at sandbox.localhost.
        if rq.url() == "/__sandbox/" { let _ = rq.respond(tiny_http::Response::from_string(include_str!("../../../src-tauri/src/sandbox.html")).with_header(hdr("Content-Type", "text/html; charset=utf-8")).with_header(hdr("Content-Security-Policy", include_str!("../../../src-tauri/src/sandbox.csp")))); continue; }
        let path = rq.url().split(['?', '#']).next().unwrap().trim_start_matches('/').replace("%20", " "); let f = ui.join(if path.is_empty() { "index.html" } else { &path });
        let ok = f.canonicalize().ok().filter(|p| p.starts_with(&ui) && p.is_file()).and_then(|p| std::fs::read(p).ok());
        let _ = match ok { Some(mut b) => { let html = mime(&f).starts_with("text/html"); let mut extra = vec![]; if let (true, Some(c)) = (html, csp.as_ref()) { b = String::from_utf8_lossy(&b).replace("<script>", "<script nonce=\"bridge\">").into_bytes(); extra.push(hdr("Content-Security-Policy", c)); }
            let mut r = tiny_http::Response::from_data(b).with_header(hdr("Content-Type", mime(&f))).with_header(hdr("Cache-Control", "no-cache")); for h in extra { r.add_header(h); } rq.respond(r) } None => rq.respond(tiny_http::Response::from_string("not found").with_status_code(404)) };
    }) }).collect(); for t in ts { let _ = t.join(); }
}
