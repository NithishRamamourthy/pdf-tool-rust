// Hash text with many algorithms at once, with optional HMAC.
import { h, field, textarea, input, select, check, table, debounce, utf8, b64, copy, btn, err } from '../assets/js/ui.js';
import { digestAll, ALGOS } from '../assets/js/hashlib.js';

export default function mount(root, ctx) {
  const txt = textarea({ value: 'hello world' }); txt.style.minHeight = '120px';
  const key = input({ placeholder: 'HMAC key (leave empty for a plain hash)' });
  const fmt = select([['hex', 'Hex lowercase'], ['HEX', 'Hex uppercase'], ['b64', 'Base64']], 'hex');
  const trimNl = check('Ignore a trailing newline', true);
  const out = h('div'); let turn = 0;
  async function run() {
    const mine = ++turn; let s = txt.value; if (trimNl.input.checked) s = s.replace(/\r?\n$/, '');
    const bytes = utf8.enc(s); const keyed = !!key.value; let sums;
    try { sums = await digestAll(keyed ? ALGOS : [...ALGOS, 'CRC32'], bytes, keyed ? key.value : null); } catch (e) { if (mine === turn) out.replaceChildren(err(e)); return; }
    if (mine !== turn) return; // something newer was typed meanwhile
    const show = v => fmt.value === 'b64' ? b64.enc(Uint8Array.from(v.match(/../g), x => parseInt(x, 16))) : fmt.value === 'HEX' ? v.toUpperCase() : v;
    const rows = ALGOS.map(a => { const v = show(sums[a]); return [(keyed ? 'HMAC-' : '') + a, h('code', { class: 'mono wrap' }, v), btn('Copy', () => copy(v), 'small')]; });
    if (!keyed) rows.push(['CRC32', h('code', { class: 'mono' }, sums.CRC32), btn('Copy', () => copy(sums.CRC32), 'small')]);
    out.replaceChildren(table(['Algorithm', 'Hash', ''], rows), h('div', { class: 'note' }, `${bytes.length} bytes of UTF-8 input. MD5 and SHA-1 are fine for checksums but are no longer safe for passwords or signatures.`));
  }
  const deb = debounce(run, 120);
  [txt, key].forEach(x => x.addEventListener('input', deb)); [fmt, trimNl.input].forEach(x => x.addEventListener('change', run));
  root.append(field('Text', txt), h('div', { class: 'row' }, field('HMAC key', key), field('Output', fmt), trimNl), out,
    h('div', { class: 'note' }, 'To hash a whole file, use File Hash in the Files section.'));
  if (ctx.files?.[0]) ctx.files[0].text().then(t => { txt.value = t; run(); }); else run();
}
