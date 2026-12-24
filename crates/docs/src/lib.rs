//! Making PDFs from documents and pictures, and turning PDFs into Office files and e-books.
#[cfg(test)] mod tests;
mod biz; mod blocks; mod docx; mod dom; mod ebook; mod fonts; mod layout; mod make; mod office; mod pack; mod pdfout; mod pics; mod text; mod tiffio;
use og_core::*;
use serde::Deserialize;

pub const OPS: &[Op] = &[
    ("docs.to_pdf", to_pdf), ("docs.images_to_pdf", make::images_to_pdf), ("docs.tiff_to_pdf", make::tiff_to_pdf), ("docs.slides_to_pdf", make::slides_to_pdf),
    ("docs.pages_to_tiff", make::pages_to_tiff), ("docs.pages_zip", make::pages_zip), ("docs.recolour", make::recolour),
    ("docs.build_docx", office::docx), ("docs.build_pptx", office::pptx), ("docs.build_xlsx", office::xlsx), ("docs.build_csv", office::csv), ("docs.build_epub", office::epub),
    ("docs.gst_invoice", biz::invoice), ("docs.receipt", biz::receipt),
];

/// Days since 1970 as year, month, day.
pub(crate) fn civil(days: i64) -> (i64, i64, i64) { let z = days + 719468; let era = z.div_euclid(146097); let doe = z.rem_euclid(146097); let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365; let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); let mp = (5 * doy + 2) / 153; let m = if mp < 10 { mp + 3 } else { mp - 9 }; (yoe + era * 400 + (m <= 2) as i64, m, doy - (153 * mp + 2) / 5 + 1) }

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToPdf { #[serde(default)] kind: String, #[serde(flatten)] o: layout::Opts, #[serde(default)] keep: bool, #[serde(default = "yes")] titles: bool, #[serde(default = "yes")] cover: bool }
fn yes() -> bool { true }
/// A document as a PDF. Input 1 is the document; for text, input 2 can be a font. `kind`: html, markdown, text, word, csv, ebook.
fn to_pdf(ctx: &Ctx, v: Value, files: Vec<Input>) -> Result<Reply> {
    let ToPdf { kind, mut o, keep, titles, cover } = params(v)?; let mut it = files.into_iter(); let f = it.next().ok_or("Add a file first.")?; let own = it.next().map(|f| f.bytes()).transpose()?; ctx.progress(0.02, "Reading…");
    let stem = f.stem(); let bytes = f.bytes()?; let mut missed = 0;
    let blocks = match kind.as_str() {
        "html" => { let t = text::decode(&bytes); if dom::too_deep(&t) { bail!("This page has tens of thousands of tags inside each other, so it looks damaged. Nothing was made."); } blocks::from_html(&t) } "markdown" => blocks::from_markdown(&text::decode(&bytes)), "text" => { let mono = o.family == "mono"; o.no_code_bg = true; blocks::from_text(&text::decode(&bytes), keep, mono) }
        "word" => { let (b, title, m) = docx::read(bytes)?; missed = m; if !title.trim().is_empty() { o.title = title; } b }
        "csv" => text::csv_blocks(&bytes, titles.then_some(stem.as_str()))?,
        "ebook" => { let b = if bytes.starts_with(b"PK") { ebook::epub(bytes, cover)? } else { ebook::mobi(&bytes)? }; if !b.title.is_empty() { o.title = b.title; } o.author = b.author; b.blocks }
        k => bail!("This build can't turn \"{k}\" into a PDF."),
    };
    if blocks.is_empty() { bail!("There is nothing in there to put on a page."); }
    let (pdf, pages) = layout::make(ctx, blocks, &o, own)?; Ok(Reply::file(OutFile::pdf(format!("{}.pdf", if stem.is_empty() { "document" } else { &stem }), pdf)).with(json!({ "pages": pages, "title": o.title, "missed": missed })))
}
