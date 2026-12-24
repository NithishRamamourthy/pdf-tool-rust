// Shared whiteboard: draw, write and sketch shapes; work together live with another device over a direct
// link (same pairing as device sharing) and with other tabs on this device. Saves as PNG or PDF.
import { h, btn, download, toast } from '../assets/js/ui.js';
import { pairing } from '../assets/js/rtc.js';
import { newLib, saveLib } from '../assets/js/pdfkit.js';
import { store } from '../assets/js/store.js';

const W = 1600, H = 1000; const COLORS = ['#1b1b1b', '#c8442b', '#1f6fd1', '#1f9d55', '#e2a400', '#8e44ad', '#ffffff'];
const TOOLS = [['pen', 'Pen'], ['hl', 'Highlighter'], ['line', 'Line'], ['arrow', 'Arrow'], ['rect', 'Box'], ['ell', 'Circle'], ['text', 'Text'], ['erase', 'Eraser']];
const uid = () => Math.random().toString(36).slice(2, 10);

function drawShape(x, s) { x.save(); x.lineCap = x.lineJoin = 'round'; x.strokeStyle = x.fillStyle = s.c; x.lineWidth = s.w;
  if (s.t === 'hl') { x.globalAlpha = .35; x.lineWidth = s.w * 4; } if (s.t === 'erase') { x.globalCompositeOperation = 'destination-out'; x.lineWidth = s.w * 4; }
  if (['pen', 'hl', 'erase'].includes(s.t)) { const p = s.p; x.beginPath(); x.moveTo(p[0], p[1]); if (p.length === 2) x.lineTo(p[0] + .1, p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); x.stroke(); }
  else if (s.t === 'line' || s.t === 'arrow') { const [a, b, c, d] = s.p; x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); if (s.t === 'arrow') { const ang = Math.atan2(d - b, c - a), L = 10 + s.w * 3; x.beginPath(); x.moveTo(c, d); x.lineTo(c - L * Math.cos(ang - .45), d - L * Math.sin(ang - .45)); x.lineTo(c - L * Math.cos(ang + .45), d - L * Math.sin(ang + .45)); x.closePath(); x.fill(); } }
  else if (s.t === 'rect') { const [a, b, c, d] = s.p; x.strokeRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b)); }
  else if (s.t === 'ell') { const [a, b, c, d] = s.p; x.beginPath(); x.ellipse((a + c) / 2, (b + d) / 2, Math.abs(c - a) / 2, Math.abs(d - b) / 2, 0, 0, Math.PI * 2); x.stroke(); }
  else if (s.t === 'text') { x.font = `${8 + s.w * 5}px "DejaVu Sans", Arial, sans-serif`; x.textBaseline = 'top'; s.text.split('\n').forEach((l, i) => x.fillText(l, s.p[0], s.p[1] + i * (8 + s.w * 5) * 1.25)); }
  x.restore(); }

