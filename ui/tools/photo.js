// Photo editor: crop, rotate, flip, light and colour adjustments, looks, sharpen, vignette and grain, with undo.
import { h, btn, fileZone, makeCanvas, debounce, download, select, field, seg } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { FX, LOOKS, applySteps, copyCanvas } from '../assets/js/imgfx.js';
import { cropBox } from '../assets/js/cropbox.js';
import { fileToCanvas, encode, outName, fmtOf, EXT } from '../assets/js/imgio.js';
import { rotate } from './imgbatch.js';

export default function mount(root, ctx) {
  let file = null, work = null, hist = [], cropping = null; const adj = {}; const extra = {}; let look = 'None';
  const view = h('div', { class: 'stack', style: { alignItems: 'center' } }); const side = h('div', { class: 'stack' }); const ed = h('div', { class: 'photo-ed', style: { display: 'none' } }, view, side);
  const preview = (c) => { const k = Math.min(1, 1100 / Math.max(c.width, c.height)); if (k === 1) return copyCanvas(c); const [o, x] = makeCanvas(c.width * k, c.height * k); x.drawImage(c, 0, 0, o.width, o.height); return o; };
  const pipe = (c, scale = 1) => { const st = [['adjust', { ...adj }]]; if (look !== 'None') st.push(...LOOKS[look]); if (extra.sharpen) st.push(['sharpen', { amount: extra.sharpen, radius: Math.max(1, 2 * scale) }]); if (extra.vignette) st.push(['vignette', { amount: extra.vignette, size: 55, color: '#000000' }]); if (extra.grain) st.push(['grain', { amount: extra.grain, size: Math.max(1, Math.round(scale)), mono: true }]); return applySteps(c, st); };
  let small = null; const draw = debounce(() => { if (!work || cropping) return; const out = pipe(small, small.width / work.width); out.style.cssText = 'max-width:100%;max-height:600px;border-radius:8px'; view.replaceChildren(out); }, 30);
  const push = () => { hist.push(work); if (hist.length > 20) hist.shift(); };
  const setWork = c => { work = c; small = preview(c); info.textContent = `${c.width} × ${c.height} px`; draw(); };
  const info = h('div', { class: 'note' });
  const geo = h('div', { class: 'row' }, btn('⟲ Left', () => { push(); setWork(rotate(work, -90)); }, 'small'), btn('⟳ Right', () => { push(); setWork(rotate(work, 90)); }, 'small'), btn('Flip ↔', () => { push(); setWork(rotate(work, 0, null, true, false)); }, 'small'), btn('Flip ↕', () => { push(); setWork(rotate(work, 0, null, false, true)); }, 'small'), btn('Crop', () => startCrop(), 'small'), btn('Undo', () => { if (hist.length) setWork(hist.pop()); }, 'small ghost'));
  function startCrop() { if (cropping) return; const c = copyCanvas(small); const kk = work.width / small.width; const ratio = select([['0', 'Free'], ['1', '1:1'], ['1.3333', '4:3'], ['1.5', '3:2'], ['1.7778', '16:9'], ['0.8', '4:5'], ['0.5625', '9:16']], '0'); cropping = cropBox(c, {}); ratio.onchange = () => cropping.setRatio(+ratio.value);
    view.replaceChildren(h('div', { class: 'row center' }, field('Ratio', ratio), btn('Apply crop', () => { const r = cropping.get(); push(); const [o, x] = makeCanvas(r.w * kk, r.h * kk); x.drawImage(work, -r.x * kk, -r.y * kk); cropping = null; setWork(o); }, 'primary'), btn('Cancel', () => { cropping = null; draw(); }, 'small ghost')), cropping.el); requestAnimationFrame(() => cropping.reset()); }
  const adjCtl = controls(FX.adjust.params.map(([key, label, a, b, d]) => ({ key, type: 'range', label, min: a, max: b, value: d })), adj, draw);
  const exCtl = controls([{ key: 'sharpen', type: 'range', label: 'Sharpen', min: 0, max: 200, value: 0 }, { key: 'vignette', type: 'range', label: 'Vignette', min: 0, max: 100, value: 0 }, { key: 'grain', type: 'range', label: 'Grain', min: 0, max: 60, value: 0 }], extra, draw);
  const lookSel = select(['None', ...Object.keys(LOOKS)].map(n => [n, n]), 'None'); lookSel.onchange = () => { look = lookSel.value; draw(); };
  const fmt = select([['keep', 'Same as original'], ['jpeg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']], 'keep'); const q = h('input', { type: 'range', min: 50, max: 100, value: 92 });
  const save = async () => { let f = fmt.value === 'keep' ? fmtOf(file) : fmt.value; if (!EXT[f] || ['gif', 'ico', 'bmp'].includes(f)) f = 'jpeg'; download(await encode(pipe(work), f, +q.value / 100), outName(file.name, f, '-edited')); };
  side.append(geo, info, h('div', { class: 'lbl' }, 'Look'), lookSel, h('div', { class: 'lbl' }, 'Light and colour'), adjCtl, h('div', { class: 'lbl' }, 'Detail'), exCtl, btn('Reset adjustments', () => { adjCtl.querySelectorAll('input[type=range]').forEach(i => { i.value = 0; i.dispatchEvent(new Event('input')); }); exCtl.querySelectorAll('input[type=range]').forEach(i => { i.value = 0; i.dispatchEvent(new Event('input')); }); lookSel.value = 'None'; look = 'None'; draw(); }, 'small ghost'), h('div', { class: 'row' }, field('Save as', fmt), field('Quality', q)), btn('Save photo', save, 'primary'));
  const zone = fileZone({ accept: 'image/*', label: 'Open a photo', onFiles: async ([f]) => { file = f; hist = []; ed.style.display = ''; setWork(await fileToCanvas(f)); } });
  root.append(zone, ed); if (ctx.files?.length) zone.take(ctx.files);
}
