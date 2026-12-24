// Batch image operations with a live preview of the first image. cfg.op picks the operation; cfg.to / cfg.from fix formats.
import { h, fileTool, makeCanvas, debounce, fmtBytes, copy, outBox, btn, download, loadImg, readDataURL } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { FORMATS, EXT, fileToCanvas, encode, encodeToSize, outName, fmtOf, canEncode } from '../assets/js/imgio.js';

const keepFmt = [['keep', 'Same as original'], ...FORMATS.filter(f => !['gif', 'ico'].includes(f[0]))];
const POS = [['c', 'Centre'], ['tl', 'Top left'], ['t', 'Top'], ['tr', 'Top right'], ['l', 'Left'], ['r', 'Right'], ['bl', 'Bottom left'], ['b', 'Bottom'], ['br', 'Bottom right']];
const posXY = (p, W, H, w, hh, m) => { const x = p.includes('l') ? m : p.includes('r') ? W - w - m : (W - w) / 2; const y = p.startsWith('t') ? m : p.startsWith('b') ? H - hh - m : (H - hh) / 2; return [x, y]; };
const RATIOS = [['1:1', '1:1 Square'], ['4:3', '4:3'], ['3:2', '3:2'], ['16:9', '16:9'], ['9:16', '9:16 Story'], ['4:5', '4:5 Portrait'], ['2:3', '2:3'], ['3:4', '3:4'], ['21:9', '21:9'], ['1.91:1', '1.91:1 Link preview']];

