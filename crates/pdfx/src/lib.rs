//! Looking inside PDFs, drawing pages to pictures, privacy checks, editing and redaction.
use og_core::Op;
mod doc;
mod edit;
mod forms;
mod info;
mod organise;
mod pix;
mod privacy;
mod render;
#[cfg(test)]
mod tests;
mod text;
mod view;
mod watermark;

pub const OPS: &[Op] = &[
    ("pdfx.facts", info::facts), ("pdfx.meta", info::meta), ("pdfx.set_meta", info::set_meta), ("pdfx.strip_meta", info::strip_meta), ("pdfx.sizes", info::sizes), ("pdfx.structure", info::structure),
    ("pdfx.page_sizes", info::page_sizes), ("pdfx.fonts", info::fonts), ("pdfx.colours", info::colours), ("pdfx.attachments", info::attachments),
    ("pdfx.render", view::render), ("pdfx.encode", view::encode), ("pdfx.pictures", view::pictures), ("pdfx.zip", view::zip),
    ("pdfx.scan", privacy::scan), ("pdfx.clean", privacy::clean), ("pdfx.redcheck", privacy::redcheck), ("pdfx.mark", privacy::mark), ("pdfx.trace", privacy::trace),
    ("pdfx.edit", edit::edit), ("pdfx.redact", edit::redact), ("pdfx.organise", organise::organise), ("pdfx.form_fields", forms::list), ("pdfx.flatten", forms::flatten), ("pdfx.unwatermark", watermark::remove),
];
