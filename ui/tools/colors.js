// Colour tools. cfg.mode: picker | palette | contrast | extract | imgpalette | blind
import { h, field, btn, select, range, check, copy, toast, download, fileZone, makeCanvas, table, baseName, err } from '../assets/js/ui.js';
import { store } from '../assets/js/store.js';
import * as K from '../assets/js/color.js';
import { encode, fileToCanvas } from '../assets/js/imgio.js';
import { Pic, latest } from '../assets/js/imgnative.js';

const sw = (c, label, onclick) => { const x = K.hex(c); return h('button', { type: 'button', class: 'cswatch', style: { background: x, color: K.textOn(c) }, title: 'Copy ' + x, onclick: onclick || (() => { copy(x); toast('Copied ' + x); }) }, h('span', null, label ?? x)); };
const strip = (cols, labels) => h('div', { class: 'cstrip' }, cols.map((c, i) => sw(c, labels?.[i])));
const colorInput = (value, onchange) => { const t = h('input', { type: 'text', value, spellcheck: false, class: 'mono' }); const p = h('input', { type: 'color', value: K.hex(K.parse(value) || K.BLACK).slice(0, 7) });
  const set = v => { t.value = v; const c = K.parse(v); if (c) { p.value = K.hex({ ...c, a: 1 }); onchange(c); } };
  t.addEventListener('input', () => { const c = K.parse(t.value); t.classList.toggle('bad-input', !c); if (c) { p.value = K.hex({ ...c, a: 1 }); onchange(c); } });
  p.addEventListener('input', () => { t.value = p.value; onchange(K.parse(p.value)); });
  const w = h('div', { class: 'row center', style: { gap: '6px', flexWrap: 'nowrap' } }, p, t); w.set = set; w.text = t; return w; };
const exportBar = (cols, name = 'palette') => { const hx = cols.map(c => K.hex(c));
  const png = async () => { const [cv, x] = makeCanvas(hx.length * 160, 200); hx.forEach((v, i) => { x.fillStyle = v; x.fillRect(i * 160, 0, 160, 160); x.fillStyle = '#222'; x.font = '600 18px system-ui'; x.fillText(v.toUpperCase(), i * 160 + 14, 188); }); x.fillStyle = '#fff'; x.globalCompositeOperation = 'destination-over'; x.fillRect(0, 0, cv.width, cv.height); download(await encode(cv, 'png'), name + '.png'); };
  return h('div', { class: 'row' }, btn('Copy HEX list', () => copy(hx.join(', ')), 'small'), btn('Copy CSS variables', () => copy(':root {\n' + hx.map((v, i) => `  --color-${i + 1}: ${v};`).join('\n') + '\n}'), 'small'), btn('Copy Tailwind', () => copy(`colors: {\n  brand: {\n${hx.map((v, i) => `    ${(i + 1) * 100}: '${v}',`).join('\n')}\n  }\n}`), 'small'), btn('Copy JSON', () => copy(JSON.stringify(hx)), 'small'), btn('Download PNG', png, 'small'), btn('Download .gpl', () => download('GIMP Palette\nName: ' + name + '\nColumns: ' + hx.length + '\n#\n' + cols.map((c, i) => `${String(c.r).padStart(3)} ${String(c.g).padStart(3)} ${String(c.b).padStart(3)}\t${hx[i]}`).join('\n') + '\n', name + '.gpl', 'text/plain'), 'small')); };

