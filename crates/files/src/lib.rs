//! File work: ZIP and other archives, hashes, encryption, key pairs, duplicates, the HTTP client, installed fonts and system facts.
use og_core::Op;
mod archive;
mod crypt;
mod hash;
mod http_client;
mod keys;
mod pack;
mod sheet;
mod system;
mod util;

pub const OPS: &[Op] = &[
    ("files.zip", pack::zip),
    ("files.pack", pack::pack),
    ("files.arc_open", archive::open),
    ("files.arc_read", archive::read),
    ("files.arc_zip", archive::rezip),
    ("files.arc_close", archive::close),
    ("files.hash", hash::hash),
    ("files.hash_part", hash::part),
    ("files.compare", hash::compare),
    ("files.encrypt", crypt::encrypt),
    ("files.decrypt", crypt::decrypt),
    ("files.keypair", keys::keypair),
    ("files.ssh_key", keys::ssh),
    ("files.http", http_client::send),
    ("files.fonts", system::fonts),
    ("files.system", system::info),
    ("files.addresses", system::addresses),
    ("files.xlsx", sheet::write),
];
