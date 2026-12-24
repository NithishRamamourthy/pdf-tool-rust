// SVG backgrounds, seamless patterns, noise textures and placeholder images.
import { h, btn, download, toBlob, makeCanvas, copy, outBox, debounce } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import * as K from '../assets/js/color.js';

function prng(seed) { let a = seed >>> 0 || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const f1 = v => +v.toFixed(1);
const lerpHex = (a, b, t) => K.hex(K.mix(K.parse(a), K.parse(b), t));
async function svgPng(svg, w, hh) { const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode(); const [c, x] = makeCanvas(w, hh); x.drawImage(img, 0, 0, w, hh); return toBlob(c); }

// ---- backgrounds ----
function smoothPath(pts) { let d = `M${f1(pts[0][0])},${f1(pts[0][1])}`; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2; d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)},${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)},${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])},${f1(p2[1])}`; } return d; }
export function background(s) {
  const W = s.w, H = s.hgt, r = prng(s.seed), n = s.layers; let body = '';
  const col = i => lerpHex(s.c1, s.c2, n === 1 ? 1 : i / (n - 1));
  if (s.style === 'waves' || s.style === 'peaks' || s.style === 'steps') {
    for (let i = 0; i < n; i++) { const base = H * (.35 + .55 * (i + 1) / (n + 1)); const segs = s.style === 'steps' ? 10 + Math.floor(s.rough / 10) : 3 + Math.floor(s.rough / 12); const pts = Array.from({ length: segs + 1 }, (_, k) => [W * k / segs, base + (r() - .5) * H * .18 * (s.amp / 50)]);
      let d; if (s.style === 'waves') d = smoothPath(pts); else if (s.style === 'peaks') d = 'M' + pts.map(p => `${f1(p[0])},${f1(p[1])}`).join('L'); else d = 'M' + pts.map((p, k) => `${f1(p[0])},${f1(p[1])}${k < pts.length - 1 ? `H${f1(pts[k + 1][0])}` : ''}`).join('V').replace(/V(?=\d)/g, 'V');
      if (s.style === 'steps') { d = `M0,${f1(pts[0][1])}`; for (let k = 0; k < pts.length - 1; k++) d += `H${f1(pts[k + 1][0])}V${f1(pts[k + 1][1])}`; }
      body += `<path d="${d}L${W},${H}L0,${H}Z" fill="${col(i)}"/>`; }
  } else if (s.style === 'blobs') {
    for (let i = 0; i < n * 2; i++) { const cx = r() * W, cy = r() * H, rad = Math.min(W, H) * (.12 + r() * .3 * s.amp / 50); const k = 6, pts = Array.from({ length: k }, (_, j) => { const a = j / k * Math.PI * 2, rr = rad * (1 - s.rough / 200 + r() * s.rough / 100); return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]; }); const closed = [...pts.slice(-1), ...pts, pts[0], pts[1]]; let d = smoothPath(closed); body += `<path d="${d}Z" fill="${col(i % n)}" opacity="${f1(.55 + r() * .4)}"/>`; }
    body = `<g filter="${s.blur ? 'url(#b)' : ''}">${body}</g>`;
  } else if (s.style === 'circles') {
    for (let i = 0; i < n; i++) body += `<circle cx="${f1(W * (s.rough > 50 ? r() : 1))}" cy="${f1(H * (s.rough > 50 ? r() : 0))}" r="${f1(Math.max(W, H) * (1 - i / (n + 1)) * s.amp / 60)}" fill="${col(i)}"/>`;
  } else if (s.style === 'rings') {
    const cx = W * r(), cy = H * r(); for (let i = n * 3; i > 0; i--) body += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(i * Math.max(W, H) / (n * 3) * s.amp / 50)}" fill="${col((n * 3 - i) % n)}"/>`;
  } else if (s.style === 'lowpoly') {
    const cols = 4 + Math.floor(s.rough / 10), rows = Math.round(cols * H / W) + 1, P = []; for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) P.push([x * W / cols + (x && x < cols ? (r() - .5) * W / cols * .8 : 0), y * H / rows + (y && y < rows ? (r() - .5) * H / rows * .8 : 0)]);
    const at = (x, y) => P[y * (cols + 1) + x]; for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const a = at(x, y), b = at(x + 1, y), c = at(x, y + 1), d = at(x + 1, y + 1); for (const t of [[a, b, c], [b, d, c]]) { const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cy = (t[0][1] + t[1][1] + t[2][1]) / 3; const tt = Math.min(1, Math.max(0, (cx / W + cy / H) / 2 + (r() - .5) * .15 * s.amp / 50)); body += `<path d="M${t.map(p => f1(p[0]) + ',' + f1(p[1])).join('L')}Z" fill="${lerpHex(s.c1, s.c2, tt)}" stroke="${lerpHex(s.c1, s.c2, tt)}" stroke-width=".5"/>`; } }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${s.blur ? `<defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f1(Math.min(W, H) / 12)}"/></filter></defs>` : ''}<rect width="${W}" height="${H}" fill="${s.bg}"/>${body}</svg>`;
}

// ---- seamless SVG tile patterns ----
export function pattern(s) {
  const z = s.size, c = s.fg, t = s.stroke, o = s.op / 100; let w = z, hh = z, g = '';
  switch (s.p) {
    case 'dots': g = `<circle cx="${z / 2}" cy="${z / 2}" r="${f1(z * s.scale / 400)}" fill="${c}"/>`; break;
    case 'dots2': g = `<circle cx="0" cy="0" r="${f1(z * s.scale / 400)}" fill="${c}"/><circle cx="${z}" cy="0" r="${f1(z * s.scale / 400)}" fill="${c}"/><circle cx="0" cy="${z}" r="${f1(z * s.scale / 400)}" fill="${c}"/><circle cx="${z}" cy="${z}" r="${f1(z * s.scale / 400)}" fill="${c}"/><circle cx="${z / 2}" cy="${z / 2}" r="${f1(z * s.scale / 400)}" fill="${c}"/>`; break;
    case 'grid': g = `<path d="M${z} 0H0V${z}" fill="none" stroke="${c}" stroke-width="${t}"/>`; break;
    case 'plus': { const a = z * s.scale / 300; g = `<path d="M${z / 2 - a} ${z / 2}h${2 * a}M${z / 2} ${z / 2 - a}v${2 * a}" stroke="${c}" stroke-width="${t}" stroke-linecap="round"/>`; break; }
    case 'cross': { const a = z * s.scale / 300; g = `<path d="M${z / 2 - a} ${z / 2 - a}l${2 * a} ${2 * a}M${z / 2 + a} ${z / 2 - a}l${-2 * a} ${2 * a}" stroke="${c}" stroke-width="${t}" stroke-linecap="round"/>`; break; }
    case 'diagonal': g = `<path d="M-1 1l2-2M0 ${z}L${z} 0M${z - 1} ${z + 1}l2-2" stroke="${c}" stroke-width="${t}"/>`; break;
    case 'zigzag': hh = z / 2; g = `<path d="M0 ${hh * .75}L${z / 2} ${hh * .25}L${z} ${hh * .75}" fill="none" stroke="${c}" stroke-width="${t}" stroke-linejoin="round"/>`; break;
    case 'waves': hh = z / 2; g = `<path d="M0 ${hh / 2}Q${z / 4} 0 ${z / 2} ${hh / 2}T${z} ${hh / 2}" fill="none" stroke="${c}" stroke-width="${t}"/>`; break;
    case 'triangles': hh = f1(z * .866); g = `<path d="M0 ${hh}L${z / 2} 0L${z} ${hh}Z" fill="${c}" opacity=".9"/>`; break;
    case 'hexagons': { w = f1(z * 1.732); hh = z * 3; const r = z; const hex = (cx, cy) => 'M' + Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 6 + i * Math.PI / 3; return f1(cx + Math.cos(a) * r) + ' ' + f1(cy + Math.sin(a) * r); }).join('L') + 'Z'; g = `<path d="${hex(w / 2, z)}${hex(0, z * 2.5)}${hex(w, z * 2.5)}${hex(0, -z / 2)}${hex(w, -z / 2)}" fill="none" stroke="${c}" stroke-width="${t}"/>`; break; }
    case 'circles': g = `<circle cx="${z / 2}" cy="${z / 2}" r="${f1(z * s.scale / 220)}" fill="none" stroke="${c}" stroke-width="${t}"/>`; break;
    case 'checker': g = `<rect width="${z / 2}" height="${z / 2}" fill="${c}"/><rect x="${z / 2}" y="${z / 2}" width="${z / 2}" height="${z / 2}" fill="${c}"/>`; break;
    case 'chevron': hh = z / 2; g = `<path d="M0 0L${z / 2} ${hh / 2}L${z} 0V${hh / 2}L${z / 2} ${hh}L0 ${hh / 2}Z" fill="${c}"/>`; break;
    case 'bricks': hh = z / 2; g = `<path d="M0 0H${z}M0 ${hh / 2}H${z}M${z / 2} 0V${hh / 2}M0 ${hh / 2}V${hh}M${z} ${hh / 2}V${hh}" stroke="${c}" stroke-width="${t}" fill="none"/>`; break;
    case 'scales': g = `<path d="M0 ${z / 2}A${z / 2} ${z / 2} 0 0 0 ${z} ${z / 2}M${-z / 2} 0A${z / 2} ${z / 2} 0 0 0 ${z / 2} 0A${z / 2} ${z / 2} 0 0 0 ${z * 1.5} 0M${-z / 2} ${z}A${z / 2} ${z / 2} 0 0 0 ${z / 2} ${z}A${z / 2} ${z / 2} 0 0 0 ${z * 1.5} ${z}" fill="none" stroke="${c}" stroke-width="${t}"/>`; break;
    case 'confetti': { const r = prng(s.seed || 7); for (let i = 0; i < 9; i++) { const x = r() * z, y = r() * z, a = r() * 180, l = z * .08 * s.scale / 100; g += `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(l * 2)}" height="${f1(Math.max(1, l * .7))}" rx="1" transform="rotate(${f1(a)} ${f1(x)} ${f1(y)})" fill="${c}"/>`; } break; }
  }
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hh}" viewBox="0 0 ${w} ${hh}"><rect width="100%" height="100%" fill="${s.bg}"/><g opacity="${o}">${g}</g></svg>`;
  return { tile, w, hh, css: `background-color: ${s.bg};\nbackground-image: url("data:image/svg+xml,${encodeURIComponent(tile)}");\nbackground-size: ${w}px ${hh}px;` };
}

