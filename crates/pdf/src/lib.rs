//! PDF page work, stamps, passwords, compression and repair.
//!
//! For other crates: [`doc::open`] reads almost any PDF, [`doc::Pdf`] gives its pages and geometry, [`font::Font`] writes
//! embedded Unicode text, [`save::save`] writes compact files.
use og_core::Op;

pub mod compress;
pub mod copy;
pub mod doc;
pub mod font;
pub mod pages;
pub mod repair;
pub mod salvage;
pub mod save;
pub mod secure;
pub mod stamp;

pub const OPS: &[Op] = &[
    ("pdf.info", pages::info), ("pdf.merge", pages::merge), ("pdf.split", pages::split), ("pdf.extract", pages::extract), ("pdf.delete", pages::delete), ("pdf.rotate", pages::rotate), ("pdf.duplicate", pages::duplicate),
    ("pdf.reverse", pages::reverse), ("pdf.oddeven", pages::oddeven), ("pdf.frontback", pages::frontback), ("pdf.nup", pages::nup), ("pdf.booklet", pages::booklet), ("pdf.crop", pages::crop), ("pdf.resize", pages::resize), ("pdf.margins", pages::margins),
    ("pdf.from_pictures", pages::from_pictures), ("pdf.stamp", stamp::stamp), ("pdf.compress", compress::compress), ("pdf.protect", secure::protect), ("pdf.unlock", secure::unlock), ("pdf.password", secure::change), ("pdf.restrict", secure::restrict), ("pdf.repair", repair::repair),
];
