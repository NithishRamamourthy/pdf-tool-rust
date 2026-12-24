// Edit PDF Text: click a line to change its words, add new text boxes, and sign with a drawn signature.
// A changed line is covered with white and written again in a matching font at the same place and size.
import { h, btn, download, toast, err, lib, fmtBytes } from '../assets/js/ui.js';
import { openJs, openLib, saveLib, renderPage, pdfZone, pdfInfoLine, encNote, embedFont } from '../assets/js/pdfkit.js';
import { readPage } from '../assets/js/pdftext.js';

const fontKind = l => l.mono ? (l.bold ? 'monoBold' : 'mono') : l.serif ? (l.bold ? 'serifBold' : 'serif') : l.bold ? 'bold' : 'sans';
const cssFont = k => /mono/.test(k) ? 'DejaVu Sans Mono, Consolas, monospace' : /serif/.test(k) ? 'DejaVu Serif, Georgia, serif' : 'DejaVu Sans, Arial, sans-serif';

function sigPad(onUse) { const c = h('canvas', { width: 520, height: 180, style: { background: '#fff', border: '1px solid var(--line)', borderRadius: '8px', touchAction: 'none', maxWidth: '100%' } }); const x = c.getContext('2d'); x.lineWidth = 2.6; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#1a2a6c'; let down = false, any = false;
  const pt = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  c.addEventListener('pointerdown', e => { down = true; any = true; c.setPointerCapture(e.pointerId); x.beginPath(); x.moveTo(...pt(e)); }); c.addEventListener('pointermove', e => { if (!down) return; x.lineTo(...pt(e)); x.stroke(); }); c.addEventListener('pointerup', () => down = false);
  const ink = h('input', { type: 'color', value: '#1a2a6c', oninput: e => x.strokeStyle = e.target.value });
  const box = h('div', { class: 'stack', style: { padding: '12px', border: '1px solid var(--line)', borderRadius: 'var(--r)', background: 'var(--panel)' } }, h('b', {}, 'Draw your signature'), c,
    h('div', { class: 'row' }, h('label', { class: 'row', style: { gap: '6px' } }, 'Ink', ink), btn('Clear', () => { x.clearRect(0, 0, c.width, c.height); any = false; }), btn('Use signature', () => { if (!any) return toast('Draw your signature first.', 'bad'); onUse(trim(c)); box.remove(); }, 'primary'), btn('Cancel', () => box.remove())));
  return box; }
function trim(c) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0; for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const o = document.createElement('canvas'); o.width = Math.max(1, x1 - x0 + 8); o.height = Math.max(1, y1 - y0 + 8); o.getContext('2d').drawImage(c, x0 - 4, y0 - 4, o.width, o.height, 0, 0, o.width, o.height); return o; }