export function resize(c, s) {
  const W = c.width, H = c.height; let w = W, hh = H, fit = s.fit || 'contain';
  if (s.mode === 'percent') { w = W * s.pct / 100; hh = H * s.pct / 100; fit = 'stretch'; }
  else if (s.mode === 'width') { w = s.w; hh = H * s.w / W; fit = 'stretch'; }
  else if (s.mode === 'height') { hh = s.h; w = W * s.h / H; fit = 'stretch'; }
  else if (s.mode === 'long') { const k = s.long / Math.max(W, H); w = W * k; hh = H * k; fit = 'stretch'; }
  else if (s.mode === 'fit') { const k = Math.min(s.w / W, s.h / H); w = W * k; hh = H * k; fit = 'stretch'; }
  else { w = s.w; hh = s.h; }
  if (!s.upscale && s.mode !== 'exact' && (w > W || hh > H)) { w = W; hh = H; }
  w = Math.max(1, Math.round(w)); hh = Math.max(1, Math.round(hh));
  const [o, x] = makeCanvas(w, hh); x.imageSmoothingQuality = 'high';
  if (fit === 'stretch') x.drawImage(c, 0, 0, w, hh);
  else { const k = fit === 'cover' ? Math.max(w / W, hh / H) : Math.min(w / W, hh / H); const dw = W * k, dh = H * k; if (fit === 'contain' && s.bgOn) { x.fillStyle = s.bg; x.fillRect(0, 0, w, hh); } x.drawImage(c, (w - dw) / 2, (hh - dh) / 2, dw, dh); }
  return o;
}
export function rotate(c, deg, bg, fh, fv) {
  const a = deg * Math.PI / 180, cs = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a)); const w = Math.round(c.width * cs + c.height * sn), hh = Math.round(c.width * sn + c.height * cs);
  const [o, x] = makeCanvas(w, hh); if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, hh); } x.translate(w / 2, hh / 2); x.rotate(a); x.scale(fh ? -1 : 1, fv ? -1 : 1); x.drawImage(c, -c.width / 2, -c.height / 2); return o;
}
export function cropRatio(c, ratio, pos = 'c') { const [a, b] = ratio.split(':').map(Number); const r = a / b; let w = c.width, hh = c.height; if (w / hh > r) w = Math.round(hh * r); else hh = Math.round(w / r); const [x0, y0] = posXY(pos, c.width, c.height, w, hh, 0); const [o, x] = makeCanvas(w, hh); x.drawImage(c, -x0, -y0); return o; }
function rr(x, X, Y, w, hh, r) { x.beginPath(); x.roundRect ? x.roundRect(X, Y, w, hh, r) : x.rect(X, Y, w, hh); }
export function rounded(c, pct, bg) { const r = Math.min(c.width, c.height) * pct / 200; const [o, x] = makeCanvas(c.width, c.height); if (bg) { x.fillStyle = bg; x.fillRect(0, 0, o.width, o.height); } rr(x, 0, 0, c.width, c.height, r); x.clip(); x.drawImage(c, 0, 0); return o; }
export function circle(c, s) { const d = Math.min(c.width, c.height); const [o, x] = makeCanvas(d, d); x.beginPath(); x.arc(d / 2, d / 2, d / 2, 0, Math.PI * 2); x.clip(); const [sx, sy] = posXY(s.pos || 'c', c.width, c.height, d, d, 0); x.drawImage(c, -sx, -sy); if (s.ring > 0) { x.lineWidth = s.ring * 2; x.strokeStyle = s.ringColor; x.beginPath(); x.arc(d / 2, d / 2, d / 2, 0, Math.PI * 2); x.stroke(); } return o; }
export function border(c, s) {
  const b = Math.round(Math.min(c.width, c.height) * s.size / 100); let pad = [b, b, b, b];
  if (s.style === 'polaroid') pad = [b, b, b * 4, b];
  const shadow = s.style === 'shadow' ? Math.round(b * 1.2) : 0; const W = c.width + pad[1] + pad[3] + shadow * 2, H = c.height + pad[0] + pad[2] + shadow * 2; const [o, x] = makeCanvas(W, H);
  if (s.style === 'shadow') { x.fillStyle = s.bg; x.fillRect(0, 0, W, H); x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = shadow; x.shadowOffsetY = shadow / 3; }
  x.fillStyle = s.color; rr(x, shadow, shadow, W - shadow * 2, H - shadow * 2, s.radius); x.fill(); x.shadowColor = 'transparent';
  x.save(); rr(x, shadow + pad[3], shadow + pad[0], c.width, c.height, Math.max(0, s.radius - b)); x.clip(); x.drawImage(c, shadow + pad[3], shadow + pad[0]); x.restore();
  if (s.style === 'double') { x.strokeStyle = s.color2; x.lineWidth = Math.max(1, b / 5); rr(x, shadow + b / 2, shadow + b / 2, W - shadow * 2 - b, H - shadow * 2 - b, s.radius); x.stroke(); }
  if (s.style === 'polaroid' && s.caption) { x.fillStyle = s.color2; x.font = `${Math.round(b * 1.4)}px 'OG caveat', cursive`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s.caption, W / 2, H - pad[2] / 2 - shadow); }
  return o;
}
export async function watermark(c, s, wmImg) {
  const [o, x] = makeCanvas(c.width, c.height); x.drawImage(c, 0, 0); x.globalAlpha = s.opacity / 100; const m = Math.round(Math.min(c.width, c.height) * s.margin / 100);
  let tile, tw, th;
  if (s.kind === 'image' && wmImg) { tw = c.width * s.size / 100; th = tw * wmImg.height / wmImg.width; tile = (X, Y) => x.drawImage(wmImg, X, Y, tw, th); }
  else { const fs = Math.max(8, c.width * s.size / 400); x.font = `${s.bold ? 700 : 400} ${fs}px ${s.font}`; tw = x.measureText(s.text).width; th = fs; x.fillStyle = s.color; x.textBaseline = 'top'; if (s.shadow) { x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = fs / 6; } tile = (X, Y) => { if (s.stroke) { x.lineWidth = fs / 14; x.strokeStyle = s.strokeColor; x.strokeText(s.text, X, Y); } x.fillText(s.text, X, Y); }; }
  if (s.tile) { const gap = Math.max(tw, th) * .8; x.translate(c.width / 2, c.height / 2); x.rotate(-s.angle * Math.PI / 180); const R = Math.hypot(c.width, c.height); for (let y = -R; y < R; y += th + gap) for (let xx = -R + ((y / (th + gap)) % 2 ? (tw + gap) / 2 : 0); xx < R; xx += tw + gap) tile(xx, y); }
  else { const [X, Y] = posXY(s.pos, c.width, c.height, tw, th, m); if (s.angle) { x.translate(X + tw / 2, Y + th / 2); x.rotate(-s.angle * Math.PI / 180); tile(-tw / 2, -th / 2); } else tile(X, Y); }
  return o;
}

