// An interactive crop rectangle over a canvas. cropBox(canvas, {ratio, round, onchange}) returns {el, get(), set(rect), setRatio(r)}.
import { h } from './ui.js';

export function cropBox(canvas, { ratio = 0, round = false, onchange } = {}) {
  const stage = h('div', { class: 'crop-stage' }, canvas); const box = h('div', { class: 'crop-box' + (round ? ' round' : '') }); stage.append(box);
  const H = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']; const pos = { nw: [0, 0], n: [.5, 0], ne: [1, 0], e: [1, .5], se: [1, 1], s: [.5, 1], sw: [0, 1], w: [0, .5] };
  for (const k of H) { const i = h('i', { dataset: { h: k } }); i.style.left = `calc(${pos[k][0] * 100}% - 6px)`; i.style.top = `calc(${pos[k][1] * 100}% - 6px)`; i.style.cursor = k + '-resize'; box.append(i); }
  const W = canvas.width, Ht = canvas.height; let r = { x: 0, y: 0, w: W, h: Ht }; let rat = ratio;
  const fitRatio = (rr, anchor) => { if (!rat) return rr; let { x, y, w, h: hh } = rr; if (w / hh > rat) w = hh * rat; else hh = w / rat; if (anchor && anchor.includes('w')) x = rr.x + rr.w - w; if (anchor && anchor.includes('n')) y = rr.y + rr.h - hh; return { x, y, w, h: hh }; };
  const clampR = rr => { let { x, y, w, h: hh } = rr; w = Math.max(4, Math.min(w, W)); hh = Math.max(4, Math.min(hh, Ht)); x = Math.min(Math.max(0, x), W - w); y = Math.min(Math.max(0, y), Ht - hh); return { x, y, w, h: hh }; };
  const paint = () => { const s = canvas.clientWidth / W || 1; Object.assign(box.style, { left: r.x * s + 'px', top: r.y * s + 'px', width: r.w * s + 'px', height: r.h * s + 'px' }); onchange && onchange(get()); };
  const get = () => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
  const center = () => { let w = W * .8, hh = Ht * .8; if (rat) { if (w / hh > rat) w = hh * rat; else hh = w / rat; } r = { x: (W - w) / 2, y: (Ht - hh) / 2, w, h: hh }; paint(); };
  let drag = null;
  stage.addEventListener('pointerdown', e => { const s = canvas.clientWidth / W; const hd = e.target.dataset?.h; const rect = canvas.getBoundingClientRect(); const px = (e.clientX - rect.left) / s, py = (e.clientY - rect.top) / s;
    drag = { hd: hd || (e.target === box ? 'move' : 'new'), sx: px, sy: py, r0: { ...r } }; stage.setPointerCapture(e.pointerId); e.preventDefault(); });
  stage.addEventListener('pointermove', e => { if (!drag) return; const s = canvas.clientWidth / W; const rect = canvas.getBoundingClientRect(); const px = Math.min(W, Math.max(0, (e.clientX - rect.left) / s)), py = Math.min(Ht, Math.max(0, (e.clientY - rect.top) / s)); const dx = px - drag.sx, dy = py - drag.sy, o = drag.r0;
    if (drag.hd === 'move') r = clampR({ ...o, x: o.x + dx, y: o.y + dy });
    else if (drag.hd === 'new') { const x = Math.min(drag.sx, px), y = Math.min(drag.sy, py); r = fitRatio({ x, y, w: Math.max(4, Math.abs(dx)), h: Math.max(4, Math.abs(dy)) }, (px < drag.sx ? 'w' : '') + (py < drag.sy ? 'n' : '')); r = clampR(r); }
    else { let { x, y, w, h: hh } = o; const k = drag.hd; if (k.includes('e')) w = o.w + dx; if (k.includes('s')) hh = o.h + dy; if (k.includes('w')) { x = o.x + dx; w = o.w - dx; } if (k.includes('n')) { y = o.y + dy; hh = o.h - dy; } if (rat && (k === 'n' || k === 's')) w = hh * rat; if (rat && (k === 'e' || k === 'w')) hh = w / rat; const nr = fitRatio({ x, y, w: Math.max(4, w), h: Math.max(4, hh) }, k); if (nr.x < 0 || nr.y < 0 || nr.x + nr.w > W + .5 || nr.y + nr.h > Ht + .5) return; r = nr; }
    paint(); });
  stage.addEventListener('pointerup', () => drag = null);
  new ResizeObserver(() => paint()).observe(canvas);
  return { el: stage, get, set(nr) { r = clampR(nr); paint(); }, setRatio(v) { rat = v; center(); }, reset: center, setRound(v) { box.classList.toggle('round', v); } };
}
