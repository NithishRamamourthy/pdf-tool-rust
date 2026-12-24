// Image sprite sheet: packs images into one PNG and writes the CSS (or JSON) to show each one.
import { h, btn, fileZone, outBox, download, toBlob, makeCanvas, loadImg, baseName, debounce, zipBlob } from '../assets/js/ui.js';
import { controls } from './_controls.js';

export function layout(items, s) { // items: [{w,h}] returns positions and sheet size
  const g = s.gap; let W = 0, H = 0; const pos = [];
  if (s.layout === 'row') { let x = 0; for (const it of items) { pos.push([x, 0]); x += it.w + g; H = Math.max(H, it.h); } W = Math.max(0, x - g); }
  else if (s.layout === 'column') { let y = 0; for (const it of items) { pos.push([0, y]); y += it.h + g; W = Math.max(W, it.w); } H = Math.max(0, y - g); }
  else { const cols = s.layout === 'grid' ? Math.max(1, s.cols || Math.ceil(Math.sqrt(items.length))) : Math.ceil(Math.sqrt(items.length)); const cw = Math.max(...items.map(i => i.w)), ch = Math.max(...items.map(i => i.h)); items.forEach((it, i) => pos.push([(i % cols) * (cw + g), Math.floor(i / cols) * (ch + g)])); W = Math.min(items.length, cols) * (cw + g) - g; H = Math.ceil(items.length / cols) * (ch + g) - g; }
  return { pos, W: Math.max(1, W), H: Math.max(1, H) };
}
const cls = n => baseName(n).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'img';

export default function mount(root, ctx) {
  const items = []; const s = {}; const prev = h('div', { class: 'gen-prev checker', style: { overflow: 'auto', maxHeight: '460px', justifyContent: 'flex-start', alignItems: 'flex-start' } }); const code = outBox('', { lang: 'css' }); const list = h('div', { class: 'row', style: { gap: '6px' } }); let sheet = null, lastPos = null;
  const zone = fileZone({ accept: 'image/*', multiple: true, label: 'Drop the images for the sheet', sub: 'Icons, frames or buttons. Order follows the list below.', onFiles: async fs => { for (const f of fs) { try { const img = await loadImg(f); items.push({ img, name: f.name, w: img.naturalWidth || img.width, h: img.naturalHeight || img.height }); } catch { } } draw(); } });
  const ctl = controls([{ key: 'layout', type: 'select', label: 'Layout', options: [['grid', 'Grid'], ['square', 'Square-ish grid'], ['row', 'One row'], ['column', 'One column']], value: 'grid' }, { key: 'cols', type: 'num', label: 'Columns (grid)', value: 4, width: '120px' }, { key: 'gap', type: 'range', label: 'Gap', min: 0, max: 40, value: 2, unit: 'px' }, { key: 'size', type: 'select', label: 'Resize each to', options: [['0', 'Keep sizes'], ['16', '16px'], ['24', '24px'], ['32', '32px'], ['48', '48px'], ['64', '64px'], ['128', '128px']], value: '0' }, { key: 'prefix', label: 'Class prefix', value: 'sprite' }, { key: 'out', type: 'seg', options: [['css', 'CSS'], ['json', 'JSON']], value: 'css' }], s, debounce(() => draw(), 60));
  function draw() {
    list.replaceChildren(...items.map((it, i) => h('span', { class: 'badge', style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } }, it.name, i > 0 ? h('a', { href: '#', onclick: e => { e.preventDefault(); [items[i - 1], items[i]] = [items[i], items[i - 1]]; draw(); }, title: 'Move earlier' }, '←') : null, h('a', { href: '#', onclick: e => { e.preventDefault(); items.splice(i, 1); draw(); }, title: 'Remove' }, '×'))));
    if (!items.length) { prev.replaceChildren(h('div', { class: 'note' }, 'Add images to build the sheet.')); code.set(''); sheet = null; return; }
    const sz = +s.size; const dims = items.map(it => { if (!sz) return { w: it.w, h: it.h }; const k = sz / Math.max(it.w, it.h); return { w: Math.max(1, Math.round(it.w * k)), h: Math.max(1, Math.round(it.h * k)) }; });
    const L = layout(dims, s); const [c, x] = makeCanvas(L.W, L.H); x.imageSmoothingQuality = 'high'; items.forEach((it, i) => x.drawImage(it.img, L.pos[i][0], L.pos[i][1], dims[i].w, dims[i].h)); sheet = c; lastPos = L;
    c.style.cssText = 'max-width:none'; prev.replaceChildren(c);
    if (s.out === 'json') code.set(JSON.stringify({ image: 'sprite.png', width: L.W, height: L.H, frames: Object.fromEntries(items.map((it, i) => [cls(it.name), { x: L.pos[i][0], y: L.pos[i][1], w: dims[i].w, h: dims[i].h }])) }, null, 2));
    else code.set(`.${s.prefix} {\n  display: inline-block;\n  background-image: url("sprite.png");\n  background-repeat: no-repeat;\n}\n` + items.map((it, i) => `.${s.prefix}-${cls(it.name)} { width: ${dims[i].w}px; height: ${dims[i].h}px; background-position: ${-L.pos[i][0]}px ${-L.pos[i][1]}px; }`).join('\n') + `\n\n/* Use: <span class="${s.prefix} ${s.prefix}-${cls(items[0].name)}"></span> */`);
  }
  const acts = h('div', { class: 'row center' }, btn('Download sprite.png', async () => sheet && download(await toBlob(sheet), 'sprite.png'), 'primary'), btn('Download PNG + ' + 'code (ZIP)', async () => { if (!sheet) return; download(await zipBlob([{ name: 'sprite.png', data: await toBlob(sheet) }, { name: s.out === 'json' ? 'sprite.json' : 'sprite.css', data: code.text }]), 'sprite.zip'); }), btn('Clear', () => { items.length = 0; draw(); }, 'small ghost'));
  root.append(zone, list, ctl, prev, acts, code); draw();
}
