// Image information tools (cfg.mode): 'meta' metadata viewer, 'dims' dimensions table, 'viewer', 'compare', 'base64'.
import { h, btn, fileZone, makeCanvas, download, copy, toast, lib, fmtBytes, readDataURL, table, kv, outBox, statGrid, extOf, err } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { fileToCanvas } from '../assets/js/imgio.js';
import { Pic, latest, ncall, sniff, toCanvas } from '../assets/js/imgnative.js';
import { callMeta } from '../assets/js/native.js';
import { compareView } from './imgfilter.js';

/** Width and height, the right way up. The engine reads them from the first bytes; the page opens AVIF and SVG. */
async function sizeOf(f) { if (await sniff(f)) { const [i] = await callMeta('img.info', {}, [f]); if (!i.error) return { width: i.w, height: i.h }; } const c = await fileToCanvas(f); return { width: c.width, height: c.height }; }
const gcd = (a, b) => b ? gcd(b, a % b) : a;
export const ratioOf = (w, hh) => { const g = gcd(w, hh) || 1; const a = w / g, b = hh / g; return a <= 50 && b <= 50 ? `${a}:${b}` : (w / hh).toFixed(3) + ':1'; };
const fmtVal = v => v instanceof Date ? v.toLocaleString() : Array.isArray(v) || ArrayBuffer.isView(v) ? (v.length > 16 ? `[${v.length} values]` : [...v].join(', ')) : typeof v === 'object' && v ? JSON.stringify(v).slice(0, 200) : typeof v === 'number' ? +v.toFixed(6) + '' : String(v);

function meta(root, ctx) {
  const out = h('div', { class: 'stack' });
  const show = async f => { const c = await sizeOf(f).catch(() => null); let m = null; try { const exifr = await lib.exifr(); m = await exifr.parse(f, { tiff: true, exif: true, gps: true, iptc: true, xmp: true, icc: true, jfif: true, ihdr: true, mergeOutput: false, translateValues: true, reviveValues: true }); } catch (e) { m = null; }
    const basics = [['File name', f.name], ['File size', fmtBytes(f.size)], ['Type', f.type || extOf(f.name)], ['Last modified', new Date(f.lastModified).toLocaleString()]]; if (c) basics.push(['Dimensions', `${c.width} × ${c.height} px`], ['Megapixels', (c.width * c.height / 1e6).toFixed(2)], ['Aspect ratio', ratioOf(c.width, c.height)]);
    const parts = [h('h3', null, 'File'), kv(basics)]; let flat = {};
    if (m) { for (const [sec, obj] of Object.entries(m)) { if (!obj || typeof obj !== 'object') continue; const rows = Object.entries(obj).filter(([, v]) => v != null && v !== '').map(([k, v]) => { flat[sec + '.' + k] = v; return [k, fmtVal(v)]; }); if (rows.length) parts.push(h('h3', null, sec.toUpperCase()), table(['Field', 'Value'], rows)); }
      const g = m.gps; if (g && g.latitude != null) parts.splice(2, 0, h('div', { class: 'note' }, `This photo carries a GPS location: ${g.latitude.toFixed(6)}, ${g.longitude.toFixed(6)}. Anyone you send the original file to can see it. The Remove Metadata tool strips it.`)); }
    else parts.push(h('div', { class: 'note' }, 'No camera or editing metadata was found in this file.'));
    parts.push(h('div', { class: 'row' }, btn('Download as JSON', () => download(JSON.stringify({ file: Object.fromEntries(basics), ...flat }, (k, v) => ArrayBuffer.isView(v) ? [...v] : v, 2), f.name + '.metadata.json', 'application/json'))));
    out.replaceChildren(...parts); };
  const zone = fileZone({ accept: 'image/*,.heic,.heif,.tif,.tiff', label: 'Choose a photo', onFiles: ([f]) => show(f) }); root.append(zone, out); if (ctx.files?.length) zone.take(ctx.files);
}

function dims(root, ctx) {
  let rows = []; const out = h('div');
  const render = () => { out.replaceChildren(rows.length ? table(['File', 'Width', 'Height', 'Ratio', 'Megapixels', 'Size'], rows.map(r => [r.name, r.w, r.h, r.ratio, r.mp, fmtBytes(r.size)]), { numeric: [1, 2, 4] }) : '', rows.length ? h('div', { class: 'row' }, btn('Copy as CSV', () => copy(csv())), btn('Download CSV', () => download(csv(), 'image-dimensions.csv', 'text/csv')), btn('Clear', () => { rows = []; render(); }, 'ghost')) : ''); };
  const csv = () => 'file,width,height,ratio,megapixels,bytes\n' + rows.map(r => [JSON.stringify(r.name), r.w, r.h, r.ratio, r.mp, r.size].join(',')).join('\n');
  const zone = fileZone({ accept: 'image/*', multiple: true, label: 'Choose images', onFiles: async fs => { for (const f of fs) { try { const b = await sizeOf(f); rows.push({ name: f.name, w: b.width, h: b.height, ratio: ratioOf(b.width, b.height), mp: (b.width * b.height / 1e6).toFixed(2), size: f.size }); } catch { rows.push({ name: f.name, w: '?', h: '?', ratio: '', mp: '', size: f.size }); } } render(); } });
  root.append(zone, out); if (ctx.files?.length) zone.take(ctx.files);
}