// ---- noise texture on a canvas ----
export function noiseCanvas(s) {
  const [c, x] = makeCanvas(s.w, s.hgt); const id = x.createImageData(c.width, c.height), d = id.data; const r = prng(s.seed); const A = K.parse(s.c1), B = K.parse(s.c2);
  let val;
  if (s.type === 'grain' || s.type === 'mono') val = () => r();
  else { // value noise, several octaves, tiling at the canvas edge
    const G = 256, grid = new Float32Array(G * G).map(() => r()); const sm = t => t * t * (3 - 2 * t);
    const vn = (px, py, per) => { const x0 = Math.floor(px), y0 = Math.floor(py), fx = sm(px - x0), fy = sm(py - y0); const g = (a, b) => grid[((b % per + per) % per) * G + ((a % per + per) % per)]; const a = g(x0, y0), b = g(x0 + 1, y0), cc = g(x0, y0 + 1), dd = g(x0 + 1, y0 + 1); return a + (b - a) * fx + (cc - a) * fy + (a - b - cc + dd) * fx * fy; };
    val = (i, j) => { let v = 0, amp = 1, tot = 0, per = Math.max(2, Math.round(s.w / s.scale)); for (let o = 0; o < s.oct; o++) { v += vn(i / c.width * per, j / c.height * per, per) * amp; tot += amp; amp *= .5; per *= 2; if (per > G) break; } v /= tot; if (s.type === 'marble') v = (Math.sin((i / c.width * 6 + v * 8) * Math.PI) + 1) / 2; if (s.type === 'clouds') v = Math.min(1, Math.max(0, (v - .3) * 1.8)); if (s.type === 'paper') v = .85 + (v - .5) * .25 + (r() - .5) * .08; return v; };
  }
  for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) { let v = val(i, j); v = Math.min(1, Math.max(0, .5 + (v - .5) * s.contrast / 50)); const k = (j * c.width + i) * 4; const C = s.type === 'grain' ? { r: r() * 255, g: r() * 255, b: r() * 255 } : K.mix(A, B, v); d[k] = C.r; d[k + 1] = C.g; d[k + 2] = C.b; d[k + 3] = s.transparent ? Math.round(Math.abs(v - .5) * 2 * 255 * s.alpha / 100) : 255; }
  x.putImageData(id, 0, 0); return c;
}

