// Image file input and output: decode a file to a canvas, and encode a canvas to PNG, JPG, WebP, AVIF, BMP, ICO or GIF.
import { makeCanvas, toBlob, baseName, loadImg, lib } from './ui.js';

export const FORMATS = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP'], ['avif', 'AVIF'], ['bmp', 'BMP'], ['gif', 'GIF'], ['ico', 'ICO']];
export const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp', avif: 'avif', bmp: 'bmp', gif: 'gif', ico: 'ico' };
const canEnc = {};
export async function canEncode(fmt) { if (['bmp', 'gif', 'ico', 'png', 'jpeg'].includes(fmt)) return true; if (fmt in canEnc) return canEnc[fmt]; const [c] = makeCanvas(2, 2); const b = await toBlob(c, 'image/' + fmt); return canEnc[fmt] = !!b && b.type === 'image/' + fmt; }

export async function fileToCanvas(file, { maxPx = 0 } = {}) {
  let src; try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { src = await loadImg(file); }
  let w = src.width || src.naturalWidth, h = src.height || src.naturalHeight; if (!w || !h) throw new Error(`Could not read ${file.name} as an image.`);
  if (maxPx && Math.max(w, h) > maxPx) { const k = maxPx / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
  const [c, x] = makeCanvas(w, h); x.drawImage(src, 0, 0, w, h); src.close?.(); return c;
}
export function flatten(c, bg = '#ffffff') { const [o, x] = makeCanvas(c.width, c.height); x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); x.drawImage(c, 0, 0); return o; }

function bmp(c) { const W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H).data; const row = W * 4, size = 54 + 84 + row * H; const b = new ArrayBuffer(size - 84 + 84), v = new DataView(b);
  v.setUint8(0, 0x42); v.setUint8(1, 0x4d); v.setUint32(2, size, true); v.setUint32(10, 54 + 84, true); v.setUint32(14, 124, true); v.setInt32(18, W, true); v.setInt32(22, -H, true); v.setUint16(26, 1, true); v.setUint16(28, 32, true); v.setUint32(30, 3, true); v.setUint32(34, row * H, true); v.setUint32(38, 2835, true); v.setUint32(42, 2835, true);
  v.setUint32(54, 0x00ff0000, true); v.setUint32(58, 0x0000ff00, true); v.setUint32(62, 0x000000ff, true); v.setUint32(66, 0xff000000, true); v.setUint32(70, 0x73524742, true);
  let o = 138; for (let i = 0; i < d.length; i += 4) { v.setUint8(o++, d[i + 2]); v.setUint8(o++, d[i + 1]); v.setUint8(o++, d[i]); v.setUint8(o++, d[i + 3]); } return new Blob([b], { type: 'image/bmp' }); }
export async function gifFromCanvases(canvases, { delay = 100, loop = 0, colors = 256, dither = false } = {}) {
  const { GIFEncoder, quantize, applyPalette } = await lib.gifenc(); const g = GIFEncoder();
  for (const c of canvases) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const pal = quantize(d, colors, { format: 'rgba4444', oneBitAlpha: true }); const idx = applyPalette(d, pal, 'rgba4444'); const ti = pal.findIndex(p => p[3] === 0); g.writeFrame(idx, c.width, c.height, { palette: pal, delay: Array.isArray(delay) ? delay.shift() : delay, repeat: loop, transparent: ti >= 0, transparentIndex: Math.max(0, ti) }); }
  g.finish(); return new Blob([g.bytes()], { type: 'image/gif' });
}
export async function encode(c, fmt, quality = .9, { bg } = {}) {
  if (fmt === 'jpeg' || bg) c = flatten(c, bg || '#ffffff');
  if (fmt === 'bmp') return bmp(c);
  if (fmt === 'gif') return gifFromCanvases([c]);
  if (fmt === 'ico') { const { makeIco } = await import('../../tools/favicon.js'); const sizes = [16, 32, 48, 64, 128, 256].filter(s => s <= Math.max(c.width, c.height) || s <= 48); return makeIco(sizes.map(s => { const [o, x] = makeCanvas(s, s); const k = Math.min(s / c.width, s / c.height); x.imageSmoothingQuality = 'high'; x.drawImage(c, (s - c.width * k) / 2, (s - c.height * k) / 2, c.width * k, c.height * k); return o; })); }
  if (!(await canEncode(fmt))) throw new Error(`This browser cannot save ${fmt.toUpperCase()} files. Try Chrome or Edge, or pick another format.`);
  return toBlob(c, 'image/' + fmt, quality);
}
export const outName = (name, fmt, suffix = '') => baseName(name) + suffix + '.' + EXT[fmt];
export function fmtOf(file) { const t = (file.type || '').replace('image/', ''); const e = (file.name.split('.').pop() || '').toLowerCase(); return t === 'jpg' ? 'jpeg' : t || (e === 'jpg' ? 'jpeg' : e); }
// Find the highest JPG/WebP quality that keeps the file under a byte target.
export async function encodeToSize(c, fmt, maxBytes) { let lo = .05, hi = .95, best = null; for (let i = 0; i < 8; i++) { const q = (lo + hi) / 2; const b = await encode(c, fmt, q); if (b.size <= maxBytes) { best = b; lo = q; } else hi = q; } return best || encode(c, fmt, .05); }
export function thumbURL(c, max = 96) { const k = Math.min(1, max / Math.max(c.width, c.height)); const [t, x] = makeCanvas(c.width * k, c.height * k); x.drawImage(c, 0, 0, t.width, t.height); return t.toDataURL('image/png'); }
