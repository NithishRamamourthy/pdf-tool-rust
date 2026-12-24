// Colour maths: parse any CSS colour, convert between models, contrast, harmonies, colour-vision simulation.
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
let ctx2d;
export function parse(str) {
  str = String(str || '').trim(); if (!str) return null;
  let m = str.match(/^#?([0-9a-f]{3,8})$/i);
  if (m) { let x = m[1]; if (x.length === 3 || x.length === 4) x = [...x].map(c => c + c).join(''); if (x.length !== 6 && x.length !== 8) return null; const n = parseInt(x.slice(0, 6), 16); return { r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255, a: x.length === 8 ? parseInt(x.slice(6), 16) / 255 : 1 }; }
  m = str.match(/^(?:rgb|rgba)?\(?\s*(\d+(?:\.\d+)?%?)[\s,]+(\d+(?:\.\d+)?%?)[\s,]+(\d+(?:\.\d+)?%?)(?:[\s,/]+([\d.]+%?))?\s*\)?$/i);
  if (m) { const ch = v => v.endsWith('%') ? parseFloat(v) * 2.55 : +v; const a = m[4] ? (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]) : 1; return { r: clamp(Math.round(ch(m[1])), 0, 255), g: clamp(Math.round(ch(m[2])), 0, 255), b: clamp(Math.round(ch(m[3])), 0, 255), a }; }
  m = str.match(/^hsla?\(\s*(-?[\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
  if (m) { const c = hsl2rgb(+m[1], +m[2], +m[3]); c.a = m[4] ? (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]) : 1; return c; }
  // anything else the browser understands (names, oklch(), lab(), color()...)
  if (typeof document !== 'undefined') { ctx2d ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true }); ctx2d.fillStyle = '#010203'; ctx2d.fillStyle = str; const v = ctx2d.fillStyle; if (v === '#010203' && !/^#?010203$/i.test(str)) return null; ctx2d.clearRect(0, 0, 1, 1); ctx2d.fillRect(0, 0, 1, 1); const d = ctx2d.getImageData(0, 0, 1, 1).data; return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }; }
  return null;
}
export const hex = ({ r, g, b, a = 1 }) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('') + (a < 1 ? Math.round(a * 255).toString(16).padStart(2, '0') : '');
export function rgb2hsl({ r, g, b }) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2; if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return { h, s: s * 100, l: l * 100 }; }
export function hsl2rgb(h, s, l) { h = ((h % 360) + 360) % 360; s /= 100; l /= 100; const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l); const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255), a: 1 }; }
export function rgb2hsv({ r, g, b }) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; const { h } = rgb2hsl({ r: r * 255, g: g * 255, b: b * 255 }); return { h, s: mx ? d / mx * 100 : 0, v: mx * 100 }; }
export function rgb2cmyk({ r, g, b }) { const k = 1 - Math.max(r, g, b) / 255; if (k === 1) return { c: 0, m: 0, y: 0, k: 100 }; return { c: (1 - r / 255 - k) / (1 - k) * 100, m: (1 - g / 255 - k) / (1 - k) * 100, y: (1 - b / 255 - k) / (1 - k) * 100, k: k * 100 }; }
const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
const delin = v => Math.round(clamp(v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055) * 255);
export const luminance = ({ r, g, b }) => .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b);
export const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
export function rgb2lab({ r, g, b }) { const R = lin(r), G = lin(g), B = lin(b); let x = (R * .4124 + G * .3576 + B * .1805) / .95047, y = R * .2126 + G * .7152 + B * .0722, z = (R * .0193 + G * .1192 + B * .9505) / 1.08883; const f = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; x = f(x); y = f(y); z = f(z); return { l: 116 * y - 16, a: 500 * (x - y), b: 200 * (y - z) }; }
export function rgb2oklch({ r, g, b }) { const R = lin(r), G = lin(g), B = lin(b); const l = Math.cbrt(.4122214708 * R + .5363325363 * G + .0514459929 * B), m = Math.cbrt(.2119034982 * R + .6806995451 * G + .1073969566 * B), s = Math.cbrt(.0883024619 * R + .2817188376 * G + .6299787005 * B); const L = .2104542553 * l + .793617785 * m - .0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, Bb = .0259040371 * l + .7827717662 * m - .808675766 * s; const C = Math.hypot(A, Bb); let H = Math.atan2(Bb, A) * 180 / Math.PI; if (H < 0) H += 360; return { l: L, c: C, h: H }; }
export function oklch2rgb(L, C, H) { const a = C * Math.cos(H * Math.PI / 180), b = C * Math.sin(H * Math.PI / 180); const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3; return { r: delin(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s), g: delin(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s), b: delin(-.0041960863 * l - .7034186147 * m + 1.707614701 * s), a: 1 }; }
const r1 = (v, d = 0) => +v.toFixed(d);
export function formats(c) {
  const hs = rgb2hsl(c), hv = rgb2hsv(c), cm = rgb2cmyk(c), lab = rgb2lab(c), ok = rgb2oklch(c); const a = c.a ?? 1;
  return [['HEX', hex(c)], ['RGB', a < 1 ? `rgb(${c.r} ${c.g} ${c.b} / ${r1(a, 2)})` : `rgb(${c.r}, ${c.g}, ${c.b})`], ['HSL', `hsl(${r1(hs.h)}, ${r1(hs.s)}%, ${r1(hs.l)}%)`], ['HSV / HSB', `hsv(${r1(hv.h)}, ${r1(hv.s)}%, ${r1(hv.v)}%)`], ['CMYK', `cmyk(${r1(cm.c)}%, ${r1(cm.m)}%, ${r1(cm.y)}%, ${r1(cm.k)}%)`], ['LAB', `lab(${r1(lab.l, 1)}% ${r1(lab.a, 1)} ${r1(lab.b, 1)})`], ['OKLCH', `oklch(${r1(ok.l * 100, 1)}% ${r1(ok.c, 3)} ${r1(ok.h, 1)})`], ['Integer', String((c.r << 16) + (c.g << 8) + c.b)], ['Swift / UIKit', `UIColor(red: ${r1(c.r / 255, 3)}, green: ${r1(c.g / 255, 3)}, blue: ${r1(c.b / 255, 3)}, alpha: ${r1(a, 2)})`], ['Android', `Color.parseColor("${hex(c).toUpperCase()}")`]];
}
export const mix = (a, b, t) => ({ r: Math.round(a.r + (b.r - a.r) * t), g: Math.round(a.g + (b.g - a.g) * t), b: Math.round(a.b + (b.b - a.b) * t), a: 1 });
export const WHITE = { r: 255, g: 255, b: 255, a: 1 }, BLACK = { r: 0, g: 0, b: 0, a: 1 };
export const textOn = c => contrast(c, WHITE) >= contrast(c, BLACK) ? '#ffffff' : '#000000';
export function shades(c, n = 10) { const ok = rgb2oklch(c); return Array.from({ length: n }, (_, i) => { const L = .97 - i * (.97 - .18) / (n - 1); return oklch2rgb(L, ok.c * (1 - Math.abs(L - .6) * .6), ok.h); }); }
export function harmony(c, kind) {
  const { h, s, l } = rgb2hsl(c); const rot = d => hsl2rgb(h + d, s, l);
  switch (kind) {
    case 'complementary': return [c, rot(180)];
    case 'analogous': return [rot(-30), c, rot(30), rot(60)];
    case 'triadic': return [c, rot(120), rot(240)];
    case 'split': return [c, rot(150), rot(210)];
    case 'tetradic': return [c, rot(90), rot(180), rot(270)];
    case 'square': return [c, rot(90), rot(180), rot(270)];
    case 'monochrome': return [18, 34, 50, 66, 82].map(L => hsl2rgb(h, s, L));
    case 'shades': return shades(c, 5);
    default: return [c];
  }
}
// colour-vision deficiency simulation (Machado 2009, severity 1) applied in linear RGB
export const CVD = {
  protanopia: [.152286, 1.052583, -.204868, .114503, .786281, .099216, -.003882, -.048116, 1.051998],
  deuteranopia: [.367322, .860646, -.227968, .280085, .672501, .047413, -.01182, .04294, .968881],
  tritanopia: [1.255528, -.076749, -.178779, -.078411, .930809, .147602, .004733, .691367, .3039],
  achromatopsia: [.2126, .7152, .0722, .2126, .7152, .0722, .2126, .7152, .0722],
};
export function simulate(c, kind) { const m = CVD[kind]; if (!m) return c; const R = lin(c.r), G = lin(c.g), B = lin(c.b); return { r: delin(m[0] * R + m[1] * G + m[2] * B), g: delin(m[3] * R + m[4] * G + m[5] * B), b: delin(m[6] * R + m[7] * G + m[8] * B), a: c.a }; }
export function simulateImageData(data, kind, amount = 1) { const m = CVD[kind]; const L = new Float32Array(256); for (let i = 0; i < 256; i++) L[i] = lin(i); const D = new Uint8ClampedArray(4096); for (let i = 0; i < 4096; i++) D[i] = delin(i / 4095);
  for (let i = 0; i < data.length; i += 4) { const R = L[data[i]], G = L[data[i + 1]], B = L[data[i + 2]]; const q = v => D[Math.round(clamp(v) * 4095)]; const r = q(m[0] * R + m[1] * G + m[2] * B), g = q(m[3] * R + m[4] * G + m[5] * B), b = q(m[6] * R + m[7] * G + m[8] * B); data[i] += (r - data[i]) * amount; data[i + 1] += (g - data[i + 1]) * amount; data[i + 2] += (b - data[i + 2]) * amount; } return data; }
