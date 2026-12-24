// No console window behind the app on Windows.
#![cfg_attr(windows, windows_subsystem = "windows")]
//! The desktop window. It shows ui/ and hands every frame the screens send to the engine; all the work is in crates/.
mod host;
mod scratch;

use og_engine::Engine;
use std::borrow::Cow;
use std::sync::Arc;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::webview::{NewWindowResponse, PermissionKind, PermissionResponse};
use tauri::{AppHandle, Manager, RunEvent, State, Url, WebviewWindowBuilder};

struct App { engine: Arc<Engine>, scratch: scratch::RunFolder }

/// The only thing a screen can ask of the app: one binary frame in, one out (the format is described in ui/assets/js/native.js).
/// Each call gets a thread of its own, so the window never waits and progress or cancel calls get through while a job runs.
#[tauri::command]
async fn native_call(app: AppHandle, state: State<'_, App>, request: Request<'_>) -> Result<Response, String> {
    // The page may only be the app itself. Tauri checks this too; code in the playground's sandbox has the origin "null".
    if let Some(o) = request.headers().get("Origin") { if !o.to_str().ok().and_then(|o| Url::parse(o).ok()).is_some_and(|u| is_app_page(&u)) { return Err("This page can't use the app.".into()); } }
    let frame = match request.body() {
        InvokeBody::Raw(b) => b.clone(),
        // Tauri's fallback channel, used when its own protocol is blocked, sends bytes as a list of numbers.
        InvokeBody::Json(serde_json::Value::Array(a)) => a.iter().map(|n| n.as_u64().and_then(|n| u8::try_from(n).ok())).collect::<Option<Vec<u8>>>().ok_or("The request was not understood.")?,
        _ => return Err("The request was not understood.".into()),
    };
    if let Some(dark) = theme_request(&frame) { set_title_bar(&app, dark); return Ok(Response::new(Vec::<u8>::new())); }
    let engine = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || engine.handle(&frame)).await.map(Response::new).map_err(|e| format!("The engine stopped: {e}"))
}

/// `shell.theme` is the one request that is for the window and not the engine: it makes the title bar match the screens.
fn theme_request(frame: &[u8]) -> Option<bool> {
    if frame.len() > 200 { return None; }
    let v: serde_json::Value = serde_json::from_slice(frame.get(4..)?).ok()?;
    if v["op"] == "shell.theme" { v["params"]["dark"].as_bool() } else { None }
}
fn set_title_bar(app: &AppHandle, dark: bool) { if let Some(w) = app.get_webview_window("main") { let _ = w.set_theme(Some(if dark { tauri::Theme::Dark } else { tauri::Theme::Light })); } }
/// Runs before the page's own scripts. In WebView2 it also runs in frames, so it steps out of those.
const TITLE_BAR_JS: &str = r#"(() => { if (window.top !== window) return;
  const send = () => { try { const h = new TextEncoder().encode(JSON.stringify({ op: 'shell.theme', params: { dark: document.documentElement.dataset.theme !== 'light' } })), f = new Uint8Array(4 + h.length); new DataView(f.buffer).setUint32(0, h.length, true); f.set(h, 4); window.__TAURI_INTERNALS__.invoke('native_call', f).catch(() => {}); } catch {} };
  addEventListener('DOMContentLoaded', () => { send(); new MutationObserver(send).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); });
})()"#;

/// The app's own screens: https://tauri.localhost on Windows, tauri://localhost elsewhere.
fn is_app_page(u: &Url) -> bool { if cfg!(windows) { u.scheme() == "https" && u.host_str() == Some("tauri.localhost") } else { u.scheme() == "tauri" && u.host_str() == Some("localhost") } }
/// On Linux (development only) this is also asked about frames, so those have to be let through there.
fn may_navigate(u: &Url) -> bool { is_app_page(u) || u.as_str() == "about:blank" || (!cfg!(windows) && matches!(u.scheme(), "about" | "blob" | "sandbox")) }
/// Links in someone's document or text open in their usual web browser, never in this window.
fn open_outside(u: &Url) { if matches!(u.scheme(), "http" | "https" | "mailto") && !u.host_str().is_some_and(|h| h.ends_with(".localhost")) { let u = u.to_string(); std::thread::spawn(move || { let _ = tauri_plugin_opener::open_url(u, None::<&str>); }); } }

/// The playground runs code people type or paste. It gets a page with its own, looser rules and no way back to the app:
/// the frame is sandboxed (its origin is "null"), and it can load nothing from the internet.
const SANDBOX_PAGE: &str = include_str!("sandbox.html");
const SANDBOX_CSP: &str = include_str!("sandbox.csp");

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .register_uri_scheme_protocol("sandbox", |_, _| {
            tauri::http::Response::builder().header("Content-Type", "text/html; charset=utf-8").header("Content-Security-Policy", SANDBOX_CSP).header("X-Content-Type-Options", "nosniff").body(Cow::Borrowed(SANDBOX_PAGE.as_bytes())).unwrap()
        })
        .invoke_handler(tauri::generate_handler![native_call])
        .setup(|app| {
            let scratch = scratch::RunFolder::new(&app.path().app_local_data_dir()?.join("work"))?;
            let config = app.path().app_config_dir()?.join("settings.json");
            let engine = Arc::new(Engine::new(scratch.files(), config, host::ffmpeg(), Box::new(host::Desktop(app.handle().clone()))));
            app.manage(App { engine, scratch });
            let window = app.config().app.windows.first().expect("the window is described in tauri.conf.json").clone();
            WebviewWindowBuilder::from_config(app.handle(), &window)?
                .initialization_script(TITLE_BAR_JS)
                .on_navigation(|u| may_navigate(u) || { open_outside(u); false })
                .on_new_window(|u, _| { open_outside(&u); NewWindowResponse::Deny })
                // The camera, microphone and so on are only ever started by a button in a tool. Windows' own privacy settings still apply.
                .on_permission_request(|_, kind| match kind { PermissionKind::Camera | PermissionKind::Microphone | PermissionKind::ClipboardRead | PermissionKind::Notifications | PermissionKind::AutomaticDownloads | PermissionKind::Autoplay => PermissionResponse::Allow, PermissionKind::Geolocation | PermissionKind::Sensors | PermissionKind::Midi => PermissionResponse::Deny, _ => PermissionResponse::Default })
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Offgrid could not start");
    app.run(|app, event| if let RunEvent::Exit = event { if let Some(a) = app.try_state::<App>() { a.engine.stop_jobs(); a.scratch.remove(); } });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn pages() {
        let ok = |s: &str| may_navigate(&Url::parse(s).unwrap());
        assert!(ok(if cfg!(windows) { "https://tauri.localhost/#/t/merge-pdf" } else { "tauri://localhost/#/t/merge-pdf" }));
        for bad in ["https://example.com/", "http://127.0.0.1:8080/", "file:///etc/passwd", "data:text/html,hi", "https://tauri.localhost.example.com/"] { assert!(!ok(bad), "{bad}"); }
    }
    #[test] fn theme() {
        let f = |s: &str| { let mut v = (s.len() as u32).to_le_bytes().to_vec(); v.extend(s.bytes()); v };
        assert_eq!(theme_request(&f(r#"{"op":"shell.theme","params":{"dark":true}}"#)), Some(true));
        assert_eq!(theme_request(&f(r#"{"op":"core.ops"}"#)), None); assert_eq!(theme_request(&[]), None);
    }
}
