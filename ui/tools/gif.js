// GIF maker from images (cfg.mode 'maker') and GIF frame extractor (cfg.mode 'frames').
import { h, btn, fileZone, makeCanvas, download, zipBlob, toast, spinner, lib, baseName, fmtBytes, readDataURL } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { fileToCanvas, gifFromCanvases, encode } from '../assets/js/imgio.js';

// Decode every frame of a GIF into full-size canvases, applying disposal.
export async function gifFrames(buf) {
  const { parseGIF, decompressFrames } = await lib.gifuct(); const gif = parseGIF(buf); const fr = decompressFrames(gif, true); const W = gif.lsd.width, H = gif.lsd.height;
  const [full, fx] = makeCanvas(W, H); const out = []; let prev = null;
  for (const f of fr) { const { top, left, width, height } = f.dims; if (prev?.disposalType === 2) fx.clearRect(prev.dims.left, prev.dims.top, prev.dims.width, prev.dims.height); const save = f.disposalType === 3 ? fx.getImageData(0, 0, W, H) : null;
    const [p, px] = makeCanvas(width, height); const id = px.createImageData(width, height); id.data.set(f.patch); px.putImageData(id, 0, 0); fx.drawImage(p, left, top);
    const [o, ox] = makeCanvas(W, H); ox.drawImage(full, 0, 0); out.push({ canvas: o, delay: f.delay || 100 }); if (save) fx.putImageData(save, 0, 0); prev = f; }
  return { width: W, height: H, frames: out };
}

function fit(c, W, H, mode, bg) { const [o, x] = makeCanvas(W, H); if (bg !== 'transparent') { x.fillStyle = bg; x.fillRect(0, 0, W, H); } let k = mode === 'cover' ? Math.max(W / c.width, H / c.height) : mode === 'stretch' ? 0 : Math.min(W / c.width, H / c.height);
  if (!k) x.drawImage(c, 0, 0, W, H); else { const w = c.width * k, hh = c.height * k; x.drawImage(c, (W - w) / 2, (H - hh) / 2, w, hh); } return o; }

function maker(root, ctx) {
  let items = []; const s = {}; const list = h('div', { class: 'fx-gal' }); const prev = h('div', { class: 'gen-prev checker', style: { minHeight: '200px' } }); const status = h('div'); let timer = null;
  const ctl = controls([{ key: 'delay', type: 'num', label: 'Time per frame (ms)', value: 500, min: 20 }, { key: 'width', type: 'num', label: 'Width (px)', value: 480, min: 16 }, { key: 'fit', type: 'select', label: 'Fit', options: [['contain', 'Fit inside'], ['cover', 'Fill and crop'], ['stretch', 'Stretch']], value: 'contain' }, { key: 'bg', type: 'select', label: 'Background', options: [['#ffffff', 'White'], ['#000000', 'Black'], ['transparent', 'Transparent']], value: '#ffffff' }, { key: 'loop', type: 'select', label: 'Repeat', options: [['0', 'Forever'], ['-1', 'Play once'], ['3', '3 times']], value: '0' }, { key: 'boom', type: 'check', label: 'Play forward then back', value: false }, { key: 'colors', type: 'select', label: 'Colours', options: [['256', '256 (best)'], ['128', '128'], ['64', '64 (smaller)'], ['32', '32']], value: '256' }], s, () => anim());
  const size = () => { const f = items[0]?.c; const W = Math.max(16, Math.round(s.width || 480)); return [W, f ? Math.round(W * f.height / f.width) : W]; };
  const frames = () => { const [W, H] = size(); let fs = items.map(i => fit(i.c, W, H, s.fit, s.bg)); if (s.boom && fs.length > 2) fs = fs.concat(fs.slice(1, -1).reverse()); return fs; };
  function anim() { clearInterval(timer); if (!items.length) return prev.replaceChildren(h('div', { class: 'note' }, 'Add two or more images.')); const fs = frames(); let i = 0; const cv = h('canvas', { width: fs[0].width, height: fs[0].height, style: { maxWidth: '100%', maxHeight: '420px' } }); prev.replaceChildren(cv); const x = cv.getContext('2d'); const step = () => { x.clearRect(0, 0, cv.width, cv.height); x.drawImage(fs[i++ % fs.length], 0, 0); }; step(); timer = setInterval(() => { if (!cv.isConnected) return clearInterval(timer); step(); }, Math.max(20, s.delay || 500)); }
  function renderList() { list.replaceChildren(...items.map((it, i) => { const t = h('div', { class: 'fx-tile' }, h('img', { src: it.url, style: { width: '100%', height: '90px', objectFit: 'contain' } }), h('span', null, `${i + 1}`), h('div', { class: 'row', style: { justifyContent: 'center', gap: '4px' } }, btn('◀', () => { if (i) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; renderList(); } }, 'small ghost'), btn('✕', () => { items.splice(i, 1); renderList(); }, 'small ghost'), btn('▶', () => { if (i < items.length - 1) { [items[i + 1], items[i]] = [items[i], items[i + 1]]; renderList(); } }, 'small ghost'))); return t; })); anim(); }
  const zone = fileZone({ accept: 'image/*', multiple: true, label: 'Choose images', sub: 'They play in the order shown. Use the arrows to reorder.', onFiles: async fs => { for (const f of fs) { const c = await fileToCanvas(f, { maxPx: 2000 }); items.push({ c, url: await readDataURL(f) }); } renderList(); } });
  const make = async () => { if (items.length < 1) return toast('Add images first.', 'bad'); status.replaceChildren(spinner('Making the GIF…')); await new Promise(r => setTimeout(r, 30)); const blob = await gifFromCanvases(frames(), { delay: Math.max(20, s.delay || 500), loop: +s.loop, colors: +s.colors }); status.replaceChildren(h('div', { class: 'row center' }, h('span', null, 'Your GIF is ' + fmtBytes(blob.size) + '.'), btn('Download GIF', () => download(blob, 'animation.gif'), 'primary'))); download(blob, 'animation.gif'); };
  root.append(zone, list, ctl, prev, h('div', { class: 'row' }, btn('Make GIF', make, 'primary')), status); anim();
  if (ctx.files?.length) zone.take(ctx.files);
}

