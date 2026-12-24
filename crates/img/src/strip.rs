//! Taking hidden data out of a file without touching the picture itself.
//! The colour profile stays, because without it the colours would change.

/// None when this kind of file (or this file) can't be cleaned this way.
pub fn strip(b: &[u8], fmt: &str) -> Option<Vec<u8>> { match fmt { "jpeg" => jpeg(b), "png" => png(b), "webp" => webp(b), "gif" => gif(b), _ => None } }

fn jpeg(b: &[u8]) -> Option<Vec<u8>> {
    let mut o = vec![0xff, 0xd8]; let mut i = 2;
    loop {
        while *b.get(i)? != 0xff { i += 1; } while *b.get(i)? == 0xff { i += 1; } let m = b[i]; i += 1; // marker
        match m { 0xd9 => { o.extend([0xff, 0xd9]); return Some(o); } 0x01 | 0xd0..=0xd7 => { continue; } _ => {} }
        let n = u16::from_be_bytes([*b.get(i)?, *b.get(i + 1)?]) as usize; let seg = b.get(i..i + n)?; if n < 2 { return None; } i += n; let body = &seg[2..];
        let keep = match m { 0xe0 => body.starts_with(b"JFIF\0"), 0xe2 => body.starts_with(b"ICC_PROFILE\0"), 0xee => body.starts_with(b"Adobe"), 0xe1..=0xef | 0xfe => false, _ => true };
        if keep { o.extend([0xff, m]); if m == 0xe0 && body.len() >= 14 { o.extend([0, 16]); o.extend(&body[..12]); o.extend([0, 0]); } else { o.extend(seg); } } // JFIF without its thumbnail
        if m == 0xda { let s = i; loop { let p = i + b.get(i..)?.iter().position(|v| *v == 0xff)?; match *b.get(p + 1)? { 0 | 0xd0..=0xd7 => i = p + 2, 0xff => i = p + 1, _ => { o.extend(&b[s..p]); i = p; break; } } } } // picture data up to the next marker
    }
}
fn png(b: &[u8]) -> Option<Vec<u8>> {
    const KEEP: [&[u8; 4]; 19] = [b"IHDR", b"PLTE", b"IDAT", b"IEND", b"tRNS", b"gAMA", b"cHRM", b"sRGB", b"iCCP", b"cICP", b"mDCV", b"cLLI", b"sBIT", b"bKGD", b"pHYs", b"acTL", b"fcTL", b"fdAT", b"hIST"];
    let mut o = b.get(..8)?.to_vec(); let mut i = 8; loop { let n = u32::from_be_bytes(b.get(i..i + 4)?.try_into().ok()?) as usize; let t: &[u8; 4] = b.get(i + 4..i + 8)?.try_into().ok()?; let end = i.checked_add(12)?.checked_add(n)?; let c = b.get(i..end)?; if KEEP.contains(&t) { o.extend(c); } i = end; if t == b"IEND" { return Some(o); } }
}
fn webp(b: &[u8]) -> Option<Vec<u8>> {
    let mut o = b.get(..12)?.to_vec(); let end = (8 + u32::from_le_bytes(b[4..8].try_into().ok()?) as usize).min(b.len()); let mut i = 12; let mut seen = false;
    while i + 8 <= end { let n = u32::from_le_bytes(b[i + 4..i + 8].try_into().ok()?) as usize; let next = i.checked_add(8)?.checked_add(n)?; let c = b.get(i..next)?; match &c[..4] { b"VP8X" => { let s = o.len(); o.extend(c); *o.get_mut(s + 8)? &= !0x0c; } b"ICCP" | b"ANIM" | b"ANMF" | b"ALPH" | b"VP8 " | b"VP8L" => { seen |= &c[..3] == b"VP8" || &c[..4] == b"ANMF"; o.extend(c); } _ => { i = next + (n & 1); continue; } } if n & 1 == 1 { o.push(0); } i = next + (n & 1); }
    if !seen { return None; } let n = (o.len() - 8) as u32; o[4..8].copy_from_slice(&n.to_le_bytes()); Some(o)
}
fn gif(b: &[u8]) -> Option<Vec<u8>> {
    let table = |f: u8| if f & 0x80 != 0 { 3usize << ((f & 7) + 1) } else { 0 }; let blocks = |mut i: usize| -> Option<usize> { loop { let n = *b.get(i)? as usize; i += 1 + n; if n == 0 { return Some(i); } } };
    let mut i = 13 + table(*b.get(10)?); let mut o = b.get(..i)?.to_vec();
    loop { let s = i; match *b.get(i)? { 0x3b => { o.push(0x3b); return Some(o); }
        0x21 => { let l = *b.get(i + 1)?; i = blocks(i + 2)?; let keep = match l { 0xf9 | 0x01 => true, 0xff => { let id = b.get(s + 3..s + 14)?; id == b"NETSCAPE2.0" || id == b"ANIMEXTS1.0" || id == b"ICCRGBG1012" } _ => false }; if keep { o.extend(&b[s..i]); } }
        0x2c => { let f = *b.get(i + 9)?; i = blocks(i + 10 + table(f) + 1)?; o.extend(&b[s..i]); }
        _ => return None } }
}
