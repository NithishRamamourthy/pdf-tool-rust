use crate::{ff, guard, OPS};
use og_core::*;
use std::process::Command;

fn fx(n: &str) -> Input { let p = format!("{}/../../tests/og/fixtures/{n}", env!("CARGO_MANIFEST_DIR")); Input::mem(n, std::fs::read(p).unwrap()) }
fn run(op: &str, p: Value, i: Vec<Input>) -> Result<Reply> { OPS.iter().find(|o| o.0 == op).unwrap().1(&Ctx::test(), p, i) }
fn bytes(f: OutFile) -> Vec<u8> { match f.data { Data::Mem(v) => v, Data::File(p) => { let v = std::fs::read(&p).unwrap(); std::fs::remove_file(p).unwrap(); v } } }
/// Decode with a separate ffmpeg to mono floats at 44.1 kHz.
fn wave(f: OutFile) -> Vec<f32> { let d = Ctx::test().temp_dir().unwrap(); let p = d.path().join(&f.name); std::fs::write(&p, bytes(f)).unwrap(); let o = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(&p).args(["-af", "aresample=ochl=mono:rematrix_maxval=1", "-ar", "44100", "-f", "f32le", "-"]).output().unwrap(); o.stdout.chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect() }
fn hz(s: &[f32], at: f64) -> f64 { let a = (at * 44100.0) as usize; let s = &s[a..a + 8820]; let n = s.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count(); n as f64 / 0.2 }
fn near(a: f64, b: f64, t: f64) { assert!((a - b).abs() <= t, "{a} is not {b} ± {t}"); }
fn edit(p: Value, f: &str) -> (Value, Vec<f32>) { let mut r = run("media.audio_edit", p, vec![fx(f)]).unwrap(); let w = wave(r.files.remove(0)); (r.meta, w) }
fn make(args: &str) -> Input { let d = Ctx::test().temp_dir().unwrap(); let name = args.split(' ').next_back().unwrap(); let o = Command::new("ffmpeg").current_dir(d.path()).args(["-v", "error", "-y"]).args(args.split(' ')).output().unwrap(); assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr)); Input::mem(name, std::fs::read(d.path().join(name)).unwrap()) }

