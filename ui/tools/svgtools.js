// SVG viewer, optimizer, SVG to PNG and inspector. cfg.mode picks one.
import { h, btn, fileZone, outBox, download, makeCanvas, fmtBytes, lib, table, kv, err, textarea, debounce, baseName, zipBlob, select } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { encode } from '../assets/js/imgio.js';

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
  <!-- sample: a little sun -->
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbbf24"/><stop offset="1" stop-color="#f97316"/></linearGradient></defs>
  <circle cx="60" cy="60" r="26" fill="url(#g)"/>
  <g stroke="#f59e0b" stroke-width="6" stroke-linecap="round">
    <path d="M60 10v14M60 96v14M10 60h14M96 60h14M24.6 24.6l9.9 9.9M85.5 85.5l9.9 9.9M24.6 95.4l9.9-9.9M85.5 34.5l9.9-9.9"/>
  </g>
</svg>`;

// Parse an SVG safely: scripts, event handlers, foreignObject and external links are removed before display.
export function sanitize(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'); const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('This does not look like valid SVG.');
  doc.querySelectorAll('script, foreignObject, iframe, embed, object').forEach(n => n.remove());
  doc.querySelectorAll('*').forEach(n => { for (const a of [...n.attributes]) { const nm = a.name.toLowerCase(); if (nm.startsWith('on')) n.removeAttribute(a.name); if ((nm === 'href' || nm === 'xlink:href') && !/^(#|data:image\/)/i.test(a.value.trim())) n.removeAttribute(a.name); } });
  return root;
}
export function svgSize(root) {
  const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number); const pw = parseFloat(root.getAttribute('width')), ph = parseFloat(root.getAttribute('height'));
  const w = (pw && !/%/.test(root.getAttribute('width'))) ? pw : vb.length === 4 ? vb[2] : 300; const hh = (ph && !/%/.test(root.getAttribute('height'))) ? ph : vb.length === 4 ? vb[3] : 150; return { w, h: hh, vb: vb.length === 4 ? vb : null };
}
export async function renderPng(text, w, hh, bg) {
  const root = sanitize(text); const { w: nw, h: nh, vb } = svgSize(root); if (!vb) root.setAttribute('viewBox', `0 0 ${nw} ${nh}`); root.setAttribute('width', w); root.setAttribute('height', hh); if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(root)); await img.decode(); const [c, x] = makeCanvas(w, hh); if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, hh); } x.drawImage(img, 0, 0, w, hh); return c;
}
export function inspect(text) {
  const root = sanitize(text); const all = [...root.querySelectorAll('*')]; const counts = {}; all.forEach(n => counts[n.nodeName] = (counts[n.nodeName] || 0) + 1);
  const colors = new Map(); const add = v => { if (!v) return; v = v.trim(); if (!v || /^(none|inherit|currentColor|transparent)$/i.test(v) || v.startsWith('url(')) return; colors.set(v.toLowerCase(), (colors.get(v.toLowerCase()) || 0) + 1); };
  [root, ...all].forEach(n => { add(n.getAttribute('fill')); add(n.getAttribute('stroke')); add(n.getAttribute('stop-color')); const st = n.getAttribute('style') || ''; for (const m of st.matchAll(/(?:fill|stroke|stop-color)\s*:\s*([^;]+)/g)) add(m[1]); });
  const css = [...root.querySelectorAll('style')].map(s => s.textContent).join('\n'); for (const m of css.matchAll(/(?:fill|stroke|stop-color)\s*:\s*([^;}]+)/g)) add(m[1]);
  const ids = all.filter(n => n.id).map(n => n.id); const fonts = new Set(); [root, ...all].forEach(n => { const f = n.getAttribute('font-family'); if (f) fonts.add(f); }); for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/g)) fonts.add(m[1].trim());
  const pathData = all.filter(n => n.nodeName === 'path').reduce((a, n) => a + (n.getAttribute('d') || '').length, 0);
  return { size: svgSize(root), counts, colors: [...colors].sort((a, b) => b[1] - a[1]), ids, fonts: [...fonts], images: all.filter(n => n.nodeName === 'image').length, text: all.filter(n => n.nodeName === 'text').map(n => n.textContent.trim()).filter(Boolean), pathData, elements: all.length, bytes: new Blob([text]).size, hasComments: /<!--/.test(text), hasMetadata: !!root.querySelector('metadata') };
}

export default function mount(root, ctx) {
  const mode = ctx.cfg.mode; let name = 'image';
  const ta = textarea({ value: SAMPLE, placeholder: 'Paste SVG code here' }); ta.style.minHeight = '180px'; ta.classList.add('mono');
  const out = h('div', { class: 'stack' });
  const zone = fileZone({ accept: '.svg,image/svg+xml', multiple: mode === 'optimize' || mode === 'topng', label: 'Drop SVG files', sub: 'or paste the code below', onFiles: async fs => { if (fs.length > 1) return batch(fs); name = baseName(fs[0].name); ta.value = await fs[0].text(); run(); } });
  const s = {}; let ctl = null;
  if (mode === 'optimize') ctl = controls([{ key: 'mp', type: 'check', label: 'Multipass', value: true }, { key: 'prec', type: 'range', label: 'Number precision', min: 0, max: 6, value: 3 }, { key: 'ids', type: 'check', label: 'Shorten IDs', value: true }, { key: 'vb', type: 'check', label: 'Keep viewBox', value: true }, { key: 'dims', type: 'check', label: 'Drop width and height (scales to its box)' }, { key: 'pretty', type: 'check', label: 'Pretty print' }], s, debounce(() => run(), 200));
  if (mode === 'topng') ctl = controls([{ key: 'scale', type: 'select', label: 'Scale', options: [['1', '1×'], ['2', '2×'], ['3', '3×'], ['4', '4×'], ['custom', 'Custom width']], value: '2' }, { key: 'cw', type: 'num', label: 'Custom width', value: 1024, width: '120px' }, { key: 'fmt', type: 'select', label: 'Format', options: [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']], value: 'png' }, { key: 'bgon', type: 'check', label: 'Fill background' }, { key: 'bg', type: 'color', label: 'Background', value: '#ffffff' }], s, debounce(() => run(), 150));
  if (mode === 'view') ctl = controls([{ key: 'bgm', type: 'seg', options: [['checker', 'Checker'], ['light', 'Light'], ['dark', 'Dark']], value: 'checker' }, { key: 'zoom', type: 'range', label: 'Zoom', min: 10, max: 800, value: 100, unit: '%' }], s, () => run());

  async function optimize(text) { const { optimize } = await lib.svgo(); const plugins = [{ name: 'preset-default', params: { overrides: { removeViewBox: s.vb ? false : undefined, cleanupIds: s.ids ? {} : false } } }]; if (s.dims) plugins.push('removeDimensions'); const r = optimize(text, { multipass: s.mp, floatPrecision: s.prec, plugins, js2svg: { pretty: s.pretty, indent: 2 } }); return r.data; }
  async function toImg(text) { const root = sanitize(text); const { w, h: hh } = svgSize(root); const W = s.scale === 'custom' ? Math.max(1, Math.min(8000, s.cw || 1024)) : Math.round(w * +s.scale); const H = Math.round(W * hh / w); const c = await renderPng(text, W, H, s.bgon || s.fmt === 'jpeg' ? s.bg : null); return { c, W, H }; }
  async function batch(fs) { out.replaceChildren(h('div', { class: 'note' }, `Working on ${fs.length} files…`)); const entries = []; const rows = [];
    for (const f of fs) { try { const t = await f.text(); if (mode === 'optimize') { const o = await optimize(t); entries.push({ name: f.name, data: o }); rows.push([f.name, fmtBytes(f.size), fmtBytes(new Blob([o]).size), Math.round((1 - new Blob([o]).size / f.size) * 100) + '%']); } else { const { c } = await toImg(t); const ext = s.fmt === 'jpeg' ? 'jpg' : s.fmt; entries.push({ name: baseName(f.name) + '.' + ext, data: await encode(c, s.fmt, .92) }); rows.push([f.name, c.width + ' × ' + c.height, '', '']); } } catch (e) { rows.push([f.name, 'Error: ' + e.message, '', '']); } }
    out.replaceChildren(table(mode === 'optimize' ? ['File', 'Before', 'After', 'Saved'] : ['File', 'Size', '', ''], rows), btn(`Download ${entries.length} files (ZIP)`, async () => download(await zipBlob(entries), mode === 'optimize' ? 'optimized-svgs.zip' : 'svg-images.zip'), 'primary')); }

  async function run() {
    const text = ta.value.trim(); if (!text) { out.replaceChildren(); return; }
    try {
      if (mode === 'view') { const r = sanitize(text); const { w, h: hh } = svgSize(r); r.setAttribute('width', w * s.zoom / 100); r.setAttribute('height', hh * s.zoom / 100); const stage = h('div', { class: 'gen-prev' + (s.bgm === 'checker' ? ' checker' : ''), style: { background: s.bgm === 'light' ? '#fff' : s.bgm === 'dark' ? '#111' : null, overflow: 'auto', maxHeight: '520px' } }); stage.append(document.importNode(r, true)); out.replaceChildren(stage, kv([['Size', `${+w.toFixed(2)} × ${+hh.toFixed(2)}`], ['File size', fmtBytes(new Blob([text]).size)], ['Safety', 'Scripts, event handlers and external links are stripped before display.']])); }
      else if (mode === 'optimize') { const o = await optimize(text); const a = new Blob([text]).size, b = new Blob([o]).size; const r = sanitize(o); const pv = h('div', { class: 'cols' }, h('div', null, h('div', { class: 'lbl' }, 'Before'), h('div', { class: 'gen-prev checker', html: '' }, document.importNode(sanitize(text), true))), h('div', null, h('div', { class: 'lbl' }, 'After'), h('div', { class: 'gen-prev checker' }, document.importNode(r, true)))); pv.querySelectorAll('svg').forEach(x => { x.style.maxWidth = '100%'; x.style.maxHeight = '220px'; });
        out.replaceChildren(h('div', { class: 'stat-grid' }, [['Before', fmtBytes(a)], ['After', fmtBytes(b)], ['Saved', Math.max(0, Math.round((1 - b / a) * 100)) + '%']].map(([k, v]) => h('div', { class: 'stat' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v)))), pv, h('div', { class: 'row' }, btn('Download SVG', () => download(o, name + '.min.svg', 'image/svg+xml'), 'primary')), outBox(o)); }
      else if (mode === 'topng') { const { c, W, H } = await toImg(text); c.style.cssText = 'max-width:100%;max-height:420px'; const ext = s.fmt === 'jpeg' ? 'jpg' : s.fmt; out.replaceChildren(h('div', { class: 'gen-prev checker' }, c), h('div', { class: 'row center' }, btn(`Download ${ext.toUpperCase()} (${W} × ${H})`, async () => download(await encode(c, s.fmt, .92), name + '.' + ext), 'primary'))); }
      else { const i = inspect(text); const sw = i.colors.map(([c, n]) => h('div', { class: 'row center', style: { gap: '8px' } }, h('span', { class: 'dot', style: { background: c } }), h('code', null, c), h('span', { class: 'muted' }, '×' + n)));
        out.replaceChildren(h('div', { class: 'stat-grid' }, [['Width', +i.size.w.toFixed(2)], ['Height', +i.size.h.toFixed(2)], ['Elements', i.elements], ['File size', fmtBytes(i.bytes)]].map(([k, v]) => h('div', { class: 'stat' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v)))),
          kv([['viewBox', i.size.vb ? i.size.vb.join(' ') : 'none'], ['Path data', i.pathData.toLocaleString() + ' characters'], ['IDs', i.ids.join(', ') || 'none'], ['Fonts', i.fonts.join(', ') || 'none'], ['Embedded images', i.images], ['Text', i.text.join(' | ') || 'none'], ['Comments', i.hasComments ? 'yes, an optimizer can remove them' : 'no'], ['Metadata', i.hasMetadata ? 'yes' : 'no']]),
          h('div', { class: 'cols' }, h('div', null, h('div', { class: 'lbl' }, `Colours (${i.colors.length})`), h('div', { class: 'stack', style: { gap: '4px' } }, sw.length ? sw : 'none')), h('div', null, h('div', { class: 'lbl' }, 'Elements by type'), table(['Element', 'Count'], Object.entries(i.counts).sort((a, b) => b[1] - a[1]), { numeric: [1] })))); }
    } catch (e) { out.replaceChildren(err(e)); }
  }
  ta.addEventListener('input', debounce(() => run(), 300));
  root.append(zone, ctl, ta, out); run();
}