const SPECS = {
  convert: cfg => [cfg.to ? null : { key: 'to', type: 'select', label: 'Convert to', options: FORMATS, value: 'png' }, { key: 'q', type: 'range', label: 'Quality (JPG, WebP, AVIF)', min: 10, max: 100, value: 90, unit: '%' }, { key: 'bg', type: 'color', label: 'Background for transparent parts (JPG)', value: '#ffffff' }].filter(Boolean),
  compress: () => [{ key: 'how', type: 'seg', options: [['q', 'By quality'], ['size', 'To a target size']], value: 'q' }, { key: 'q', type: 'range', label: 'Quality', min: 5, max: 100, value: 75, unit: '%' }, { key: 'kb', type: 'num', label: 'Target size (KB)', value: 200, width: '130px' }, { key: 'to', type: 'select', label: 'Format', options: [['keep', 'Same (PNG becomes WebP)'], ['jpeg', 'JPG'], ['webp', 'WebP'], ['avif', 'AVIF']], value: 'keep' }, { key: 'max', type: 'select', label: 'Also limit the long side', options: [['0', 'No limit'], ['3840', '3840px'], ['2560', '2560px'], ['1920', '1920px'], ['1280', '1280px'], ['1024', '1024px'], ['800', '800px']], value: '0' }],
  resize: () => [{ key: 'mode', type: 'select', label: 'Resize by', options: [['percent', 'Percentage'], ['width', 'Width'], ['height', 'Height'], ['long', 'Longest side'], ['fit', 'Fit inside a box'], ['exact', 'Exact size']], value: 'width' }, { key: 'pct', type: 'range', label: 'Percentage', min: 1, max: 400, value: 50, unit: '%' }, { key: 'w', type: 'num', label: 'Width', value: 1200, width: '110px' }, { key: 'h', type: 'num', label: 'Height', value: 800, width: '110px' }, { key: 'long', type: 'num', label: 'Longest side', value: 1600, width: '120px' }, { key: 'fit', type: 'select', label: 'Exact size fit', options: [['contain', 'Fit (letterbox)'], ['cover', 'Fill (crop)'], ['stretch', 'Stretch']], value: 'cover' }, { key: 'upscale', type: 'check', label: 'Allow enlarging' }, { key: 'bgOn', type: 'check', label: 'Fill letterbox' }, { key: 'bg', type: 'color', label: 'Fill', value: '#ffffff' }, { key: 'to', type: 'select', label: 'Save as', options: keepFmt, value: 'keep' }, { key: 'q', type: 'range', label: 'Quality', min: 10, max: 100, value: 90, unit: '%' }],
  rotate: () => [{ key: 'deg', type: 'seg', options: [['0', '0°'], ['90', '90°'], ['180', '180°'], ['270', '270°'], ['custom', 'Custom']], value: '90' }, { key: 'cdeg', type: 'range', label: 'Custom angle', min: -180, max: 180, value: 15, unit: '°' }, { key: 'fh', type: 'check', label: 'Flip horizontally' }, { key: 'fv', type: 'check', label: 'Flip vertically' }, { key: 'bgOn', type: 'check', label: 'Fill corners (custom angle)' }, { key: 'bg', type: 'color', label: 'Fill', value: '#ffffff' }, { key: 'to', type: 'select', label: 'Save as', options: keepFmt, value: 'keep' }],
  flip: () => [{ key: 'fh', type: 'check', label: 'Flip horizontally (mirror)', value: true }, { key: 'fv', type: 'check', label: 'Flip vertically' }, { key: 'to', type: 'select', label: 'Save as', options: keepFmt, value: 'keep' }],
  cropratio: () => [{ key: 'ratio', type: 'select', label: 'Aspect ratio', options: RATIOS, value: '1:1' }, { key: 'custom', label: 'Or custom (w:h)', value: '', width: '130px', placeholder: '5:4' }, { key: 'pos', type: 'select', label: 'Keep', options: POS.filter(p => p[0].length === 1 || true), value: 'c' }, { key: 'to', type: 'select', label: 'Save as', options: keepFmt, value: 'keep' }],
  border: () => [{ key: 'style', type: 'select', label: 'Style', options: [['solid', 'Solid'], ['double', 'Double line'], ['polaroid', 'Instant photo'], ['shadow', 'Mat with shadow']], value: 'solid' }, { key: 'size', type: 'range', label: 'Border size', min: 0, max: 25, step: .5, value: 4, unit: '%' }, { key: 'color', type: 'color', label: 'Border', value: '#ffffff' }, { key: 'color2', type: 'color', label: 'Line / caption', value: '#111111' }, { key: 'bg', type: 'color', label: 'Behind the shadow', value: '#e5e7eb' }, { key: 'radius', type: 'range', label: 'Outer corners', min: 0, max: 200, value: 0, unit: 'px' }, { key: 'caption', label: 'Caption (instant photo)', value: '' }, { key: 'to', type: 'select', label: 'Save as', options: keepFmt, value: 'keep' }],
  rounded: () => [{ key: 'pct', type: 'range', label: 'Corner radius', min: 0, max: 100, value: 12, unit: '%' }, { key: 'bgOn', type: 'check', label: 'Fill corners (instead of transparent)' }, { key: 'bg', type: 'color', label: 'Fill', value: '#ffffff' }, { key: 'to', type: 'select', label: 'Save as', options: [['png', 'PNG (keeps transparency)'], ['webp', 'WebP'], ['jpeg', 'JPG']], value: 'png' }],
  circle: () => [{ key: 'pos', type: 'select', label: 'Keep', options: POS, value: 'c' }, { key: 'ring', type: 'range', label: 'Ring', min: 0, max: 40, value: 0, unit: 'px' }, { key: 'ringColor', type: 'color', label: 'Ring colour', value: '#ffffff' }, { key: 'size', type: 'select', label: 'Size', options: [['0', 'Original'], ['1024', '1024px'], ['512', '512px'], ['400', '400px'], ['256', '256px'], ['128', '128px']], value: '0' }],
  watermark: () => [{ key: 'kind', type: 'seg', options: [['text', 'Text'], ['image', 'Logo image']], value: 'text' }, { key: 'text', label: 'Text', value: '© Your Name', grow: 1 }, { key: 'font', type: 'select', label: 'Font', options: [["'OG inter', sans-serif", 'Inter'], ["'OG montserrat', sans-serif", 'Montserrat'], ["'OG playfair-display', serif", 'Playfair'], ["'OG caveat', cursive", 'Caveat'], ['system-ui, sans-serif', 'System']], value: "'OG inter', sans-serif" }, { key: 'bold', type: 'check', label: 'Bold', value: true }, { key: 'color', type: 'color', label: 'Colour', value: '#ffffff' }, { key: 'stroke', type: 'check', label: 'Outline' }, { key: 'strokeColor', type: 'color', label: 'Outline', value: '#000000' }, { key: 'shadow', type: 'check', label: 'Shadow', value: true }, { key: 'size', type: 'range', label: 'Size', min: 2, max: 80, value: 18, unit: '%' }, { key: 'opacity', type: 'range', label: 'Opacity', min: 5, max: 100, value: 60, unit: '%' }, { key: 'pos', type: 'select', label: 'Position', options: POS, value: 'br' }, { key: 'margin', type: 'range', label: 'Margin', min: 0, max: 20, value: 3, unit: '%' }, { key: 'angle', type: 'range', label: 'Angle', min: -90, max: 90, value: 0, unit: '°' }, { key: 'tile', type: 'check', label: 'Repeat across the image' }, { key: 'to', type: 'select', label: 'Save as', options: keepFmt, value: 'keep' }, { key: 'q', type: 'range', label: 'Quality', min: 10, max: 100, value: 92, unit: '%' }],
  rfc: () => [{ key: 'deg', type: 'seg', options: [['0', '0°'], ['90', '90°'], ['180', '180°'], ['270', '270°']], value: '0' }, { key: 'fh', type: 'check', label: 'Flip horizontally' }, { key: 'fv', type: 'check', label: 'Flip vertically' }, { key: 'ratio', type: 'select', label: 'Crop to', options: [['none', "Don't crop"]].concat(RATIOS), value: 'none' }, { key: 'pos', type: 'select', label: 'Keep', options: POS, value: 'c' }, { key: 'to', type: 'select', label: 'Save as', options: keepFmt, value: 'keep' }],
  strip: () => [{ key: 'to', type: 'select', label: 'Save as', options: keepFmt, value: 'keep' }, { key: 'q', type: 'range', label: 'Quality (JPG, WebP)', min: 50, max: 100, value: 95, unit: '%' }],
  pipeline: () => [{ key: 'rs', type: 'select', label: 'Resize', options: [['none', "Don't resize"], ['long', 'Longest side'], ['width', 'Width'], ['percent', 'Percentage']], value: 'long' }, { key: 'long', type: 'num', label: 'Longest side', value: 1920, width: '120px' }, { key: 'w', type: 'num', label: 'Width', value: 1200, width: '110px' }, { key: 'pct', type: 'num', label: 'Percent', value: 50, width: '100px' }, { key: 'deg', type: 'select', label: 'Rotate', options: [['0', 'No'], ['90', '90°'], ['180', '180°'], ['270', '270°']], value: '0' }, { key: 'gray', type: 'check', label: 'Grayscale' }, { key: 'wm', label: 'Watermark text (blank for none)', value: '' }, { key: 'to', type: 'select', label: 'Save as', options: keepFmt, value: 'webp' }, { key: 'q', type: 'range', label: 'Quality', min: 10, max: 100, value: 82, unit: '%' }, { key: 'pattern', label: 'Rename ({name}, {n}, {w}, {h})', value: '{name}', grow: 1 }],
};

