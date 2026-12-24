// Shared PDF helpers: loading with pdf-lib and pdf.js, page ranges, rendering, qpdf (WebAssembly) and Unicode fonts.
import { lib, loadScript, makeCanvas, h, fileZone, btn, fmtBytes, baseName } from './ui.js';
const BASE = new URL('../../', import.meta.url).href;

export async function readBytes(file) { return new Uint8Array(await file.arrayBuffer()); }
export const isEncrypted = bytes => { const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 4096))); const all = bytes.length < 3e6 ? new TextDecoder('latin1').decode(bytes) : tail; return /\/Encrypt\s/.test(all); };

// pdf-lib document. Encrypted files are opened as-is (their streams stay encrypted), so callers should unlock first.
export async function openLib(bytes, opts = {}) { const { PDFDocument } = await lib.pdflib(); return PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, ...opts }); }
export async function newLib() { const { PDFDocument } = await lib.pdflib(); return PDFDocument.create(); }
export async function saveLib(doc, opts = {}) { return new Blob([await doc.save({ useObjectStreams: true, ...opts })], { type: 'application/pdf' }); }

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

// Run qpdf with input files written to its virtual disk; returns { rc, out, read(name) }.
let qpdfFactory = null;
export async function qpdf(args, inputs = {}) { if (!qpdfFactory) { await loadScript('vendor/qpdf/qpdf.js'); qpdfFactory = window.Module; }
  let out = ''; const keep = [console.log, console.error, console.warn]; const grab = (...a) => { out += a.join(' ') + '\n'; }; // this build prints straight to the console, so catch it here
  console.log = console.error = console.warn = grab; let m, rc;
  try { m = await qpdfFactory({ locateFile: p => BASE + 'vendor/qpdf/' + p, print: grab, printErr: grab });
    for (const [n, b] of Object.entries(inputs)) m.FS.writeFile('/' + n, b); try { rc = m.callMain(args); } catch (e) { rc = e?.status ?? 1; out += String(e?.message || ''); } } finally { [console.log, console.error, console.warn] = keep; }
  return { rc, out: out.replace(/^qpdf.js: |^this\.program: /gm, '').trim(), read: n => { try { return m.FS.readFile('/' + n); } catch { return null; } } }; }

// Embed a Unicode font (DejaVu) into a pdf-lib document. kind: sans | bold | serif | mono
const FONT_FILES = { sans: 'DejaVuSans.ttf', bold: 'DejaVuSans-Bold.ttf', serif: 'DejaVuSerif.ttf', serifBold: 'DejaVuSerif-Bold.ttf', mono: 'DejaVuSansMono.ttf', monoBold: 'DejaVuSansMono-Bold.ttf' }; const fontCache = {};
export async function embedFont(doc, kind = 'sans') { const fk = await lib.fontkit(); doc.registerFontkit(fk); if (!fontCache[kind]) fontCache[kind] = fetch(BASE + 'vendor/pdffonts/' + FONT_FILES[kind]).then(r => r.arrayBuffer()); return doc.embedFont(await fontCache[kind], { subset: true }); }

// Common "choose a PDF" zone that reads bytes and page count; onLoad({file, bytes, pages, encrypted})
export function pdfZone({ multiple = false, label, sub, onLoad }) {
  return fileZone({ accept: 'application/pdf,.pdf', multiple, label: label || (multiple ? 'Choose PDF files' : 'Choose a PDF'), sub, onFiles: async fs => { const res = []; for (const f of fs) { const bytes = await readBytes(f); let pages = 0, encrypted = false; try { const d = await openLib(bytes); pages = d.getPageCount(); encrypted = d.isEncrypted; } catch (e) { encrypted = isEncrypted(bytes); } res.push({ file: f, bytes, pages, encrypted, name: baseName(f.name) }); } onLoad(multiple ? res : res[0]); } }); }
export const pdfInfoLine = p => h('div', { class: 'note' }, `${p.file.name} · ${p.pages || '?'} page${p.pages === 1 ? '' : 's'} · ${fmtBytes(p.file.size)}${p.encrypted ? ' · password protected' : ''}`);
export const encNote = () => h('div', { class: 'err' }, 'This PDF is password protected. Unlock it first with the Unlock PDF tool, then try again.');
export async function thumb(jsdoc, n, w = 120) { const page = await jsdoc.getPage(n); const v = page.getViewport({ scale: 1 }); return renderPage(jsdoc, n, { scale: w / v.width }); }

/** Remove JavaScript and automatic actions (document, page, annotation and form-field level) from a pdf-lib document. Returns how many were removed. */
export async function stripScripts(doc) { const { PDFName, PDFDict, PDFRef } = await lib.pdflib(); const C = doc.context, cat = doc.catalog; const N = n => PDFName.of(n); const look = v => v instanceof PDFRef ? C.lookup(v) : v; let n = 0;
  const isJs = a => a instanceof PDFDict && /JavaScript|Launch|ImportData/.test(String(a.get(N('S'))));
  const drop = (d, k) => { if (d.has(N(k))) { d.delete(N(k)); n++; } };
  const names = look(cat.get(N('Names'))); if (names instanceof PDFDict) drop(names, 'JavaScript'); if (isJs(look(cat.get(N('OpenAction'))))) drop(cat, 'OpenAction'); drop(cat, 'AA');
  for (const [, o] of C.enumerateIndirectObjects()) { if (!(o instanceof PDFDict)) continue; drop(o, 'AA'); if (isJs(look(o.get(N('A'))))) drop(o, 'A'); if (isJs(look(o.get(N('Next'))))) drop(o, 'Next'); }
  for (const p of doc.getPages()) drop(p.node, 'AA'); return n; }