function picker(root) {
  const out = h('div', { class: 'stack' }); let cur = K.parse(store.get('color.last', '#2f6f5e'));
  const big = h('div', { class: 'cbig' });
  const draw = c => { cur = c; store.set('color.last', K.hex(c)); big.style.background = K.hex(c); big.style.color = K.textOn(c); big.textContent = `${K.hex(c).toUpperCase()} · ${K.nameOf(c)}`;
    const hs = K.rgb2hsl(c); out.replaceChildren(
      h('div', { class: 'kv' }, K.formats(c).flatMap(([k, v]) => [h('div', null, k), h('div', { class: 'row center', style: { gap: '8px', flexWrap: 'nowrap' } }, h('code', null, v), btn('Copy', () => copy(v), 'small ghost'))])),
      h('div', { class: 'lbl' }, 'Tints and shades (OKLCH)'), strip(K.shades(c, 10), ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900']),
      h('div', { class: 'lbl' }, 'Lighter and darker by HSL'), strip([-40, -30, -20, -10, 0, 10, 20, 30, 40].map(d => K.hsl2rgb(hs.h, hs.s, Math.max(0, Math.min(100, hs.l + d))))),
      h('div', { class: 'lbl' }, 'Contrast'), h('div', { class: 'row' }, ...[K.WHITE, K.BLACK].map(bg => h('div', { class: 'cchip', style: { background: K.hex(bg), color: K.hex(c) } }, `Aa on ${bg.r ? 'white' : 'black'}: ${K.contrast(c, bg).toFixed(2)}:1`)))); };
  const inp = colorInput(K.hex(cur), draw);
  const eye = 'EyeDropper' in window ? btn('Pick from screen', async () => { try { const r = await new window.EyeDropper().open(); inp.set(r.sRGBHex); } catch {} }, 'small') : null;
  root.append(h('div', { class: 'row' }, field('Colour (any CSS format)', inp), eye, btn('Random', () => inp.set(K.hex(K.randomColor())), 'small')), big, out);
  draw(cur);
}

function palette(root) {
  let base = K.parse(store.get('pal.base', '#e07a5f')); let kind = 'analogous'; let locked = []; let cols = [];
  const out = h('div', { class: 'stack' });
  const kinds = [['analogous', 'Analogous'], ['complementary', 'Complementary'], ['triadic', 'Triadic'], ['split', 'Split complementary'], ['tetradic', 'Tetradic'], ['monochrome', 'Monochrome'], ['shades', 'Shades'], ['random', 'Random (lock to keep)']];
  const sel = select(kinds, kind); const n = range('Colours (random)', { min: 3, max: 8, value: 5 });
  const draw = () => { store.set('pal.base', K.hex(base)); if (kind === 'random') { const prev = cols; cols = Array.from({ length: n.value }, (_, i) => locked[i] && prev[i] ? prev[i] : K.hsl2rgb(K.rgb2hsl(base).h + Math.random() * 360, 35 + Math.random() * 50, 30 + Math.random() * 50)); } else cols = K.harmony(base, kind);
    out.replaceChildren(h('div', { class: 'pal-big' }, cols.map((c, i) => h('div', { style: { background: K.hex(c), color: K.textOn(c) } }, h('b', null, K.hex(c).toUpperCase()), h('span', null, K.nameOf(c)), h('div', { class: 'row', style: { gap: '4px' } }, btn('Copy', () => copy(K.hex(c)), 'small ghost'), kind === 'random' ? btn(locked[i] ? 'Locked' : 'Lock', () => { locked[i] = !locked[i]; out.querySelectorAll('.pal-big > div')[i].querySelectorAll('button')[1].textContent = locked[i] ? 'Locked' : 'Lock'; }, 'small ghost') : null)))), exportBar(cols)); };
  const inp = colorInput(K.hex(base), c => { base = c; draw(); });
  sel.addEventListener('change', () => { kind = sel.value; draw(); }); n.input.addEventListener('input', () => kind === 'random' && draw());
  const key = e => { if (!root.isConnected) return document.removeEventListener('keydown', key); if (e.code === 'Space' && !e.target.matches('input,textarea,select,button')) { e.preventDefault(); if (kind !== 'random') { kind = 'random'; sel.value = 'random'; } draw(); } };
  document.addEventListener('keydown', key);
  root.append(h('div', { class: 'row' }, field('Base colour', inp), field('Harmony', sel), n, btn('Generate', draw, 'primary')), h('div', { class: 'note' }, 'Press Space for a new random palette.'), out);
  draw();
}

function contrastTool(root) {
  let fg = K.parse('#5a5a5a'), bg = K.parse('#ffffff'); const out = h('div', { class: 'stack' });
  const badge = (pass, label) => h('span', { class: 'badge ' + (pass ? 'ok' : 'bad') }, `${pass ? 'Pass' : 'Fail'} · ${label}`);
  const fix = (f, b, target) => { const ok = K.rgb2oklch(f); const dir = K.luminance(b) > .18 ? -1 : 1; for (let L = ok.l; L >= 0 && L <= 1; L += dir * .005) { const c = K.oklch2rgb(L, ok.c, ok.h); if (K.contrast(c, b) >= target) return c; } return dir < 0 ? K.BLACK : K.WHITE; };
  const draw = () => { const r = K.contrast(fg, bg); const a = fg.a ?? 1; const f2 = a < 1 ? K.mix(bg, { ...fg, a: 1 }, a) : fg; const r2 = K.contrast(f2, bg);
    out.replaceChildren(h('div', { class: 'contrast-prev', style: { background: K.hex(bg), color: K.hex(fg) } }, h('div', { style: { fontSize: '30px', fontWeight: 700 } }, 'Large heading text'), h('div', { style: { fontSize: '16px' } }, 'Normal body text. The quick brown fox jumps over the lazy dog.'), h('div', { style: { fontSize: '13px' } }, 'Small print and captions at 13px.')),
      h('div', { class: 'big-out' }, r2.toFixed(2) + ' : 1'),
      h('div', { class: 'row' }, badge(r2 >= 4.5, 'AA normal text (4.5)'), badge(r2 >= 3, 'AA large text (3)'), badge(r2 >= 7, 'AAA normal text (7)'), badge(r2 >= 4.5, 'AAA large text (4.5)'), badge(r2 >= 3, 'Icons and UI parts (3)')),
      r2 < 7 ? h('div', { class: 'row center' }, h('span', { class: 'note' }, 'Closest text colours that pass:'), ...[4.5, 7].filter(t => t > r2).map(t => { const c = fix(f2, bg, t); return sw(c, `${K.hex(c)} for ${t}:1`, () => { fgIn.set(K.hex(c)); }); })) : null,
      h('div', { class: 'note' }, 'Ratios follow WCAG 2.2. Large text means at least 24px, or 18.66px bold.')); };
  const fgIn = colorInput(K.hex(fg), c => { fg = c; draw(); }); const bgIn = colorInput(K.hex(bg), c => { bg = c; draw(); });
  root.append(h('div', { class: 'row' }, field('Text colour', fgIn), btn('⇄ Swap', () => { const a = fgIn.text.value, b = bgIn.text.value; fgIn.set(b); bgIn.set(a); }, 'small'), field('Background', bgIn)), out); draw();
}

function imageTool(root, ctx, mode) {
  const out = h('div', { class: 'stack' }); const stage = h('div', { class: 'img-stage' }); let img, file, pic;
  const opts = h('div', { class: 'row' }); const kN = range('Colours', { min: 2, max: 16, value: 6 });
  const kind = select([['protanopia', 'Protanopia (no red)'], ['deuteranopia', 'Deuteranopia (no green)'], ['tritanopia', 'Tritanopia (no blue)'], ['achromatopsia', 'Achromatopsia (no colour)']], 'deuteranopia'); const amt = range('Strength', { min: 10, max: 100, value: 100, unit: '%' }); const side = check('Side by side', true);
  const picked = [];
  const step = () => ({ do: 'fx', list: [['cvd', { kind: kind.value, amount: amt.value / 100 }]] });
  const blind = latest(async () => { const p = pic, label = kind.selectedOptions[0].text; let o; try { o = await p.look([step()], 1600); } catch (e) { return out.replaceChildren(err(e)); } if (p !== pic) return; const c = p.view; o.className = 'preview'; c.className = 'preview';
      stage.replaceChildren(side.input.checked ? h('div', { class: 'cols' }, h('div', null, h('div', { class: 'lbl' }, 'Original'), c), h('div', null, h('div', { class: 'lbl' }, label), o)) : o);
      out.replaceChildren(h('div', { class: 'row' }, btn('Download simulated PNG', async () => { try { download((await p.run([step()], { fmt: 'png' })).files[0].blob, baseName(file.name) + '-' + kind.value + '.png'); } catch (e) { toast(e.message, 'bad'); } }, 'primary'))); });
  const run = () => { if (mode === 'blind') { if (pic) blind(); return; } if (!img) return; const c = img, x = c.getContext('2d', { willReadFrequently: true }), data = x.getImageData(0, 0, c.width, c.height);
    const pal = K.kmeans(data.data, kN.value, { step: Math.max(1, Math.floor(c.width * c.height / 60000)) });
    c.className = 'preview pickable'; stage.replaceChildren(c);
    if (mode === 'extract') c.onclick = e => { const r = c.getBoundingClientRect(); const px = x.getImageData(Math.floor((e.clientX - r.left) / r.width * c.width), Math.floor((e.clientY - r.top) / r.height * c.height), 1, 1).data; picked.unshift({ r: px[0], g: px[1], b: px[2], a: 1 }); picked.length = Math.min(picked.length, 12); drawOut(pal); };
    drawOut(pal);
  };
  const drawOut = pal => out.replaceChildren(
    mode === 'extract' ? h('div', { class: 'note' }, 'Click anywhere on the picture to pick that exact colour.') : null,
    mode === 'extract' && picked.length ? h('div', null, h('div', { class: 'lbl' }, 'Picked'), strip(picked)) : null,
    h('div', { class: 'lbl' }, mode === 'extract' ? 'Main colours' : 'Palette'), h('div', { class: 'pal-big' }, pal.map(c => h('div', { style: { background: K.hex(c), color: K.textOn(c), flex: Math.max(.6, c.share * 6) } }, h('b', null, K.hex(c).toUpperCase()), h('span', null, `${Math.round(c.share * 100)}% · ${K.nameOf(c)}`)))),
    exportBar(pal, file ? baseName(file.name) + '-palette' : 'palette'),
    table(['Colour', 'HEX', 'RGB', 'HSL', 'Share'], pal.map(c => { const hs = K.rgb2hsl(c); return [h('span', { class: 'dot', style: { background: K.hex(c) } }), K.hex(c), `${c.r}, ${c.g}, ${c.b}`, `${Math.round(hs.h)}°, ${Math.round(hs.s)}%, ${Math.round(hs.l)}%`, Math.round(c.share * 100) + '%']; })));
  const load = async f => { try { if (mode === 'blind') { const p = await Pic.open(f, { view: 1600 }); pic?.close(); pic = p; } else img = await fileToCanvas(f, { maxPx: 900 }); file = f; run(); } catch (e) { out.replaceChildren(err('That image could not be opened.')); } };
  if (mode === 'blind') { opts.append(field('Type', kind), amt, side); [kind, side.input].forEach(e => e.addEventListener('change', run)); amt.input.addEventListener('change', run); }
  else { opts.append(kN, btn('Shuffle again', run, 'small')); kN.input.addEventListener('change', run); }
  root.append(fileZone({ accept: 'image/*', label: 'Choose an image', sub: 'Or paste one. It stays on this device.', onFiles: fs => load(fs[0]) }), opts, stage, out);
  if (ctx.files?.[0]) load(ctx.files[0]);
}

export default function mount(root, ctx) {
  const m = ctx.cfg.mode || 'picker';
  if (m === 'picker') return picker(root); if (m === 'palette') return palette(root); if (m === 'contrast') return contrastTool(root);
  return imageTool(root, ctx, m === 'imgpalette' ? 'palette' : m);
}
