// Reading the layout of a PDF page with pdf.js: text items, lines, paragraphs and picture boxes,
// all in PDF points with the origin at the top left of the page as it is shown.
import { lib } from './ui.js';

const fontInfo = (page, id) => { try { const f = page.commonObjs.get(id); const n = (f && (f.name || f.loadedName)) || ''; return { name: n, bold: /bold|black|heavy|semibold|demi/i.test(n) || !!f?.bold, italic: /italic|oblique/i.test(n) || !!f?.italic, mono: /mono|courier|consol/i.test(n) || !!f?.isMonospace, serif: /times|serif|georgia|garamond|roman|cambria/i.test(n) && !/sans/i.test(n) }; } catch { return { name: '', bold: false, italic: false, mono: false, serif: false }; } };

// Everything about one page: { width, height, items, lines, images }
export async function readPage(js, n, { images = true } = {}) {
  const pdfjs = await lib.pdfjs(); const page = await js.getPage(n); const vp = page.getViewport({ scale: 1, rotation: 0 }); // the page as it was written, before any turn
  const ops = await page.getOperatorList(); const tc = await page.getTextContent();
  const items = [];
  for (const it of tc.items) { if (!('str' in it) || !it.str || !it.str.trim()) continue;
    const t = pdfjs.Util.transform(vp.transform, it.transform); const size = Math.hypot(t[2], t[3]) || Math.hypot(t[0], t[1]) || 10;
    const w = it.width ? it.width * Math.hypot(vp.transform[0], vp.transform[1]) : it.str.length * size * .5;
    items.push({ str: it.str.replace(/\s+/g, ' '), x: t[4], y: t[5], w, size, top: t[5] - size * .8, ...fontInfo(page, it.fontName) }); }
  const lines = groupLines(items); const imgs = images ? imageBoxes(pdfjs, ops, vp) : [];
  return { width: vp.width, height: vp.height, items, lines, images: imgs, page, vp };
}

// Items whose baselines sit together become one line, sorted left to right.
export function groupLines(items) { const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x); const lines = [];
  for (const it of sorted) { const ln = lines.find(l => Math.abs(l.y - it.y) <= Math.min(l.size, it.size) * .45 && !(it.x < l.x1 - 2 && it.x + it.w > l.x0 + 2 && overlapsAny(l, it))); if (ln) { ln.items.push(it); ln.x0 = Math.min(ln.x0, it.x); ln.x1 = Math.max(ln.x1, it.x + it.w); ln.size = Math.max(ln.size, it.size); } else lines.push({ y: it.y, size: it.size, x0: it.x, x1: it.x + it.w, items: [it] }); }
  for (const l of lines) { l.items.sort((a, b) => a.x - b.x); l.text = joinItems(l.items); l.bold = l.items.every(i => i.bold); l.italic = l.items.every(i => i.italic); }
  return lines.sort((a, b) => a.y - b.y || a.x0 - b.x0); }
const overlapsAny = (l, it) => l.items.some(o => it.x < o.x + o.w - 1 && it.x + it.w > o.x + 1);
export function joinItems(items) { let s = ''; let end = null; for (const it of items) { if (end !== null) { const gap = it.x - end; if (gap > it.size * .18 && !s.endsWith(' ') && !it.str.startsWith(' ')) s += ' '; } s += it.str; end = it.x + it.w; } return s.replace(/\s+/g, ' ').trim(); }

// Split a line into cells where there is a wide gap.
export function cellsOf(line, gapFactor = 1) { const cells = []; let cur = null;
  for (const it of line.items) { if (cur && it.x - cur.x1 <= Math.max(it.size * gapFactor, 6)) { cur.items.push(it); cur.x1 = Math.max(cur.x1, it.x + it.w); } else { cur = { x0: it.x, x1: it.x + it.w, items: [it] }; cells.push(cur); } }
  for (const c of cells) c.text = joinItems(c.items); return cells; }

// Lines that belong together become paragraphs; a bigger size than the body text means a heading.
export function paragraphs(lines, { keepBreaks = false } = {}) { if (!lines.length) return [];
  const sizes = lines.flatMap(l => l.items.map(i => Math.round(i.size * 2) / 2)); const body = mode(sizes) || 11; const out = []; let cur = null;
  lines.forEach((l, i) => { const prev = lines[i - 1]; const gap = prev ? l.y - prev.y : 0; const heading = l.size >= body * 1.25 && l.text.length < 140;
    const join = cur && prev && !heading && !cur.heading && gap <= Math.max(l.size, prev.size) * 1.75 && Math.abs(l.size - prev.size) < 1.5 && !/^([•\-–*▪●◦]|\d{1,3}[.)])\s/.test(l.text);
    const hjoin = cur && prev && heading && cur.heading && gap <= l.size * 1.5 && Math.abs(l.size - cur.size) < 1;
    if (join || hjoin) { cur.lines.push(l); } else { cur = { lines: [l], size: l.size, heading, y: l.y, x0: l.x0 }; out.push(cur); } });
  const hs = [...new Set(out.filter(p => p.heading).map(p => Math.round(p.size)))].sort((a, b) => b - a);
  for (const p of out) { p.level = p.heading ? Math.min(3, hs.indexOf(Math.round(p.size)) + 1) : 0; p.bold = p.lines.every(l => l.bold); p.italic = p.lines.every(l => l.italic); p.list = /^([•\-–*▪●◦])\s/.test(p.lines[0].text);
    p.text = keepBreaks ? p.lines.map(l => l.text).join('\n') : p.lines.reduce((s, l) => !s ? l.text : /[A-Za-z]-$/.test(s) ? s.slice(0, -1) + l.text : s + ' ' + l.text, '');
    p.runs = runsOf(p, keepBreaks); }
  return out; }
