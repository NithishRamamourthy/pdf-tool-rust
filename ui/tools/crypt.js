// Encrypt and decrypt files or text with a password: AES-256-GCM, key from PBKDF2-SHA256.
// File format: "OGENC1" | salt(16) | iv(12) | ciphertext of [nameLen(2) | name | data]. Text output is the same bytes in Base64.
import { h, field, btn, input, textarea, check, fileZone, err, download, toast, copy, fmtBytes, b64, utf8, rand, select } from '../assets/js/ui.js';

const MAGIC = utf8.enc('OGENC1'); export const ITER = 310000;
async function keyFrom(pass, salt, iter = ITER) { const base = await crypto.subtle.importKey('raw', utf8.enc(pass), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
export async function encryptBytes(data, pass, name = '') {
  const salt = rand.bytes(16), iv = rand.bytes(12); const nb = utf8.enc(name).subarray(0, 65535); const plain = new Uint8Array(2 + nb.length + data.length);
  plain[0] = nb.length >> 8; plain[1] = nb.length & 255; plain.set(nb, 2); plain.set(data, 2 + nb.length);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pass, salt), plain));
  const out = new Uint8Array(6 + 16 + 12 + ct.length); out.set(MAGIC); out.set(salt, 6); out.set(iv, 22); out.set(ct, 34); return out;
}
export async function decryptBytes(buf, pass) {
  if (buf.length < 34 || utf8.dec(buf.subarray(0, 6)) !== 'OGENC1') throw new Error('This was not encrypted with Offgrid (it has no OGENC1 header).');
  let plain; try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(22, 34) }, await keyFrom(pass, buf.subarray(6, 22)), buf.subarray(34))); } catch (e) { throw new Error('Wrong password, or the data was changed or damaged.'); }
  const nl = plain[0] << 8 | plain[1]; return { name: utf8.dec(plain.subarray(2, 2 + nl)), data: plain.subarray(2 + nl) };
}
function strength(p) { let s = 0; if (p.length >= 8) s++; if (p.length >= 12) s++; if (p.length >= 16) s++; if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++; if (/\d/.test(p)) s++; if (/[^\w]/.test(p)) s++; return ['Very weak', 'Very weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'][s]; }
function passFields(enc) {
  const p1 = input({ type: 'password', placeholder: 'Password', autocomplete: 'new-password' }); const p2 = input({ type: 'password', placeholder: 'Type it again', autocomplete: 'new-password' });
  const show = check('Show', false, () => { p1.type = p2.type = show.input.checked ? 'text' : 'password'; }); const meter = h('span', { class: 'note' });
  p1.addEventListener('input', () => meter.textContent = p1.value ? 'Strength: ' + strength(p1.value) : '');
  const el = h('div', { class: 'row' }, field('Password', p1), enc ? field('Confirm', p2) : '', show, enc ? meter : '');
  el.get = () => { if (!p1.value) throw new Error('Enter a password.'); if (enc && p1.value !== p2.value) throw new Error('The two passwords do not match.'); return p1.value; };
  return el;
}
const NOTE = 'AES-256-GCM with a key made from your password by PBKDF2-SHA256 (310,000 rounds). Nothing leaves this browser. There is no way to recover a forgotten password.';

export default function mount(root, ctx) {
  const { mode = 'file', dir = 'enc' } = ctx.cfg; const enc = dir === 'enc'; const pw = passFields(enc); const out = h('div');
  if (mode === 'file') {
    let files = ctx.files || []; const list = h('div', { class: 'note' }, files.map(f => f.name).join(', '));
    const go = btn(enc ? 'Encrypt and download' : 'Decrypt and download', async () => {
      out.replaceChildren(); if (!files.length) return out.append(err('Choose a file first.'));
      try { const pass = pw.get(); go.disabled = true;
        for (const f of files) { const buf = new Uint8Array(await f.arrayBuffer());
          if (enc) { const o = await encryptBytes(buf, pass, f.name); download(new Blob([o]), f.name + '.ogenc'); out.append(h('div', { class: 'ok' }, `${f.name} → ${f.name}.ogenc (${fmtBytes(o.length)})`)); }
          else { const r = await decryptBytes(buf, pass); const name = r.name || f.name.replace(/\.ogenc$/i, '') || 'decrypted'; download(new Blob([r.data]), name); out.append(h('div', { class: 'ok' }, `${f.name} → ${name} (${fmtBytes(r.data.length)})`)); } }
      } catch (e) { out.append(err(e)); } go.disabled = false; }, 'primary');
    root.append(fileZone({ multiple: true, accept: enc ? '' : '.ogenc', label: enc ? 'Choose files to encrypt' : 'Choose an .ogenc file', onFiles: fs => { files = fs; list.textContent = fs.map(f => `${f.name} (${fmtBytes(f.size)})`).join(', '); } }), list, pw, h('div', { class: 'row' }, go), out, h('div', { class: 'note' }, NOTE + (enc ? ' The original file name is stored inside the encrypted file.' : '')));
  } else {
    const src = textarea({ placeholder: enc ? 'Text to encrypt' : 'Paste the encrypted text (Base64)' }); src.style.minHeight = '140px';
    const res = textarea({ readonly: true }); res.style.minHeight = '120px';
    const go = btn(enc ? 'Encrypt' : 'Decrypt', async () => { out.replaceChildren(); try { const pass = pw.get(); go.disabled = true;
      if (enc) res.value = b64.enc(await encryptBytes(utf8.enc(src.value), pass)); else { const r = await decryptBytes(b64.dec(src.value.trim()), pass); res.value = utf8.dec(r.data); } } catch (e) { res.value = ''; out.append(err(e)); } go.disabled = false; }, 'primary');
    root.append(field(enc ? 'Text' : 'Encrypted text', src), pw, h('div', { class: 'row' }, go, btn('Copy result', () => res.value && copy(res.value))), out, field('Result', res), h('div', { class: 'note' }, NOTE + (enc ? ' Send the password by a different route from the text.' : '')));
  }
}
