// Image to ASCII art: plain text, coloured HTML or a PNG of the text.
import { h, btn, fileZone, makeCanvas, debounce, download, copy, outBox, toast } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { fileToCanvas, encode } from '../assets/js/imgio.js';

export const SETS = { standard: ' .:-=+*#%@', detailed: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$", blocks: ' ░▒▓█', simple: ' .oO@', binary: ' 01', dots: ' ⠁⠃⠇⠏⠟⠿⡿⣿' };
// Returns { text, cells: [[ch, r, g, b]] rows }
export function toAscii(img, { cols = 100, set = 'standard', invert = false, contrast = 0, aspect = .5 }) {
  const chars = SETS[set] || set; const rows = Math.max(1, Math.round(img.height / img.width * cols * aspect)); const [c, x] = makeCanvas(cols, rows); x.drawImage(img, 0, 0, cols, rows); const d = x.getImageData(0, 0, cols, rows).data;
  const k = (259 * (contrast + 255)) / (255 * (259 - contrast)); const out = [], cells = [];
  for (let y = 0; y < rows; y++) { let line = ''; const row = []; for (let X = 0; X < cols; X++) { const i = (y * cols + X) * 4; const a = d[i + 3] / 255; let l = (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) * a + 255 * (1 - a); l = Math.min(255, Math.max(0, k * (l - 128) + 128)); let t = l / 255; if (!invert) t = 1 - t; const ch = chars[Math.min(chars.length - 1, Math.floor(t * chars.length))]; line += ch; row.push([ch, d[i], d[i + 1], d[i + 2]]); } out.push(line.replace(/\s+$/, '')); cells.push(row); }
  return { text: out.join('\n'), cells };
}
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function toHtml(cells, bg = '#000') { return `<pre style="background:${bg};font:10px/1 monospace;letter-spacing:0">` + cells.map(r => r.map(([c, R, G, B]) => c === ' ' ? ' ' : `<span style="color:rgb(${R},${G},${B})">${esc(c)}</span>`).join('')).join('\n') + '</pre>'; }

export default function mount(root, ctx) {
  let img = null, res = null; const s = {};
  const ctl = controls([{ key: 'cols', type: 'range', label: 'Width (characters)', min: 20, max: 300, value: 100 }, { key: 'set', type: 'select', label: 'Characters', options: [['standard', 'Standard'], ['detailed', 'Detailed'], ['blocks', 'Blocks'], ['simple', 'Simple'], ['binary', '0 and 1'], ['dots', 'Braille dots']], value: 'standard' }, { key: 'contrast', type: 'range', label: 'Contrast', min: -100, max: 150, value: 20 }, { key: 'invert', type: 'check', label: 'Light text on dark', value: false }, { key: 'color', type: 'check', label: 'Colour preview', value: false }], s, () => draw());
  const box = outBox('', { rows: 14 }); box.querySelector('textarea, pre') && (box.style.fontFamily = 'monospace'); const prev = h('div', { style: { overflow: 'auto', maxHeight: '520px', borderRadius: '12px' } });
  const draw = debounce(() => { if (!img) return; res = toAscii(img, { cols: s.cols, set: s.set, invert: s.invert, contrast: s.contrast }); box.set(res.text);
    const pre = h('pre', { style: { margin: 0, padding: '12px', font: `${Math.max(4, Math.min(12, 900 / s.cols))}px/1 'OG jetbrains-mono', monospace`, background: s.invert || s.color ? '#0b0b0f' : '#fff', color: s.invert ? '#e5e7eb' : '#111', whiteSpace: 'pre' } });
    if (s.color) pre.innerHTML = res.cells.map(r => r.map(([c, R, G, B]) => c === ' ' ? ' ' : `<span style="color:rgb(${R},${G},${B})">${esc(c)}</span>`).join('')).join('\n'); else pre.textContent = res.text; prev.replaceChildren(pre); }, 60);
  const png = async () => { if (!res) return; const fs = 12; const lines = res.text.split('\n'); const [m, mx] = makeCanvas(1, 1); mx.font = `${fs}px monospace`; const cw = mx.measureText('M').width; const [c, x] = makeCanvas(Math.ceil(cw * s.cols + 24), fs * lines.length + 24); x.fillStyle = s.invert || s.color ? '#0b0b0f' : '#fff'; x.fillRect(0, 0, c.width, c.height); x.font = `${fs}px monospace`; x.textBaseline = 'top';
    res.cells.forEach((r, y) => r.forEach(([ch, R, G, B], X) => { if (ch === ' ') return; x.fillStyle = s.color ? `rgb(${R},${G},${B})` : s.invert ? '#e5e7eb' : '#111'; x.fillText(ch, 12 + X * cw, 12 + y * fs); })); download(await encode(c, 'png'), 'ascii-art.png'); };
  const zone = fileZone({ accept: 'image/*', label: 'Choose an image', onFiles: async ([f]) => { try { img = await fileToCanvas(f, { maxPx: 1600 }); } catch (e) { return toast(e.message, 'bad'); } draw(); } });
  root.append(zone, ctl, prev, box, h('div', { class: 'row' }, btn('Copy text', () => res && copy(res.text), 'primary'), btn('Download .txt', () => res && download(res.text, 'ascii-art.txt', 'text/plain')), btn('Download coloured HTML', () => res && download(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000">${toHtml(res.cells)}`, 'ascii-art.html', 'text/html')), btn('Download PNG', png)));
  if (ctx.files?.length) zone.take(ctx.files);
}
