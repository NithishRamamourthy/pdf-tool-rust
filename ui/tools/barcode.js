// Barcodes with JsBarcode. cfg.format fixes the format (EAN13, UPC, ...).
import { h, field, select, color, btn, download, err, debounce, lib, range, check } from '../assets/js/ui.js';
import { encode } from '../assets/js/imgio.js';
const FORMATS = [['CODE128', 'Code 128 (any text)'], ['EAN13', 'EAN-13'], ['EAN8', 'EAN-8'], ['UPC', 'UPC-A'], ['UPCE', 'UPC-E'], ['CODE39', 'Code 39'], ['ITF14', 'ITF-14'], ['ITF', 'ITF'], ['MSI', 'MSI'], ['pharmacode', 'Pharmacode'], ['codabar', 'Codabar']];
const SAMPLE = { CODE128: 'OFFGRID-2026', EAN13: '590123412345', EAN8: '9638507', UPC: '03600029145', UPCE: '01245714', CODE39: 'OFFGRID', ITF14: '1540014128876', ITF: '123456', MSI: '1234', pharmacode: '1234', codabar: 'A12345B' };
export function checkDigit(digits) { const d = digits.split('').map(Number).reverse(); const s = d.reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0); return (10 - s % 10) % 10; }
export default function mount(root, ctx) {
  const fixed = ctx.cfg.format;
  const fmt = select(FORMATS, fixed || 'CODE128'); const val = h('input', { type: 'text', value: SAMPLE[fixed || 'CODE128'] });
  const fg = color('#000000'), bg = color('#ffffff'); const w = range('Bar width', { min: 1, max: 5, value: 2 }); const ht = range('Height', { min: 30, max: 200, value: 90, unit: 'px' });
  const txt = check('Show the number under the bars', true);
  const svg = h('svg', { xmlns: 'http://www.w3.org/2000/svg' }); const box = h('div', { class: 'qr-out', style: { aspectRatio: 'auto', maxWidth: '520px', padding: '16px' } }); const msg = h('div'); const info = h('div', { class: 'note' });
  async function run() {
    const JsBarcode = await lib.barcode(); msg.replaceChildren(); info.textContent = '';
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); let ok = true;
    try { JsBarcode(s, val.value, { format: fmt.value, lineColor: fg.value, background: bg.value, width: w.value, height: ht.value, displayValue: txt.input.checked, margin: 10, valid: v => { ok = v; } }); } catch (e) { ok = false; }
    if (!ok) { box.replaceChildren(); msg.replaceChildren(err(hint(fmt.value))); return; }
    box.replaceChildren(s); s.style.maxWidth = '100%'; s.style.height = 'auto';
    if (['EAN13', 'UPC', 'EAN8'].includes(fmt.value)) { const need = { EAN13: 12, UPC: 11, EAN8: 7 }[fmt.value]; const v = val.value.replace(/\D/g, ''); info.textContent = v.length === need ? `Check digit added: ${checkDigit(v)} (full code ${v}${checkDigit(v)})` : v.length === need + 1 ? `Check digit ${v.slice(-1)} is ${+v.slice(-1) === checkDigit(v.slice(0, -1)) ? 'correct' : 'wrong, it should be ' + checkDigit(v.slice(0, -1))}.` : ''; }
  }
  const hint = f => ({ EAN13: 'EAN-13 needs 12 digits (the check digit is added) or 13 with a correct check digit.', EAN8: 'EAN-8 needs 7 or 8 digits.', UPC: 'UPC-A needs 11 digits, or 12 with a correct check digit.', UPCE: 'UPC-E needs 6 or 8 digits.', ITF14: 'ITF-14 needs 13 or 14 digits.', ITF: 'ITF needs an even number of digits.', CODE39: 'Code 39 takes A–Z, 0–9, space and - . $ / + %.', pharmacode: 'Pharmacode takes a number from 3 to 131070.', MSI: 'MSI takes digits only.', codabar: 'Codabar takes digits and - $ : / . + with start and stop letters A–D.' }[f] || 'That value does not fit this barcode format.');
  const save = async png => { const s = box.querySelector('svg'); if (!s) return; const x = new XMLSerializer().serializeToString(s); if (!png) return download(x, `barcode-${val.value}.svg`, 'image/svg+xml'); const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(x); await img.decode(); const sc = 3; const c = document.createElement('canvas'); c.width = img.width * sc; c.height = img.height * sc; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); download(await encode(c, 'png'), `barcode-${val.value}.png`); };
  const deb = debounce(run, 120);
  fmt.addEventListener('change', () => { val.value = SAMPLE[fmt.value]; run(); }); [val, fg, bg].forEach(x => x.addEventListener('input', deb)); [w.input, ht.input].forEach(x => x.addEventListener('input', deb)); txt.input.addEventListener('change', run);
  root.append(h('div', { class: 'row' }, fixed ? null : field('Format', fmt), field('Value', val), field('Bars', fg), field('Background', bg), txt), h('div', { class: 'row' }, w, ht), msg, box, info, h('div', { class: 'row' }, btn('Download PNG', () => save(true), 'primary'), btn('Download SVG', () => save(false))));
  run();
}
