// Remove a solid, white or green-screen background by colour distance (cfg.mode: 'solid' | 'white' | 'green').
import { h, btn, fileZone, download, zipBlob, toast, spinner, err, progressBar } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { outName } from '../assets/js/imgio.js';
import { Pic, latest, save as saveSteps } from '../assets/js/imgnative.js';
import { pool } from './imgfilter.js';

const KEYS = { green: '#00b140', blue: '#0047bb' };

export default function mount(root, ctx) {
  const mode = ctx.cfg.mode || 'solid'; let files = [], small = null; const s = {};
  const spec = [mode === 'green' ? { key: 'screen', type: 'seg', options: [['green', 'Green screen'], ['blue', 'Blue screen'], ['pick', 'Picked colour']], value: 'green' } : null,
    mode === 'solid' ? { key: 'auto', type: 'check', label: 'Detect the colour from the edges', value: true } : null,
    mode !== 'white' ? { key: 'color', type: 'color', label: 'Background colour', value: mode === 'green' ? '#00b140' : '#ffffff' } : null,
    { key: 'tol', type: 'range', label: 'Tolerance', min: 0, max: 100, value: mode === 'white' ? 8 : mode === 'green' ? 40 : 15 }, { key: 'feather', type: 'range', label: 'Soft edge', min: 0, max: 100, value: 12 },
    mode !== 'green' ? { key: 'flood', type: 'check', label: 'Only remove areas touching the edge', value: true } : { key: 'despill', type: 'check', label: 'Remove green or blue fringe', value: true },
    { key: 'bg', type: 'select', label: 'Fill with', options: [['transparent', 'Transparent'], ['#ffffff', 'White'], ['#000000', 'Black'], ['custom', 'Colour…']], value: 'transparent' }, { key: 'fill', type: 'color', label: 'Fill colour', value: '#3b82f6' }].filter(Boolean);
  const key = () => mode === 'white' ? '#ffffff' : mode === 'green' && s.screen !== 'pick' ? KEYS[s.screen] : mode === 'solid' && s.auto ? '' : s.color; // '' lets the engine find it from the edges
  const step = () => ({ do: 'bg', key: key(), tol: s.tol, feather: s.feather, despill: !!s.despill, chroma: mode === 'green' && s.screen !== 'pick', flood: mode !== 'green' && !!s.flood, fill: s.bg === 'transparent' ? null : s.bg === 'custom' ? s.fill : s.bg });
  const prev = h('div', { class: 'gen-prev checker', style: { cursor: 'crosshair' } }, h('div', { class: 'note' }, 'Add an image to start.')); const status = h('div');
  const redraw = latest(async () => { if (!small) return; const p = small; const o = await p.look([step()]); if (p !== small) return; o.style.cssText = 'max-width:100%;max-height:520px'; o.onclick = pick; prev.replaceChildren(o); });
  const draw = () => { ctl.querySelector('[data-key="fill"]').style.display = s.bg === 'custom' ? '' : 'none'; redraw(); };
  function pick(e) { if (mode === 'white' || !small) return; const r = e.target.getBoundingClientRect(); const X = Math.floor((e.clientX - r.left) / r.width * small.w), Y = Math.floor((e.clientY - r.top) / r.height * small.h); const p = small.view.getContext('2d').getImageData(X, Y, 1, 1).data; const hx = '#' + [p[0], p[1], p[2]].map(v => v.toString(16).padStart(2, '0')).join('');
    const cn = ctl.querySelector('[data-key="color"]').ctrl; cn.value = hx; s.color = hx; if (mode === 'solid') { const a = ctl.querySelector('[data-key="auto"]').ctrl; a.input.checked = false; s.auto = false; } if (mode === 'green' && s.screen !== 'pick') { ctl.querySelector('[data-key="screen"]').ctrl.children[2].click(); } toast('Picked ' + hx); draw(); }
  const ctl = controls(spec, s, draw);
  const zone = fileZone({ accept: 'image/*', multiple: true, label: 'Choose images', sub: 'The first one is previewed. Click the preview to pick the colour to remove.', onFiles: async fs => { status.replaceChildren(spinner('Opening the picture…')); try { const p = await Pic.open(fs[0], { max: 900, view: 0 }); small?.close(); files = fs; small = p; status.replaceChildren(); draw(); } catch (e) { status.replaceChildren(err(e)); } } });
  const save = async () => { if (!files.length) return toast('Add an image first.', 'bad'); const bar = progressBar(); const stop = new AbortController(); status.replaceChildren(h('div', { class: 'row center' }, spinner(), files.length > 1 ? btn('Cancel', () => stop.abort(), 'small ghost') : null), bar); const fm = s.bg === 'transparent' ? 'png' : 'jpeg', st = step(); const res = [], bad = []; let done = 0;
    await pool(files, async (f, i) => { if (stop.signal.aborted) return; try { res[i] = { name: outName(f.name, fm, '-nobg'), blob: (await saveSteps(f, [st], { fmt: fm, q: .92 }, [], { signal: stop.signal })).blob }; } catch (e) { bad.push(e.message); } bar.set(++done / files.length); });
    if (stop.signal.aborted) return status.replaceChildren(h('div', { class: 'note' }, 'Cancelled.')); status.replaceChildren(bad.length ? err(bad.join(' ')) : ''); const ok = res.filter(Boolean); if (!ok.length) return; if (ok.length === 1) download(ok[0].blob, ok[0].name); else download(await zipBlob(ok), 'no-background.zip'); };
  root.append(zone, ctl, prev, h('div', { class: 'row' }, btn('Save', save, 'primary')), status, h('div', { class: 'note' }, 'This works on plain backgrounds. Busy photo backgrounds need an AI model, which this offline tool does not include.')); draw();
  if (ctx.files?.length) zone.take(ctx.files);
}
