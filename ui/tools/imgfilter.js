// One image effect with live preview and batch export (cfg.fx), or a gallery of effects (cfg.gallery: 'filters' | 'looks').
import { h, btn, fileZone, makeCanvas, debounce, download, zipBlob, toast, spinner } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { FX, LOOKS, applySteps, defaults, copyCanvas } from '../assets/js/imgfx.js';
import { fileToCanvas, encode, outName, fmtOf, EXT } from '../assets/js/imgio.js';

export const fxSpec = (k, vals = {}) => FX[k].params.map(([key, label, a, b, d]) => Array.isArray(a) ? { key, type: 'select', label, options: FX[k].params.find(p => p[0] === key).slice(2), value: vals[key] ?? a[0] } : a === 'color' ? { key, type: 'color', label, value: vals[key] ?? b } : a === 'check' ? { key, type: 'check', label, value: vals[key] ?? b } : { key, type: 'range', label, min: a, max: b, value: vals[key] ?? d });

// before/after compare view; returns element with .set(beforeCanvas, afterCanvas)
export function compareView() {
  const wrap = h('div', { class: 'cmp' }); const a = h('canvas'), b = h('canvas'); const clip = h('div', { class: 'cmp-clip' }, b); const bar = h('div', { class: 'cmp-bar' }); wrap.append(a, clip, bar, h('span', { class: 'cmp-l' }, 'Before'), h('span', { class: 'cmp-r' }, 'After'));
  let pos = .5; const setPos = p => { pos = Math.min(1, Math.max(0, p)); clip.style.clipPath = `inset(0 0 0 ${pos * 100}%)`; bar.style.left = pos * 100 + '%'; };
  const mv = e => { const r = wrap.getBoundingClientRect(); setPos((e.clientX - r.left) / r.width); };
  wrap.addEventListener('pointerdown', e => { wrap.setPointerCapture(e.pointerId); mv(e); wrap.onpointermove = mv; }); wrap.addEventListener('pointerup', () => wrap.onpointermove = null);
  wrap.set = (x, y) => { for (const [cv, src] of [[a, x], [b, y]]) { cv.width = src.width; cv.height = src.height; cv.getContext('2d').drawImage(src, 0, 0); } setPos(pos); };
  return wrap;
}

export default function mount(root, ctx) {
  const cfg = ctx.cfg; let files = [], base = null, small = null; let cur = cfg.fx || (cfg.gallery === 'looks' ? null : 'adjust'); let look = null; const s = {}; let amount = { v: 100 };
  const cmp = compareView(); const out = h('div', { class: 'stack' }); const ctlBox = h('div'); const gal = h('div', { class: 'fx-gal' }); const status = h('div');
  const steps = () => look ? LOOKS[look] : [[cur, { ...s }]];
  const render = (c) => { const r = applySteps(c, steps()); if (look && amount.v < 100) { const x = r.getContext('2d'); const [m, mx] = makeCanvas(c.width, c.height); mx.drawImage(c, 0, 0); mx.globalAlpha = amount.v / 100; mx.drawImage(r, 0, 0); return m; } return r; };
  const draw = debounce(() => { if (!small) return; cmp.set(small, render(small)); }, 40);
  const buildCtl = () => { if (look) { const r = controls([{ key: 'v', type: 'range', label: 'Strength', min: 0, max: 100, value: amount.v, unit: '%' }], amount, draw); ctlBox.replaceChildren(r); } else { Object.keys(s).forEach(k => delete s[k]); ctlBox.replaceChildren(controls(fxSpec(cur), s, draw), btn('Reset', () => buildCtl(), 'small ghost')); } draw(); };
  const fmt = { v: 'keep' }; const fmtCtl = controls([{ key: 'v', type: 'select', label: 'Save as', options: [['keep', 'Same as original'], ['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']], value: 'keep' }], fmt);
  const zone = fileZone({ accept: 'image/*', multiple: true, label: 'Choose images', sub: 'The first one is previewed. All of them are processed when you save.', onFiles: async fs => { files = fs; base = await fileToCanvas(fs[0]); const k = Math.min(1, 900 / Math.max(base.width, base.height)); small = k < 1 ? (() => { const [c, x] = makeCanvas(base.width * k, base.height * k); x.drawImage(base, 0, 0, c.width, c.height); return c; })() : copyCanvas(base); out.style.display = ''; buildGal(); draw(); } });
  const save = async () => { if (!files.length) return toast('Add an image first.', 'bad'); status.replaceChildren(spinner()); const res = []; for (const f of files) { const c = f === files[0] ? base : await fileToCanvas(f); const r = render(c); let fm = fmt.v === 'keep' ? fmtOf(f) : fmt.v; if (!EXT[fm] || ['gif', 'ico', 'bmp'].includes(fm)) fm = 'png'; res.push({ name: outName(f.name, fm, '-' + (look || cur).toLowerCase().replace(/\s+/g, '-')), blob: await encode(r, fm, .92) }); }
    status.replaceChildren(); if (res.length === 1) download(res[0].blob, res[0].name); else download(await zipBlob(res), 'edited-images.zip'); };
  function buildGal() { if (!cfg.gallery || !small) return; const k = Math.min(1, 140 / Math.max(small.width, small.height)); const [th, tx] = makeCanvas(small.width * k, small.height * k); tx.drawImage(small, 0, 0, th.width, th.height);
    const items = cfg.gallery === 'looks' ? Object.keys(LOOKS).map(n => [n, () => { look = n; buildCtl(); }, applySteps(th, LOOKS[n])]) : Object.keys(FX).map(n => [FX[n].name, () => { cur = n; look = null; buildCtl(); }, FX[n].run(copyCanvas(th), defaults(n)) || th]);
    gal.replaceChildren(...items.map(([n, fn, c]) => { c.className = ''; const b = h('button', { type: 'button', class: 'fx-tile', onclick: () => { gal.querySelectorAll('.fx-tile').forEach(x => x.classList.remove('on')); b.classList.add('on'); fn(); } }, c, h('span', null, n)); return b; })); gal.firstChild?.click(); }
  out.style.display = 'none';
  out.append(cfg.gallery ? gal : null, ctlBox, cmp, h('div', { class: 'note' }, 'Drag across the picture to compare before and after.'), h('div', { class: 'row center' }, fmtCtl, btn(cfg.gallery ? 'Save' : 'Apply and save', save, 'primary')), status);
  root.append(zone, out); if (!cfg.gallery) buildCtl();
  if (ctx.files?.length) zone.take(ctx.files);
}