export default function mount(root, ctx) {
  const op = ctx.cfg.op, cfg = ctx.cfg; const s = {}; let wmImg = null; let firstFile = null; let firstCanvas = null;
  const ctl = controls(SPECS[op](cfg), s, debounce(() => { vis(); preview(); }, 150));
  const vis = () => { const show = (k, on) => { const n = ctl.querySelector(`[data-key="${k}"]`); if (n) n.style.display = on ? '' : 'none'; };
    if (op === 'resize') { ['pct', 'w', 'h', 'long', 'fit', 'bgOn', 'bg'].forEach(k => show(k, false)); show(s.mode === 'percent' ? 'pct' : s.mode === 'long' ? 'long' : 'w', ['percent', 'long', 'width', 'fit', 'exact'].includes(s.mode)); if (s.mode === 'height' || s.mode === 'fit' || s.mode === 'exact') show('h', true); if (s.mode === 'exact') { show('fit', true); show('bgOn', s.fit === 'contain'); show('bg', s.fit === 'contain' && s.bgOn); } }
    if (op === 'compress') { show('q', s.how === 'q'); show('kb', s.how === 'size'); }
    if (op === 'rotate') { show('cdeg', s.deg === 'custom'); show('bgOn', s.deg === 'custom'); show('bg', s.deg === 'custom' && s.bgOn); }
    if (op === 'watermark') { ['text', 'font', 'bold', 'color', 'stroke', 'strokeColor', 'shadow'].forEach(k => show(k, s.kind === 'text')); show('strokeColor', s.kind === 'text' && s.stroke); show('pos', !s.tile); show('margin', !s.tile); wmZone.style.display = s.kind === 'image' ? '' : 'none'; }
    if (op === 'pipeline') { show('long', s.rs === 'long'); show('w', s.rs === 'width'); show('pct', s.rs === 'percent'); }
    if (op === 'rfc') show('pos', s.ratio !== 'none');
    if (op === 'convert') show('bg', (s.to || cfg.to) === 'jpeg' || (s.to || cfg.to) === 'bmp');
    if (['resize', 'rotate', 'watermark', 'strip', 'pipeline'].includes(op)) show('q', !['png', 'bmp'].includes(s.to)); };
  const wmZone = h('div', { class: 'row center' }, btn('Choose logo image', () => wmIn.click(), 'small'), h('span', { class: 'note' }, 'A PNG with transparency works best.')); const wmIn = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { if (wmIn.files[0]) { wmImg = await loadImg(wmIn.files[0]); preview(); } } }); wmZone.append(wmIn);
  if (op === 'watermark') ctl.append(wmZone);

  async function transform(c, file, i = 0) {
    let fmt = cfg.to || (s.to && s.to !== 'keep' ? s.to : fmtOf(file)); if (!EXT[fmt] || fmt === 'gif') fmt = 'png'; let q = (s.q ?? 90) / 100; let out = c; let name;
    switch (op) {
      case 'convert': break;
      case 'compress': { const max = +s.max; if (max && Math.max(c.width, c.height) > max) out = resize(c, { mode: 'long', long: max }); fmt = s.to === 'keep' ? (['jpeg', 'webp', 'avif'].includes(fmtOf(file)) ? fmtOf(file) : 'webp') : s.to; if (s.how === 'size') { const b = await encodeToSize(out, fmt, Math.max(5, s.kb) * 1024); return { canvas: out, blob: b, name: outName(file.name, fmt, '-compressed') }; } q = s.q / 100; name = outName(file.name, fmt, '-compressed'); break; }
      case 'resize': out = resize(c, s); name = outName(file.name, fmt, `-${out.width}x${out.height}`); break;
      case 'rotate': out = rotate(c, s.deg === 'custom' ? s.cdeg : +s.deg, s.deg === 'custom' && s.bgOn ? s.bg : null, s.fh, s.fv); name = outName(file.name, fmt, '-rotated'); break;
      case 'flip': out = rotate(c, 0, null, s.fh, s.fv); name = outName(file.name, fmt, '-flipped'); break;
      case 'cropratio': { const r = /^\s*\d+(\.\d+)?\s*:\s*\d+(\.\d+)?\s*$/.test(s.custom) ? s.custom.replace(/\s/g, '') : s.ratio; out = cropRatio(c, r, s.pos); name = outName(file.name, fmt, '-' + r.replace(':', 'x')); break; }
      case 'border': out = border(c, s); name = outName(file.name, fmt, '-framed'); break;
      case 'rounded': out = rounded(c, s.pct, s.bgOn ? s.bg : null); fmt = s.to; name = outName(file.name, fmt, '-rounded'); break;
      case 'circle': out = circle(c, s); if (+s.size) out = resize(out, { mode: 'exact', w: +s.size, h: +s.size, fit: 'stretch', upscale: true }); fmt = 'png'; name = outName(file.name, 'png', '-circle'); break;
      case 'watermark': out = await watermark(c, s, wmImg); name = outName(file.name, fmt, '-watermarked'); break;
      case 'rfc': out = rotate(c, +s.deg, null, s.fh, s.fv); if (s.ratio !== 'none') out = cropRatio(out, s.ratio, s.pos); name = outName(file.name, fmt, '-edited'); break;
      case 'strip': name = outName(file.name, fmt, '-clean'); break;
      case 'pipeline': { if (s.rs !== 'none') out = resize(out, { mode: s.rs, long: s.long, w: s.w, pct: s.pct }); if (+s.deg) out = rotate(out, +s.deg); if (s.gray) { const x = out.getContext('2d'); const id = x.getImageData(0, 0, out.width, out.height), d = id.data; for (let k = 0; k < d.length; k += 4) d[k] = d[k + 1] = d[k + 2] = .299 * d[k] + .587 * d[k + 1] + .114 * d[k + 2]; x.putImageData(id, 0, 0); } if (s.wm) out = await watermark(out, { kind: 'text', text: s.wm, font: "'OG inter', sans-serif", bold: true, color: '#ffffff', shadow: true, size: 14, opacity: 70, pos: 'br', margin: 3, angle: 0 }); const base = (s.pattern || '{name}').replace(/\{name\}/g, file.name.replace(/\.[^.]+$/, '')).replace(/\{n\}/g, String(i + 1).padStart(3, '0')).replace(/\{w\}/g, out.width).replace(/\{h\}/g, out.height).replace(/[\\/:*?"<>|]/g, '_'); name = base + '.' + EXT[fmt]; break; }
    }
    const blob = await encode(out, fmt, q, { bg: (fmt === 'jpeg' || fmt === 'bmp') && op === 'convert' ? s.bg : undefined });
    return { canvas: out, blob, name: name || outName(file.name, fmt) };
  }

  const pv = h('div', { class: 'cols', style: { display: 'none' } }); const pvInfo = h('div', { class: 'note' });
  async function preview() { if (!firstFile) return; try { if (!firstCanvas) firstCanvas = await fileToCanvas(firstFile); const r = await transform(firstCanvas, firstFile); const a = firstCanvas, b = r.canvas; const im = (c, label, size) => { const u = c.toDataURL ? null : null; const d = h('div', { class: 'stack' }, h('div', { class: 'lbl' }, `${label}: ${c.width} × ${c.height}, ${size}`), h('div', { class: 'gen-prev checker', style: { minHeight: '180px', padding: '10px' } })); const cc = c; const show = document.createElement('img'); show.src = URL.createObjectURL(label === 'Before' ? firstFile : r.blob); show.style.cssText = 'max-width:100%;max-height:340px'; d.lastChild.append(show); return d; };
    pv.style.display = ''; pv.replaceChildren(im(a, 'Before', fmtBytes(firstFile.size)), im(b, 'After', fmtBytes(r.blob.size))); pvInfo.textContent = ''; } catch (e) { pvInfo.textContent = e.message; } }

  const ft = fileTool(root, ctx, { accept: cfg.from ? cfg.accept : 'image/*', multiple: true, label: cfg.from ? `Choose ${cfg.fromLabel} images` : 'Choose images', controls: h('div', { class: 'stack' }, ctl, pvInfo, pv), runLabel: { convert: 'Convert', compress: 'Compress', resize: 'Resize', rotate: 'Rotate', flip: 'Flip', cropratio: 'Crop', border: 'Add border', rounded: 'Round corners', circle: 'Crop to circle', watermark: 'Add watermark', strip: 'Remove metadata', pipeline: 'Process all' }[op] || 'Process', showBefore: true, zipName: `images-${op}.zip`,
    onFiles: fs => { if (fs[0] !== firstFile) { firstFile = fs[0] || null; firstCanvas = null; } if (!firstFile) pv.style.display = 'none'; preview(); },
    process: async (file, i) => { const c = await fileToCanvas(file); const r = await transform(c, file, i); return { name: r.name, blob: r.blob }; } });
  vis();
  if (op === 'strip') root.insertBefore(h('div', { class: 'note' }, 'Saving the pixels again drops EXIF, GPS location, camera details and other hidden data. The picture itself is unchanged apart from normal re-compression for JPG and WebP.'), root.firstChild);
  if (op === 'convert' && cfg.to) canEncode(cfg.to).then(ok => { if (!ok) root.prepend(h('div', { class: 'err' }, `This browser cannot save ${cfg.to.toUpperCase()} files. Chrome and Edge can.`)); });
}
