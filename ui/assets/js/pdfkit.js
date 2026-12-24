// Shared PDF helpers for the screens: showing pages with pdf.js, page ranges, sizes and choosing files. Changing PDFs happens in Rust.
import { lib, makeCanvas, h, fmtBytes } from './ui.js';
import { pdfZone as zone } from './pdfnative.js';
const BASE = new URL('../../', import.meta.url).href;

export async function readBytes(file) { return new Uint8Array(await file.arrayBuffer()); }

// pdf.js document (renders and reads text). Asks for a password if needed via onPassword(reason) => string|null.
export async function openJs(bytes, { password, onPassword } = {}) { const pdfjs = await lib.pdfjs(); const task = pdfjs.getDocument({ data: bytes.slice(), password, cMapUrl: BASE + 'vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: BASE + 'vendor/pdfjs/standard_fonts/', isEvalSupported: false });
  if (onPassword) task.onPassword = (update, reason) => { const p = onPassword(reason); if (p == null) task.destroy(); else update(p); };
  return task.promise; }
export async function renderPage(doc, n, { scale = 1, dpi, bg = '#ffffff', maxPx = 8000, rotation } = {}) { const page = await doc.getPage(n); let s = dpi ? dpi / 72 : scale; const v0 = page.getViewport({ scale: 1 }); s = Math.min(s, maxPx / Math.max(v0.width, v0.height)); const vp = page.getViewport(rotation == null ? { scale: s } : { scale: s, rotation });
  const [c, x] = makeCanvas(Math.ceil(vp.width), Math.ceil(vp.height)); if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); } await page.render({ canvasContext: x, viewport: vp, background: bg || undefined }).promise; return c; }
export async function pageText(doc, n) { const page = await doc.getPage(n); const tc = await page.getTextContent(); let out = '', lastY = null; for (const it of tc.items) { if (!('str' in it)) continue; const y = Math.round(it.transform[5]); if (lastY !== null && Math.abs(y - lastY) > 2) out += '\n'; else if (out && !out.endsWith(' ') && it.str && !it.str.startsWith(' ')) out += lastY === null ? '' : (it.str ? '' : ''); out += it.str; if (it.hasEOL) { out += '\n'; lastY = null; } else lastY = y; } return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); }

// "1-3, 5, 8-" -> [0,1,2,4,7,...] (0-based, in the order given). "odd", "even", "last", "all" also work.
export function parseRanges(str, total) { str = String(str || '').trim().toLowerCase(); if (!str || str === 'all') return [...Array(total).keys()]; const out = [];
  for (let part of str.split(/[,;\s]+/)) { if (!part) continue; if (part === 'odd') { for (let i = 0; i < total; i += 2) out.push(i); continue; } if (part === 'even') { for (let i = 1; i < total; i += 2) out.push(i); continue; }
    part = part.replace(/last|end/g, String(total)); const m = part.match(/^(\d*)\s*-\s*(\d*)$/); if (m) { const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : total; const st = a <= b ? 1 : -1; for (let i = a; st > 0 ? i <= b : i >= b; i += st) if (i >= 1 && i <= total) out.push(i - 1); } else if (/^\d+$/.test(part)) { const i = +part; if (i >= 1 && i <= total) out.push(i - 1); } else throw new Error(`"${part}" is not a page or range. Use something like 1-3, 5, 8-last.`); }
  return out; }
export const fmtRanges = idx => { const s = [...new Set(idx)].sort((a, b) => a - b); const out = []; for (let i = 0; i < s.length; i++) { let j = i; while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++; out.push(j > i ? `${s[i] + 1}-${s[j] + 1}` : `${s[i] + 1}`); i = j; } return out.join(', '); };

export const SIZES = { A3: [841.89, 1190.55], A4: [595.28, 841.89], A5: [419.53, 595.28], A6: [297.64, 419.53], B5: [498.9, 708.66], Letter: [612, 792], Legal: [612, 1008], Tabloid: [792, 1224], Executive: [521.86, 756] };
export const SIZE_OPTS = Object.keys(SIZES).map(k => [k, k]);
export const mm = v => v * 72 / 25.4;
export function sizeName(w, hh) { const [a, b] = [Math.min(w, hh), Math.max(w, hh)]; for (const [k, [x, y]] of Object.entries(SIZES)) if (Math.abs(a - x) < 3 && Math.abs(b - y) < 3) return k; return 'Custom'; }

// "Choose a PDF" for screens that also need the bytes in the page (to draw with pdf.js). onLoad({ file, name, bytes, pages, encrypted })
export function pdfZone({ onLoad, ...o }) { return zone({ ...o, onLoad: async r => { const many = Array.isArray(r); for (const it of many ? r : [r]) it.bytes = await readBytes(it.file); onLoad(r); } }); }
export const pdfInfoLine = p => h('div', { class: 'note' }, `${p.file.name} · ${p.pages || '?'} page${p.pages === 1 ? '' : 's'} · ${fmtBytes(p.file.size)}${p.encrypted ? ' · password protected' : ''}`);
export const encNote = () => h('div', { class: 'err' }, 'This PDF is password protected. Unlock it first with the Remove Password tool, then try again.');
export async function thumb(jsdoc, n, w = 120) { const page = await jsdoc.getPage(n); const v = page.getViewport({ scale: 1 }); return renderPage(jsdoc, n, { scale: w / v.width }); }