function extractor(root, ctx) {
  let data = null, name = 'frames'; const s = {}; const info = h('div'); const grid = h('div', { class: 'fx-gal' }); const status = h('div');
  const ctl = controls([{ key: 'fmt', type: 'select', label: 'Save frames as', options: [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']], value: 'png' }, { key: 'every', type: 'num', label: 'Keep every Nth frame', value: 1, min: 1 }], s);
  const zone = fileZone({ accept: 'image/gif,.gif', label: 'Choose a GIF', onFiles: async ([f]) => { name = baseName(f.name); status.replaceChildren(spinner('Reading frames…')); try { data = await gifFrames(new Uint8Array(await f.arrayBuffer())); } catch (e) { status.replaceChildren(); return toast('That GIF could not be read.', 'bad'); } status.replaceChildren();
    const total = data.frames.reduce((a, f) => a + f.delay, 0); info.replaceChildren(h('div', { class: 'note' }, `${data.frames.length} frames · ${data.width} × ${data.height} px · ${(total / 1000).toFixed(2)} s`));
    grid.replaceChildren(...data.frames.slice(0, 120).map((f, i) => { const c = f.canvas; const k = Math.min(1, 130 / Math.max(c.width, c.height)); const [t, tx] = makeCanvas(c.width * k, c.height * k); tx.drawImage(c, 0, 0, t.width, t.height); return h('button', { type: 'button', class: 'fx-tile', title: 'Save this frame', onclick: async () => download(await encode(c, s.fmt), `${name}-${String(i + 1).padStart(3, '0')}.${s.fmt === 'jpeg' ? 'jpg' : s.fmt}`) }, t, h('span', null, `${i + 1} · ${f.delay} ms`)); })); } });
  const all = async () => { if (!data) return toast('Add a GIF first.', 'bad'); status.replaceChildren(spinner()); const ent = []; for (let i = 0; i < data.frames.length; i += Math.max(1, s.every | 0)) ent.push({ name: `${name}-${String(i + 1).padStart(3, '0')}.${s.fmt === 'jpeg' ? 'jpg' : s.fmt}`, data: await encode(data.frames[i].canvas, s.fmt, .92) }); download(await zipBlob(ent), name + '-frames.zip'); status.replaceChildren(); };
  root.append(zone, info, ctl, h('div', { class: 'row' }, btn('Download all frames (ZIP)', all, 'primary')), status, h('div', { class: 'note' }, 'Click a frame to save just that one.'), grid);
  if (ctx.files?.length) zone.take(ctx.files);
}
export default function mount(root, ctx) { return (ctx.cfg.mode === 'frames' ? extractor : maker)(root, ctx); }
