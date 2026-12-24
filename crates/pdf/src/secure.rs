//! Passwords and permissions. New locks are always AES-256 (revision 6); older kinds can be opened.
use crate::{doc::*, pages::one, save::{random, save_with, Lock, Opts}};
use lopdf::Permissions as Perm;
use og_core::{bail, Ctx, Error, Input, OutFile, Reply, Result, Value};

/// print: full, low, none. modify: all, annotate, form, assembly, none. extract: y, n. Same meaning as the original's qpdf switches.
fn allowed(p: &P) -> Perm {
    let mut a = Perm::all(); match p.str("print") { "low" => a.remove(Perm::PRINTABLE_IN_HIGH_QUALITY), "none" => a.remove(Perm::PRINTABLE | Perm::PRINTABLE_IN_HIGH_QUALITY), _ => {} }
    match p.str("modify") { "annotate" => a.remove(Perm::MODIFIABLE), "form" => a.remove(Perm::MODIFIABLE | Perm::ANNOTABLE), "assembly" => a.remove(Perm::MODIFIABLE | Perm::ANNOTABLE | Perm::FILLABLE), "none" => a.remove(Perm::MODIFIABLE | Perm::ANNOTABLE | Perm::FILLABLE | Perm::ASSEMBLABLE), _ => {} }
    if p.str("extract") == "n" { a.remove(Perm::COPYABLE) } a | Perm::COPYABLE_FOR_ACCESSIBILITY
}
fn lock(mut d: Pdf, user: &str, owner: &str, allowed: Perm) -> Result<Vec<u8>> {
    if user.len() > 127 || owner.len() > 127 { bail!("That password is too long for a PDF. Use 127 characters or fewer."); }
    // Whoever knows the owner password has every right, so limits need one that is not simply the opening password.
    let owner = if !owner.is_empty() { owner.to_string() } else if allowed == Perm::all() { user.to_string() } else { random(16)?.iter().map(|b| format!("{b:02x}")).collect() }; d.plant(); save_with(d.doc, Opts { lock: Some(&Lock { user: user.into(), owner, allowed }), linear: false })
}
fn done(name: String, what: &str, b: Vec<u8>) -> Result<Reply> { Ok(Reply::file(OutFile::pdf(format!("{name}-{what}.pdf"), b))) }
/// Params: user, owner, print, modify, extract, and `password` when the file already has one.
pub fn protect(_: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); let (user, owner) = (p.str("user"), p.str("owner")); if user.is_empty() && owner.is_empty() { bail!("Type a password."); } let (n, b) = one(inputs)?; done(n, "protected", lock(open_with(&b, Some(p.str("password")))?, user, owner, allowed(&p))?) }
/// Params: owner, print, modify, extract. The file still opens without a password.
pub fn restrict(_: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); if p.str("owner").is_empty() { bail!("Type an owner password."); } let (n, b) = one(inputs)?; let d = open_with(&b, None).map_err(|e| if e.code == Some("password") { Error::coded("password", "This PDF needs a password to open. Unlock it first with the Unlock PDF tool, then set the limits.") } else { e })?; done(n, "restricted", lock(d, "", p.str("owner"), allowed(&p))?) }
/// Params: password.
pub fn unlock(_: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); let (n, b) = one(inputs)?; done(n, "unlocked", open_with(&b, Some(p.str("password")))?.save()?) }
/// Params: password (the current one), user, owner, remove.
pub fn change(_: &Ctx, v: Value, inputs: Vec<Input>) -> Result<Reply> { let p = P(v); let (user, owner) = (p.str("user"), p.str("owner")); if !p.on("remove") && user.is_empty() && owner.is_empty() { bail!("Type a password."); } let (n, b) = one(inputs)?; let d = open_with(&b, Some(p.str("password")))?; if p.on("remove") { done(n, "unlocked", d.save()?) } else { done(n, "new-password", lock(d, user, owner, Perm::all())?) } }
