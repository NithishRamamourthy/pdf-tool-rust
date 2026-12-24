// JWT decoder / verifier, and signer (cfg.mode 'sign').
import { h, field, textarea, input, select, btn, check, kv, err, copy, b64, utf8, debounce, outBox } from '../assets/js/ui.js';
import { hmac } from '../assets/js/hashlib.js';

const SAMPLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6Ik9mZmdyaWQgVXNlciIsImlhdCI6MTc2NTUwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.';
const ALG = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' };
const j64 = s => JSON.parse(utf8.dec(b64.dec(s)));
const enc64 = o => b64.url(utf8.enc(typeof o === 'string' ? o : JSON.stringify(o)));
const when = v => typeof v === 'number' ? `${new Date(v * 1000).toLocaleString()} (${new Date(v * 1000).toISOString()})` : '';

export default function mount(root, ctx) { ctx.cfg.mode === 'sign' ? signer(root) : decoder(root, ctx); }

function decoder(root, ctx) {
  const tok = textarea({ value: SAMPLE, class: 'mono', placeholder: 'Paste a JWT (header.payload.signature)' }); tok.style.minHeight = '110px';
  const secret = input({ placeholder: 'Secret to verify HS256/384/512 signature (optional)' });
  const b64s = check('Secret is Base64', false);
  const out = h('div', { class: 'stack' });
  async function run() {
    out.replaceChildren();
    const t = tok.value.trim().replace(/^Bearer\s+/i, ''); if (!t) return;
    const parts = t.split('.');
    if (parts.length < 2) return out.append(err('A JWT has three parts separated by dots.'));
    let hd, pl; try { hd = j64(parts[0]); pl = j64(parts[1]); } catch (e) { return out.append(err('Could not decode: ' + e.message)); }
    const now = Date.now() / 1000;
    const status = pl.exp ? (pl.exp < now ? ['Expired', 'bad'] : ['Not expired', 'ok']) : ['No expiry (exp) claim', ''];
    const claims = [['Algorithm (alg)', hd.alg], ['Type (typ)', hd.typ], ['Issuer (iss)', pl.iss], ['Subject (sub)', pl.sub], ['Audience (aud)', [].concat(pl.aud ?? []).join(', ')], ['Issued at (iat)', when(pl.iat)], ['Not before (nbf)', when(pl.nbf)], ['Expires (exp)', when(pl.exp)]];
    if (pl.exp) claims.push(['Time left', pl.exp < now ? 'expired ' + ago(now - pl.exp) + ' ago' : ago(pl.exp - now)]);
    let sig = 'Not checked';
    if (secret.value && ALG[hd.alg]) {
      const key = b64s.input.checked ? b64.dec(secret.value) : utf8.enc(secret.value);
      const mac = b64.url(await hmac(ALG[hd.alg], key, utf8.enc(parts[0] + '.' + parts[1])));
      sig = mac === parts[2] ? '✓ Signature valid' : '✗ Signature does not match';
    } else if (secret.value) sig = `Only HMAC (HS*) tokens can be checked here; this one uses ${hd.alg}.`;
    out.append(h('div', { class: 'row' }, h('span', { class: 'badge ' + status[1] }, status[0]), h('span', { class: 'badge ' + (sig.startsWith('✓') ? 'ok' : sig.startsWith('✗') ? 'bad' : '') }, sig)),
      kv(claims.filter(c => c[1])),
      field('Header', outBox(JSON.stringify(hd, null, 2))), field('Payload', outBox(JSON.stringify(pl, null, 2))), field('Signature (Base64URL)', outBox(parts[2] || '(none)')),
      h('div', { class: 'note' }, 'Decoding happens on this device. Anyone can read a JWT payload; only the signature proves who made it.'));
  }
  const deb = debounce(run, 150);
  [tok, secret].forEach(x => x.addEventListener('input', deb)); b64s.input.addEventListener('change', run);
  root.append(field('Token', tok), h('div', { class: 'row' }, field('Secret', secret), b64s), out);
  if (ctx.files?.[0]) ctx.files[0].text().then(t => { tok.value = t; run(); }); else run();
}
const ago = s => { s = Math.round(s); const d = Math.floor(s / 86400), hh = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return [d && d + 'd', hh && hh + 'h', m && m + 'm', !d && !hh && (s % 60) + 's'].filter(Boolean).join(' '); };

function signer(root) {
  const alg = select(Object.keys(ALG), 'HS256');
  const now = Math.floor(Date.now() / 1000);
  const payload = textarea({ class: 'mono', value: JSON.stringify({ sub: 'user-123', name: 'Test User', role: 'admin', iat: now, exp: now + 3600 }, null, 2) }); payload.style.minHeight = '180px';
  const secret = input({ value: 'change-me-to-a-long-random-secret' });
  const out = outBox(''); const msg = h('div');
  async function run() {
    msg.replaceChildren();
    try {
      const p = JSON.parse(payload.value); const hd = { alg: alg.value, typ: 'JWT' };
      const head = enc64(hd) + '.' + enc64(p);
      out.set(head + '.' + b64.url(await hmac(ALG[alg.value], utf8.enc(secret.value), utf8.enc(head))));
    } catch (e) { msg.replaceChildren(err('Payload must be valid JSON: ' + e.message)); }
  }
  const deb = debounce(run, 150); [payload, secret].forEach(x => x.addEventListener('input', deb)); alg.addEventListener('change', run);
  const addExp = mins => { try { const p = JSON.parse(payload.value); const t = Math.floor(Date.now() / 1000); p.iat = t; p.exp = t + mins * 60; payload.value = JSON.stringify(p, null, 2); run(); } catch { } };
  root.append(h('div', { class: 'row' }, field('Algorithm', alg), field('Secret', secret)), field('Payload (JSON)', payload),
    h('div', { class: 'row' }, h('span', { class: 'note' }, 'Set expiry:'), ...[[15, '15 min'], [60, '1 hour'], [1440, '1 day'], [10080, '7 days']].map(([m, l]) => btn(l, () => addExp(m), 'small'))),
    msg, field('Signed token', out), h('div', { class: 'note' }, 'For testing only. Real secrets belong on your server, never in a browser.'));
  run();
}
