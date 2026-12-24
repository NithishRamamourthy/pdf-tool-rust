// Blur & redact areas of an image (cfg.mode 'redact'), or paint over a mark to fill it from its surroundings (cfg.mode 'inpaint').
import { h, btn, fileZone, makeCanvas, download, select, field, range } from '../assets/js/ui.js';
import { fileToCanvas, encode, outName, fmtOf, EXT } from '../assets/js/imgio.js';
import { blur, copyCanvas } from '../assets/js/imgfx.js';

// Fill masked pixels from the edge inwards ("onion peel"), then smooth the filled part a little.
export function inpaint(c, mask) { // mask: Uint8Array, 1 = fill
  const W = c.width, H = c.height, x = c.getContext('2d'); const id = x.getImageData(0, 0, W, H), d = id.data; const m = mask.slice(); let left = m.reduce((a, b) => a + b, 0); const N = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]; let guard = 0;
  let x0 = W, y0 = H, x1 = 0, y1 = 0; for (let i = 0; i < m.length; i++) if (m[i]) { const X = i % W, Y = i / W | 0; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; }
  while (left > 0 && guard++ < 4000) { const fill = []; for (let y = y0; y <= y1; y++) for (let xx = x0; xx <= x1; xx++) { const i = y * W + xx; if (!m[i]) continue; let r = 0, g = 0, b = 0, n = 0; for (const [dx, dy] of N) { const X = xx + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const j = Y * W + X; if (m[j]) continue; const w = dx && dy ? .7 : 1; r += d[j * 4] * w; g += d[j * 4 + 1] * w; b += d[j * 4 + 2] * w; n += w; } if (n >= 1.7) fill.push([i, r / n, g / n, b / n]); }
    if (!fill.length) break; for (const [i, r, g, b] of fill) { d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255; m[i] = 0; } left -= fill.length; }
  for (let pass = 0; pass < 3; pass++) for (let y = Math.max(1, y0); y <= Math.min(H - 2, y1); y++) for (let xx = Math.max(1, x0); xx <= Math.min(W - 2, x1); xx++) { const i = y * W + xx; if (!mask[i]) continue; for (let k = 0; k < 3; k++) d[i * 4 + k] = (d[(i - 1) * 4 + k] + d[(i + 1) * 4 + k] + d[(i - W) * 4 + k] + d[(i + W) * 4 + k] + d[i * 4 + k] * 2) / 6; }
  x.putImageData(id, 0, 0); return c;
}
export function applyRedaction(src, rects) {
  const o = copyCanvas(src), x = o.getContext('2d');
  for (const r of rects) { const { x: X, y: Y, w, h: hh, kind, amt } = r; if (w < 1 || hh < 1) continue; x.save(); x.beginPath(); x.rect(X, Y, w, hh); x.clip();
    if (kind === 'black' || kind === 'white') { x.fillStyle = kind === 'black' ? '#000' : '#fff'; x.fillRect(X, Y, w, hh); }
    else if (kind === 'pixelate') { const s = Math.max(2, amt); const [sm, sx] = makeCanvas(Math.ceil(w / s), Math.ceil(hh / s)); sx.drawImage(src, X, Y, w, hh, 0, 0, sm.width, sm.height); x.imageSmoothingEnabled = false; x.drawImage(sm, 0, 0, sm.width, sm.height, X, Y, sm.width * s, sm.height * s); }
    else { const pad = amt * 2; const [part, px] = makeCanvas(w + pad * 2, hh + pad * 2); px.drawImage(src, X - pad, Y - pad, w + pad * 2, hh + pad * 2, 0, 0, part.width, part.height); const b = blur(part, amt); x.drawImage(b, pad, pad, w, hh, X, Y, w, hh); }
    x.restore(); }
  return o;
}

