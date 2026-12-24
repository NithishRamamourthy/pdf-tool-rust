// Remove a solid, white or green-screen background by colour distance (cfg.mode: 'solid' | 'white' | 'green').
import { h, btn, fileZone, makeCanvas, debounce, download, zipBlob, toast, spinner } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { fileToCanvas, encode, outName } from '../assets/js/imgio.js';
import { parse } from '../assets/js/color.js';

const KEYS = { green: [0, 177, 64], blue: [0, 71, 187] };
// Guess the background colour from the border pixels (median of each channel).
export function borderColor(c) { const x = c.getContext('2d'); const { width: W, height: H } = c; const d = x.getImageData(0, 0, W, H).data; const r = [], g = [], b = []; const st = Math.max(1, Math.floor((W + H) / 400));
  const add = (X, Y) => { const i = (Y * W + X) * 4; r.push(d[i]); g.push(d[i + 1]); b.push(d[i + 2]); };
  for (let X = 0; X < W; X += st) { add(X, 0); add(X, H - 1); } for (let Y = 0; Y < H; Y += st) { add(0, Y); add(W - 1, Y); }
  const med = a => a.sort((p, q) => p - q)[a.length >> 1]; return [med(r), med(g), med(b)]; }

// Make pixels near `key` transparent. tol and feather are 0-100. mode 'chroma' keys by hue dominance; 'flood' only removes regions touching the edge.
export function removeBg(src, { key, tol = 20, feather = 10, despill = true, chroma = false, flood = false }) {
  const W = src.width, H = src.height; const [c, x] = makeCanvas(W, H); x.drawImage(src, 0, 0); const im = x.getImageData(0, 0, W, H); const d = im.data;
  const t0 = tol * 4.42, t1 = t0 + feather * 2.2 + .001; const alpha = new Float32Array(W * H);
  const [kr, kg, kb] = key; const gk = kg >= kr && kg >= kb; // which channel dominates the key
  for (let i = 0, p = 0; i < d.length; i += 4, p++) { const r = d[i], g = d[i + 1], b = d[i + 2]; let dist;
    if (chroma) { const dom = gk ? g - Math.max(r, b) : b - Math.max(r, g); const kd = gk ? kg - Math.max(kr, kb) : kb - Math.max(kr, kg); dist = Math.max(0, (kd - dom)) * 2.2 + (dom < 8 ? 300 : 0); }
    else dist = Math.sqrt((r - kr) ** 2 * .3 + (g - kg) ** 2 * .59 + (b - kb) ** 2 * .11) * 1.7;
    alpha[p] = dist <= t0 ? 0 : dist >= t1 ? 1 : (dist - t0) / (t1 - t0); }
  if (flood) { // keep only transparent areas connected to the border
    const seen = new Uint8Array(W * H); const st = []; for (let X = 0; X < W; X++) st.push(X, (H - 1) * W + X); for (let Y = 0; Y < H; Y++) st.push(Y * W, Y * W + W - 1);
    while (st.length) { const p = st.pop(); if (seen[p] || alpha[p] >= 1) continue; seen[p] = 1; const X = p % W, Y = (p / W) | 0; if (X > 0) st.push(p - 1); if (X < W - 1) st.push(p + 1); if (Y > 0) st.push(p - W); if (Y < H - 1) st.push(p + W); }
    for (let p = 0; p < W * H; p++) if (!seen[p]) alpha[p] = 1; }
  for (let i = 0, p = 0; i < d.length; i += 4, p++) { d[i + 3] = Math.round(d[i + 3] * alpha[p]);
    if (despill && chroma && alpha[p] > 0) { if (gk) { const m = Math.max(d[i], d[i + 2]); if (d[i + 1] > m) d[i + 1] = m; } else { const m = Math.max(d[i], d[i + 1]); if (d[i + 2] > m) d[i + 2] = m; } } }
  x.putImageData(im, 0, 0); return c;
}
function bake(c, bg) { if (bg === 'transparent') return c; const [o, x] = makeCanvas(c.width, c.height); x.fillStyle = bg; x.fillRect(0, 0, o.width, o.height); x.drawImage(c, 0, 0); return o; }