function viewer(root, ctx) {
  let files = [], idx = 0, z = 1, px = 0, py = 0, rot = 0, img = null; const s = {};
  const im = h('img', { draggable: false, style: { position: 'absolute', left: '50%', top: '50%', transformOrigin: 'center', imageRendering: 'auto', maxWidth: 'none' } });
  const stage = h('div', { class: 'gen-prev checker', style: { height: '62vh', padding: 0, cursor: 'grab', touchAction: 'none' } }, im); const bar = h('div', { class: 'note' });
  const apply = () => { im.style.transform = `translate(calc(-50% + ${px}px), calc(-50% + ${py}px)) rotate(${rot}deg) scale(${z})`; im.style.imageRendering = z > 3 ? 'pixelated' : 'auto'; if (img) bar.textContent = `${idx + 1} of ${files.length} · ${files[idx].name} · ${img.naturalWidth} × ${img.naturalHeight} px · ${fmtBytes(files[idx].size)} · ${Math.round(z * 100)}%`; };
  const fitZ = () => { if (!img) return; const r = stage.getBoundingClientRect(); z = Math.min(1, (r.width - 20) / img.naturalWidth, (r.height - 20) / img.naturalHeight); px = py = 0; apply(); };
  const open = async i => { idx = (i + files.length) % files.length; const url = URL.createObjectURL(files[idx]); im.onload = () => { img = im; rot = 0; fitZ(); }; im.src = url; };
  stage.addEventListener('wheel', e => { e.preventDefault(); z = Math.min(40, Math.max(.02, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); apply(); }, { passive: false });
  let drag = null; stage.addEventListener('pointerdown', e => { drag = [e.clientX - px, e.clientY - py]; stage.setPointerCapture(e.pointerId); stage.style.cursor = 'grabbing'; }); stage.addEventListener('pointermove', e => { if (!drag) return; px = e.clientX - drag[0]; py = e.clientY - drag[1]; apply(); }); stage.addEventListener('pointerup', () => { drag = null; stage.style.cursor = 'grab'; });
  const bgCtl = controls([{ key: 'bg', type: 'seg', options: [['checker', 'Checker'], ['light', 'Light'], ['dark', 'Dark']], value: 'checker' }], s, () => { stage.classList.toggle('checker', s.bg === 'checker'); stage.style.background = s.bg === 'light' ? '#fff' : s.bg === 'dark' ? '#111' : ''; });
  const keys = e => { if (!stage.isConnected) return document.removeEventListener('keydown', keys); if (!files.length || /input|textarea|select/i.test(document.activeElement?.tagName)) return; if (e.key === 'ArrowRight') open(idx + 1); else if (e.key === 'ArrowLeft') open(idx - 1); else if (e.key === '+' || e.key === '=') { z *= 1.25; apply(); } else if (e.key === '-') { z /= 1.25; apply(); } else if (e.key === '0') fitZ(); else if (e.key === '1') { z = 1; apply(); } }; document.addEventListener('keydown', keys);
  const zone = fileZone({ accept: 'image/*,.svg', multiple: true, label: 'Open images', onFiles: fs => { files = fs; open(0); } });
  root.append(zone, h('div', { class: 'row' }, btn('◀ Previous', () => files.length && open(idx - 1), 'small'), btn('Next ▶', () => files.length && open(idx + 1), 'small'), btn('Fit', fitZ, 'small'), btn('100%', () => { z = 1; apply(); }, 'small'), btn('Zoom in', () => { z *= 1.25; apply(); }, 'small'), btn('Zoom out', () => { z /= 1.25; apply(); }, 'small'), btn('Rotate', () => { rot = (rot + 90) % 360; apply(); }, 'small'), btn('Full screen', () => stage.requestFullscreen?.(), 'small'), bgCtl), stage, bar, h('div', { class: 'note' }, 'Scroll to zoom, drag to move, arrow keys for the next or previous image.'));
  if (ctx.files?.length) zone.take(ctx.files);
}

// Pixel difference between two canvases of the same size. Returns { canvas, changed (0-1) }
export function diff(a, b, thr = 16) { const W = Math.max(a.width, b.width), H = Math.max(a.height, b.height); const get = c => { const [o, x] = makeCanvas(W, H); x.drawImage(c, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; }; const A = get(a), B = get(b); const [o, x] = makeCanvas(W, H); const im = x.createImageData(W, H); const d = im.data; let n = 0;
  for (let i = 0; i < A.length; i += 4) { const dd = Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) + Math.abs(A[i + 3] - B[i + 3]); const g = (A[i] * .3 + A[i + 1] * .59 + A[i + 2] * .11) * .35 + 160; if (dd > thr) { n++; d[i] = 255; d[i + 1] = 0; d[i + 2] = 80; } else { d[i] = d[i + 1] = d[i + 2] = g; } d[i + 3] = 255; }
  x.putImageData(im, 0, 0); return { canvas: o, changed: n / (W * H) }; }

function compare(root, ctx) {
  const pics = [null, null]; const s = {}; const view = h('div', { class: 'stack' }); const cmp = compareView();
  const showDiff = latest(async (a, b) => { const st = statsOf(); try { const { files, meta } = await ncall('img.diff', { a: a.id, b: b.id, thr: s.thr }); if (s.view !== 'diff' || pics[0]?.p !== a || pics[1]?.p !== b) return; const c = await toCanvas(files[0]); c.style.cssText = 'max-width:100%;max-height:520px'; view.replaceChildren(st, h('div', { class: 'note' }, `${(meta.changed * 100).toFixed(2)}% of pixels differ. They are shown in pink.`), c); } catch (e) { view.replaceChildren(st, err(e)); } });
  const statsOf = () => statGrid([['Image A', `${pics[0].p.w} × ${pics[0].p.h}`], ['Image B', `${pics[1].p.w} × ${pics[1].p.h}`], ['Sizes', `${fmtBytes(pics[0].f.size)} vs ${fmtBytes(pics[1].f.size)}`]]);
  const ctl = controls([{ key: 'view', type: 'seg', options: [['slider', 'Slider'], ['side', 'Side by side'], ['diff', 'Differences']], value: 'slider' }, { key: 'thr', type: 'range', label: 'Difference sensitivity', min: 0, max: 200, value: 30 }], s, () => draw());
  function draw() { if (!pics[0] || !pics[1]) return view.replaceChildren(h('div', { class: 'note' }, 'Add both images to compare them.')); const [a, b] = pics.map(p => p.p.view); const same = a.width === b.width && a.height === b.height; const stats = statsOf();
    if (s.view === 'slider') { const W = Math.max(a.width, b.width), H = Math.max(a.height, b.height); const sc = c => { if (c.width === W && c.height === H) return c; const [o, x] = makeCanvas(W, H); x.drawImage(c, 0, 0, W, H); return o; }; cmp.set(sc(a), sc(b)); view.replaceChildren(stats, cmp, same ? '' : h('div', { class: 'note' }, 'The images are different sizes, so both are stretched to the larger size.')); }
    else if (s.view === 'side') { const st = { maxWidth: '100%', maxHeight: '480px' }; const ca = h('canvas', { style: st }), cb = h('canvas', { style: st }); for (const [c, src] of [[ca, a], [cb, b]]) { c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); } view.replaceChildren(stats, h('div', { class: 'cols' }, h('div', null, h('b', null, 'A'), ca), h('div', null, h('b', null, 'B'), cb))); }
    else showDiff(pics[0].p, pics[1].p); }
  const put = async (i, f) => { try { const p = await Pic.open(f, { max: 3000, view: 0 }); pics[i]?.p.close(); pics[i] = { f, p }; draw(); } catch (e) { view.replaceChildren(err(e)); } };
  const z = i => fileZone({ accept: 'image/*', label: i ? 'Image B' : 'Image A', onFiles: ([f]) => put(i, f) });
  root.append(h('div', { class: 'cols' }, z(0), z(1)), ctl, view); draw();
  if (ctx.files?.length >= 2) ctx.files.slice(0, 2).forEach((f, i) => put(i, f));
}

