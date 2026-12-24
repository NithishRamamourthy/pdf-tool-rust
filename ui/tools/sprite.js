// Image sprite sheet: packs images into one PNG and writes the CSS (or JSON) to show each one.
import { h, btn, fileZone, outBox, download, baseName, debounce, zipBlob, err } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { Pic, latest, ncall } from '../assets/js/imgnative.js';

export function layout(items, s) { // items: [{w,h}] returns positions and sheet size
  const g = s.gap; let W = 0, H = 0; const pos = [];
  if (s.layout === 'row') { let x = 0; for (const it of items) { pos.push([x, 0]); x += it.w + g; H = Math.max(H, it.h); } W = Math.max(0, x - g); }
  else if (s.layout === 'column') { let y = 0; for (const it of items) { pos.push([0, y]); y += it.h + g; W = Math.max(W, it.w); } H = Math.max(0, y - g); }
  else { const cols = s.layout === 'grid' ? Math.max(1, s.cols || Math.ceil(Math.sqrt(items.length))) : Math.ceil(Math.sqrt(items.length)); const cw = Math.max(...items.map(i => i.w)), ch = Math.max(...items.map(i => i.h)); items.forEach((it, i) => pos.push([(i % cols) * (cw + g), Math.floor(i / cols) * (ch + g)])); W = Math.min(items.length, cols) * (cw + g) - g; H = Math.ceil(items.length / cols) * (ch + g) - g; }
  return { pos, W: Math.max(1, W), H: Math.max(1, H) };
}
const cls = n => baseName(n).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'img';

export default function mount(root, ctx) {
  const items = []; const s = {}; const prev = h('div', { class: 'gen-prev checker', style: { overflow: 'auto', maxHeight: '460px', justifyContent: 'flex-start', alignItems: 'flex-start' } }); const code = outBox('', { lang: 'css' }); const list = h('div', { class: 'row', style: { gap: '6px' } }); let sheet = null; const msg = h('div');
  const zone = fileZone({ accept: 'image/*', multiple: true, label: 'Drop the images for the sheet', sub: 'Icons, frames or buttons. Order follows the list below.', onFiles: async fs => { const bad = []; for (let i = 0; i < fs.length; i += 6) { const some = fs.slice(i, i + 6); (await Promise.allSettled(some.map(f => Pic.open(f)))).forEach((g, k) => { if (g.status === 'fulfilled') items.push({ pic: g.value, name: some[k].name, w: g.value.w, h: g.value.h }); else bad.push(g.reason.message); }); } msg.replaceChildren(bad.length ? err(bad.join(' ')) : ''); draw(); } });
  const ctl = controls([{ key: 'layout', type: 'select', label: 'Layout', options: [['grid', 'Grid'], ['square', 'Square-ish grid'], ['row', 'One row'], ['column', 'One column']], value: 'grid' }, { key: 'cols', type: 'num', label: 'Columns (grid)', value: 4, width: '120px' }, { key: 'gap', type: 'range', label: 'Gap', min: 0, max: 40, value: 2, unit: 'px' }, { key: 'size', type: 'select', label: 'Resize each to', options: [['0', 'Keep sizes'], ['16', '16px'], ['24', '24px'], ['32', '32px'], ['48', '48px'], ['64', '64px'], ['128', '128px']], value: '0' }, { key: 'prefix', label: 'Class prefix', value: 'sprite' }, { key: 'out', type: 'seg', options: [['css', 'CSS'], ['json', 'JSON']], value: 'css' }], s, debounce(() => draw(), 60));
  // The sheet you see is the file that is saved.
  const build = latest(async (L, dims) => { try { const r = await ncall('img.place', { w: L.W, h: L.H, items: dims.map((d, i) => ({ id: items[i].pic.id, x: L.pos[i][0], y: L.pos[i][1], w: d.w, h: d.h })), out: { fmt: 'png' } }); if (!items.length) return; sheet = r.files[0].blob; const u = URL.createObjectURL(sheet); prev.replaceChildren(h('img', { src: u, style: { maxWidth: 'none' }, onload: () => URL.revokeObjectURL(u) })); } catch (e) { sheet = null; msg.replaceChildren(err(e)); } });
  function draw() {
    list.replaceChildren(...items.map((it, i) => h('span', { class: 'badge', style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } }, it.name, i > 0 ? h('a', { href: '#', onclick: e => { e.preventDefault(); [items[i - 1], items[i]] = [items[i], items[i - 1]]; draw(); }, title: 'Move earlier' }, '←') : null, h('a', { href: '#', onclick: e => { e.preventDefault(); items.splice(i, 1)[0].pic.close(); draw(); }, title: 'Remove' }, '×'))));
    if (!items.length) { prev.replaceChildren(h('div', { class: 'note' }, 'Add images to build the sheet.')); code.set(''); sheet = null; return; }
    const sz = +s.size; const dims = items.map(it => { if (!sz) return { w: it.w, h: it.h }; const k = sz / Math.max(it.w, it.h); return { w: Math.max(1, Math.round(it.w * k)), h: Math.max(1, Math.round(it.h * k)) }; });
    const L = layout(dims, s); build(L, dims);
    if (s.out === 'json') code.set(JSON.stringify({ image: 'sprite.png', width: L.W, height: L.H, frames: Object.fromEntries(items.map((it, i) => [cls(it.name), { x: L.pos[i][0], y: L.pos[i][1], w: dims[i].w, h: dims[i].h }])) }, null, 2));
    else code.set(`.${s.prefix} {\n  display: inline-block;\n  background-image: url("sprite.png");\n  background-repeat: no-repeat;\n}\n` + items.map((it, i) => `.${s.prefix}-${cls(it.name)} { width: ${dims[i].w}px; height: ${dims[i].h}px; background-position: ${-L.pos[i][0]}px ${-L.pos[i][1]}px; }`).join('\n') + `\n\n/* Use: <span class="${s.prefix} ${s.prefix}-${cls(items[0].name)}"></span> */`);
  }
  const acts = h('div', { class: 'row center' }, btn('Download sprite.png', () => sheet && download(sheet, 'sprite.png'), 'primary'), btn('Download PNG + ' + 'code (ZIP)', async () => { if (!sheet) return; download(await zipBlob([{ name: 'sprite.png', data: sheet }, { name: s.out === 'json' ? 'sprite.json' : 'sprite.css', data: code.text }]), 'sprite.zip'); }), btn('Clear', () => { items.forEach(i => i.pic.close()); items.length = 0; draw(); }, 'small ghost'));
  root.append(zone, list, ctl, msg, prev, acts, code); draw(); if (ctx.files?.length) zone.take(ctx.files);
}
