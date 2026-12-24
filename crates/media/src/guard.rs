//! Checks an ffmpeg command that came from a screen. ffmpeg can read and write any file, open network addresses and run scripts,
//! so this lists what is allowed (options, filters, encoders, formats) instead of what is not. File names are only ever the declared inputs and outputs.
use og_core::*;

/// Containers ffmpeg may open. Left out on purpose: anything that points at other files or addresses (hls, dash, concat, sdp, image2) or runs a script (avisynth, vapoursynth).
pub const DEMUXERS: &str = "mov,matroska,avi,flv,live_flv,mpegts,mpeg,mpegvideo,h261,h263,h264,hevc,vvc,m4v,obu,av1,ivf,asf,asf_o,ogg,wav,w64,mp3,aac,flac,aiff,au,caf,amr,amrnb,amrwb,ac3,ac4,eac3,dts,dtshd,truehd,mlp,ape,wv,tta,mpc,mpc8,tak,shorten,gif,apng,webp_anim,rm,dv,mxf,gxf,nut,nsv,oma,voc,qcp,gsm,sox,ircam,loas,wtv,xwma,vc1,vc1test,cavsvideo,dirac,swf,smjpeg,yuv4mpegpipe,mmf,sbc,iff,act,dss,dsf,svag,thp,bink,smk,rl2,roq,ea,dhav,kux,mjpeg,mpjpeg";
const ENCODERS: &[&str] = &["copy", "libx264", "libx265", "libvpx", "libvpx-vp9", "libtheora", "gif", "mjpeg", "png", "libmp3lame", "libvorbis", "libopus", "aac", "flac", "pcm_s16le"];
const FORMATS: &[&str] = &["mp4", "mov", "matroska", "webm", "ogg", "ogv", "gif", "mp3", "ipod", "wav", "flac", "opus", "avi"];
const FILTERS: &[&str] = &["scale", "fps", "split", "asplit", "palettegen", "paletteuse", "crop", "pad", "setsar", "setdar", "transpose", "hflip", "vflip", "setpts", "asetpts", "atempo", "asetrate", "aresample", "volume", "format", "aformat", "null", "anull", "afade", "fade", "trim", "atrim", "yadif", "bwdif", "eq", "hue"];
/// Endings an output may have, with the type the screens get.
pub fn mime(ext: &str) -> Option<&'static str> {
    Some(match ext { "mp4" | "m4v" => "video/mp4", "mov" => "video/quicktime", "mkv" => "video/x-matroska", "webm" => "video/webm", "ogv" => "video/ogg", "avi" => "video/x-msvideo", "gif" => "image/gif", "png" => "image/png", "jpg" => "image/jpeg", "mp3" => "audio/mpeg", "m4a" => "audio/mp4", "wav" => "audio/wav", "ogg" | "opus" => "audio/ogg", "flac" => "audio/flac", _ => return None })
}
/// A plain file name in the job's own folder: letters, digits, `_` and dots, starting with a letter. Windows device names are out.
pub fn name_ok(n: &str) -> bool {
    let stem = n.split('.').next().unwrap_or("").to_ascii_lowercase(); let dev = matches!(stem.as_str(), "con" | "prn" | "aux" | "nul") || (stem.len() == 4 && (stem.starts_with("com") || stem.starts_with("lpt")));
    (1..=60).contains(&n.len()) && !dev && !n.contains("..") && !n.ends_with('.') && n.starts_with(|c: char| c.is_ascii_alphabetic()) && n.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'.')
}
fn ext(n: &str) -> &str { n.rsplit_once('.').map_or("", |(_, e)| e) }
fn refuse<T>(what: &str) -> Result<T> { Err(Error::coded("refused", format!("That ffmpeg setting is not allowed here: {}", what.chars().take(80).collect::<String>()))) }
fn only(v: &str, extra: &str) -> bool { !v.is_empty() && v.len() <= 60 && v.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(c)) }
fn number(v: &str) -> bool { only(v, ".:-") && v.starts_with(|c: char| c.is_ascii_digit() || c == '-') && v.bytes().all(|b| b.is_ascii_digit() || b".:-".contains(&b)) }
fn rate(v: &str) -> bool { number(v.strip_suffix(['k', 'M']).unwrap_or(v)) }

/// Every filter in the graph has to be on the list. Quotes are followed the way ffmpeg does; a backslash is refused, so nothing can be hidden behind an escape.
fn filters(g: &str) -> Result<()> {
    if g.len() > 4000 || g.contains("://") || !g.chars().all(|c| c.is_ascii_alphanumeric() || " _=:.,;[]()*/+-'<>|@".contains(c)) { return refuse(g); }
    let mut parts = vec![String::new()]; let mut quoted = false;
    for c in g.chars() { if c == '\'' { quoted = !quoted; } if !quoted && (c == ',' || c == ';') { parts.push(String::new()); } else { parts.last_mut().unwrap().push(c); } }
    if quoted { return refuse(g); }
    for p in parts {
        let mut p = p.trim(); while let Some(rest) = p.strip_prefix('[') { match rest.split_once(']') { Some((_, r)) => p = r.trim(), None => return refuse(g) } }
        let name = p.split(['=', '@', '[', ' ']).next().unwrap_or(""); if !FILTERS.contains(&name) { return refuse(if name.is_empty() { g } else { name }); }
    }
    Ok(())
}
/// `args` holds only allowed options, inputs from `inputs` and outputs from `outputs`.
pub fn check(args: &[String], inputs: &[String], outputs: &[String]) -> Result<()> {
    for n in inputs { if !name_ok(n) { return refuse(n); } }
    for n in outputs { if !name_ok(n) || mime(ext(n)).is_none() || inputs.contains(n) { return refuse(n); } }
    if args.len() > 200 { return refuse("too many settings"); }
    let mut it = args.iter(); let (mut seen_in, mut seen_out) = (0, 0);
    while let Some(a) = it.next() {
        let Some(opt) = a.strip_prefix('-') else { if !outputs.contains(a) { return refuse(a); } seen_out += 1; continue };
        if matches!(opt, "vn" | "an" | "sn" | "dn" | "shortest" | "noautorotate") { continue; }
        let Some(v) = it.next() else { return refuse(a) };
        let ok = match opt {
            "i" => { seen_in += 1; inputs.contains(v) }
            "vf" | "af" | "filter:v" | "filter:a" | "filter_complex" => { filters(v)?; true }
            "c" | "c:v" | "c:a" | "c:s" => ENCODERS.contains(&v.as_str()),
            "f" => FORMATS.contains(&v.as_str()),
            "ss" | "t" | "to" | "r" | "ac" | "ar" | "crf" | "q:v" | "q:a" | "loop" | "cpu-used" | "row-mt" | "frames:v" | "frames:a" | "threads" | "g" | "tile-columns" | "compression_level" | "auto-alt-ref" | "lag-in-frames" => number(v),
            "b:v" | "b:a" | "maxrate" | "bufsize" => rate(v),
            "preset" | "deadline" | "pix_fmt" | "tag:v" | "tune" | "profile:v" | "avoid_negative_ts" | "fps_mode" | "movflags" | "map_metadata" | "color_primaries" | "color_trc" | "colorspace" | "color_range" => only(v, "_+-"),
            "map" => only(v, ":?-[]"),
            "metadata:s:v" => v == "rotate=0",
            _ => return refuse(a),
        };
        if !ok { return refuse(&format!("{a} {v}")); }
    }
    if seen_in == 0 || seen_out == 0 { return refuse("no input or output"); }
    Ok(())
}