function base64(root, ctx) {
  const out = h('div', { class: 'stack' });
  const show = async f => { const url = await readDataURL(f); const raw = url.split(',')[1]; const c = await sizeOf(f).catch(() => null);
    const snip = (label, text) => h('div', null, h('label', { class: 'lbl' }, label), outBox(text.length > 400000 ? text.slice(0, 400000) + '…' : text, { rows: 3 }), h('div', { class: 'row' }, btn('Copy', () => copy(text), 'small'), btn('Download .txt', () => download(text, f.name + '.' + label.toLowerCase().replace(/\W+/g, '-') + '.txt', 'text/plain'), 'small ghost')));
    out.replaceChildren(statGrid([['Original', fmtBytes(f.size)], ['As Base64', fmtBytes(raw.length)], ['Growth', '+' + Math.round((raw.length / f.size - 1) * 100) + '%'], c ? ['Size', `${c.width} × ${c.height}`] : null].filter(Boolean)), h('img', { src: url, style: { maxWidth: '240px', maxHeight: '160px', borderRadius: '8px' } }),
      raw.length > 100000 ? h('div', { class: 'note' }, 'This is a large image. Inlining files over about 10 KB usually makes pages slower than linking them.') : '',
      snip('Data URL', url), snip('Base64 only', raw), snip('CSS background', `background-image: url("${url}");`), snip('HTML img', `<img src="${url}" alt="">`), snip('Markdown', `![image](${url})`), snip('JSON', JSON.stringify({ name: f.name, type: f.type, data: raw }))); };
  const zone = fileZone({ accept: 'image/*,.svg,.ico', label: 'Choose an image', onFiles: ([f]) => show(f) }); root.append(zone, out); if (ctx.files?.length) zone.take(ctx.files);
}

const MODES = { meta, dims, viewer, compare, base64 };
export default function mount(root, ctx) { return (MODES[ctx.cfg.mode] || meta)(root, ctx); }
