// Hash text with many algorithms at once, with optional HMAC.
import { h, field, textarea, input, select, check, table, debounce, utf8, hex, b64, copy, btn } from '../assets/js/ui.js';
import { digest, hmac, ALGOS, crc32 } from '../assets/js/hashlib.js';

export default function mount(root, ctx) {
  const txt = textarea({ value: 'hello world' }); txt.style.minHeight = '120px';
  const key = input({ placeholder: 'HMAC key (leave empty for a plain hash)' });
  const fmt = select([['hex', 'Hex lowercase'], ['HEX', 'Hex uppercase'], ['b64', 'Base64']], 'hex');
  const trimNl = check('Ignore a trailing newline', true);
  const out = h('div');
  async function run() {
    let s = txt.value; if (trimNl.input.checked) s = s.replace(/\r?\n$/, '');
    const bytes = utf8.enc(s); const rows = [];
    for (const a of ALGOS) {
      const d = key.value ? await hmac(a, key.value, bytes) : await digest(a, bytes);
      const v = fmt.value === 'b64' ? b64.enc(d) : fmt.value === 'HEX' ? hex(d).toUpperCase() : hex(d);
      rows.push([(key.value ? 'HMAC-' : '') + a, h('code', { class: 'mono wrap' }, v), btn('Copy', () => copy(v), 'small')]);
    }
    if (!key.value) rows.push(['CRC32', h('code', { class: 'mono' }, crc32(bytes)), btn('Copy', () => copy(crc32(bytes)), 'small')]);
    out.replaceChildren(table(['Algorithm', 'Hash', ''], rows), h('div', { class: 'note' }, `${bytes.length} bytes of UTF-8 input. MD5 and SHA-1 are fine for checksums but are no longer safe for passwords or signatures.`));
  }
  const deb = debounce(run, 120);
  [txt, key].forEach(x => x.addEventListener('input', deb)); [fmt, trimNl.input].forEach(x => x.addEventListener('change', run));
  root.append(field('Text', txt), h('div', { class: 'row' }, field('HMAC key', key), field('Output', fmt), trimNl), out,
    h('div', { class: 'note' }, 'To hash a whole file, use File Hash in the Files section.'));
  if (ctx.files?.[0]) ctx.files[0].text().then(t => { txt.value = t; run(); }); else run();
}