#[test] fn only_safe_commands() {
    let ok = |a: &str| guard::check(&a.split(' ').map(String::from).collect::<Vec<_>>(), &["in.mp4".into()], &["out.mp4".into()]).is_ok();
    assert!(ok("-ss 1 -i in.mp4 -t 2.5 -vf scale='min(1280,iw)':-2 -c:v libx264 -preset fast -crf 23 -b:a 96k -movflags +faststart out.mp4"));
    assert!(ok("-i in.mp4 -filter_complex fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none -loop -1 out.mp4"));
    for bad in ["-i /etc/passwd out.mp4", "-i in.mp4 /tmp/x.mp4", "-i in.mp4 ../out.mp4", "-i http://a/b out.mp4", "-i concat:in.mp4 out.mp4", "-i in.mp4 -f concat out.mp4", "-f lavfi -i in.mp4 out.mp4",
        "-i in.mp4 -vf movie=/etc/passwd out.mp4", "-i in.mp4 -vf scale=2:2,movie=x out.mp4", "-i in.mp4 -vf scale=2:2;amovie=x out.mp4", "-i in.mp4 -vf subtitles=x.srt out.mp4", "-i in.mp4 -vf drawtext=textfile=x out.mp4", "-i in.mp4 -vf null'',''movie=x out.mp4", "-i in.mp4 -vf scale=2:2\\,movie=x out.mp4", "-i in.mp4 -vf [in]ass=x out.mp4", "-i in.mp4 -vf [a out.mp4",
        "-i in.mp4 -/vf x out.mp4", "-i in.mp4 -filter_script x out.mp4", "-i in.mp4 -progress http://x out.mp4", "-i in.mp4 -report out.mp4", "-i in.mp4 -dump_attachment:t x out.mp4", "-i in.mp4 -attach x out.mp4", "-i in.mp4 -passlogfile x out.mp4", "-i in.mp4 -x264-params stats=/x out.mp4", "-i in.mp4 -c:v h264_nvenc out.mp4", "-i in.mp4 -metadata comment=x out.mp4", "-i in.mp4 -preset ../x out.mp4", "-i in.mp4 -crf", "-i in.mp4", "out.mp4", "-protocol_whitelist http -i in.mp4 out.mp4"] { assert!(!ok(bad), "allowed: {bad}"); }
    for n in ["a.mp4", "in", "out_1.webm"] { assert!(guard::name_ok(n)); } for n in ["", "-i", "/a", "a/b", "a\\b", "..", "a..b", "c:x", "pipe:1", "nul", "con.mp4", "COM1.mp4", "a%05d.png", ".x", "a."] { assert!(!guard::name_ok(n), "{n}"); }
    assert!(guard::check(&["-i".into(), "in.mp4".into(), "out.m3u8".into()], &["in.mp4".into()], &["out.m3u8".into()]).is_err());
}
#[test] fn playlists_and_scripts_are_not_opened() {
    let d = std::env::temp_dir().join("og-secret.wav"); std::fs::write(&d, bytes(run("media.audio_make", json!({ "kind": "tone" }), vec![]).unwrap().files.remove(0))).unwrap(); let p = d.display();
    for (n, t) in [("a.m3u8", format!("#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXTINF:2,\nfile://{p}\n#EXT-X-ENDLIST\n")), ("a.txt", format!("ffconcat version 1.0\nfile {p}\n")), ("a.mp4", format!("#EXTM3U\n#EXTINF:2,\n{p}\n")), ("a.avs", format!("WavSource(\"{p}\")")), ("a.sdp", "v=0\no=- 0 0 IN IP4 127.0.0.1\ns=x\nc=IN IP4 127.0.0.1\nt=0 0\nm=audio 5004 RTP/AVP 0\n".into())] {
        assert!(run("media.audio_info", json!({}), vec![Input::mem(n, t.clone().into_bytes())]).is_err(), "{n}"); assert!(run("media.probe", json!({}), vec![Input::mem(n, t.into_bytes())]).is_err(), "{n}");
    }
}
#[test] fn bad_files_give_errors() {
    let mp4 = fx("clip.mp4").bytes().unwrap(); let junk: Vec<u8> = (0..60000u32).map(|i| (i.wrapping_mul(2654435761) >> 13) as u8).collect();
    for (n, b) in [("a.mp4", junk.clone()), ("a.mp3", vec![]), ("a.txt", b"hello".to_vec())] {
        for (op, p) in [("media.audio_info", json!({})), ("media.probe", json!({})), ("media.frames", json!({ "times": [0.5] })), ("media.audio_edit", json!({ "mode": "reverse", "format": "mp3" })), ("media.audio_spectrogram", json!({ "size": 1024, "cols": 10 }))] {
            let Err(e) = run(op, p, vec![Input::mem(n, b.clone())]) else { panic!("{op} accepted {n}") }; assert!(!e.msg.contains("tmp") && e.msg.len() < 400, "{op} {n}: {}", e.msg); }
    }
    // Half a file: what is there is used, and the answer says that it is short.
    let half = || Input::mem("cut.mp4", mp4[..mp4.len() / 2].to_vec()); let r = run("media.audio_edit", json!({ "mode": "reverse" }), vec![half()]).unwrap(); assert_eq!(r.meta["short"], true); assert_eq!(run("media.audio_info", json!({}), vec![half()]).unwrap().meta["short"], true);
    let r = run("media.ffmpeg", json!({ "args": ["-i", "in.mp4", "-c:v", "libx264", "out.mp4"], "outputs": ["out.mp4"] }), vec![Input { name: "in.mp4".into(), ..half() }]).unwrap(); assert_eq!(r.meta["short"], true);
    let quiet = make("-f lavfi -i color=c=red:s=64x64:d=1 -pix_fmt yuv420p x.mp4"); let e = run("media.audio_info", json!({}), vec![quiet]).err().unwrap(); assert_eq!(e.code, Some("no_audio"));
    let mut c = Ctx::test(); c.ffmpeg = None; assert_eq!(crate::audio::info(&c, json!({}), vec![fx("tone.mp3")]).err().unwrap().code, Some("no_ffmpeg")); c.ffmpeg = Some("/nowhere/ffmpeg".into()); assert_eq!(crate::audio::info(&c, json!({}), vec![fx("tone.mp3")]).err().unwrap().code, Some("no_ffmpeg"));
}
#[test] fn info_matches_the_file() {
    let r = run("media.audio_info", json!({}), vec![fx("tone_gap.wav")]).unwrap(); let m = r.meta; near(m["duration"].as_f64().unwrap(), 3.0, 0.001); assert_eq!(m["rate"], 44100); assert_eq!(m["channels"], 1); near(20.0 * m["peak"].as_f64().unwrap().log10(), -24.1, 0.1); near(m["silence"].as_f64().unwrap(), 0.333, 0.01); assert_eq!(m["clipped"], 0);
    assert_eq!(bytes(r.files.into_iter().next().unwrap()).len() as u64, m["buckets"].as_u64().unwrap() * 4);
}
#[test] fn edits() {
    let (m, w) = edit(json!({ "mode": "trim", "start": 0.25, "end": 2.5 }), "tone_gap.wav"); near(m["duration"].as_f64().unwrap(), 2.25, 0.0005); near(hz(&w, 0.1), 440.0, 6.0); near(hz(&w, 1.9), 660.0, 6.0); assert!(w[0].abs() < 0.001);
    let (m, w) = edit(json!({ "mode": "trim", "start": 0.5, "end": 2.5, "keep": false }), "tone_gap.wav"); near(m["duration"].as_f64().unwrap(), 1.0, 0.0005); near(hz(&w, 0.1), 440.0, 6.0); near(hz(&w, 0.7), 660.0, 6.0);
    assert!(run("media.audio_edit", json!({ "mode": "trim", "start": 5, "end": 6 }), vec![fx("tone.mp3")]).is_err());
    let (_, w) = edit(json!({ "mode": "volume", "gain_db": 6, "format": "flac" }), "tone_gap.wav"); near(20.0 * w.iter().fold(0f32, |a, v| a.max(v.abs())).log10() as f64, -18.1, 0.1);
    let (_, w) = edit(json!({ "mode": "volume", "gain_db": 30 }), "tone_gap.wav"); assert!(w.iter().all(|v| v.abs() <= 1.0));
    let (_, w) = edit(json!({ "mode": "fade", "fade_in": 1, "fade_out": 1 }), "tone_gap.wav"); assert!(w[10].abs() < 0.002 && w[w.len() - 5].abs() < 0.002);
    for (p, len, f) in [(150, 2.0, 660.0), (50, 6.0, 220.0)] { let (m, w) = edit(json!({ "mode": "speed", "percent": p }), "tone_gap.wav"); near(m["duration"].as_f64().unwrap(), len, 0.02); near(hz(&w, 0.2), f, 6.0); }
    for (p, len) in [(120, 2.5), (50, 6.0), (200, 1.5)] { let (m, w) = edit(json!({ "mode": "tempo", "percent": p }), "tone_gap.wav"); near(m["duration"].as_f64().unwrap(), len, 0.06); near(hz(&w, 0.1), 440.0, 8.0); }
    for s in [-12.0, 3.0, 12.0] { let (m, w) = edit(json!({ "mode": "pitch", "semitones": s }), "tone_gap.wav"); near(m["duration"].as_f64().unwrap(), 3.0, 0.06); near(hz(&w, 0.3), 440.0 * 2f64.powf(s / 12.0), 12.0); }
    let (_, w) = edit(json!({ "mode": "reverse", "format": "flac" }), "tone_gap.wav"); let (_, o) = edit(json!({ "mode": "convert", "format": "flac" }), "tone_gap.wav"); assert_eq!(w.len(), o.len()); assert!(w.iter().rev().zip(&o).all(|(a, b)| (a - b).abs() < 1e-6));
    let (_, w) = edit(json!({ "mode": "normalize", "target": -1 }), "tone_gap.wav"); near(20.0 * w.iter().fold(0f32, |a, v| a.max(v.abs())).log10() as f64, -1.0, 0.05);
    let (_, w) = edit(json!({ "mode": "normalize", "by": "rms", "target": -20 }), "tone.mp3"); near(10.0 * (w.iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / w.len() as f64).log10(), -20.0, 0.1);
    let (m, _) = edit(json!({ "mode": "silence" }), "tone_gap.wav"); near(m["duration"].as_f64().unwrap(), 2.15, 0.03); assert_eq!(m["places"], 1); near(m["removed"].as_f64().unwrap(), 0.85, 0.03);
    let (m, _) = edit(json!({ "mode": "convert", "rate": 16000 }), "tone.mp3"); assert_eq!(m["rate"], 16000);
    for f in ["wav", "mp3", "ogg", "opus", "flac", "m4a"] { for r in [8000, 48000] { let (m, w) = edit(json!({ "mode": "convert", "format": f, "rate": r, "mono": true }), "tone_gap.wav"); near(m["duration"].as_f64().unwrap(), 3.0, 0.01); near(w.len() as f64 / 44100.0, 3.0, 0.12); near(hz(&w, 0.4), 440.0, 8.0); } }
}
#[test] fn channels_and_join() {
    let lr = || make("-f lavfi -i sine=300:d=1 -f lavfi -i sine=600:d=1 -filter_complex amerge -ac 2 lr.wav");
    let half = |change: &str| { let mut r = run("media.audio_edit", json!({ "mode": "channels", "change": change }), vec![lr()]).unwrap(); let b = bytes(r.files.remove(0)); let s: Vec<f32> = b[44..].chunks_exact(2).map(|x| i16::from_le_bytes([x[0], x[1]]) as f32).collect(); (r.meta["channels"].as_u64().unwrap(), s) };
    let (c, s) = half("left"); assert_eq!(c, 1); near(hz(&s, 0.3), 300.0, 6.0); let (_, s) = half("right"); near(hz(&s, 0.3), 600.0, 6.0); let (c, s) = half("swap"); assert_eq!(c, 2); near(hz(&s.iter().step_by(2).copied().collect::<Vec<_>>(), 0.3), 600.0, 6.0); assert_eq!(half("mono").0, 1);
    let six = make("-f lavfi -i anoisesrc=d=1:a=0.2 -ac 6 six.flac"); let r = run("media.audio_edit", json!({ "mode": "channels", "change": "mono" }), vec![six]).unwrap(); assert_eq!(r.meta["channels"], 1);
    let j = |x: f64, g: f64| { let mut r = run("media.audio_edit", json!({ "mode": "join", "crossfade": x, "gap": g }), vec![fx("tone_gap.wav"), fx("tone.mp3"), lr()]).unwrap(); (r.meta["duration"].as_f64().unwrap(), wave(r.files.remove(0))) };
    let (d, w) = j(0.0, 0.0); near(d, 7.0, 0.05); near(hz(&w, 4.0), 440.0, 6.0); near(hz(&w, 2.3), 660.0, 6.0); near(j(0.5, 0.0).0, 6.0, 0.05); let (d, w) = j(0.5, 1.0); near(d, 9.0, 0.05); assert!(w[(3.5 * 44100.0) as usize] == 0.0); near(j(10.0, 0.0).0, 3.0, 0.05);
    assert!(run("media.audio_edit", json!({ "mode": "join" }), vec![lr()]).is_err());
}
#[test] fn made_sounds() {
    let g = |p: Value| { let mut r = run("media.audio_make", p, vec![]).unwrap(); (r.meta.clone(), wave(r.files.remove(0))) };
    for w in ["sine", "square", "sawtooth", "triangle"] { let (m, s) = g(json!({ "kind": "tone", "wave": w, "freq": 1000, "volume": 0.5, "seconds": 1 })); near(m["duration"].as_f64().unwrap(), 1.0, 1e-6); near(hz(&s, 0.4), 1000.0, 6.0); let top = s.iter().fold(0f32, |a, v| a.max(v.abs())); assert!(top > 0.3 && top <= 0.402, "{w} {top}"); }
    let (_, s) = g(json!({ "kind": "sweep", "freq": 200, "to": 2000, "curve": "lin", "seconds": 2, "wave": "square" })); near(hz(&s, 0.9), 1100.0, 30.0);
    for c in ["white", "pink", "brown"] { let (_, s) = g(json!({ "kind": "noise", "color": c, "volume": 0.5, "seconds": 2 })); let rms = (s.iter().map(|v| v * v).sum::<f32>() / s.len() as f32).sqrt(); assert!(rms > 0.01 && rms < 0.4, "{c} {rms}"); }
    let (m, _) = g(json!({ "kind": "dtmf", "keys": "12#", "tone_ms": 100, "gap_ms": 100 })); near(m["duration"].as_f64().unwrap(), 0.6, 1e-6); let (m, _) = g(json!({ "kind": "binaural", "noise": 0.5, "format": "mp3" })); assert_eq!(m["channels"], 2);
    for p in [json!({ "kind": "tone", "freq": -1 }), json!({ "kind": "tone", "seconds": 1e9 }), json!({ "kind": "dtmf", "keys": "x" })] { assert!(run("media.audio_make", p, vec![]).is_err()); }
}
#[test] fn probe_reads_the_facts() {
    let m = run("media.probe", json!({}), vec![fx("clip.mp4")]).unwrap().meta; assert_eq!((m["w"].as_u64(), m["h"].as_u64()), (Some(320), Some(240))); assert_eq!(m["video"]["codec"], "h264"); assert_eq!(m["audio"]["rate"], 44100); near(m["video"]["fps"].as_f64().unwrap(), 25.0, 0.01); near(m["duration"].as_f64().unwrap(), 3.0, 0.01);
    // Turned sideways, with pixels that are not square, and the description at the end of the file, sent as a start and an end.
    let v = make("-f lavfi -i testsrc=s=720x576:d=4:r=25 -vf setsar=16/15 -c:v libx264 -pix_fmt yuv420p -g 1 -crf 1 big.mp4").bytes().unwrap(); let n = v.len(); let cut = 300_000; let m = run("media.probe", json!({ "size": n, "offsets": [0, n - cut] }), vec![Input::mem("big.mp4", v[..cut].to_vec()), Input::mem("", v[n - cut..].to_vec())]).unwrap().meta; assert_eq!((m["w"].as_u64(), m["h"].as_u64()), (Some(768), Some(576)));
}
#[test] fn frames_are_the_ones_on_screen() {
    // Frame k of this clip is a flat grey of level 16 + 2k, so the picture says which frame it is.
    let v = || make("-f lavfi -i color=black:s=64x48:r=25:d=4 -vf geq=lum='16+2*N':cb=128:cr=128 -c:v libx264 -qp 0 -g 60 grey.mp4");
    let which = |f: OutFile| { let d = Ctx::test().temp_dir().unwrap(); let p = d.path().join("a.png"); std::fs::write(&p, bytes(f)).unwrap(); let o = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(&p).args(["-f", "rawvideo", "-pix_fmt", "rgb24", "-"]).output().unwrap().stdout; (o[0] as f64 * 219.0 / 255.0 / 2.0).round() as u32 };
    for times in [vec![0.0, 0.5, 1.99, 2.0, 3.97, 9.0], (0..40).map(|i| i as f64 * 0.1).collect::<Vec<_>>(), vec![0.01, 0.3, 0.31, 0.32, 0.7, 1.1, 1.13, 1.5, 1.51, 3.2]] {
        let r = run("media.frames", json!({ "times": times, "format": "png" }), vec![v()]).unwrap(); assert_eq!(r.files.len(), times.len());
        for (t, f) in times.iter().zip(r.files) { let want = ((t.min(3.99) + 1e-6) * 25.0).floor() as u32; assert_eq!(which(f), want, "at {t} s"); }
    }
    let r = run("media.frames", json!({ "times": [0.5, 1.5, 1.5], "names": ["a.jpg", "b.jpg", "b.jpg"], "zip": true, "thumbs": 2 }), vec![fx("clip.mp4")]).unwrap(); assert_eq!(r.files.len(), 3); assert_eq!(r.files[0].mime, "application/zip");
}
#[test] fn cancel_stops_ffmpeg() {
    let v = make("-f lavfi -i testsrc=s=1280x720:d=30:r=30 -c:v libx264 -preset ultrafast long.mp4"); let c = Ctx::test(); let j = c.job.clone(); let t = std::time::Instant::now(); std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(700)); j.cancel(); });
    let e = ff::op(&c, json!({ "args": ["-i", "in.mp4", "-c:v", "libx265", "-preset", "slow", "out.mp4"], "outputs": ["out.mp4"] }), vec![Input { name: "in.mp4".into(), ..v }]).err().unwrap(); assert_eq!(e.code, Some("cancelled")); assert!(t.elapsed().as_secs() < 6);
}
#[test] fn two_passes_meet_a_size() {
    let v = make("-f lavfi -i testsrc2=s=640x360:d=8:r=30 -c:v libx264 -crf 10 v.mp4"); let r = run("media.ffmpeg", json!({ "args": ["-i", "in.mp4", "-c:v", "libx264", "-preset", "veryfast", "-b:v", "500k", "out.mp4"], "outputs": ["out.mp4"], "passes": 2 }), vec![Input { name: "in.mp4".into(), ..v }]).unwrap(); let n = bytes(r.files.into_iter().next().unwrap()).len() as f64; near(n, 500_000.0, 60_000.0);
}
