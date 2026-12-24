// Pull a handwritten signature off a photo or scan: remove the paper, recolour the ink, crop, export a transparent PNG.
import { h, fileZone, loadImg, makeCanvas, range, check, select, btn, download, toBlob, baseName } from '../assets/js/ui.js';

export function otsu(hist, total) { let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i]; let sB = 0, wB = 0, best = 0, th = 128; for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF; const v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; th = i; } } return th; }
export function extract(src, { thresh, soft = 20, ink = 'keep', crop = true, pad = 12 }) {
  const W = src.width, H = src.height; const s = src.getContext('2d').getImageData(0, 0, W, H); const d = s.data;
  // local background estimate: blur of luminance over large blocks to cope with shadows
  const L = new Float32Array(W * H); for (let i = 0; i < W * H; i++) L[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  const B = 32, bw = Math.ceil(W / B), bh = Math.ceil(H / B), bg = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) { const vals = []; for (let y = by * B; y < Math.min(H, by * B + B); y += 2) for (let x = bx * B; x < Math.min(W, bx * B + B); x += 2) vals.push(L[y * W + x]); vals.sort((a, b) => a - b); bg[by * bw + bx] = vals[Math.floor(vals.length * .9)] || 255; }
  const N = new Uint8ClampedArray(W * H); const hist = new Array(256).fill(0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = Math.min(255, L[y * W + x] / Math.max(1, bg[Math.min(bh - 1, y / B | 0) * bw + Math.min(bw - 1, x / B | 0)]) * 255); N[y * W + x] = v; hist[v | 0]++; }
  const th = thresh ?? Math.min(220, otsu(hist, W * H) + 10);
  const out = new ImageData(W, H); const o = out.data; let x0 = W, y0 = H, x1 = -1, y1 = -1;
  const inkRGB = { black: [20, 20, 24], blue: [16, 48, 150], navy: [18, 30, 80] }[ink];
  for (let i = 0; i < W * H; i++) { const v = N[i]; let a = v <= th - soft ? 255 : v >= th ? 0 : Math.round(255 * (th - v) / soft); if (a < 10) a = 0;
    if (a) { const x = i % W, y = i / W | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const c = inkRGB || [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]].map(z => Math.max(0, z - 30)); o[i * 4] = c[0]; o[i * 4 + 1] = c[1]; o[i * 4 + 2] = c[2]; o[i * 4 + 3] = a; }
  const [c, x] = makeCanvas(W, H); x.putImageData(out, 0, 0); if (!crop || x1 < 0) return { canvas: c, th };
  const cx = Math.max(0, x0 - pad), cy = Math.max(0, y0 - pad), cw = Math.min(W, x1 + pad) - cx, ch = Math.min(H, y1 + pad) - cy; const [c2, x2] = makeCanvas(cw, ch); x2.drawImage(c, cx, cy, cw, ch, 0, 0, cw, ch); return { canvas: c2, th };
}
export default function mount(root, ctx) {
  let src, file, auto; const out = h('div', { class: 'cols' }); const before = h('div'), after = h('div', { class: 'sig-out' });
  const th = range('Paper removal', { min: 60, max: 250, value: 0, unit: '' }); const autoC = check('Automatic', true); const soft = range('Edge softness', { min: 1, max: 60, value: 18 });
  const ink = select([['keep', 'Keep ink colour'], ['black', 'Black'], ['blue', 'Blue'], ['navy', 'Navy']], 'keep'); const crop = check('Crop to the signature', true);
  let res;
  const run = () => { if (!src) return; res = extract(src, { thresh: autoC.input.checked ? null : th.value, soft: soft.value, ink: ink.value, crop: crop.input.checked }); if (autoC.input.checked) th.value = res.th; res.canvas.className = 'preview'; after.replaceChildren(res.canvas, h('div', { class: 'note' }, `${res.canvas.width} × ${res.canvas.height} px, transparent background`)); };
  const load = async f => { file = f; const img = await loadImg(URL.createObjectURL(f)); const s = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight)); const [c, x] = makeCanvas(img.naturalWidth * s, img.naturalHeight * s); x.drawImage(img, 0, 0, c.width, c.height); src = c; before.replaceChildren(h('img', { class: 'preview', src: img.src })); run(); };
  th.input.addEventListener('input', () => { autoC.input.checked = false; run(); }); [soft.input].forEach(e => e.addEventListener('input', run)); [ink, autoC.input, crop.input].forEach(e => e.addEventListener('change', run));
  root.append(fileZone({ accept: 'image/*', label: 'Choose a photo or scan of a signature', sub: 'Dark ink on light paper works best. Nothing leaves this browser.', onFiles: fs => load(fs[0]) }),
    h('div', { class: 'row' }, autoC, th, soft), h('div', { class: 'row' }, ink, crop, btn('Download PNG', async () => res && download(await toBlob(res.canvas), baseName(file.name) + '-signature.png'), 'primary')), h('div', { class: 'cols' }, before, after));
  if (ctx.files?.[0]) load(ctx.files[0]);
}
