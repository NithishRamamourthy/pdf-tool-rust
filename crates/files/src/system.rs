//! What this computer is: installed fonts, system facts, and its addresses on the local network.
use og_core::*;
use std::collections::BTreeMap;
use std::net::IpAddr;
use sysinfo::{CpuRefreshKind, MemoryRefreshKind, Networks, RefreshKind, System};

/// The font families installed here, by name, each with its styles.
pub fn fonts(ctx: &Ctx, _: Value, _: Vec<Input>) -> Result<Reply> {
    let mut db = fontdb::Database::new(); ctx.progress(0.1, "Reading installed fonts"); db.load_system_fonts(); let mut all: BTreeMap<String, (bool, Vec<(u16, bool)>)> = BTreeMap::new();
    for f in db.faces() { let Some((name, _)) = f.families.first() else { continue }; let name = name.trim(); if name.is_empty() || name.starts_with('.') { continue; } let e = all.entry(name.to_string()).or_default(); e.0 |= f.monospaced; let s = (f.weight.0, f.style != fontdb::Style::Normal); if !e.1.contains(&s) { e.1.push(s); } }
    let mut v: Vec<_> = all.into_iter().collect(); v.sort_by_key(|(n, _)| n.to_lowercase());
    Ok(Reply::meta(json!(v.into_iter().map(|(n, (m, mut s))| { s.sort(); json!({ "family": n, "mono": m, "styles": s.len() }) }).collect::<Vec<_>>())))
}
pub fn info(_: &Ctx, _: Value, _: Vec<Input>) -> Result<Reply> {
    let s = System::new_with_specifics(RefreshKind::nothing().with_cpu(CpuRefreshKind::nothing().with_frequency()).with_memory(MemoryRefreshKind::nothing().with_ram())).map_err(|_| Error::new("This computer's details could not be read."))?;
    let cpu = s.cpus().first(); let text = |r: Option<String>| r.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    Ok(Reply::meta(json!({ "os": text(System::long_os_version().ok()).or(text(System::name().ok())), "version": text(System::os_version().ok()), "kernel": text(System::kernel_version().ok()), "arch": System::cpu_arch(), "name": text(System::host_name().ok()),
        "cpu": text(cpu.map(|c| c.brand().to_string())), "mhz": cpu.map(|c| c.frequency()).filter(|f| *f > 0), "cores": System::physical_core_count().ok(), "threads": s.cpus().len(), "memory": s.total_memory(), "free": s.available_memory(), "uptime": System::uptime().ok() })))
}
/// The addresses other computers on the same network can reach this one at.
pub fn addresses(_: &Ctx, _: Value, _: Vec<Input>) -> Result<Reply> {
    let mut v: Vec<String> = vec![];
    let Ok(nets) = Networks::new_with_refreshed_list() else { return Ok(Reply::meta(json!([]))) };
    for (_, n) in &nets { for ip in n.ip_networks() { let ok = match ip.addr { IpAddr::V4(a) => !(a.is_loopback() || a.is_link_local() || a.is_unspecified() || a.is_multicast()), IpAddr::V6(a) => (a.segments()[0] & 0xfe00) == 0xfc00 }; let s = ip.addr.to_string(); if ok && !v.contains(&s) { v.push(s); } } }
    v.sort_by_key(|a| a.contains(':')); Ok(Reply::meta(json!(v)))
}
