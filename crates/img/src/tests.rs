use super::*;
use std::path::PathBuf;
fn file(p: &str) -> Vec<u8> { let d = PathBuf::from(env!("CARGO_MANIFEST_DIR")); std::fs::read(if p.contains('/') { d.join("../../tests").join(p) } else { d.join("testdata").join(p) }).unwrap() }
fn open(p: &str) -> dec::Pic { dec::decode_bytes(p, &file(p)).unwrap_or_else(|e| panic!("{p}: {e}")) }
fn go(op: OpFn, v: Value, i: Vec<Input>) -> Result<Reply> { op(&Ctx::test(), v, i) }
fn bytes(r: Reply) -> Vec<u8> { match r.files.into_iter().next().unwrap().data { Data::Mem(v) => v, Data::File(p) => std::fs::read(p).unwrap() } }
fn mean(a: &RgbaImage, b: &RgbaImage) -> f64 { assert_eq!(a.dimensions(), b.dimensions()); a.iter().zip(b.iter()).map(|(x, y)| x.abs_diff(*y) as f64).sum::<f64>() / a.len() as f64 }
const PHOTO: &str = "og/fixtures/photo.png";

#[test] fn opens_every_kind() {
    let p = open("rgb.tif").img; for f in ["cmyk.tif", "palette.tif", "pal4.tif", "ycc.tif", "bw.tif", "palette.png", "gray.jpg", "prog.jpg", "x.webp", "clear.gif", "gray16.png"] { match dec::decode_bytes(f, &file(f)) { Ok(o) => assert!(o.img.width() >= 40, "{f}"), Err(e) => panic!("{f}: {}", e.msg) } }
    assert!(mean(&open("prog.jpg").img, &p) < 3.0); for f in ["cmyk.tif", "palette.tif", "pal4.tif", "ycc.tif"] { let m = mean(&open(f).img, &p); assert!(m < 12.0, "{f}: {m}"); }
    for f in ["og/fixtures/photo.png", "og/fixtures/photo.jpg", "og/fixtures/photo.webp", "og/fixtures/photo.bmp", "og/fixtures/anim.gif", "fb/fixtures/pages.tif", "fb/fixtures/fax.tif"] { open(f); }
    let c = open("cmyk.jpg").img; assert!(mean(&c, &p) < 5.0, "CMYK JPEG {}", mean(&c, &p));
    let g = open("gray16.png").img; assert_eq!(g.get_pixel(0, 0).0, [0, 0, 0, 255]); assert_eq!(g.get_pixel(63, 15).0, [255; 4]); assert!(g.get_pixel(32, 7).0[0].abs_diff(122) < 6, "{:?}", g.get_pixel(32, 7));
}
#[test] fn turned_photos_stand_up() {
    let t = open("turned.jpg"); assert!(t.turned); assert_eq!(t.img.dimensions(), (60, 80)); let flat = image::imageops::rotate90(&open("rgb.tif").img); assert!(mean(&t.img, &flat) < 4.0);
    let i = dec::info(Input::mem("turned.jpg", file("turned.jpg"))).unwrap(); assert_eq!((i.w, i.h, i.fmt), (60, 80, "jpeg"));
    // Its hidden data can't just be cut out, or it would lie on its side: it is saved again, upright.
    let r = go(run, json!({ "out": { "fmt": "keep", "keep": ["jpeg"], "strip": true, "q": 0.95 } }), vec![Input::mem("turned.jpg", file("turned.jpg"))]).unwrap(); assert!(r.meta["lossless"].is_null()); let b = bytes(r); assert!(!b.windows(4).any(|w| w == b"Exif")); let o = dec::decode_bytes("", &b).unwrap(); assert!(!o.turned && o.img.dimensions() == (60, 80));
}
#[test] fn wide_colours_come_out_right() { // pure Display P3 green is brighter than sRGB can show; a mid tone must move, not stay
    let icc = moxcms::ColorProfile::new_display_p3().encode().unwrap(); let img = RgbaImage::from_pixel(32, 32, image::Rgba([200, 60, 60, 255])); let mut j = Vec::new(); let mut e = jpeg_encoder::Encoder::new(&mut j, 100); e.set_sampling_factor(jpeg_encoder::SamplingFactor::F_1_1); e.add_icc_profile(&icc).unwrap(); e.encode(&img, 32, 32, jpeg_encoder::ColorType::Rgba).unwrap();
    let p = dec::decode_bytes("p3.jpg", &j).unwrap().img.get_pixel(5, 5).0; assert!(p[0] > 210 && p[1] < 50, "{p:?} should be near 218, 42, 52"); let c = strip::strip(&j, "jpeg").unwrap(); assert!(c.windows(11).any(|w| w == b"ICC_PROFILE")); // the profile stays with a cleaned file
    let srgb = moxcms::ColorProfile::new_srgb().encode().unwrap(); let mut o = Vec::new(); { let mut i = png::Info::with_size(32, 32); i.icc_profile = Some(srgb.into()); i.color_type = png::ColorType::Rgba; i.bit_depth = png::BitDepth::Eight; let e = png::Encoder::with_info(&mut o, i).unwrap(); e.write_header().unwrap().write_image_data(&img).unwrap(); } assert_eq!(dec::decode_bytes("s.png", &o).unwrap().img, img, "sRGB values must not move");
}
#[test] fn bad_files_say_so() {
    for f in ["og/fixtures/photo.png", "og/fixtures/photo.jpg", "og/fixtures/photo.webp", "og/fixtures/photo.bmp", "prog.jpg", "rgb.tif"] { let b = file(f); for cut in [12, 40, b.len() / 2] { match dec::decode_bytes(f, &b[..cut]) { Err(e) => assert!(e.msg.contains("damaged") || e.msg.contains("not a picture"), "{f}: {}", e.msg), Ok(_) => panic!("{f} cut to {cut} bytes opened") } } }
    assert_eq!(dec::decode_bytes("x.txt", b"hello there, not a picture").err().unwrap().code, Some("unsupported")); assert_eq!(dec::decode_bytes("a.avif", &file("og/fixtures/photo.avif")).err().unwrap().code, Some("unsupported"));
    // 60000 × 60000 in the header: refused before any memory is set aside.
    let mut o = Vec::new(); { let mut e = png::Encoder::new(&mut o, 60000, 60000); e.set_color(png::ColorType::Rgba); e.write_header().unwrap().write_chunk(png::chunk::IDAT, &[0x78, 1]).unwrap(); } let e = dec::decode_bytes("huge.png", &o).err().unwrap(); assert!(e.msg.contains("megapixels"), "{}", e.msg);
    let e = go(run, json!({ "steps": [{ "do": "resize", "mode": "width", "w": 90000.0, "upscale": true }], "out": { "fmt": "png" } }), vec![Input::mem("p.png", file(PHOTO))]).err().unwrap(); assert!(e.msg.contains("megapixels"));
    let mut z = 7u64; for f in ["og/fixtures/photo.jpg", "og/fixtures/photo.png", "og/fixtures/anim.gif", "og/fixtures/photo.webp", "cmyk.tif", "og/fixtures/photo.bmp"] { let b = file(f); for _ in 0..40 { let mut c = b.clone(); for _ in 0..6 { z = z.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); let n = c.len(); c[(z >> 33) as usize % n] = z as u8; } let _ = dec::decode_bytes(f, &c); for k in ["jpeg", "png", "webp", "gif"] { strip::strip(&c, k); } let _ = gifs::read(&c, |n, _, _| Ok(n < 50)); } } // never a crash
}
#[test] fn saves_every_kind() {
    let p = open(PHOTO).img; for f in ["png", "jpeg", "webp", "bmp", "tiff", "gif"] { let b = enc::encode(&p, f, 0.9, false).unwrap(); assert_eq!(dec::sniff(&b), f); let o = dec::decode_bytes(f, &b).unwrap().img; let m = mean(&o, &p); assert!(m < match f { "png" | "bmp" | "tiff" => 0.001, "gif" => 4.0, _ => 1.5 }, "{f}: {m}"); }
    let l = enc::encode(&p, "webp", 1.0, false).unwrap(); assert_eq!(dec::decode_bytes("", &l).unwrap().img, p, "WebP at 100% is lossless"); let c = open("og/fixtures/dot-clear.png").img; let j = dec::decode_bytes("", &enc::encode(&c, "jpeg", 0.95, false).unwrap()).unwrap().img; assert!(j.get_pixel(0, 0).0.iter().all(|v| *v > 250), "clear parts become white in a JPG");
    let i = enc::encode(&p, "ico", 1.0, false).unwrap(); assert_eq!((dec::sniff(&i), i[4]), ("ico", 6)); let a = enc::encode(&draw::resize(&p, 160, 120), "avif", 0.8, false).unwrap(); assert_eq!(dec::sniff(&a), "avif"); std::fs::write(std::env::temp_dir().join("og-img-test.avif"), a).unwrap();
}
#[test] fn compressing_hits_the_target_and_never_grows() {
    let b = file("fb/fixtures/desk-photo.jpg"); let r = go(run, json!({ "out": { "fmt": "keep", "keep": ["jpeg"], "small": true, "target": 60000 } }), vec![Input::mem("d.jpg", b.clone())]).unwrap(); assert_eq!(r.meta["missed"], false); let n = bytes(r).len(); assert!(n <= 60000 && n > 30000, "{n}");
    let small = bytes(go(run, json!({ "out": { "fmt": "jpeg", "small": true, "q": 0.3 } }), vec![Input::mem("d.jpg", b)]).unwrap()); let r = go(run, json!({ "out": { "fmt": "keep", "keep": ["jpeg"], "small": true, "q": 1.0 } }), vec![Input::mem("d.jpg", small.clone())]).unwrap(); assert_eq!(r.meta["kept"], true); assert!(bytes(r).len() <= small.len());
    let r = go(run, json!({ "out": { "fmt": "webp", "small": true, "target": 100 } }), vec![Input::mem("p.png", file(PHOTO))]).unwrap(); assert_eq!(r.meta["missed"], true);
}
#[test] fn hidden_data_goes_and_the_picture_stays() {
    for (f, k) in [("og/fixtures/photo.jpg", "jpeg"), ("prog.jpg", "jpeg"), ("cmyk.jpg", "jpeg"), ("og/fixtures/photo.webp", "webp"), (PHOTO, "png"), ("palette.png", "png")] { let b = file(f); let c = strip::strip(&b, k).unwrap(); assert!(!c.windows(4).any(|w| w == b"Exif"), "{f}"); assert_eq!(dec::decode_bytes(f, &c).unwrap().img, dec::decode_bytes(f, &b).unwrap().img, "{f}"); }
    let g = strip::strip(&file("clear.gif"), "gif").unwrap(); assert!(!g.windows(6).any(|w| w == b"secret")); let mut n = 0; gifs::read(&g, |_, _, _| { n += 1; Ok(true) }).unwrap(); assert_eq!(n, 3);
    let w = strip::strip(&file("x.webp"), "webp").unwrap(); assert!(!w.windows(4).any(|x| x == b"EXIF" || x == b"XMP ")); assert!(mean(&dec::decode_bytes("", &w).unwrap().img, &open("rgb.tif").img) < 5.0);
}
#[test] fn gifs_round_trip() {
    let mut fr = vec![]; let f = gifs::read(&file("clear.gif"), |_, i, ms| { fr.push((i.clone(), ms)); Ok(true) }).unwrap(); assert_eq!((f.w, f.h, f.cut), (40, 30, false)); assert_eq!(fr.iter().map(|f| f.1).collect::<Vec<_>>(), [120, 80, 200]); assert_eq!(fr[2].0.get_pixel(4, 13).0[3], 0, "the first dot is gone by frame 3"); assert_eq!(fr[2].0.get_pixel(24, 13).0, [255, 120, 0, 255]);
    let frames: Vec<_> = fr.iter().map(|f| gifs::Frame { img: Cow::Borrowed(&f.0), delay: f.1 }).collect(); let b = gifs::write(&frames, 3, 256, true).unwrap(); let mut k = 0; gifs::read(&b, |i, im, ms| { assert_eq!((im, ms), (&fr[i].0, fr[i].1)); k += 1; Ok(true) }).unwrap(); assert_eq!(k, 3); assert!(b.windows(4).any(|w| w == [3, 1, 3, 0]), "plays 3 times");
    // Pictures that change a little are stored as the part that changed, and still come back whole.
    let a = open(PHOTO).img; let mut c = a.clone(); draw::put(&mut c, &draw::filled(20, 20, Some([255, 0, 0])), 300, 300); let one = gifs::write(&[gifs::Frame { img: Cow::Borrowed(&a), delay: 100 }], 0, 256, true).unwrap().len(); let b = gifs::write(&[gifs::Frame { img: Cow::Borrowed(&a), delay: 100 }, gifs::Frame { img: Cow::Borrowed(&c), delay: 100 }], 0, 256, true).unwrap(); assert!(b.len() < one + 2000); gifs::read(&b, |i, im, _| { assert!(mean(im, [&a, &c][i]) < 4.0); Ok(true) }).unwrap();
    assert!(gifs::read(&file("og/fixtures/photo.png"), |_, _, _| Ok(true)).is_err());
}
#[test] fn icons_have_every_size() {
    let r = go(icons, json!({ "files": [{ "name": "a.ico", "icons": [{ "size": 16 }, { "size": 256, "radius": 20.0, "bg": "#ff0000" }] }, { "name": "x/b.png", "icons": [{ "size": 48, "pad": 10.0, "circle": true }] }], "texts": [{ "name": "r.txt", "text": "hi" }], "zip": "z.zip" }), vec![Input::mem("p.png", file("og/fixtures/logo-white.png"))]).unwrap(); let mut z = zip::ZipArchive::new(std::io::Cursor::new(bytes(r))).unwrap(); assert_eq!(z.file_names().count(), 3);
    let mut b = vec![]; std::io::copy(&mut z.by_name("a.ico").unwrap(), &mut b).unwrap(); assert_eq!((b[4], b[6], b[22]), (2, 16, 0)); assert_eq!(dec::decode_bytes("a.ico", &b).unwrap().img.dimensions(), (256, 256));
}
#[test] fn blur_is_even_and_keeps_its_edges() {
    for s in [1.0, 6.0, 12.0, 45.0] { let f = draw::filled(200, 90, Some([10, 200, 90])); assert_eq!(draw::blur(&f, s), f, "a plain picture stays plain at {s}");
        let mut p = draw::filled(601, 601, Some([0, 0, 0])); draw::put(&mut p, &draw::filled(301, 601, Some([255, 255, 255])), 300, 0); let b = draw::blur(&p, s); let at = |d: f64| b.get_pixel((300.0 + d) as u32, 300).0[0] as f64 / 255.0; for (k, want) in [(-1.0, 0.1587), (1.0, 0.8413), (2.0, 0.977)] { let d = (k * s).round(); assert!((at(d) - want).abs() < 0.035 + 0.2 / s, "σ {s}, {k}σ: {} for {want}", at(d)); } }
}
#[test] fn scans_find_the_page() {
    let mut p = draw::filled(800, 600, Some([60, 40, 30])); draw::put(&mut p, &draw::filled(400, 500, Some([240, 238, 230])), 200, 50); let c = scan::corners(&p); for (a, b) in c.iter().zip([[200.0, 50.0], [600.0, 50.0], [600.0, 550.0], [200.0, 550.0]]) { assert!((a[0] - b[0]).abs() < 4.0 && (a[1] - b[1]).abs() < 4.0, "{c:?}"); }
    let mut o = scan::warp(&p, &c, 0.0); assert!((o.width() as f64 / o.height() as f64 - 0.8).abs() < 0.02); scan::enhance(&mut o, "bw"); assert_eq!(o.get_pixel(200, 200).0, [255; 4]);
    let w = [[0.0, 0.0], [800.0, 0.0], [800.0, 600.0], [0.0, 600.0]]; assert_eq!(scan::corners(&draw::filled(800, 600, Some([9, 9, 9]))), w, "nothing found: the whole photo");
}
#[test] fn pictures_dropped_to_save_memory_are_named() { let e = go(run, json!({ "id": "nope", "out": { "fmt": "png" } }), vec![]).err().unwrap(); assert_eq!((e.code, e.msg.as_str()), (Some("gone"), "nope")); }