export default function mount(root, ctx) { const st = { tool: 'pen', c: COLORS[0], w: 3 }; let shapes = store.get('board', []); const redo = []; let cur = null; let ch = null;
  const cv = h('canvas', { width: W, height: H, style: { width: '100%', maxWidth: W + 'px', background: '#fff', border: '1px solid var(--line)', borderRadius: 'var(--r)', touchAction: 'none', cursor: 'crosshair', display: 'block' } }); const x = cv.getContext('2d');
  const counter = h('span', { class: 'note' });
  const paint = () => { x.clearRect(0, 0, W, H); for (const s of shapes) drawShape(x, s); if (cur) drawShape(x, cur); cv.dataset.shapes = shapes.length; counter.textContent = `${shapes.length} item${shapes.length === 1 ? '' : 's'}`; };
  const persist = () => store.set('board', shapes.slice(-3000));
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('foliobench-board') : null; const tabId = uid();
  const send = m => { const j = JSON.stringify(m); if (ch?.readyState === 'open') ch.send(j); bc?.postMessage({ from: tabId, j }); };
  const apply = (m, fromPeer) => { if (m.k === 'add') { if (!shapes.some(s => s.id === m.s.id)) shapes.push(m.s); } else if (m.k === 'del') shapes = shapes.filter(s => s.id !== m.id); else if (m.k === 'clear') shapes = []; else if (m.k === 'sync') { const have = new Set(shapes.map(s => s.id)); for (const s of m.shapes) if (!have.has(s.id)) shapes.push(s); }
    persist(); paint(); };
  bc && (bc.onmessage = e => { if (e.data.from !== tabId) apply(JSON.parse(e.data.j)); });
  const add = s => { shapes.push(s); redo.length = 0; persist(); paint(); send({ k: 'add', s }); };
  const pos = e => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * W / r.width), Math.round((e.clientY - r.top) * H / r.height)]; };
  cv.addEventListener('pointerdown', e => { const [px, py] = pos(e); if (st.tool === 'text') { const t = prompt('Text to place'); if (t && t.trim()) add({ id: uid(), t: 'text', c: st.c, w: st.w, p: [px, py], text: t }); return; }
    cv.setPointerCapture(e.pointerId); cur = { id: uid(), t: st.tool, c: st.c, w: st.w, p: ['pen', 'hl', 'erase'].includes(st.tool) ? [px, py] : [px, py, px, py] }; paint(); });
  cv.addEventListener('pointermove', e => { if (!cur) return; const [px, py] = pos(e); if (['pen', 'hl', 'erase'].includes(cur.t)) cur.p.push(px, py); else { cur.p[2] = px; cur.p[3] = py; if (e.shiftKey && cur.t !== 'line' && cur.t !== 'arrow') { const d = Math.max(Math.abs(px - cur.p[0]), Math.abs(py - cur.p[1])); cur.p[2] = cur.p[0] + Math.sign(px - cur.p[0]) * d; cur.p[3] = cur.p[1] + Math.sign(py - cur.p[1]) * d; } } paint(); });
  const end = () => { if (!cur) return; const s = cur; cur = null; add(s); }; cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  const undo = () => { const s = shapes.pop(); if (!s) return; redo.push(s); persist(); paint(); send({ k: 'del', id: s.id }); };
  const redoIt = () => { const s = redo.pop(); if (s) { shapes.push(s); persist(); paint(); send({ k: 'add', s }); } };
  window.addEventListener('keydown', e => { if (!root.isConnected) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redoIt() : undo(); } });
  const toolBtns = TOOLS.map(([k, l]) => { const b = btn(l, () => { st.tool = k; toolBtns.forEach(x => x.classList.toggle('primary', x === b)); }); if (k === st.tool) b.classList.add('primary'); return b; });
  const sw = COLORS.map(c => { const b = h('button', { type: 'button', class: 'btn', title: c, style: { width: '28px', minWidth: '28px', height: '28px', padding: 0, background: c, border: c === st.c ? '3px solid var(--accent)' : '1px solid var(--line)' }, onclick: () => { st.c = c; sw.forEach(x => x.style.border = x === b ? '3px solid var(--accent)' : '1px solid var(--line)'); } }); return b; });
  const width = h('input', { type: 'range', min: 1, max: 12, value: st.w, oninput: e => st.w = +e.target.value });
  const flat = () => { const o = document.createElement('canvas'); o.width = W; o.height = H; const ox = o.getContext('2d'); ox.fillStyle = '#fff'; ox.fillRect(0, 0, W, H); ox.drawImage(cv, 0, 0); return o; };
  const png = () => new Promise(r => flat().toBlob(r, 'image/png'));
  const exportPdf = async () => { const doc = await newLib(); const im = await doc.embedPng(await (await png()).arrayBuffer()); const p = doc.addPage([842, 842 * H / W]); p.drawImage(im, { x: 0, y: 0, width: 842, height: 842 * H / W }); download(await saveLib(doc), 'whiteboard.pdf'); };
  const pair = pairing({ onOpen: c => { ch = c; c.onmessage = e => apply(JSON.parse(e.data), true); c.send(JSON.stringify({ k: 'sync', shapes })); toast('Connected. You are now drawing together.'); }, onClose: () => { ch = null; } });
  root.append(h('div', { class: 'row', style: { flexWrap: 'wrap' } }, ...toolBtns), h('div', { class: 'row', style: { flexWrap: 'wrap' } }, ...sw, h('label', { class: 'row', style: { gap: '6px' } }, 'Size', width), btn('Undo', undo), btn('Redo', redoIt), btn('Clear board', () => { if (shapes.length && !confirm('Clear the whole board for everyone?')) return; shapes = []; redo.length = 0; persist(); paint(); send({ k: 'clear' }); }), counter),
    cv, h('div', { class: 'row' }, btn('Save as PNG', async () => download(await png(), 'whiteboard.png'), 'primary'), btn('Save as PDF', exportPdf)),
    h('details', {}, h('summary', {}, 'Draw together with another device'), h('div', { class: 'stack' }, h('div', { class: 'note' }, 'Open the whiteboard on the other device and swap codes. What either of you draws appears on both. Other tabs on this device stay in step by themselves.'), pair.el)));
  paint(); }
