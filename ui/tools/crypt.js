// Encrypt and decrypt files or text with a password: AES-256-GCM, key from PBKDF2-SHA256.
// The work is done in Rust (crates/files/src/crypt.rs). File format: "OGENC1" | salt(16) | iv(12) | ciphertext of [nameLen(2) | name | data]. Text output is the same bytes in Base64.
import { h, field, btn, input, textarea, check, fileZone, err, download, copy, fmtBytes, b64, utf8 } from '../assets/js/ui.js';
import { call, callBlob } from '../assets/js/native.js';
import { working, readable, cancelled } from '../assets/js/filesnative.js';

const text = s => s.toWellFormed?.() ?? s; // half an emoji becomes the same mark the format has always used
/** Lock bytes or a File. Answers a Blob. */
export const encryptData = (data, password, name = '', opts) => callBlob('files.encrypt', { password: text(password), name: text(name) }, [{ name: '', data }], opts);
/** Unlock. Answers { name, blob }; name is empty for text. */
export async function decryptData(data, password, opts) { const r = await call('files.decrypt', { password: text(password) }, [{ name: '', data }], opts); return { name: r.meta.name, blob: r.files[0].blob }; }
function strength(p) { let s = 0; if (p.length >= 8) s++; if (p.length >= 12) s++; if (p.length >= 16) s++; if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++; if (/\d/.test(p)) s++; if (/[^\w]/.test(p)) s++; return ['Very weak', 'Very weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'][s]; }
function passFields(enc) {
  const p1 = input({ type: 'password', placeholder: 'Password', autocomplete: 'new-password' }); const p2 = input({ type: 'password', placeholder: 'Type it again', autocomplete: 'new-password' });
  const show = check('Show', false, () => { p1.type = p2.type = show.input.checked ? 'text' : 'password'; }); const meter = h('span', { class: 'note' });
  p1.addEventListener('input', () => meter.textContent = p1.value ? 'Strength: ' + strength(p1.value) : '');
  const el = h('div', { class: 'row' }, field('Password', p1), enc ? field('Confirm', p2) : '', show, enc ? meter : '');
  el.get = () => { if (!p1.value) throw new Error('Enter a password.'); if (enc && p1.value !== p2.value) throw new Error('The two passwords do not match.'); return p1.value; };
  return el;
}
const NOTE = 'AES-256-GCM with a key made from your password by PBKDF2-SHA256 (310,000 rounds). Nothing leaves this computer. There is no way to recover a forgotten password.';

export default function mount(root, ctx) {
  const { mode = 'file', dir = 'enc' } = ctx.cfg; const enc = dir === 'enc'; const pw = passFields(enc); const out = h('div');
  if (mode === 'file') {
    let files = ctx.files || []; const list = h('div', { class: 'note' }, files.map(f => f.name).join(', '));
    const go = btn(enc ? 'Encrypt and download' : 'Decrypt and download', async () => {
      out.replaceChildren(); if (!files.length) return out.append(err('Choose a file first.'));
      let busy; go.disabled = true; const done = (f, saved, name, b) => out.append(h('div', { class: saved ? 'ok' : 'note' }, saved ? `${f.name} → ${name} (${fmtBytes(b.size)})` : `${f.name} was not saved.`));
      try { const pass = pw.get();
        for (const f of files) { busy = working(`${enc ? 'Encrypting' : 'Decrypting'} ${f.name}`); out.append(busy.el);
          if (enc) { const b = await encryptData(f, pass, f.name, busy); done(f, await download(b, f.name + '.ogenc'), f.name + '.ogenc', b); }
          else { const r = await decryptData(f, pass, busy); const name = r.name || f.name.replace(/\.ogenc$/i, '') || 'decrypted'; done(f, await download(r.blob, name), name, r.blob); }
          busy.el.remove(); }
      } catch (e) { busy?.el.remove(); out.append(cancelled(e) ? h('div', { class: 'note' }, 'Cancelled.') : err(readable(e))); } go.disabled = false; }, 'primary');
    root.append(fileZone({ multiple: true, accept: enc ? '' : '.ogenc', label: enc ? 'Choose files to encrypt' : 'Choose an .ogenc file', onFiles: fs => { files = fs; list.textContent = fs.map(f => `${f.name} (${fmtBytes(f.size)})`).join(', '); } }), list, pw, h('div', { class: 'row' }, go), out, h('div', { class: 'note' }, NOTE + (enc ? ' The original file name is stored inside the encrypted file.' : '')));
  } else {
    const src = textarea({ placeholder: enc ? 'Text to encrypt' : 'Paste the encrypted text (Base64)' }); src.style.minHeight = '140px';
    const res = textarea({ readonly: true }); res.style.minHeight = '120px';
    const go = btn(enc ? 'Encrypt' : 'Decrypt', async () => { out.replaceChildren(); try { const pass = pw.get(); go.disabled = true;
      if (enc) res.value = b64.enc(new Uint8Array(await (await encryptData(src.value, pass)).arrayBuffer())); else { let raw; try { raw = b64.dec(src.value.trim()); } catch { throw new Error('This is not encrypted text from Offgrid. Paste all of it, from the first character to the last.'); } res.value = utf8.dec(new Uint8Array(await (await decryptData(raw, pass)).blob.arrayBuffer())); } } catch (e) { res.value = ''; out.append(err(e)); } go.disabled = false; }, 'primary');
    root.append(field(enc ? 'Text' : 'Encrypted text', src), pw, h('div', { class: 'row' }, go, btn('Copy result', () => res.value && copy(res.value))), out, field('Result', res), h('div', { class: 'note' }, NOTE + (enc ? ' Send the password by a different route from the text.' : '')));
  }
}