export default function mount(root, ctx) {
  const mode = ctx.cfg.mode || 'solid'; let files = [], base = null, small = null; const s = {};
  const spec = [mode === 'green' ? { key: 'screen', type: 'seg', options: [['green', 'Green screen'], ['blue', 'Blue screen'], ['pick', 'Picked colour']], value: 'green' } : null,
    mode === 'solid' ? { key: 'auto', type: 'check', label: 'Detect the colour from the edges', value: true } : null,
    mode !== 'white' ? { key: 'color', type: 'color', label: 'Background colour', value: mode === 'green' ? '#00b140' : '#ffffff' } : null,
    { key: 'tol', type: 'range', label: 'Tolerance', min: 0, max: 100, value: mode === 'white' ? 8 : mode === 'green' ? 40 : 15 }, { key: 'feather', type: 'range', label: 'Soft edge', min: 0, max: 100, value: 12 },
    mode !== 'green' ? { key: 'flood', type: 'check', label: 'Only remove areas touching the edge', value: true } : { key: 'despill', type: 'check', label: 'Remove green or blue fringe', value: true },
    { key: 'bg', type: 'select', label: 'Fill with', options: [['transparent', 'Transparent'], ['#ffffff', 'White'], ['#000000', 'Black'], ['custom', 'Colour…']], value: 'transparent' }, { key: 'fill', type: 'color', label: 'Fill colour', value: '#3b82f6' }].filter(Boolean);
  const keyOf = c => mode === 'white' ? [255, 255, 255] : mode === 'green' && s.screen !== 'pick' ? KEYS[s.screen] : mode === 'solid' && s.auto ? borderColor(c) : (c2 => c2 ? [c2.r, c2.g, c2.b] : [255, 255, 255])(parse(s.color));
  const opt = c => ({ key: keyOf(c), tol: s.tol, feather: s.feather, despill: s.despill, chroma: mode === 'green' && s.screen !== 'pick', flood: mode !== 'green' && s.flood });
  const run = c => bake(removeBg(c, opt(c)), s.bg === 'custom' ? s.fill : s.bg);
  const prev = h('div', { class: 'gen-prev checker', style: { cursor: 'crosshair' } }, h('div', { class: 'note' }, 'Add an image to start.')); const status = h('div');
  const draw = debounce(() => { ctl.querySelector('[data-key="fill"]').style.display = s.bg === 'custom' ? '' : 'none'; if (!small) return; const o = run(small); o.style.cssText = 'max-width:100%;max-height:520px'; o.onclick = pick; prev.replaceChildren(o); }, 50);
  function pick(e) { if (mode === 'white' || !small) return; const r = e.target.getBoundingClientRect(); const X = Math.floor((e.clientX - r.left) / r.width * small.width), Y = Math.floor((e.clientY - r.top) / r.height * small.height); const p = small.getContext('2d').getImageData(X, Y, 1, 1).data; const hx = '#' + [p[0], p[1], p[2]].map(v => v.toString(16).padStart(2, '0')).join('');
    const cn = ctl.querySelector('[data-key="color"]').ctrl; cn.value = hx; s.color = hx; if (mode === 'solid') { const a = ctl.querySelector('[data-key="auto"]').ctrl; a.input.checked = false; s.auto = false; } if (mode === 'green' && s.screen !== 'pick') { ctl.querySelector('[data-key="screen"]').ctrl.children[2].click(); } toast('Picked ' + hx); draw(); }
  const ctl = controls(spec, s, draw);
  const zone = fileZone({ accept: 'image/*', multiple: true, label: 'Choose images', sub: 'The first one is previewed. Click the preview to pick the colour to remove.', onFiles: async fs => { files = fs; base = await fileToCanvas(fs[0]); const k = Math.min(1, 900 / Math.max(base.width, base.height)); const [c, x] = makeCanvas(base.width * k, base.height * k); x.drawImage(base, 0, 0, c.width, c.height); small = c; draw(); } });
  const save = async () => { if (!files.length) return toast('Add an image first.', 'bad'); status.replaceChildren(spinner()); const res = []; for (const f of files) { const c = f === files[0] ? base : await fileToCanvas(f); const fm = s.bg === 'transparent' ? 'png' : 'jpeg'; res.push({ name: outName(f.name, fm, '-nobg'), blob: await encode(run(c), fm, .92) }); }
    status.replaceChildren(); if (res.length === 1) download(res[0].blob, res[0].name); else download(await zipBlob(res), 'no-background.zip'); };
  root.append(zone, ctl, prev, h('div', { class: 'row' }, btn('Save', save, 'primary')), status, h('div', { class: 'note' }, 'This works on plain backgrounds. Busy photo backgrounds need an AI model, which this offline tool does not include.')); draw();
  if (ctx.files?.length) zone.take(ctx.files);
}