function runsOf(p, keepBreaks) { const runs = []; p.lines.forEach((l, li) => { if (li) runs.push(keepBreaks ? { br: true } : { text: ' ', bold: false, italic: false }); let end = null;
    for (const it of l.items) { let t = it.str; if (end !== null && it.x - end > it.size * .18 && !t.startsWith(' ')) t = ' ' + t; end = it.x + it.w; const last = runs[runs.length - 1]; if (last && !last.br && last.bold === it.bold && last.italic === it.italic) last.text += t; else runs.push({ text: t, bold: it.bold, italic: it.italic, size: it.size }); } });
  return runs.map(r => r.br ? r : { ...r, text: r.text.replace(/\s+/g, ' ') }).filter(r => r.br || r.text); }
const mode = a => { const m = new Map(); let best = null, bc = 0; for (const v of a) { const c = (m.get(v) || 0) + 1; m.set(v, c); if (c > bc) { bc = c; best = v; } } return best; };

// Where pictures are drawn on the page (boxes in top-left points), from the operator list.
export function imageBoxes(pdfjs, ops, vp) { const O = pdfjs.OPS; const out = []; let m = [1, 0, 0, 1, 0, 0]; const stack = [];
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  for (let i = 0; i < ops.fnArray.length; i++) { const fn = ops.fnArray[i], a = ops.argsArray[i];
    if (fn === O.save) stack.push(m); else if (fn === O.restore) m = stack.pop() || [1, 0, 0, 1, 0, 0]; else if (fn === O.transform) m = mul(m, a);
    else if (fn === O.paintFormXObjectBegin) { stack.push(m); if (a?.[0]) m = mul(m, a[0]); } else if (fn === O.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject || fn === O.paintImageXObjectRepeat || fn === O.paintImageMaskXObject) { const full = mul(vp.transform, m); const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [full[0] * x + full[2] * y + full[4], full[1] * x + full[3] * y + full[5]]); const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const b = { x: Math.max(0, Math.min(...xs)), y: Math.max(0, Math.min(...ys)), x1: Math.min(vp.width, Math.max(...xs)), y1: Math.min(vp.height, Math.max(...ys)) }; b.w = b.x1 - b.x; b.h = b.y1 - b.y; if (b.w > 18 && b.h > 18 && !(b.w > vp.width * .97 && b.h > vp.height * .97 && false)) out.push(b); } }
  // drop boxes inside another box
  return out.filter((b, i) => !out.some((o, j) => j !== i && o.w * o.h > b.w * b.h && b.x >= o.x - 1 && b.y >= o.y - 1 && b.x1 <= o.x1 + 1 && b.y1 <= o.y1 + 1)); }

// Crop a region (top-left points) out of a page rendered at `scale`.
export function crop(canvas, box, scale) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(box.w * scale)); c.height = Math.max(1, Math.round(box.h * scale)); c.getContext('2d').drawImage(canvas, box.x * scale, box.y * scale, box.w * scale, box.h * scale, 0, 0, c.width, c.height); return c; }

// Rows of cells for a page, with columns lined up across rows (for Excel and CSV).
export function tableRows(lines, { gapFactor = 1 } = {}) { const rows = lines.map(l => cellsOf(l, gapFactor)); const starts = [];
  for (const r of rows) for (const c of r) { const s = starts.find(s => Math.abs(s.x - c.x0) < 8 || Math.abs(s.r - c.x1) < 6); if (s) { s.n++; s.x = Math.min(s.x, c.x0); s.r = Math.max(s.r, c.x1); } else starts.push({ x: c.x0, r: c.x1, n: 1 }); }
  starts.sort((a, b) => a.x - b.x); const cols = []; for (const s of starts) { const last = cols[cols.length - 1]; if (last && s.x < last.r - 2) { last.r = Math.max(last.r, s.r); last.n += s.n; } else cols.push({ ...s }); }
  return rows.map(r => { const out = []; for (const c of r) { let k = cols.findIndex(col => c.x0 >= col.x - 8 && c.x0 <= col.r + 2); if (k < 0) k = cols.length - 1; while (out[k] !== undefined && k < cols.length * 4) k++; out[k] = c.text; } for (let i = 0; i < out.length; i++) if (out[i] === undefined) out[i] = ''; return out; }); }
