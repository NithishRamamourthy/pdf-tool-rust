// Text on images: meme (top/bottom text), caption bar, or free text layers you can drag (cfg.mode: 'meme' | 'caption' | 'text').
import { h, btn, fileZone, makeCanvas, debounce, download, loadCSS, toast } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { fileToCanvas, encode, outName } from '../assets/js/imgio.js';

const FONTS = [['Impact, "OG oswald", "Arial Black", sans-serif', 'Impact / bold condensed'], ['"OG inter", system-ui, sans-serif', 'Inter'], ['"OG montserrat", sans-serif', 'Montserrat'], ['"OG poppins", sans-serif', 'Poppins'], ['"OG playfair-display", serif', 'Playfair Display'], ['"OG lora", serif', 'Lora'], ['"OG jetbrains-mono", monospace', 'JetBrains Mono'], ['"OG caveat", cursive', 'Caveat (handwritten)']];

function wrapLines(x, text, maxW) { const out = []; for (const para of String(text).split('\n')) { let line = ''; for (const w of para.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (line && x.measureText(t).width > maxW) { out.push(line); line = w; } else line = t; } out.push(line); } return out; }
// Draw one text layer. L: {text,x,y (0-1),size (% of width),color,stroke,strokeW,font,bold,align,upper,bg,bgColor,width (% of width),shadow}
export function drawLayer(x, W, H, L) {
  const size = Math.max(6, L.size / 100 * W); x.font = `${L.bold ? 700 : 400} ${size}px ${L.font}`; x.textAlign = L.align || 'center'; x.textBaseline = 'top'; x.lineJoin = 'round';
  const lines = wrapLines(x, L.upper ? L.text.toUpperCase() : L.text, (L.width || 92) / 100 * W); const lh = size * 1.12; const tot = lines.length * lh;
  let y0 = L.y * H - (L.anchor === 'top' ? 0 : L.anchor === 'bottom' ? tot : tot / 2); const X = L.x * W;
  if (L.bg) { const mw = Math.max(...lines.map(l => x.measureText(l).width)); const p = size * .3; const left = x.textAlign === 'center' ? X - mw / 2 : x.textAlign === 'right' ? X - mw : X; x.fillStyle = L.bgColor; x.beginPath(); x.roundRect(left - p, y0 - p * .6, mw + p * 2, tot + p * 1.2, p * .6); x.fill(); }
  lines.forEach((l, i) => { const y = y0 + i * lh; if (L.shadow) { x.save(); x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = size * .15; x.shadowOffsetY = size * .05; x.fillStyle = L.color; x.fillText(l, X, y); x.restore(); }
    if (L.strokeW > 0) { x.strokeStyle = L.stroke; x.lineWidth = size * L.strokeW / 100; x.strokeText(l, X, y); } x.fillStyle = L.color; x.fillText(l, X, y); });
  return { x0: X - W * (L.width || 92) / 200, y0, x1: X + W * (L.width || 92) / 200, y1: y0 + tot };
}
const layer = (o) => ({ text: 'Your text', x: .5, y: .5, size: 8, color: '#ffffff', stroke: '#000000', strokeW: 12, font: FONTS[1][0], bold: true, align: 'center', upper: false, bg: false, bgColor: 'rgba(0,0,0,.55)', width: 90, shadow: false, anchor: 'mid', ...o });