// ---- placeholder image ----
export function placeholderSVG(s) {
  const W = s.w, H = s.hgt, label = (s.text || `${W} × ${H}`).replace(/[<&>]/g, ch => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' }[ch])); const fs = s.fs || Math.max(10, Math.round(Math.min(W / Math.max(4, label.length) * 1.6, H / 4)));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${s.bg}"/>${s.cross ? `<path d="M0 0L${W} ${H}M${W} 0L0 ${H}" stroke="${s.fg}" stroke-opacity=".25" stroke-width="${Math.max(1, Math.min(W, H) / 200)}"/>` : ''}<text x="50%" y="50%" fill="${s.fg}" font-family="system-ui, sans-serif" font-weight="600" font-size="${fs}" text-anchor="middle" dominant-baseline="central">${label}</text></svg>`;
}

const SPEC = {
  background: [{ key: 'style', type: 'select', label: 'Style', options: [['waves', 'Layered waves'], ['peaks', 'Layered peaks'], ['steps', 'Layered steps'], ['blobs', 'Blob scene'], ['circles', 'Stacked circles'], ['rings', 'Concentric rings'], ['lowpoly', 'Low poly']], value: 'waves' }, { key: 'w', type: 'num', label: 'Width', value: 1600, width: '110px' }, { key: 'hgt', type: 'num', label: 'Height', value: 900, width: '110px' }, { key: 'bg', type: 'color', label: 'Background', value: '#0f172a' }, { key: 'c1', type: 'color', label: 'From', value: '#7c3aed' }, { key: 'c2', type: 'color', label: 'To', value: '#f472b6' }, { key: 'layers', type: 'range', label: 'Layers', min: 1, max: 8, value: 4 }, { key: 'amp', type: 'range', label: 'Height', min: 5, max: 100, value: 50 }, { key: 'rough', type: 'range', label: 'Detail', min: 0, max: 100, value: 30 }, { key: 'blur', type: 'check', label: 'Soft blur (blobs)' }],
  pattern: [{ key: 'p', type: 'select', label: 'Pattern', options: [['dots', 'Dots'], ['dots2', 'Offset dots'], ['grid', 'Grid'], ['plus', 'Plus'], ['cross', 'Crosses'], ['diagonal', 'Diagonal lines'], ['zigzag', 'Zigzag'], ['waves', 'Waves'], ['triangles', 'Triangles'], ['hexagons', 'Hexagons'], ['circles', 'Rings'], ['checker', 'Checker'], ['chevron', 'Chevron'], ['bricks', 'Bricks'], ['scales', 'Scales'], ['confetti', 'Confetti']], value: 'hexagons' }, { key: 'size', type: 'range', label: 'Tile size', min: 8, max: 120, value: 32, unit: 'px' }, { key: 'scale', type: 'range', label: 'Shape size', min: 20, max: 200, value: 100, unit: '%' }, { key: 'stroke', type: 'range', label: 'Line width', min: .5, max: 8, step: .5, value: 1.5 }, { key: 'bg', type: 'color', label: 'Background', value: '#f8fafc' }, { key: 'fg', type: 'color', label: 'Shape', value: '#4f46e5' }, { key: 'op', type: 'range', label: 'Opacity', min: 5, max: 100, value: 45, unit: '%' }],
  noise: [{ key: 'type', type: 'select', label: 'Type', options: [['mono', 'Grain (mono)'], ['grain', 'Grain (colour)'], ['smooth', 'Smooth noise'], ['clouds', 'Clouds'], ['marble', 'Marble'], ['paper', 'Paper']], value: 'mono' }, { key: 'w', type: 'num', label: 'Width', value: 512, width: '100px' }, { key: 'hgt', type: 'num', label: 'Height', value: 512, width: '100px' }, { key: 'c1', type: 'color', label: 'Dark', value: '#1f2937' }, { key: 'c2', type: 'color', label: 'Light', value: '#e5e7eb' }, { key: 'scale', type: 'range', label: 'Feature size', min: 4, max: 256, value: 64, unit: 'px' }, { key: 'oct', type: 'range', label: 'Detail', min: 1, max: 6, value: 4 }, { key: 'contrast', type: 'range', label: 'Contrast', min: 10, max: 150, value: 50 }, { key: 'transparent', type: 'check', label: 'Transparent overlay' }, { key: 'alpha', type: 'range', label: 'Overlay strength', min: 5, max: 100, value: 30, unit: '%' }],
  placeholder: [{ key: 'w', type: 'num', label: 'Width', value: 800, width: '100px' }, { key: 'hgt', type: 'num', label: 'Height', value: 450, width: '100px' }, { key: 'text', label: 'Text (blank shows the size)', value: '' }, { key: 'bg', type: 'color', label: 'Background', value: '#cbd5e1' }, { key: 'fg', type: 'color', label: 'Text', value: '#334155' }, { key: 'fs', type: 'num', label: 'Font size (0 = auto)', value: 0, width: '130px' }, { key: 'cross', type: 'check', label: 'Diagonal lines' }, { key: 'fmt', type: 'select', label: 'Format', options: [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP'], ['svg', 'SVG']], value: 'png' }],
};

export default function mount(root, ctx) {
  const mode = ctx.cfg.mode; const s = { seed: 1 + Math.floor(Math.random() * 1e6) }; const prev = h('div', { class: 'gen-prev' }); const code = outBox(''); let blobGet;
  const draw = () => {
    for (const k of ['w', 'hgt']) if (s[k] != null) s[k] = Math.min(8000, Math.max(8, Math.round(s[k]) || 8));
    if (mode === 'background') { const svg = background(s); prev.innerHTML = svg; prev.firstChild.style.cssText = 'width:100%;height:auto;max-height:440px'; code.set(svg); blobGet = { svg };
    } else if (mode === 'pattern') { const p = pattern(s); prev.style.cssText = p.css; prev.style.minHeight = '320px'; prev.replaceChildren(); code.set(p.css); blobGet = { svg: p.tile, w: p.w, hh: p.hh };
    } else if (mode === 'noise') { const c = noiseCanvas({ ...s, w: Math.min(s.w, 2048), hgt: Math.min(s.hgt, 2048) }); c.style.cssText = 'max-width:100%;max-height:440px;image-rendering:auto'; prev.replaceChildren(c); if (s.transparent) prev.classList.add('checker'); else prev.classList.remove('checker'); blobGet = { canvas: c }; code.set(`/* Use as an overlay */\nbackground-image: url("noise.png");\nbackground-size: ${Math.min(s.w, 2048)}px ${Math.min(s.hgt, 2048)}px;`);
    } else { const svg = placeholderSVG(s); prev.innerHTML = svg; prev.firstChild.style.cssText = 'max-width:100%;height:auto;max-height:440px'; code.set(`<img src="placeholder.${s.fmt === 'jpeg' ? 'jpg' : s.fmt}" width="${s.w}" height="${s.hgt}" alt="">`); blobGet = { svg }; }
  };
  const deb = debounce(draw, mode === 'noise' ? 120 : 30);
  const ctl = controls(SPEC[mode], s, deb);
  const dl = async (fmt) => { const name = { background: 'background', pattern: 'pattern-tile', noise: 'noise', placeholder: 'placeholder' }[mode];
    if (blobGet.canvas) return download(await toBlob(blobGet.canvas), name + '.png');
    if (fmt === 'svg') return download(blobGet.svg, name + '.svg', 'image/svg+xml');
    const w = blobGet.w || s.w, hh = blobGet.hh || s.hgt; const scale = mode === 'pattern' ? 2 : 1; const b = await svgPng(blobGet.svg, w * scale, hh * scale);
    if (fmt === 'png') return download(b, name + '.png');
    const img = new Image(); img.src = URL.createObjectURL(b); await img.decode(); const [c, x] = makeCanvas(img.width, img.height); x.drawImage(img, 0, 0); download(await toBlob(c, 'image/' + fmt, .92), name + '.' + (fmt === 'jpeg' ? 'jpg' : fmt)); };
  const actions = h('div', { class: 'row center' },
    mode !== 'placeholder' ? btn('Randomise', () => { s.seed = Math.floor(Math.random() * 1e9); draw(); }) : null,
    mode === 'placeholder' ? btn('Download', () => dl(s.fmt), 'primary') : mode === 'noise' ? btn('Download PNG', () => dl('png'), 'primary') : [btn('Download SVG', () => dl('svg'), 'primary'), btn('Download PNG', () => dl('png'))],
    mode === 'pattern' || mode === 'background' ? btn(mode === 'pattern' ? 'Copy CSS' : 'Copy SVG', () => copy(code.text), 'small') : null);
  root.append(ctl, prev, actions, h('div', { class: 'lbl' }, mode === 'background' ? 'SVG' : mode === 'placeholder' ? 'HTML' : 'CSS'), code);
  draw();
}
