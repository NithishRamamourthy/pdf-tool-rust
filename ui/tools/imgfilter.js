// One image effect with live preview and batch export (cfg.fx), or a gallery of effects (cfg.gallery: 'filters' | 'looks').
// The engine makes the preview and the saved file with the same code. While you drag, a small copy is used; when you stop, the real picture.
import { h, btn, fileZone, download, zipBlob, toast, spinner, err, progressBar } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { FX, LOOKS, fxStep, defaults } from '../assets/js/imgfx.js';
import { outName, fmtOf } from '../assets/js/imgio.js';
import { Pic, latest, save as saveFx } from '../assets/js/imgnative.js';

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
/**
 * A preview that keeps up with sliders: `quick(settings)` on a small copy for every change, then `real(settings)` on the full picture once things settle.
 * Both resolve to a canvas; show(canvas) puts it on the screen. Older answers are dropped.
 */
export function livePreview({ quick, real, show, fail }) {
  let n = 0, timer = null; const step = (fn, my) => fn().then(c => { if (c && my >= shown) { shown = my; show(c); } }, e => { console.error(e); fail?.(e); }); let shown = 0;
  const fast = latest(my => step(quick, my)), slow = latest(async my => { if (my === n) await step(real, my); });
  return () => { const my = ++n; clearTimeout(timer); fast(my); if (real) timer = setTimeout(() => slow(my), 260); };
}

export default function mount(root, ctx) {
  const cfg = ctx.cfg; let files = [], pic = null, small = null; let cur = cfg.fx || (cfg.gallery === 'looks' ? null : 'adjust'); let look = null; const s = {}; let amount = { v: 100 }; let opened = 0;
  const cmp = compareView(); const out = h('div', { class: 'stack' }); const ctlBox = h('div'); const gal = h('div', { class: 'fx-gal' }); const status = h('div');
  const step = (k = 1) => fxStep(look ? LOOKS[look] : [[cur, { ...s }]], look ? amount.v / 100 : 1, k);
  const draw = livePreview({ quick: async () => small && small.look([step(small.w / pic.w)]), real: async () => small && small.w < pic.w ? pic.look([step()], 900) : null, show: c => cmp.set(small.view, c), fail: e => status.replaceChildren(err(e)) });
  const buildCtl = () => { if (look) { const r = controls([{ key: 'v', type: 'range', label: 'Strength', min: 0, max: 100, value: amount.v, unit: '%' }], amount, draw); ctlBox.replaceChildren(r); } else { Object.keys(s).forEach(k => delete s[k]); ctlBox.replaceChildren(controls(fxSpec(cur), s, draw), btn('Reset', () => buildCtl(), 'small ghost')); } draw(); };
  const fmt = { v: 'keep' }; const fmtCtl = controls([{ key: 'v', type: 'select', label: 'Save as', options: [['keep', 'Same as original'], ['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']], value: 'keep' }], fmt);
  const zone = fileZone({ accept: 'image/*', multiple: true, label: 'Choose images', sub: 'The first one is previewed. All of them are processed when you save.', onFiles: async fs => { const my = ++opened; status.replaceChildren(spinner('Opening the picture…')); out.style.display = '';
    try { const p = await Pic.open(fs[0]); const q = await p.derive([], 900); if (my !== opened) { p.close(); q.close(); return; } pic?.close(); small?.close(); files = fs; pic = p; small = q; status.replaceChildren(); cmp.set(small.view, small.view); await buildGal(); draw(); } catch (e) { if (my === opened) { status.replaceChildren(err(e)); if (!files.length) cmp.style.display = 'none'; } return; } cmp.style.display = ''; } });
  const save = async () => { if (!files.length) return toast('Add an image first.', 'bad'); const bar = progressBar(); const stop = new AbortController(); status.replaceChildren(h('div', { class: 'row center' }, spinner(), files.length > 1 ? btn('Cancel', () => stop.abort(), 'small ghost') : null), bar); const name = '-' + (look || cur).toLowerCase().replace(/\s+/g, '-'); const st = step(); const res = [], bad = []; let done = 0;
    const one = async (f, i) => { if (stop.signal.aborted) return; try { const r = await saveFx(f, [st], { fmt: fmt.v, keep: ['jpeg', 'png', 'webp', 'avif', 'tiff'], other: 'png', src: fmtOf(f), q: .92 }, [], { signal: stop.signal }); res[i] = { name: outName(f.name, r.meta.fmt, name), blob: r.blob }; } catch (e) { if (files.length === 1) throw e; bad.push(e.message); } bar.set(++done / files.length); };
    try { await pool(files, one); } catch (e) { return status.replaceChildren(err(e)); }
    status.replaceChildren(stop.signal.aborted ? h('div', { class: 'note' }, 'Cancelled.') : bad.length ? err('Left out: ' + bad.join(' ')) : ''); const ok = res.filter(Boolean); if (stop.signal.aborted || !ok.length) return; if (ok.length === 1) download(ok[0].blob, ok[0].name); else download(await zipBlob(ok), 'edited-images.zip'); };
  async function buildGal() { if (!cfg.gallery || !small) return; const th = await small.derive([], 140); const names = cfg.gallery === 'looks' ? Object.keys(LOOKS).map(n => [n, () => { look = n; buildCtl(); }, fxStep(LOOKS[n])]) : Object.keys(FX).map(n => [FX[n].name, () => { cur = n; look = null; buildCtl(); }, fxStep([[n, defaults(n)]])]);
    const pics = await Promise.all(names.map(n => th.look([n[2]]))); th.close();
    gal.replaceChildren(...names.map(([n, fn], i) => { const b = h('button', { type: 'button', class: 'fx-tile', onclick: () => { gal.querySelectorAll('.fx-tile').forEach(x => x.classList.remove('on')); b.classList.add('on'); fn(); } }, pics[i], h('span', null, n)); return b; })); gal.firstChild?.click(); }
  out.style.display = 'none';
  out.append(cfg.gallery ? gal : null, ctlBox, cmp, h('div', { class: 'note' }, 'Drag across the picture to compare before and after.'), h('div', { class: 'row center' }, fmtCtl, btn(cfg.gallery ? 'Save' : 'Apply and save', save, 'primary')), status);
  root.append(zone, out); if (!cfg.gallery) buildCtl();
  if (ctx.files?.length) zone.take(ctx.files);
}
/** Work through a list a few at a time. */
export async function pool(list, fn, size = Math.min(4, navigator.hardwareConcurrency || 2)) { let i = 0; await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } })); }