export function render(img, st) {
  if (st.mode === 'caption') { const W = img.width; const size = st.capSize / 100 * W; const [m, mx] = makeCanvas(1, 1); mx.font = `${st.capBold ? 700 : 400} ${size}px ${st.capFont}`; const lines = wrapLines(mx, st.caption, W * .9); const barH = Math.round(lines.length * size * 1.2 + size * 1.2);
    const [o, x] = makeCanvas(W, img.height + (st.capPos === 'over' ? 0 : barH)); const top = st.capPos === 'top'; x.fillStyle = st.capBg; if (st.capPos !== 'over') x.fillRect(0, top ? 0 : img.height, W, barH); x.drawImage(img, 0, top ? barH : 0);
    if (st.capPos === 'over') { x.fillStyle = st.capBg; x.globalAlpha = .7; x.fillRect(0, img.height - barH, W, barH); x.globalAlpha = 1; }
    const yc = st.capPos === 'top' ? barH / 2 : st.capPos === 'over' ? img.height - barH / 2 : img.height + barH / 2;
    drawLayer(x, W, o.height, layer({ text: st.caption, x: .5, y: yc / o.height, size: st.capSize, color: st.capColor, strokeW: 0, font: st.capFont, bold: st.capBold, width: 90 })); return o; }
  const [o, x] = makeCanvas(img.width, img.height); x.drawImage(img, 0, 0); for (const L of st.layers) if (L.text) drawLayer(x, img.width, img.height, L); return o;
}

