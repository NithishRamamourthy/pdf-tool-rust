// Photo editor: crop, rotate, flip, light and colour adjustments, looks, sharpen, vignette and grain, with undo.
// Turning, flipping and cropping are kept as a list and done again on the original when saving, so nothing is saved twice.
import { h, btn, fileZone, download, select, field, err, spinner } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { FX, LOOKS, fxStep, copyCanvas } from '../assets/js/imgfx.js';
import { cropBox } from '../assets/js/cropbox.js';
import { outName, fmtOf } from '../assets/js/imgio.js';
import { Pic } from '../assets/js/imgnative.js';
import { livePreview } from './imgfilter.js';

export default function mount(root, ctx) {
  let file = null, orig = null, geoSteps = [], hist = [], cropping = null, busy = false; const adj = {}; const extra = {}; let look = 'None';
  const view = h('div', { class: 'stack', style: { alignItems: 'center' } }); const side = h('div', { class: 'stack' }); const ed = h('div', { class: 'photo-ed', style: { display: 'none' } }, view, side);
  // k: how much smaller the picture is than the real one, for the effects that are sized in pixels.
  const fx = (k = 1) => { const st = [['adjust', { ...adj }]]; if (look !== 'None') st.push(...LOOKS[look]); if (extra.sharpen) st.push(['sharpen', { amount: extra.sharpen, radius: 2 }]); if (extra.vignette) st.push(['vignette', { amount: extra.vignette, size: 55, color: '#000000' }]); if (extra.grain) st.push(['grain', { amount: extra.grain, size: 1, mono: true }]); return fxStep(st, 1, k); };
  let small = null; const msg = h('div'); const draw = livePreview({ quick: async () => small && !cropping ? small.look([fx(small.w / small.fullW)]) : null, real: async () => small && !cropping && small.w < small.fullW ? orig.look([...geoSteps, fx()], 1100) : null, show: c => { if (cropping) return; c.style.cssText = 'max-width:100%;max-height:600px;border-radius:8px'; view.replaceChildren(c); msg.replaceChildren(); }, fail: e => msg.replaceChildren(err(e)) });
  const setGeo = async g => { if (!orig || busy) return false; busy = true; try { const p = await orig.derive(g, 1100); small?.close(); small = p; geoSteps = g; info.textContent = `${p.fullW} × ${p.fullH} px`; draw(); return true; } catch (e) { msg.replaceChildren(err(e)); return false; } finally { busy = false; } };
  const change = async step => { const was = geoSteps; if (await setGeo([...geoSteps, step])) { hist.push(was); if (hist.length > 20) hist.shift(); } };
  const info = h('div', { class: 'note' });
  const geo = h('div', { class: 'row' }, btn('⟲ Left', () => change({ do: 'rotate', deg: -90 }), 'small'), btn('⟳ Right', () => change({ do: 'rotate', deg: 90 }), 'small'), btn('Flip ↔', () => change({ do: 'rotate', deg: 0, fh: true }), 'small'), btn('Flip ↕', () => change({ do: 'rotate', deg: 0, fv: true }), 'small'), btn('Crop', () => startCrop(), 'small'), btn('Undo', async () => { if (hist.length && await setGeo(hist[hist.length - 1])) hist.pop(); }, 'small ghost'));
  function startCrop() { if (cropping || !small) return; const c = copyCanvas(small.view); const kk = small.fullW / small.w; const ratio = select([['0', 'Free'], ['1', '1:1'], ['1.3333', '4:3'], ['1.5', '3:2'], ['1.7778', '16:9'], ['0.8', '4:5'], ['0.5625', '9:16']], '0'); cropping = cropBox(c, {}); ratio.onchange = () => cropping.setRatio(+ratio.value);
    view.replaceChildren(h('div', { class: 'row center' }, field('Ratio', ratio), btn('Apply crop', () => { const r = cropping.get(); cropping = null; const x = Math.min(small.fullW - 1, Math.round(r.x * kk)), y = Math.min(small.fullH - 1, Math.round(r.y * kk)); change({ do: 'crop', x, y, w: Math.max(1, Math.min(small.fullW - x, Math.round(r.w * kk))), h: Math.max(1, Math.min(small.fullH - y, Math.round(r.h * kk))) }); }, 'primary'), btn('Cancel', () => { cropping = null; draw(); }, 'small ghost')), cropping.el); requestAnimationFrame(() => cropping.reset()); }
  const adjCtl = controls(FX.adjust.params.map(([key, label, a, b, d]) => ({ key, type: 'range', label, min: a, max: b, value: d })), adj, draw);
  const exCtl = controls([{ key: 'sharpen', type: 'range', label: 'Sharpen', min: 0, max: 200, value: 0 }, { key: 'vignette', type: 'range', label: 'Vignette', min: 0, max: 100, value: 0 }, { key: 'grain', type: 'range', label: 'Grain', min: 0, max: 60, value: 0 }], extra, draw);
  const lookSel = select(['None', ...Object.keys(LOOKS)].map(n => [n, n]), 'None'); lookSel.onchange = () => { look = lookSel.value; draw(); };
  const fmt = select([['keep', 'Same as original'], ['jpeg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']], 'keep'); const q = h('input', { type: 'range', min: 50, max: 100, value: 92 });
  const save = async () => { if (!orig) return; msg.replaceChildren(spinner('Saving…')); try { const { files, meta } = await orig.run([...geoSteps, fx()], { fmt: fmt.value, keep: ['jpeg', 'png', 'webp', 'avif', 'tiff'], other: 'jpeg', src: fmtOf(file), q: +q.value / 100 }); msg.replaceChildren(); download(files[0].blob, outName(file.name, meta.fmt, '-edited')); } catch (e) { msg.replaceChildren(err(e)); } };
  side.append(geo, info, h('div', { class: 'lbl' }, 'Look'), lookSel, h('div', { class: 'lbl' }, 'Light and colour'), adjCtl, h('div', { class: 'lbl' }, 'Detail'), exCtl, btn('Reset adjustments', () => { adjCtl.querySelectorAll('input[type=range]').forEach(i => { i.value = 0; i.dispatchEvent(new Event('input')); }); exCtl.querySelectorAll('input[type=range]').forEach(i => { i.value = 0; i.dispatchEvent(new Event('input')); }); lookSel.value = 'None'; look = 'None'; draw(); }, 'small ghost'), h('div', { class: 'row' }, field('Save as', fmt), field('Quality', q)), btn('Save photo', save, 'primary'));
  const zone = fileZone({ accept: 'image/*', label: 'Open a photo', onFiles: async ([f]) => { msg.replaceChildren(spinner('Opening the picture…')); let p; try { p = await Pic.open(f); } catch (e) { return msg.replaceChildren(err(e)); } orig?.close(); orig = p; file = f; hist = []; cropping = null; ed.style.display = ''; msg.replaceChildren(); await setGeo([]); } });
  root.append(zone, msg, ed); if (ctx.files?.length) zone.take(ctx.files);
}