export default function mount(root, ctx) {
  const mode = ctx.cfg.mode || 'redact'; let file = null, src = null, view = null, rects = [], mask = null, scale = 1;
  const stage = h('div', { class: 'crop-stage', style: { cursor: 'crosshair' } }); const work = h('div', { class: 'stack', style: { display: 'none' } });
  const kind = select([['blur', 'Blur'], ['pixelate', 'Pixelate'], ['black', 'Black box'], ['white', 'White box']], ctx.cfg.style || 'blur'); const amt = range('Strength', { min: 2, max: 60, value: 16 }); const brush = range('Brush size', { min: 4, max: 120, value: 24, unit: 'px' });
  const fmt = select([['keep', 'Same as original'], ['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']], 'keep'); const note = h('div', { class: 'note' });
  const paint = () => { const ctxv = view.getContext('2d'); if (mode === 'redact') { const r = applyRedaction(src, rects); ctxv.drawImage(r, 0, 0); stage.querySelectorAll('.mark-rect').forEach(e => e.remove()); } else { ctxv.drawImage(src, 0, 0); const [mc, mx] = makeCanvas(src.width, src.height); const id = mx.createImageData(src.width, src.height); for (let i = 0; i < mask.length; i++) if (mask[i]) { id.data[i * 4] = 255; id.data[i * 4 + 1] = 40; id.data[i * 4 + 2] = 90; id.data[i * 4 + 3] = 150; } mx.putImageData(id, 0, 0); ctxv.drawImage(mc, 0, 0); } note.textContent = mode === 'redact' ? `${rects.length} area${rects.length === 1 ? '' : 's'} covered.` : 'Paint over the mark, then press Fill.'; };
  let drag = null; const toImg = e => { const r = view.getBoundingClientRect(); const k = src.width / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
  const stamp = (px, py) => { const rad = brush.value * src.width / view.getBoundingClientRect().width / 2; for (let y = Math.max(0, py - rad | 0); y < Math.min(src.height, py + rad); y++) for (let xx = Math.max(0, px - rad | 0); xx < Math.min(src.width, px + rad); xx++) if ((xx - px) ** 2 + (y - py) ** 2 <= rad * rad) mask[(y | 0) * src.width + (xx | 0)] = 1; };
  stage.addEventListener('pointerdown', e => { if (!src) return; stage.setPointerCapture(e.pointerId); const [px, py] = toImg(e); drag = { px, py, el: null }; if (mode === 'inpaint') { stamp(px, py); paint(); } });
  stage.addEventListener('pointermove', e => { if (!drag) return; const [px, py] = toImg(e); if (mode === 'inpaint') { const steps = Math.ceil(Math.hypot(px - drag.px, py - drag.py) / 3) || 1; for (let i = 1; i <= steps; i++) stamp(drag.px + (px - drag.px) * i / steps, drag.py + (py - drag.py) * i / steps); drag.px = px; drag.py = py; paint(); return; }
    if (!drag.el) { drag.el = h('div', { class: 'mark-rect' }); stage.append(drag.el); } const k = view.getBoundingClientRect().width / src.width; const x0 = Math.min(drag.px, px), y0 = Math.min(drag.py, py); Object.assign(drag.el.style, { left: x0 * k + 'px', top: y0 * k + 'px', width: Math.abs(px - drag.px) * k + 'px', height: Math.abs(py - drag.py) * k + 'px' }); drag.end = [px, py]; });
  stage.addEventListener('pointerup', () => { if (!drag) return; if (mode === 'redact' && drag.end) { const [px, py] = drag.end; const r = { x: Math.round(Math.min(drag.px, px)), y: Math.round(Math.min(drag.py, py)), w: Math.round(Math.abs(px - drag.px)), h: Math.round(Math.abs(py - drag.py)), kind: kind.value, amt: Math.max(2, Math.round(amt.value * src.width / 1200)) }; if (r.w > 2 && r.h > 2) rects.push(r); paint(); } drag = null; });
  const save = async () => { let f = fmt.value === 'keep' ? fmtOf(file) : fmt.value; if (!EXT[f] || ['gif', 'ico', 'bmp'].includes(f)) f = 'png'; const out = mode === 'redact' ? applyRedaction(src, rects) : src; download(await encode(out, f, .92), outName(file.name, f, mode === 'redact' ? '-redacted' : '-cleaned')); };
  const zone = fileZone({ accept: 'image/*', label: mode === 'redact' ? 'Choose an image to redact' : 'Choose an image', onFiles: async ([f]) => { file = f; src = await fileToCanvas(f); view = copyCanvas(src); stage.replaceChildren(view); view.style.cssText = 'display:block;max-width:100%;max-height:600px'; rects = []; mask = new Uint8Array(src.width * src.height); work.style.display = ''; paint(); } });
  const tools = mode === 'redact' ? h('div', { class: 'row center' }, field('Effect for new areas', kind), amt, btn('Undo last', () => { rects.pop(); paint(); }, 'small'), btn('Clear all', () => { rects = []; paint(); }, 'small ghost'))
    : h('div', { class: 'row center' }, brush, btn('Fill painted area', () => { const big = mask.reduce((a, b) => a + b, 0); if (!big) return; inpaint(src, mask); mask.fill(0); paint(); }, 'primary'), btn('Clear paint', () => { mask.fill(0); paint(); }, 'small ghost'));
  work.append(h('div', { class: 'note' }, mode === 'redact' ? 'Drag over each part to hide, such as faces, names, card numbers or addresses. Black boxes are the safest choice, because blur and pixelation can sometimes be reversed.' : 'Paint over a small mark, logo or date stamp, then press Fill. It works best on small marks over plain or smooth backgrounds. Only remove watermarks from pictures you own or have the right to edit.'),
    tools, stage, note, h('div', { class: 'row center' }, field('Save as', fmt), btn('Save image', save, 'primary')));
  root.append(zone, work); if (ctx.files?.length) zone.take(ctx.files);
}