export default function mount(root, ctx) {
  const mode = ctx.cfg.mode || 'text'; loadCSS('vendor/fonts/fonts.css'); let img = null, file = null, sel = 0; const st = { mode, layers: [], caption: 'Write your caption here', capPos: 'bottom', capSize: 5, capColor: '#111111', capBg: '#ffffff', capFont: FONTS[1][0], capBold: true };
  if (mode === 'meme') st.layers = [layer({ text: 'Top text', y: .03, anchor: 'top', size: 10, font: FONTS[0][0], upper: true, strokeW: 14 }), layer({ text: 'Bottom text', y: .97, anchor: 'bottom', size: 10, font: FONTS[0][0], upper: true, strokeW: 14 })];
  else if (mode === 'text') st.layers = [layer({ text: 'Your text', size: 7, strokeW: 0, shadow: true })];
  const stage = h('div', { class: 'gen-prev', style: { padding: '10px' } }, h('div', { class: 'note' }, 'Add an image, or start with a blank canvas.')); const side = h('div', { class: 'stack' }); let cv = null; let boxes = [];
  const draw = debounce(() => { if (!img) return; const o = render(img, st); if (!cv) { cv = h('canvas', { style: { maxWidth: '100%', maxHeight: '560px', touchAction: 'none', cursor: mode === 'caption' ? 'default' : 'move' } }); stage.replaceChildren(cv); bindDrag(); } cv.width = o.width; cv.height = o.height; cv.getContext('2d').drawImage(o, 0, 0);
    if (mode !== 'caption') { const x = cv.getContext('2d'); boxes = st.layers.map(L => { const [m, mx] = makeCanvas(1, 1); return drawLayer(mx, img.width, img.height, L); }); const b = boxes[sel]; if (b) { x.save(); x.setLineDash([8, 6]); x.strokeStyle = 'rgba(99,102,241,.9)'; x.lineWidth = Math.max(1, img.width / 500); x.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); x.restore(); } } }, 30);
  function bindDrag() { if (mode === 'caption') return; let drag = null; const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    cv.addEventListener('pointerdown', e => { const [px, py] = pos(e); const X = px * img.width, Y = py * img.height; const hit = boxes.findIndex(b => X >= b.x0 && X <= b.x1 && Y >= b.y0 && Y <= b.y1); if (hit >= 0 && hit !== sel) { sel = hit; buildSide(); } const L = st.layers[sel]; if (!L) return; drag = [px - L.x, py - L.y]; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => { if (!drag) return; const [px, py] = pos(e); const L = st.layers[sel]; L.x = Math.min(1, Math.max(0, px - drag[0])); L.y = Math.min(1, Math.max(0, py - drag[1])); draw(); });
    cv.addEventListener('pointerup', () => drag = null); }
  function buildSide() {
    if (mode === 'caption') { side.replaceChildren(controls([{ key: 'caption', type: 'textarea', label: 'Caption', value: st.caption, rows: 3 }, { key: 'capPos', type: 'seg', options: [['top', 'Above'], ['bottom', 'Below'], ['over', 'On the image']], value: st.capPos }, { key: 'capFont', type: 'select', label: 'Font', options: FONTS, value: st.capFont }, { key: 'capSize', type: 'range', label: 'Size', min: 2, max: 14, step: .5, value: st.capSize }, { key: 'capColor', type: 'color', label: 'Text', value: st.capColor }, { key: 'capBg', type: 'color', label: 'Bar', value: st.capBg }, { key: 'capBold', type: 'check', label: 'Bold', value: st.capBold }], st, draw)); draw(); return; }
    const L = st.layers[sel]; const tabs = h('div', { class: 'row' }, ...st.layers.map((l, i) => btn((l.text || 'Text').slice(0, 14), () => { sel = i; buildSide(); }, i === sel ? 'small primary' : 'small')), btn('Add text', () => { st.layers.push(layer({ text: 'New text', y: .5, strokeW: mode === 'meme' ? 14 : 0, font: mode === 'meme' ? FONTS[0][0] : FONTS[1][0], upper: mode === 'meme', size: mode === 'meme' ? 9 : 7 })); sel = st.layers.length - 1; buildSide(); }, 'small ghost'), L ? btn('Remove', () => { st.layers.splice(sel, 1); sel = Math.max(0, sel - 1); buildSide(); }, 'small ghost') : null);
    side.replaceChildren(tabs, L ? controls([{ key: 'text', type: 'textarea', label: 'Text', value: L.text, rows: 2 }, { key: 'font', type: 'select', label: 'Font', options: FONTS, value: L.font }, { key: 'size', type: 'range', label: 'Size', min: 2, max: 25, step: .5, value: L.size }, { key: 'width', type: 'range', label: 'Wrap width', min: 20, max: 100, value: L.width, unit: '%' }, { key: 'color', type: 'color', label: 'Colour', value: L.color }, { key: 'stroke', type: 'color', label: 'Outline', value: L.stroke }, { key: 'strokeW', type: 'range', label: 'Outline width', min: 0, max: 30, value: L.strokeW }, { key: 'align', type: 'seg', options: [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], value: L.align }, { key: 'bold', type: 'check', label: 'Bold', value: L.bold }, { key: 'upper', type: 'check', label: 'Capitals', value: L.upper }, { key: 'shadow', type: 'check', label: 'Shadow', value: L.shadow }, { key: 'bg', type: 'check', label: 'Box behind', value: L.bg }], L, draw) : '', h('div', { class: 'note' }, 'Drag text on the picture to move it.')); draw(); }
  const blank = () => { const [c, x] = makeCanvas(1080, 1080); x.fillStyle = '#1f2937'; x.fillRect(0, 0, 1080, 1080); img = c; file = { name: 'image.png' }; cv = null; buildSide(); };
  const zone = fileZone({ accept: 'image/*', label: 'Choose an image', onFiles: async ([f]) => { try { img = await fileToCanvas(f, { maxPx: 4000, minPx: 1000 }); } catch (e) { return toast(e.message, 'bad'); } file = f; cv = null; buildSide(); } });
  const fmt = { v: 'png' }; const save = async () => { if (!img) return toast('Add an image first.', 'bad'); sel = -1; const o = render(img, st); download(await encode(o, fmt.v, .92), outName(file.name, fmt.v, mode === 'meme' ? '-meme' : '-text')); sel = 0; draw(); };
  root.append(zone, h('div', { class: 'row' }, btn('Blank canvas', blank, 'small ghost')), side, stage, h('div', { class: 'row center' }, controls([{ key: 'v', type: 'select', label: 'Save as', options: [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']], value: 'png' }], fmt), btn('Save image', save, 'primary')));
  document.fonts?.ready.then(draw);
  if (ctx.files?.length) zone.take(ctx.files);
}
