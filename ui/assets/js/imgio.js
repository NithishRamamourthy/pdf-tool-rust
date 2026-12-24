// Image file input and output: open a file as a canvas, and save a canvas in any format. The saving is done by the Rust engine.
import { makeCanvas, toBlob, baseName, loadImg, lib } from './ui.js';
import { call } from './native.js';
import { pixels, sniff, toCanvas } from './imgnative.js';

export const FORMATS = [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP'], ['avif', 'AVIF'], ['bmp', 'BMP'], ['tiff', 'TIFF'], ['gif', 'GIF'], ['ico', 'ICO']];
export const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp', avif: 'avif', bmp: 'bmp', gif: 'gif', ico: 'ico', tiff: 'tif' };

async function tiff(file) { try { return await toCanvas((await call('img.run', { steps: [], out: { fmt: 'raw', view: 0 } }, [file])).files[0]); } catch (e) { if (e.code !== 'unsupported') throw e; } // rare kinds of TIFF
  const UTIF = await lib.utif(); const buf = await file.arrayBuffer(); const [p] = UTIF.decode(buf); UTIF.decodeImage(buf, p); const [c, x] = makeCanvas(p.width, p.height); x.putImageData(new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(p)), p.width, p.height), 0, 0); return c; }
export async function fileToCanvas(file, { maxPx = 0, minPx = 0 } = {}) {
  let src; if (await sniff(file) === 'tiff') src = await tiff(file); else try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { try { src = await loadImg(file); } catch { throw new Error(`${file.name} could not be opened as an image.`); } }
  let w = src.width || src.naturalWidth, h = src.height || src.naturalHeight; if (!w || !h) throw new Error(`Could not read ${file.name} as an image.`);
  if (maxPx && Math.max(w, h) > maxPx) { const k = maxPx / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
  if (minPx && Math.max(w, h) < minPx && (/svg/.test(file.type) || /\.svg$/i.test(file.name))) { const k = minPx / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); } // drawings can grow without blurring
  if (w * h > 268e6 || Math.max(w, h) > 65535) throw new Error(`${file.name} is ${w} × ${h} px, which is too big to show here. Make it smaller with Image Resizer first.`);
  const [c, x] = makeCanvas(w, h); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h); src.close?.(); return c;
}
export function flatten(c, bg = '#ffffff') { const [o, x] = makeCanvas(c.width, c.height); x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); x.drawImage(c, 0, 0); return o; }
export async function encode(c, fmt, quality = .9, { bg } = {}) {
  try { return (await call('img.run', { steps: [], out: { fmt, q: quality, bg: bg || (fmt === 'jpeg' ? '#ffffff' : null) } }, [pixels(c)])).files[0].blob; }
  catch (e) { if (e.code !== 'unknown_op') throw e; return toBlob(fmt === 'jpeg' || bg ? flatten(c, bg) : c, 'image/' + fmt, quality); } // a test build without the picture engine
}
/** Canvases as PNG or other files in one ZIP. files: [{ name, canvas | canvases (for .ico), fmt, q }], texts: [{ name, text }] */
export async function packZip(files, texts, zip) { const ins = []; const add = c => ins.push(pixels(c)) - 1; const list = files.map(f => ({ name: f.name, from: (f.canvases || [f.canvas]).map(add), fmt: f.fmt || (f.canvases ? 'ico' : 'png'), q: f.q ?? .92 })); return (await call('img.pack', { files: list, texts, zip }, ins)).files[0].blob; }
export const outName = (name, fmt, suffix = '') => baseName(name) + suffix + '.' + EXT[fmt];
export function fmtOf(file) { const t = (file.type || '').replace('image/', ''); const e = (file.name.split('.').pop() || '').toLowerCase(); const f = t || e; return { jpg: 'jpeg', tif: 'tiff', 'x-icon': 'ico', 'vnd.microsoft.icon': 'ico', 'x-ms-bmp': 'bmp' }[f] || f; }