// Let a box be moved by dragging it (but not while typing in it).
function draggable(el, stage, onMove) { let start = null; el.addEventListener('pointerdown', e => { if (e.target.isContentEditable && document.activeElement === e.target) return; if (e.offsetX > el.clientWidth - 14 && e.offsetY > el.clientHeight - 14) return; start = { x: e.clientX, y: e.clientY, l: el.offsetLeft, t: el.offsetTop }; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', e => { if (!start) return; const nx = Math.max(0, Math.min(stage.clientWidth - 10, start.l + e.clientX - start.x)), ny = Math.max(0, Math.min(stage.clientHeight - 10, start.t + e.clientY - start.y)); el.style.left = nx + 'px'; el.style.top = ny + 'px'; });
  el.addEventListener('pointerup', () => { if (start) onMove?.(); start = null; }); }

export default function mount(root, ctx) { let item = null, js = null, pageNo = 1, scale = 1, adding = false; const info = h('div'); const out = h('div'); const edits = new Map(); // page -> { lines: Map(idx -> {line, text}), boxes: [], sigs: [] }
  const stage = h('div', { class: 'edit-stage' }); const pager = h('span', { class: 'note' }); const tools = h('div', { class: 'row', style: { display: 'none', flexWrap: 'wrap' } }); const padHost = h('div'); const tip = h('div', { class: 'note' });
  const ed = n => { if (!edits.has(n)) edits.set(n, { lines: new Map(), boxes: [], sigs: [] }); return edits.get(n); };
  const countChanges = () => { let n = 0; for (const e of edits.values()) n += e.lines.size + e.boxes.filter(b => b.text.trim()).length + e.sigs.length; return n; };
  async function show(n) { pageNo = n; pager.textContent = `Page ${n} of ${js.numPages}`; stage.replaceChildren(h('div', { class: 'note' }, 'Loading page…'));
    const r = await readPage(js, n, { images: false }); const avail = Math.min(900, (root.clientWidth || 900) - 4); scale = avail / r.width; const c = await renderPage(js, n, { scale: scale * (window.devicePixelRatio || 1), rotation: 0 }); c.style.width = r.width * scale + 'px'; c.style.display = 'block';
    stage.replaceChildren(c); stage.style.width = r.width * scale + 'px'; const e = ed(n); e.size = [r.width, r.height];
    r.lines.forEach((l, i) => { const kind = fontKind({ ...l, mono: l.items.every(x => x.mono), serif: l.items.every(x => x.serif) }); const prev = e.lines.get(i);
      const box = h('div', { class: 'tbox' + (prev ? ' changed' : ''), title: 'Click to edit', style: { left: l.x0 * scale + 'px', top: (l.y - l.size * .82) * scale + 'px', minWidth: (l.x1 - l.x0) * scale + 'px', height: l.size * 1.05 * scale + 'px', fontSize: l.size * scale + 'px', fontFamily: cssFont(kind), fontWeight: l.bold ? 700 : 400, fontStyle: l.italic ? 'italic' : 'normal', color: prev ? '#111' : 'transparent' } }, prev ? prev.text : l.text);
      box.addEventListener('click', () => { if (adding) return; box.contentEditable = 'true'; box.style.color = '#111'; box.focus(); });
      box.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); box.blur(); } if (ev.key === 'Escape') { box.textContent = prev?.text ?? l.text; box.blur(); } });
      box.addEventListener('blur', () => { box.contentEditable = 'false'; const t = box.textContent; if (t !== l.text) { e.lines.set(i, { line: l, text: t, kind }); box.classList.add('changed'); box.style.color = '#111'; } else { e.lines.delete(i); box.classList.remove('changed'); box.style.color = 'transparent'; } status(); });
      stage.append(box); });
    for (const b of e.boxes) stage.append(newBoxEl(b)); for (const s of e.sigs) stage.append(sigEl(s)); status(); }
  const newBoxEl = b => { const el = h('div', { class: 'newbox', contentEditable: 'true', style: { left: b.x * scale + 'px', top: b.y * scale + 'px', fontSize: b.size * scale + 'px', fontFamily: cssFont('sans'), color: b.color, whiteSpace: 'pre' } }, b.text);
    el.addEventListener('input', () => { b.text = el.innerText; status(); }); el.addEventListener('keydown', ev => { if (ev.key === 'Delete' && ev.ctrlKey) { const e = ed(pageNo); e.boxes.splice(e.boxes.indexOf(b), 1); el.remove(); status(); } });
    draggable(el, stage, () => { b.x = el.offsetLeft / scale; b.y = el.offsetTop / scale; }); return el; };
  const sigEl = s => { const el = h('div', { class: 'sigimg', style: { left: s.x * scale + 'px', top: s.y * scale + 'px', width: s.w * scale + 'px', height: s.h * scale + 'px', resize: 'both', overflow: 'hidden' } }, h('img', { src: s.url, style: { width: '100%', height: '100%', pointerEvents: 'none', display: 'block' } }), h('button', { class: 'btn', style: { position: 'absolute', right: '0', top: '0', padding: '0 6px', minWidth: 0 }, title: 'Remove', onclick: ev => { ev.stopPropagation(); const e = ed(pageNo); e.sigs.splice(e.sigs.indexOf(s), 1); el.remove(); status(); } }, '×'));
    draggable(el, stage, () => { s.x = el.offsetLeft / scale; s.y = el.offsetTop / scale; }); new ResizeObserver(() => { if (el.offsetWidth) { s.w = el.offsetWidth / scale; s.h = el.offsetHeight / scale; } }).observe(el); return el; };
  stage.addEventListener('click', ev => { if (!adding || ev.target.closest('.newbox,.sigimg')) return; adding = false; addBtn.classList.remove('primary'); stage.style.cursor = ''; const r = stage.getBoundingClientRect();
    const b = { x: (ev.clientX - r.left) / scale, y: (ev.clientY - r.top) / scale - size.value * .6, size: +size.value || 12, color: colour.value, text: '' }; ed(pageNo).boxes.push(b); const el = newBoxEl(b); stage.append(el); el.focus(); });
  const size = h('input', { type: 'number', value: 12, min: 4, max: 96, style: { width: '64px' } }); const colour = h('input', { type: 'color', value: '#111111' });
  const addBtn = btn('Add text', () => { adding = !adding; addBtn.classList.toggle('primary', adding); stage.style.cursor = adding ? 'crosshair' : ''; tip.textContent = adding ? 'Click on the page where the new text should go.' : ''; });
  const sigBtn = btn('Add signature', () => padHost.replaceChildren(sigPad(cv => { const w = Math.min(180, cv.width / 2), hh = w * cv.height / cv.width; const [pw, ph] = ed(pageNo).size; const s = { url: cv.toDataURL('image/png'), x: pw - w - 60, y: ph - hh - 90, w, h: hh }; ed(pageNo).sigs.push(s); stage.append(sigEl(s)); status(); tip.textContent = 'Drag the signature into place. Drag its bottom right corner to resize it.'; })));
  const prev = btn('‹ Previous', () => pageNo > 1 && show(pageNo - 1)), next = btn('Next ›', () => pageNo < js.numPages && show(pageNo + 1));
  const saveBtn = btn('Save PDF', save, 'primary'); const undo = btn('Undo all on this page', () => { edits.delete(pageNo); show(pageNo); });
  tools.append(prev, pager, next, h('span', { style: { width: '12px' } }), addBtn, h('label', { class: 'row', style: { gap: '4px' } }, 'Size', size), h('label', { class: 'row', style: { gap: '4px' } }, 'Colour', colour), sigBtn, undo, saveBtn);
  const status = () => { const n = countChanges(); saveBtn.textContent = n ? `Save PDF (${n} change${n === 1 ? '' : 's'})` : 'Save PDF'; };
  async function save() { if (!countChanges()) return toast('Change some text first.', 'bad'); saveBtn.disabled = true; out.replaceChildren(h('div', { class: 'note' }, 'Saving…'));
    try { const L = await lib.pdflib(); const { rgb } = L; const doc = await openLib(item.bytes); const fonts = {}; const font = async k => fonts[k] ||= await embedFont(doc, k);
      const hexRgb = s => rgb(parseInt(s.slice(1, 3), 16) / 255, parseInt(s.slice(3, 5), 16) / 255, parseInt(s.slice(5, 7), 16) / 255);
      for (const [n, e] of edits) { const pg = doc.getPage(n - 1); const box = pg.getCropBox(); const X = vx => box.x + vx, Y = vy => box.y + box.height - vy;
        for (const { line: l, text, kind } of e.lines.values()) { const pad = l.size * .12; pg.drawRectangle({ x: X(l.x0) - pad, y: Y(l.y + l.size * .28), width: l.x1 - l.x0 + pad * 2, height: l.size * 1.14, color: rgb(1, 1, 1) });
          if (text.trim()) { const f = await font(kind); pg.drawText(text, { x: X(l.x0), y: Y(l.y), size: l.size, font: f, color: rgb(0.07, 0.07, 0.07) }); } }
        for (const b of e.boxes) { if (!b.text.trim()) continue; const f = await font('sans'); b.text.split('\n').forEach((ln, i) => pg.drawText(ln, { x: X(b.x + 3), y: Y(b.y + b.size * (1.05 + i * 1.2)), size: b.size, font: f, color: hexRgb(b.color) })); }
        for (const s of e.sigs) { const png = await doc.embedPng(s.url); pg.drawImage(png, { x: X(s.x), y: Y(s.y + s.h), width: s.w, height: s.h }); } }
      const blob = await saveLib(doc); const name = item.name + '-edited.pdf'; download(blob, name);
      out.replaceChildren(h('div', { class: 'ok-box' }, `Saved ${countChanges()} change${countChanges() === 1 ? '' : 's'}. `, btn('Download again', () => download(blob, name)), h('span', { class: 'note' }, ' ' + fmtBytes(blob.size))), h('div', { class: 'note' }, 'Changed lines are covered and written again on top, so the old words may still be found by copying or searching. Run the Redaction Checker if they must be gone for good.'));
    } catch (e) { console.error(e); out.replaceChildren(err(e)); } saveBtn.disabled = false; }
  const zone = pdfZone({ onLoad: async r => { item = r; edits.clear(); info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); out.replaceChildren(); if (r.encrypted) return;
    try { js = await openJs(r.bytes); tools.style.display = ''; await show(1); tip.textContent = 'Click any line to change it. Press Enter when done, or Esc to undo.'; } catch (e) { stage.replaceChildren(err(e)); } } });
  root.append(zone, info, tools, tip, padHost, h('div', { style: { overflow: 'auto' } }, stage), out);
  if (ctx.files?.length) zone.take(ctx.files); }
