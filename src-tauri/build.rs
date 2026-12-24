//! Usual Tauri build steps, plus: only `native_call` can be allowed to a page, and a development build may go without ffmpeg.
fn main() {
    let (target, os) = (std::env::var("TARGET").unwrap(), std::env::var("CARGO_CFG_TARGET_OS").unwrap());
    let ffmpeg = std::path::PathBuf::from(format!("binaries/ffmpeg-{target}{}", if os == "windows" { ".exe" } else { "" }));
    println!("cargo:rerun-if-changed=binaries");
    if !ffmpeg.exists() {
        let release_for_windows = os == "windows" && std::env::var("PROFILE").as_deref() == Ok("release");
        if release_for_windows && std::env::var_os("OFFGRID_WITHOUT_FFMPEG").is_none() { panic!("{} is missing. Run scripts/get-ffmpeg.ps1 first.", ffmpeg.display()); }
        println!("cargo:warning=No {}: this build uses the ffmpeg on the PATH.", ffmpeg.display());
        // SAFETY: a build script has one thread here.
        unsafe { std::env::set_var("TAURI_CONFIG", r#"{"bundle":{"externalBin":[]}}"#) };
    }
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["native_call"]))).expect("tauri-build failed");
}