// k-means palette from pixel data
export function kmeans(data, k = 6, { step = 4, iters = 12 } = {}) {
  const px = []; for (let i = 0; i < data.length; i += 4 * step) if (data[i + 3] > 125) px.push([data[i], data[i + 1], data[i + 2]]);
  if (!px.length) return []; k = Math.min(k, px.length); let cent = [px[Math.floor(Math.random() * px.length)]];
  while (cent.length < k) { const d = px.map(p => Math.min(...cent.map(c => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2))); const sum = d.reduce((a, b) => a + b, 0); let r = Math.random() * sum, i = 0; while ((r -= d[i]) > 0 && i < d.length - 1) i++; cent.push(px[i]); }
  let assign = new Uint16Array(px.length);
  for (let it = 0; it < iters; it++) { const acc = cent.map(() => [0, 0, 0, 0]); px.forEach((p, i) => { let best = 0, bd = Infinity; cent.forEach((c, j) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; best = j; } }); assign[i] = best; const a = acc[best]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++; }); cent = acc.map((a, j) => a[3] ? [a[0] / a[3], a[1] / a[3], a[2] / a[3]] : cent[j]); }
  const counts = new Array(cent.length).fill(0); assign.forEach(a => counts[a]++);
  return cent.map((c, i) => ({ r: Math.round(c[0]), g: Math.round(c[1]), b: Math.round(c[2]), a: 1, share: counts[i] / px.length })).sort((a, b) => b.share - a.share);
}
const NAMES = { black: '000000', white: 'ffffff', red: 'ff0000', crimson: 'dc143c', maroon: '800000', orange: 'ffa500', 'dark orange': 'ff8c00', gold: 'ffd700', yellow: 'ffff00', olive: '808000', lime: '00ff00', green: '008000', 'forest green': '228b22', teal: '008080', cyan: '00ffff', 'sky blue': '87ceeb', blue: '0000ff', navy: '000080', 'royal blue': '4169e1', indigo: '4b0082', purple: '800080', violet: 'ee82ee', magenta: 'ff00ff', pink: 'ffc0cb', 'hot pink': 'ff69b4', brown: 'a52a2a', chocolate: 'd2691e', tan: 'd2b48c', beige: 'f5f5dc', ivory: 'fffff0', gray: '808080', silver: 'c0c0c0', 'slate gray': '708090', charcoal: '36454f', coral: 'ff7f50', salmon: 'fa8072', turquoise: '40e0d0', mint: '98ff98', lavender: 'e6e6fa', khaki: 'f0e68c', 'sea green': '2e8b57', mustard: 'e1ad01', peach: 'ffe5b4', plum: 'dda0dd', rust: 'b7410e', sand: 'c2b280', cream: 'fffdd0', 'steel blue': '4682b4', 'midnight blue': '191970', 'olive drab': '6b8e23', burgundy: '800020', 'baby blue': '89cff0', emerald: '50c878' };
export function nameOf(c) { const L = rgb2lab(c); let best = '', bd = Infinity; for (const [n, x] of Object.entries(NAMES)) { const o = rgb2lab(parse(x)); const d = (o.l - L.l) ** 2 + (o.a - L.a) ** 2 + (o.b - L.b) ** 2; if (d < bd) { bd = d; best = n; } } return (bd < 30 ? '' : 'near ') + best; }
export const randomColor = () => hsl2rgb(Math.random() * 360, 45 + Math.random() * 45, 35 + Math.random() * 35);
