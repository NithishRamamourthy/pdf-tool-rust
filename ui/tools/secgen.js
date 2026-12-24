// Security generators: passwords, passphrases, keys, PINs, TOTP, key pairs and a token inspector.
import { h, field, btn, select, check, input, num, textarea, table, statGrid, err, copy, download, toast, rand, hex, b64, utf8, debounce, BASE } from '../assets/js/ui.js';
import { qrMatrix } from './qr.js';

const MODES = { password, passphrase, string: randString, secret, hexr, b64key, pin, token, totp, keypair, ssh, rsa };
export default function mount(root, ctx) { return MODES[ctx.cfg.mode || 'password'](root, ctx); }

const SETS = { upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz', digits: '0123456789', symbols: '!@#$%^&*()-_=+[]{};:,.<>/?~' };
const AMBIG = /[Il1O0o|`'"]/g;
const bits = (pool, len) => len * Math.log2(Math.max(pool, 1));
const rate = b => b < 40 ? ['Weak', 'loss'] : b < 60 ? ['Fair', ''] : b < 80 ? ['Strong', 'gain'] : ['Very strong', 'gain'];
const strengthLine = (b, extra = '') => { const [w, c] = rate(b); return h('div', { class: 'note' }, h('b', { class: c }, w), ` · about ${Math.round(b)} bits of entropy${extra}`); };
const pickFrom = (chars, n) => Array.from({ length: n }, () => chars[rand.int(chars.length)]).join('');
function listView(vals, b, extra) {
  return h('div', { class: 'stack' }, h('div', { class: 'stack' }, vals.map(v => h('div', { class: 'row center' }, h('code', { class: 'mono wrap big-pw' }, v), btn('Copy', () => copy(v), 'small')))),
    b != null ? strengthLine(b, extra) : '', vals.length > 1 ? h('div', { class: 'row' }, btn('Copy all', () => copy(vals.join('\n'))), btn('Download .txt', () => download(vals.join('\n') + '\n', 'generated.txt', 'text/plain'))) : '');
}
// A small form that regenerates on every change.
function genForm(root, fields, make, note) {
  const out = h('div'); const run = () => { try { out.replaceChildren(make()); } catch (e) { out.replaceChildren(err(e)); } };
  const wrap = h('div', { class: 'row' }, ...fields);
  wrap.addEventListener('input', debounce(run, 60)); wrap.addEventListener('change', run);
  root.append(wrap, h('div', { class: 'row' }, btn('Generate again', run, 'primary')), out, note ? h('div', { class: 'note' }, note) : ''); run();
}
const NOTE = 'Made with your browser’s secure random generator (crypto.getRandomValues). Nothing is sent or stored.';

// ---------- Password ----------
function password(root, ctx) {
  const len = num(ctx.cfg.len || 20, { min: 4, max: 256, style: { width: '90px' } }); const count = num(1, { min: 1, max: 200, style: { width: '80px' } });
  const sets = Object.keys(SETS).map(k => check({ upper: 'A–Z', lower: 'a–z', digits: '0–9', symbols: '!@#…' }[k], true)); const amb = check('Avoid look-alikes (I l 1 O 0)', false);
  const each = check('At least one of each kind', true); const custom = input({ placeholder: 'Extra characters (optional)', style: { width: '170px' } });
  genForm(root, [field('Length', len), field('How many', count), ...sets, amb, each, field('Also use', custom)], () => {
    const chosen = Object.values(SETS).filter((s, i) => sets[i].input.checked).map(s => amb.input.checked ? s.replace(AMBIG, '') : s); if (custom.value) chosen.push([...new Set(custom.value)].join(''));
    if (!chosen.length) throw new Error('Pick at least one kind of character.');
    const pool = [...new Set(chosen.join(''))].join(''); const L = Math.max(4, Math.min(256, +len.value || 20));
    const one = () => { for (;;) { const p = pickFrom(pool, L); if (!each.input.checked || L < chosen.length || chosen.every(s => [...p].some(c => s.includes(c)))) return p; } };
    return listView(Array.from({ length: Math.max(1, Math.min(200, +count.value || 1)) }, one), bits(pool.length, L), ` from ${pool.length} possible characters`);
  }, NOTE);
}

// ---------- Passphrase ----------
let WORDS; const words = async () => WORDS ||= (await import(BASE + 'vendor/wordlists/eff-large.js')).default;
function passphrase(root) {
  const n = num(6, { min: 3, max: 20, style: { width: '80px' } }); const sep = select([['-', 'Hyphen -'], [' ', 'Space'], ['.', 'Dot .'], ['_', 'Underscore _'], ['', 'None']], '-');
  const cap = check('Capitalise words', false); const digit = check('Add a number', false); const count = num(3, { min: 1, max: 50, style: { width: '80px' } });
  const out = h('div'); const run = async () => { const W = await words(); const k = Math.max(3, Math.min(20, +n.value || 6)); const vals = Array.from({ length: Math.max(1, Math.min(50, +count.value || 1)) }, () => { const ws = Array.from({ length: k }, () => { const w = W[rand.int(W.length)]; return cap.input.checked ? w[0].toUpperCase() + w.slice(1) : w; }); if (digit.input.checked) ws.splice(rand.int(ws.length + 1), 0, String(rand.int(100))); return ws.join(sep.value); });
    out.replaceChildren(listView(vals, bits(W.length, k) + (digit.input.checked ? Math.log2(100 * (k + 1)) : 0), ` (${k} words from a list of ${W.length.toLocaleString()})`)); };
  const wrap = h('div', { class: 'row' }, field('Words', n), field('Separator', sep), cap, digit, field('How many', count)); wrap.addEventListener('input', debounce(run, 60)); wrap.addEventListener('change', run);
  root.append(wrap, h('div', { class: 'row' }, btn('Generate again', run, 'primary')), out, h('div', { class: 'note' }, 'Words come from the EFF large wordlist (CC BY 3.0). Six words are about 77 bits: strong and easier to remember than random characters. ' + NOTE)); run();
}

// ---------- Random string ----------
const CHARSETS = { alnum: SETS.upper + SETS.lower + SETS.digits, alpha: SETS.upper + SETS.lower, lower: SETS.lower + SETS.digits, upper: SETS.upper + SETS.digits, digits: SETS.digits, hex: '0123456789abcdef', b58: '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz', urlsafe: SETS.upper + SETS.lower + SETS.digits + '-_', all: SETS.upper + SETS.lower + SETS.digits + SETS.symbols };
function randString(root, ctx) {
  const len = num(ctx.cfg.len || 32, { min: 1, max: 4096, style: { width: '90px' } }); const count = num(5, { min: 1, max: 500, style: { width: '80px' } });
  const cs = select([['alnum', 'Letters and digits'], ['alpha', 'Letters only'], ['lower', 'Lowercase and digits'], ['upper', 'Uppercase and digits'], ['digits', 'Digits only'], ['hex', 'Hex'], ['b58', 'Base58 (no look-alikes)'], ['urlsafe', 'URL-safe'], ['all', 'Everything with symbols'], ['custom', 'Custom…']], ctx.cfg.cs || 'alnum');
  const custom = input({ placeholder: 'Characters to use', value: 'abc123' }); const pre = input({ placeholder: 'Prefix', style: { width: '110px' } });
  genForm(root, [field('Length', len), field('How many', count), field('Characters', cs), field('Custom set', custom), field('Prefix', pre)], () => {
    const pool = cs.value === 'custom' ? [...new Set(custom.value)].join('') : CHARSETS[cs.value]; if (!pool.length) throw new Error('Add at least one character.');
    const L = Math.max(1, Math.min(4096, +len.value || 32)); return listView(Array.from({ length: Math.max(1, Math.min(500, +count.value || 1)) }, () => pre.value + pickFrom(pool, L)), bits(pool.length, L));
  }, NOTE);
}

// ---------- Secret key ----------
const PRESETS = [['hs256', 'JWT HS256 secret (32 bytes, Base64URL)', 32, 'b64url'], ['hs512', 'JWT HS512 secret (64 bytes, Base64URL)', 64, 'b64url'], ['aes256', 'AES-256 key (32 bytes, hex)', 32, 'hex'], ['aes128', 'AES-128 key (16 bytes, hex)', 16, 'hex'], ['session', 'Session or cookie secret (48 bytes, Base64)', 48, 'b64'], ['django', 'Django SECRET_KEY (50 characters)', 50, 'django'], ['laravel', 'Laravel APP_KEY (base64:…)', 32, 'laravel'], ['rails', 'Rails secret_key_base (128 hex)', 64, 'hex'], ['nextauth', 'NEXTAUTH_SECRET / AUTH_SECRET (32 bytes, Base64)', 32, 'b64'], ['webhook', 'Webhook signing secret (whsec_…)', 32, 'whsec'], ['api', 'API key (sk_ + 40 characters)', 30, 'api']];
function fmtKey(bytes, f) { if (f === 'hex') return hex(bytes); if (f === 'b64') return b64.enc(bytes); if (f === 'b64url') return b64.url(bytes); if (f === 'laravel') return 'base64:' + b64.enc(bytes); if (f === 'whsec') return 'whsec_' + b64.enc(bytes); if (f === 'django') return pickFrom('abcdefghijklmnopqrstuvwxyz0123456789!@#%^&*(-_=+)', 50); if (f === 'api') return 'sk_' + pickFrom(CHARSETS.alnum, 40); return hex(bytes); }
function secret(root) {
  const p = select(PRESETS.map(x => [x[0], x[1]]), 'hs256'); const count = num(1, { min: 1, max: 50, style: { width: '80px' } }); const envName = input({ placeholder: 'Variable name, e.g. JWT_SECRET', style: { width: '220px' } });
  genForm(root, [field('Kind of key', p), field('How many', count), field('As .env line', envName)], () => {
    const [, , n, f] = PRESETS.find(x => x[0] === p.value); const vals = Array.from({ length: Math.max(1, Math.min(50, +count.value || 1)) }, () => { const v = fmtKey(rand.bytes(n), f); return envName.value ? `${envName.value.trim()}=${v}` : v; });
    return listView(vals, f === 'django' ? bits(48, 50) : f === 'api' ? bits(62, 40) : n * 8);
  }, NOTE + ' Keep secrets out of source control.');
}
function hexr(root) {
  const n = num(32, { min: 1, max: 1024, style: { width: '90px' } }); const count = num(5, { min: 1, max: 200, style: { width: '80px' } }); const up = check('Uppercase'); const px = check('0x prefix');
  genForm(root, [field('Bytes', n), field('How many', count), up, px], () => { const N = Math.max(1, Math.min(1024, +n.value || 32)); return listView(Array.from({ length: Math.max(1, +count.value || 1) }, () => { let v = hex(rand.bytes(N)); if (up.input.checked) v = v.toUpperCase(); return (px.input.checked ? '0x' : '') + v; }), N * 8, ` (${N * 2} hex characters)`); }, NOTE);
}
function b64key(root) {
  const n = num(32, { min: 1, max: 1024, style: { width: '90px' } }); const count = num(5, { min: 1, max: 200, style: { width: '80px' } }); const kind = select([['b64', 'Base64'], ['url', 'Base64URL (no padding)']], 'b64');
  genForm(root, [field('Bytes', n), field('How many', count), field('Encoding', kind)], () => { const N = Math.max(1, Math.min(1024, +n.value || 32)); return listView(Array.from({ length: Math.max(1, +count.value || 1) }, () => kind.value === 'url' ? b64.url(rand.bytes(N)) : b64.enc(rand.bytes(N))), N * 8); }, NOTE);
}

// ---------- PIN ----------
function pin(root) {
  const len = num(6, { min: 3, max: 16, style: { width: '80px' } }); const count = num(5, { min: 1, max: 200, style: { width: '80px' } }); const weak = check('Avoid easy PINs (1234, 1111, 1212, years)', true);
  const isWeak = p => /^(\d)\1+$/.test(p) || '0123456789012345'.includes(p) || '9876543210987654'.includes(p) || /^(\d\d)\1+$/.test(p) || /^(19|20)\d\d$/.test(p) || /^(\d)\1\1/.test(p) || new Set(p).size <= Math.ceil(p.length / 3);
  genForm(root, [field('Digits', len), field('How many', count), weak], () => { const L = Math.max(3, Math.min(16, +len.value || 6)); const one = () => { for (let i = 0; i < 1000; i++) { const p = pickFrom(SETS.digits, L); if (!weak.input.checked || !isWeak(p)) return p; } return pickFrom(SETS.digits, L); }; return listView(Array.from({ length: Math.max(1, +count.value || 1) }, one), bits(10, L)); }, NOTE);
}

// ---------- Token inspector ----------
const PREFIXES = [[/^ghp_[A-Za-z0-9]{36}$/, 'GitHub personal access token (classic)'], [/^github_pat_/, 'GitHub fine-grained token'], [/^gh[ousr]_/, 'GitHub app or OAuth token'], [/^glpat-/, 'GitLab personal access token'], [/^sk-ant-/, 'Anthropic API key'], [/^sk-(proj-)?[A-Za-z0-9_-]{20,}/, 'OpenAI-style secret key'], [/^sk_live_/, 'Stripe live secret key'], [/^sk_test_/, 'Stripe test secret key'], [/^pk_(live|test)_/, 'Stripe publishable key'], [/^rk_(live|test)_/, 'Stripe restricted key'], [/^whsec_/, 'Webhook signing secret'], [/^xox[baprs]-/, 'Slack token'], [/^AKIA[0-9A-Z]{16}$/, 'AWS access key ID'], [/^ASIA[0-9A-Z]{16}$/, 'AWS temporary access key ID'], [/^AIza[0-9A-Za-z_-]{35}$/, 'Google API key'], [/^ya29\./, 'Google OAuth access token'], [/^SG\.[\w-]{22}\.[\w-]{43}$/, 'SendGrid API key'], [/^npm_[A-Za-z0-9]{36}$/, 'npm access token'], [/^pypi-/, 'PyPI API token'], [/^shpat_|^shpss_/, 'Shopify token'], [/^dop_v1_/, 'DigitalOcean token'], [/^hf_[A-Za-z0-9]{30,}/, 'Hugging Face token'], [/^EAA[A-Za-z0-9]{50,}/, 'Facebook access token'], [/^-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'Private key (PEM)'], [/^ssh-(rsa|ed25519|dss)|^ecdsa-sha2-/, 'SSH public key'], [/^\$2[aby]\$\d\d\$/, 'bcrypt password hash'], [/^\$argon2(id|i|d)\$/, 'Argon2 password hash'], [/^otpauth:\/\//, 'Two-factor (TOTP) setup link']];
function shannon(s) { const f = {}; for (const c of s) f[c] = (f[c] || 0) + 1; let e = 0; for (const k in f) { const p = f[k] / s.length; e -= p * Math.log2(p); } return e; }
function token(root) {
  const src = textarea({ placeholder: 'Paste a token, key, ID or hash' }); src.style.minHeight = '90px'; const out = h('div');
  const run = () => {
    const s = src.value.trim(); if (!s) return out.replaceChildren(); const rows = []; const findings = [];
    const known = PREFIXES.filter(([re]) => re.test(s)).map(x => x[1]); if (known.length) findings.push('Looks like: ' + known[0]);
    const parts = s.split('.');
    if (parts.length === 3 && /^[\w-]+$/.test(parts[0]) && /^[\w-]+$/.test(parts[1])) { try { const hd = JSON.parse(utf8.dec(b64.dec(parts[0]))); const pl = JSON.parse(utf8.dec(b64.dec(parts[1]))); findings.push('JSON Web Token (JWT)'); rows.push(['Header', h('pre', { class: 'mono wrap' }, JSON.stringify(hd, null, 2))], ['Payload', h('pre', { class: 'mono wrap' }, JSON.stringify(pl, null, 2))]); const now = Date.now() / 1000; if (pl.exp) rows.push(['Expires', new Date(pl.exp * 1000).toLocaleString() + (pl.exp < now ? ' (expired)' : ' (still valid by date)')]); if (pl.iat) rows.push(['Issued', new Date(pl.iat * 1000).toLocaleString()]); } catch (e) { } }
    const um = s.match(/^[0-9a-f]{8}-[0-9a-f]{4}-([0-9a-f])[0-9a-f]{3}-([0-9a-f])[0-9a-f]{3}-[0-9a-f]{12}$/i); if (um) { findings.push(`UUID version ${um[1]}`); if (um[1] === '1') { const hx = s.replace(/-/g, ''); const ts = BigInt('0x' + hx.slice(13, 16) + hx.slice(8, 12) + hx.slice(0, 8)); rows.push(['Created', new Date(Number((ts - 122192928000000000n) / 10000n)).toLocaleString()]); } if (um[1] === '7') rows.push(['Created', new Date(parseInt(s.replace(/-/g, '').slice(0, 12), 16)).toLocaleString()]); }
    if (/^[0-9a-f]+$/i.test(s) && s.length % 2 === 0 && !um) { const n = s.length / 2; findings.push(`Hex, ${n} bytes (${n * 8} bits)` + ({ 16: ', the length of an MD5 hash or a 128-bit key', 20: ', the length of a SHA-1 hash', 32: ', the length of a SHA-256 hash or a 256-bit key', 64: ', the length of a SHA-512 hash' }[n] || '')); }
    else if (/^[A-Za-z0-9+/_-]+=*$/.test(s) && s.length >= 8 && !parts[1]) { try { const d = b64.dec(s); const txt = utf8.dec(d); const printable = /^[\x20-\x7e\s]*$/.test(txt); findings.push(`Decodes as Base64 to ${d.length} bytes${printable ? ' of text' : ''}`); if (printable && txt.trim()) rows.push(['Base64 decoded', h('code', { class: 'mono wrap' }, txt.slice(0, 500))]); } catch (e) { } }
    const classes = [[/[a-z]/, 'lowercase'], [/[A-Z]/, 'uppercase'], [/\d/, 'digits'], [/[^A-Za-z0-9]/, 'symbols']].filter(([re]) => re.test(s)).map(x => x[1]);
    const ent = shannon(s);
    out.replaceChildren(statGrid([['Length', s.length], ['Characters used', classes.join(', ')], ['Entropy per character', ent.toFixed(2) + ' bits'], ['Estimated total', Math.round(ent * s.length) + ' bits']]),
      h('div', { class: 'stack' }, (findings.length ? findings : ['No known format recognised']).map(f => h('div', { class: 'ok' }, f))), rows.length ? table(['', ''], rows) : '',
      known.length && !/hash|public|link/i.test(known[0]) ? h('div', { class: 'err' }, 'This looks like a live secret. If it was ever shared or committed, revoke it and make a new one.') : '');
  };
  src.addEventListener('input', debounce(run, 120));
  root.append(field('Token', src), out, h('div', { class: 'note' }, 'Recognises JWTs, UUIDs, hex and Base64 values, hashes and the key formats of about 30 services. It reads the format only: it does not check whether a key works, and nothing is sent anywhere.'));
}

// ---------- TOTP ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const b32 = { enc(b) { let bitsN = 0, v = 0, o = ''; for (const x of b) { v = v << 8 | x; bitsN += 8; while (bitsN >= 5) { o += B32[(v >>> (bitsN - 5)) & 31]; bitsN -= 5; } } if (bitsN) o += B32[(v << (5 - bitsN)) & 31]; return o; }, dec(s) { s = s.toUpperCase().replace(/[\s=-]/g, ''); let bitsN = 0, v = 0; const o = []; for (const c of s) { const i = B32.indexOf(c); if (i < 0) throw new Error(`"${c}" is not a Base32 character.`); v = v << 5 | i; bitsN += 5; if (bitsN >= 8) { o.push((v >>> (bitsN - 8)) & 255); bitsN -= 8; } } return new Uint8Array(o); } };
export async function totpCode(secretBytes, { algo = 'SHA-1', digits = 6, period = 30, t = Date.now() } = {}) {
  const ctr = Math.floor(t / 1000 / period); const msg = new Uint8Array(8); let c = ctr; for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
  const k = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: algo }, false, ['sign']); const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, msg));
  const o = mac[mac.length - 1] & 15; const bin = ((mac[o] & 127) << 24 | mac[o + 1] << 16 | mac[o + 2] << 8 | mac[o + 3]) >>> 0; return String(bin % 10 ** digits).padStart(digits, '0');
}
async function qrCanvas(text, size = 220) { const { n, at } = await qrMatrix(text, 'M'); const q = 4, cell = Math.floor(size / (n + q * 2)); const c = h('canvas', { width: cell * (n + q * 2), height: cell * (n + q * 2) }); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000'; for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (at(r, k)) x.fillRect((k + q) * cell, (r + q) * cell, cell, cell); return c; }
function totp(root) {
  const sec = input({ value: b32.enc(rand.bytes(20)), class: 'mono', style: { minWidth: '320px' } }); const issuer = input({ value: 'Offgrid' }); const acct = input({ value: 'me@example.com' });
  const algo = select([['SHA-1', 'SHA-1 (most apps)'], ['SHA-256', 'SHA-256'], ['SHA-512', 'SHA-512']], 'SHA-1'); const digits = select([['6', '6'], ['8', '8']], '6'); const period = select([['30', '30 s'], ['60', '60 s']], '30');
  const codeEl = h('div', { class: 'big-pw mono', style: { fontSize: '34px', letterSpacing: '4px' } }); const nextEl = h('div', { class: 'note' }); const bar = h('div', { class: 'bar' }, h('i')); const qr = h('div'); const uriEl = h('code', { class: 'mono wrap small' }); const msg = h('div');
  const check6 = input({ placeholder: 'Check a code', style: { width: '140px' } }); const checkOut = h('span');
  let timer; const uri = () => `otpauth://totp/${encodeURIComponent(issuer.value)}:${encodeURIComponent(acct.value)}?secret=${sec.value.replace(/\s/g, '').toUpperCase()}&issuer=${encodeURIComponent(issuer.value)}&algorithm=${algo.value.replace('-', '')}&digits=${digits.value}&period=${period.value}`;
  async function tick() { try { const key = b32.dec(sec.value); if (key.length < 10) throw new Error('The secret should be at least 16 Base32 characters (10 bytes).'); const o = { algo: algo.value, digits: +digits.value, period: +period.value }; codeEl.textContent = await totpCode(key, o); nextEl.textContent = 'Next code: ' + await totpCode(key, { ...o, t: Date.now() + o.period * 1000 }); const left = o.period - (Date.now() / 1000) % o.period; bar.firstChild.style.width = (left / o.period * 100) + '%'; msg.replaceChildren(); } catch (e) { codeEl.textContent = '——'; msg.replaceChildren(err(e)); } }
  async function redraw() { tick(); try { b32.dec(sec.value); uriEl.textContent = uri(); qr.replaceChildren(await qrCanvas(uri())); } catch (e) { qr.replaceChildren(); } }
  async function verify() { const key = b32.dec(sec.value); const o = { algo: algo.value, digits: +digits.value, period: +period.value }; const v = check6.value.replace(/\s/g, ''); for (const d of [0, -1, 1]) if (await totpCode(key, { ...o, t: Date.now() + d * o.period * 1000 }) === v) return checkOut.replaceChildren(h('b', { class: 'gain' }, d ? `Valid (${d < 0 ? 'previous' : 'next'} window)` : 'Valid now')); checkOut.replaceChildren(h('b', { class: 'loss' }, 'Not valid')); }
  const form = h('div', { class: 'row' }, field('Secret (Base32)', sec), btn('New secret', () => { sec.value = b32.enc(rand.bytes(20)); redraw(); }), field('Issuer', issuer), field('Account', acct), field('Algorithm', algo), field('Digits', digits), field('Period', period));
  form.addEventListener('input', debounce(redraw, 150)); form.addEventListener('change', redraw); check6.addEventListener('input', debounce(verify, 150));
  root.append(form, msg, h('div', { class: 'grid2' }, h('div', { class: 'panel stack' }, h('div', { class: 'note' }, 'Current code'), codeEl, bar, nextEl, h('div', { class: 'row center' }, btn('Copy code', () => copy(codeEl.textContent)), check6, checkOut)), h('div', { class: 'panel stack' }, h('div', { class: 'note' }, 'Scan with an authenticator app'), qr, uriEl, h('div', { class: 'row' }, btn('Copy link', () => copy(uri())), btn('Copy secret', () => copy(sec.value))))),
    h('div', { class: 'note' }, 'Use this to test two-factor sign-in in your own app, or to read a code from a secret you own. Treat the secret like a password.'));
  redraw(); timer = setInterval(tick, 1000); const obs = new MutationObserver(() => { if (!root.isConnected) { clearInterval(timer); obs.disconnect(); } }); obs.observe(document.body, { childList: true, subtree: true });
}

// ---------- Keys ----------
const pem = (label, der) => `-----BEGIN ${label}-----\n${b64.enc(new Uint8Array(der)).match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;
// Minimal DER for PKCS#1 RSA keys.
const derLen = n => n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255];
const derInt = b => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.subarray(i); if (b[0] & 0x80) b = new Uint8Array([0, ...b]); return new Uint8Array([2, ...derLen(b.length), ...b]); };
const derSeq = parts => { const body = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { body.set(p, o); o += p.length; } return new Uint8Array([0x30, ...derLen(body.length), ...body]); };
const jb = s => b64.dec(s);
export function rsaPkcs1(jwk, priv) { return priv ? derSeq([derInt(new Uint8Array([0])), ...['n', 'e', 'd', 'p', 'q', 'dp', 'dq', 'qi'].map(k => derInt(jb(jwk[k])))]) : derSeq([derInt(jb(jwk.n)), derInt(jb(jwk.e))]); }
// SSH wire format helpers.
const u32 = n => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const sshStr = b => { if (typeof b === 'string') b = utf8.enc(b); return new Uint8Array([...u32(b.length), ...b]); };
const sshMpint = b => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.subarray(i); if (b[0] & 0x80) b = new Uint8Array([0, ...b]); return sshStr(b); };
const cat = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
async function fingerprint(blob) { return 'SHA256:' + b64.enc(new Uint8Array(await crypto.subtle.digest('SHA-256', blob))).replace(/=+$/, ''); }
async function ed25519Ok() { try { await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']); return true; } catch (e) { return false; } }
export async function makeSsh(type, comment = '', bitsN = 4096) {
  if (type === 'ed25519') {
    const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']); const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)); const pk8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey)); const seed = pk8.subarray(pk8.length - 32);
    const pubBlob = cat(sshStr('ssh-ed25519'), sshStr(pub)); const chk = rand.bytes(4);
    let priv = cat(chk, chk, sshStr('ssh-ed25519'), sshStr(pub), sshStr(cat(seed, pub)), sshStr(comment)); const pad = []; for (let i = 1; (priv.length + pad.length) % 8; i++) pad.push(i); priv = cat(priv, new Uint8Array(pad));
    const file = cat(utf8.enc('openssh-key-v1\0'), sshStr('none'), sshStr('none'), sshStr(''), u32(1), sshStr(pubBlob), sshStr(priv));
    return { pub: `ssh-ed25519 ${b64.enc(pubBlob)}${comment ? ' ' + comment : ''}`, priv: pem('OPENSSH PRIVATE KEY', file), fp: await fingerprint(pubBlob), name: 'id_ed25519' };
  }
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: bitsN, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey); const pubBlob = cat(sshStr('ssh-rsa'), sshMpint(jb(jwk.e)), sshMpint(jb(jwk.n)));
  return { pub: `ssh-rsa ${b64.enc(pubBlob)}${comment ? ' ' + comment : ''}`, priv: pem('RSA PRIVATE KEY', rsaPkcs1(jwk, true)), fp: await fingerprint(pubBlob), name: 'id_rsa' };
}
function keyOut(items, note) {
  return h('div', { class: 'stack' }, ...items.map(([label, text, file]) => h('div', { class: 'stack' }, h('div', { class: 'row center' }, h('b', null, label), btn('Copy', () => copy(text), 'small'), file ? btn('Download', () => download(text, file, 'text/plain'), 'small') : ''), h('pre', { class: 'mono wrap small out-pre' }, text))), note ? h('div', { class: 'note' }, note) : '');
}
const PRIV_NOTE = 'The private key was made in this browser and has not been sent anywhere. Keep it secret, and close this page when you have saved it.';
function ssh(root) {
  const type = select([['ed25519', 'Ed25519 (recommended)'], ['rsa4096', 'RSA 4096'], ['rsa3072', 'RSA 3072'], ['rsa2048', 'RSA 2048']], 'ed25519'); const comment = input({ value: 'me@laptop', placeholder: 'Comment (usually you@machine)' }); const out = h('div');
  const go = btn('Generate key pair', async () => { go.disabled = true; out.replaceChildren(h('div', { class: 'note' }, 'Generating…')); try { let t = type.value; if (t === 'ed25519' && !await ed25519Ok()) { toast('This browser cannot make Ed25519 keys, so RSA 4096 was used.', 'bad'); t = 'rsa4096'; } const k = await makeSsh(t === 'ed25519' ? 'ed25519' : 'rsa', comment.value.trim(), t === 'ed25519' ? 0 : +t.slice(3));
    out.replaceChildren(statGrid([['Fingerprint', k.fp]]), keyOut([['Public key (' + k.name + '.pub)', k.pub + '\n', k.name + '.pub'], ['Private key (' + k.name + ')', k.priv, k.name]], PRIV_NOTE + ` On Windows, save both files in C:\\Users\\you\\.ssh\\. The private key has no passphrase; to add one, run: ssh-keygen -p -f ${k.name}`)); } catch (e) { out.replaceChildren(err(e)); } go.disabled = false; }, 'primary');
  root.append(h('div', { class: 'row' }, field('Key type', type), field('Comment', comment), go), out);
}
function rsa(root) {
  const size = select([['2048', '2048 bits'], ['3072', '3072 bits'], ['4096', '4096 bits']], '2048'); const use = select([['RSASSA-PKCS1-v1_5', 'Signing (RS256)'], ['RSA-PSS', 'Signing (PS256)'], ['RSA-OAEP', 'Encryption (RSA-OAEP)']], 'RSASSA-PKCS1-v1_5'); const out = h('div');
  const go = btn('Generate RSA key pair', async () => { go.disabled = true; out.replaceChildren(h('div', { class: 'note' }, 'Generating… 4096-bit keys can take a few seconds.')); try {
    const enc = use.value === 'RSA-OAEP'; const kp = await crypto.subtle.generateKey({ name: use.value, modulusLength: +size.value, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, enc ? ['encrypt', 'decrypt'] : ['sign', 'verify']);
    const spki = await crypto.subtle.exportKey('spki', kp.publicKey), pk8 = await crypto.subtle.exportKey('pkcs8', kp.privateKey), jwk = await crypto.subtle.exportKey('jwk', kp.privateKey), pjwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
    out.replaceChildren(keyOut([['Public key (PEM, SPKI)', pem('PUBLIC KEY', spki), 'public.pem'], ['Private key (PEM, PKCS#8)', pem('PRIVATE KEY', pk8), 'private.pem'], ['Public key (PEM, PKCS#1)', pem('RSA PUBLIC KEY', rsaPkcs1(jwk, false)), 'public-pkcs1.pem'], ['Private key (PEM, PKCS#1)', pem('RSA PRIVATE KEY', rsaPkcs1(jwk, true)), 'private-pkcs1.pem'], ['Public key (JWK)', JSON.stringify(pjwk, null, 2), 'public.jwk.json'], ['Private key (JWK)', JSON.stringify(jwk, null, 2), 'private.jwk.json']], PRIV_NOTE));
  } catch (e) { out.replaceChildren(err(e)); } go.disabled = false; }, 'primary');
  root.append(h('div', { class: 'row' }, field('Key size', size), field('Use', use), go), out);
}
function keypair(root) {
  const algo = select([['P-256', 'ECDSA P-256 (ES256)'], ['P-384', 'ECDSA P-384 (ES384)'], ['P-521', 'ECDSA P-521 (ES512)'], ['ECDH-P-256', 'ECDH P-256 (key agreement)'], ['Ed25519', 'Ed25519 (EdDSA)'], ['X25519', 'X25519 (key agreement)'], ['RSA', 'RSA 2048 (RS256)']], 'P-256'); const out = h('div');
  const go = btn('Generate key pair', async () => { go.disabled = true; try { const a = algo.value; let params, uses;
    if (a.startsWith('P-')) { params = { name: 'ECDSA', namedCurve: a }; uses = ['sign', 'verify']; } else if (a === 'ECDH-P-256') { params = { name: 'ECDH', namedCurve: 'P-256' }; uses = ['deriveBits']; } else if (a === 'Ed25519') { params = { name: 'Ed25519' }; uses = ['sign', 'verify']; } else if (a === 'X25519') { params = { name: 'X25519' }; uses = ['deriveBits']; } else { params = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }; uses = ['sign', 'verify']; }
    let kp; try { kp = await crypto.subtle.generateKey(params, true, uses); } catch (e) { throw new Error(`This browser cannot make ${a} keys. Try a recent Chrome, Edge or Firefox, or pick another type.`); }
    const spki = await crypto.subtle.exportKey('spki', kp.publicKey), pk8 = await crypto.subtle.exportKey('pkcs8', kp.privateKey), pjwk = await crypto.subtle.exportKey('jwk', kp.publicKey), jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const fp = b64.url(new Uint8Array(await crypto.subtle.digest('SHA-256', spki)));
    out.replaceChildren(statGrid([['Algorithm', algo.selectedOptions[0].textContent], ['Public key SHA-256', fp]]), keyOut([['Public key (PEM)', pem('PUBLIC KEY', spki), 'public.pem'], ['Private key (PEM, PKCS#8)', pem('PRIVATE KEY', pk8), 'private.pem'], ['Public key (JWK)', JSON.stringify(pjwk, null, 2), 'public.jwk.json'], ['Private key (JWK)', JSON.stringify(jwk, null, 2), 'private.jwk.json']], PRIV_NOTE));
  } catch (e) { out.replaceChildren(err(e)); } go.disabled = false; }, 'primary');
  root.append(h('div', { class: 'row' }, field('Algorithm', algo), go), out);
}
