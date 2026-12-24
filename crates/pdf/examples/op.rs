//! Run one operation from a terminal: cargo run -p og-pdf --example op -- pdf.rotate '{"deg":90}' /tmp/out in.pdf
use og_core::{Ctx, Data, Input};
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect(); let f = og_pdf::OPS.iter().find(|o| o.0 == a[0]).expect("no such operation").1; std::fs::create_dir_all(&a[2]).unwrap();
    let inputs = a[3..].iter().map(|p| Input::mem(std::path::Path::new(p).file_name().unwrap().to_string_lossy(), std::fs::read(p).unwrap())).collect(); let t = std::time::Instant::now();
    match f(&Ctx::test(), serde_json::from_str(&a[1]).unwrap(), inputs) { Ok(r) => { println!("{} ({:?})", r.meta, t.elapsed()); for f in r.files { if let Data::Mem(b) = f.data { let p = std::path::Path::new(&a[2]).join(&f.name); println!("{} {}", p.display(), b.len()); std::fs::write(p, b).unwrap(); } } } Err(e) => { println!("ERROR {:?} {}", e.code, e.msg); std::process::exit(1) } }
}
