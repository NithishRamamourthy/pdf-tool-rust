//! The HTTP client: one request, exactly as typed. The only operation in the app that uses the network, and only when Send is pressed.
use crate::util::*;
use og_core::*;
use serde::Deserialize;
use std::io::Read;
use std::sync::Arc;
use std::time::{Duration, Instant};
use ureq::{http, tls::{RootCerts, TlsConfig, TlsProvider}, Agent, ResponseExt};

#[derive(Deserialize)]
struct Params { method: String, url: String, #[serde(default)] headers: Vec<(String, String)>, #[serde(default = "yes")] redirects: bool, #[serde(default)] timeout: f64, #[serde(default)] max: u64 }
fn yes() -> bool { true }

fn plain(e: ureq::Error, secs: f64) -> Error {
    use ureq::Error as E; let slow = || format!("There was no complete answer within {secs} second{}.", if secs == 1.0 { "" } else { "s" }); let nowhere = || String::from("That server name could not be found. Check the address and that this computer is online.");
    let io = |k: std::io::ErrorKind, m: String| match k { std::io::ErrorKind::ConnectionRefused => "Nothing is answering at that address. Check the address and port, and that the server is running.".into(), std::io::ErrorKind::ConnectionReset | std::io::ErrorKind::ConnectionAborted | std::io::ErrorKind::UnexpectedEof => "The server closed the connection before it finished answering.".into(), std::io::ErrorKind::TimedOut => slow(), _ if m.contains("lookup address") || m.contains("os error 1100") => nowhere(), _ => format!("The connection failed: {m}.") };
    Error::new(match e {
        E::HostNotFound => nowhere(), E::Timeout(_) => slow(), E::ConnectionFailed => "Could not connect to that server. Check the address and that this computer is online.".into(),
        E::Io(e) => io(e.kind(), e.to_string()), E::TooManyRedirects => "The server kept sending the request on to other addresses, so it was stopped after 20.".into(), E::RedirectFailed => "The server sent the request on to another address, but this kind of request cannot be sent again.".into(),
        E::Rustls(rustls::Error::InvalidCertificate(c)) => format!("The server's security certificate could not be trusted ({c:?}), so nothing was sent."), E::Tls(m) => format!("A secure connection could not be made: {m}."), E::Rustls(e) => format!("A secure connection could not be made: {e}."),
        E::BadUri(_) => "That is not a web address this tool can use. It should start with http:// or https://.".into(), e => format!("The request failed: {e}.") })
}
fn error_of(e: std::io::Error, secs: f64) -> Error { match e.get_ref().is_some_and(|x| x.is::<ureq::Error>()) { true => plain(*e.into_inner().unwrap().downcast::<ureq::Error>().unwrap(), secs), false => plain(ureq::Error::Io(e), secs) } }

/// Settings: `method`, `url`, `headers` (pairs), `redirects`, `timeout` in seconds, `max` bytes to read. The body, if any, is the input file.
pub fn send(ctx: &Ctx, p: Value, files: Vec<Input>) -> Result<Reply> {
    let p: Params = params(p)?; let url = p.url.trim(); let low = url.to_ascii_lowercase();
    if !low.starts_with("http://") && !low.starts_with("https://") { bail!("The address should start with http:// or https://."); }
    let secs = if p.timeout > 0.0 { p.timeout.min(3600.0) } else { 30.0 }; let max = if p.max > 0 { p.max } else { 50 << 20 };
    let method = http::Method::from_bytes(p.method.trim().as_bytes()).map_err(|_| Error::new(format!("\"{}\" is not a request method.", p.method)))?;
    let mut rq = http::Request::builder().method(method.clone()).uri(url.split('#').next().unwrap());
    for (k, v) in &p.headers { let (k, v) = (k.trim(), v.trim()); if k.is_empty() { continue; } if http::HeaderName::from_bytes(k.as_bytes()).is_err() { bail!("\"{k}\" is not a header name. Write one header per line, like Accept: text/html."); } let Ok(v) = http::HeaderValue::from_bytes(v.as_bytes()) else { bail!("The value of the \"{k}\" header holds a character that is not allowed.") };
        // The length is counted from the body itself, and a wrong one would leave the server waiting.
        if !k.eq_ignore_ascii_case("content-length") { rq = rq.header(k, v); } }
    let body = match files.into_iter().next() { Some(f) => f.bytes()?, None => vec![] };
    let rq = rq.body(body).map_err(|_| Error::new("That web address is not written correctly. Check it for spaces and odd characters."))?;
    if rq.uri().host().is_none_or(str::is_empty) { bail!("The address has no server name in it."); }
    #[allow(deprecated)] // ring lacks post-quantum key exchange, which no server requires. The alternative needs NASM or CMake to build on Windows.
    let ring = rustls::crypto::ring::default_provider();
    let tls = TlsConfig::builder().provider(TlsProvider::Rustls).root_certs(RootCerts::PlatformVerifier).unversioned_rustls_crypto_provider(Arc::new(ring)).build();
    let local = rq.uri().host().is_some_and(|h| h == "localhost" || h.ends_with(".localhost") || h.trim_matches(['[', ']']).parse::<std::net::IpAddr>().is_ok_and(|a| a.is_loopback()));
    let agent = Agent::config_builder().http_status_as_error(false).allow_non_standard_methods(true).max_redirects(if p.redirects { 20 } else { 0 }).max_redirects_will_error(p.redirects).save_redirect_history(true).timeout_global(Some(Duration::from_secs_f64(secs))).user_agent(concat!("Offgrid/", env!("CARGO_PKG_VERSION"))).tls_config(tls);
    // Like browsers, never send requests for this computer itself through a proxy.
    let agent: Agent = if local { agent.proxy(None) } else { agent }.build().new_agent();
    ctx.check()?; ctx.progress(0.0, "Sending"); let t0 = Instant::now();
    let has = !rq.body().is_empty(); let rs = if has { agent.run(rq) } else { let (h, _) = rq.into_parts(); agent.run(http::Request::from_parts(h, ())) }.map_err(|e| plain(e, secs))?;
    let first = t0.elapsed(); let status = rs.status(); let hops: Vec<String> = rs.get_redirect_history().map(|h| h.iter().map(|u| u.to_string()).collect()).unwrap_or_default(); let last = rs.get_uri().to_string();
    let headers: Vec<(String, String)> = rs.headers().iter().map(|(k, v)| (k.to_string(), String::from_utf8_lossy(v.as_bytes()).into_owned())).collect(); let mime = rs.headers().get("content-type").map(|v| String::from_utf8_lossy(v.as_bytes()).into_owned()).unwrap_or_default();
    let mut r = rs.into_body().into_with_config().limit(u64::MAX).reader(); let (mut out, mut n, mut cut) = (Sink::new(ctx, max)?, 0u64, false); let mut buf = vec![0u8; 64 << 10];
    if max <= IN_MEMORY * 4 { out = Sink::Mem(Default::default()); }
    loop { ctx.check()?; let k = r.read(&mut buf).map_err(|e| error_of(e, secs))?; if k == 0 { break; } let k2 = (k as u64).min(max - n) as usize; std::io::Write::write_all(&mut out, &buf[..k2]).map_err(disk)?; n += k2 as u64; ctx.progress(0.5, format!("Received {}", human(n))); if k2 < k { cut = true; break; } }
    Ok(Reply::file(OutFile { name: "response".into(), mime: mime.clone(), data: out.finish()? }).with(json!({ "status": status.as_u16(), "statusText": status.canonical_reason().unwrap_or(""), "headers": headers, "type": mime, "ms": t0.elapsed().as_secs_f64() * 1000.0, "firstMs": first.as_secs_f64() * 1000.0, "url": last, "hops": hops, "cut": cut, "size": n })))
}
