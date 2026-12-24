// Stopwatch, countdown timer and pomodoro. cfg.mode: stopwatch | countdown | pomodoro
import { h, btn, field, num, table, toast, check } from '../assets/js/ui.js';
import { store } from '../assets/js/store.js';

const pad = n => String(n).padStart(2, '0');
export const fmtMs = (ms, cs = true) => { ms = Math.max(0, ms); const hh = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, c = Math.floor(ms / 10) % 100; return (hh ? hh + ':' + pad(m) : pad(m)) + ':' + pad(s) + (cs ? '.' + pad(c) : ''); };
let actx; export function beep(times = 3, freq = 880) { try { actx ||= new AudioContext(); for (let i = 0; i < times; i++) { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = freq; o.connect(g).connect(actx.destination); const t = actx.currentTime + i * .35; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.3, t + .02); g.gain.linearRampToValueAtTime(0, t + .25); o.start(t); o.stop(t + .3); } } catch {} }
const notify = (title, body) => { try { if (Notification.permission === 'granted') new Notification(title, { body }); } catch {} };

function stopwatch(root) {
  let start = 0, acc = 0, running = false, laps = [], raf;
  const disp = h('div', { class: 'timer-disp' }, fmtMs(0)); const lapBox = h('div');
  const now = () => acc + (running ? performance.now() - start : 0);
  const tick = () => { disp.textContent = fmtMs(now()); if (running && root.isConnected) raf = requestAnimationFrame(tick); };
  const go = btn('Start', () => { if (running) { acc = now(); running = false; cancelAnimationFrame(raf); disp.textContent = fmtMs(acc); go.textContent = 'Resume'; } else { start = performance.now(); running = true; go.textContent = 'Pause'; tick(); } }, 'primary');
  const lap = btn('Lap', () => { if (!running) return; const t = now(); laps.unshift([laps.length + 1, t, t - (laps[0]?.[1] || 0)]); drawLaps(); });
  const reset = btn('Reset', () => { running = false; acc = 0; laps = []; go.textContent = 'Start'; disp.textContent = fmtMs(0); drawLaps(); });
  const drawLaps = () => { if (!laps.length) return lapBox.replaceChildren(); const ds = laps.map(l => l[2]); const mn = Math.min(...ds), mx = Math.max(...ds);
    lapBox.replaceChildren(table(['Lap', 'Lap time', 'Total'], laps.map(([n, t, d]) => [n, h('span', { class: laps.length > 2 && d === mn ? 'good' : laps.length > 2 && d === mx ? 'bad-t' : '' }, fmtMs(d)), fmtMs(t)]), { numeric: [1, 2] })); };
  const key = e => { if (!root.isConnected) return document.removeEventListener('keydown', key); if (e.target.matches('input,textarea')) return; if (e.code === 'Space') { e.preventDefault(); go.click(); } if (e.key === 'l') lap.click(); if (e.key === 'r') reset.click(); };
  document.addEventListener('keydown', key);
  root.append(disp, h('div', { class: 'row center timer-btns' }, go, lap, reset), h('div', { class: 'note' }, 'Keys: Space starts or pauses, L adds a lap, R resets.'), lapBox);
}

function countdown(root) {
  const hh = num(0, { min: 0 }), mm = num(5, { min: 0, max: 59 }), ss = num(0, { min: 0, max: 59 });
  let end = 0, left = 0, running = false, timer;
  const disp = h('div', { class: 'timer-disp' }, '05:00'); const bar = h('div', { class: 'progress' }, h('div')); let total = 0;
  const setLeft = ms => { left = ms; disp.textContent = fmtMs(ms, false); bar.firstChild.style.width = total ? (100 * (1 - ms / total)) + '%' : '0'; document.title = running ? fmtMs(ms, false) + ' · Timer' : document.title; };
  const read = () => ((+hh.value || 0) * 3600 + (+mm.value || 0) * 60 + (+ss.value || 0)) * 1000;
  const loop = () => { const l = end - Date.now(); if (l <= 0) { running = false; setLeft(0); go.textContent = 'Start'; beep(4); notify('Time is up', 'Your countdown finished.'); toast('Time is up'); disp.classList.add('done'); return; } setLeft(l); if (root.isConnected) timer = setTimeout(loop, 200); };
  const go = btn('Start', () => { if (running) { running = false; clearTimeout(timer); go.textContent = 'Resume'; return; } if (!left) { total = read(); left = total; } if (!left) return toast('Set a time first.'); try { Notification.requestPermission?.(); } catch {} disp.classList.remove('done'); end = Date.now() + left; running = true; go.textContent = 'Pause'; loop(); }, 'primary');
  const reset = btn('Reset', () => { running = false; clearTimeout(timer); total = read(); setLeft(total); left = 0; go.textContent = 'Start'; disp.classList.remove('done'); });
  [hh, mm, ss].forEach(x => x.addEventListener('input', () => { if (!running) { total = read(); setLeft(total); left = 0; } }));
  const quick = h('div', { class: 'row' }, [1, 3, 5, 10, 15, 25, 30, 45, 60].map(m => btn(m + ' min', () => { hh.value = Math.floor(m / 60); mm.value = m % 60; ss.value = 0; reset.click(); }, 'small')));
  root.append(h('div', { class: 'row' }, field('Hours', hh), field('Minutes', mm), field('Seconds', ss)), quick, disp, bar, h('div', { class: 'row center timer-btns' }, go, reset), h('div', { class: 'note' }, 'A sound plays when the time is up. Keep this screen open.'));
}

function pomodoro(root) {
  const cfg = store.get('pomo.cfg', { work: 25, short: 5, long: 15, every: 4, auto: true });
  const done = store.get('pomo.done', {}); const today = new Date().toLocaleDateString('en-CA');
  const w = num(cfg.work, { min: 1 }), s = num(cfg.short, { min: 1 }), l = num(cfg.long, { min: 1 }), e = num(cfg.every, { min: 1 }); const auto = check('Start the next round by itself', cfg.auto);
  let phase = 'work', round = 0, end = 0, left = cfg.work * 60000, running = false, t;
  const label = h('div', { class: 'pomo-phase' }); const disp = h('div', { class: 'timer-disp' }); const count = h('div', { class: 'note' });
  const len = p => (p === 'work' ? +w.value : p === 'short' ? +s.value : +l.value) * 60000;
  const draw = () => { label.textContent = { work: 'Focus', short: 'Short break', long: 'Long break' }[phase]; label.dataset.p = phase; disp.textContent = fmtMs(left, false); count.textContent = `Focus rounds today: ${done[today] || 0}`; };
  const next = () => { const keep = running && auto.input.checked; if (phase === 'work') { round++; done[today] = (done[today] || 0) + 1; store.set('pomo.done', done); phase = round % (+e.value || 4) === 0 ? 'long' : 'short'; } else phase = 'work'; left = len(phase); beep(phase === 'work' ? 2 : 3, phase === 'work' ? 660 : 880); notify(phase === 'work' ? 'Back to focus' : 'Time for a break', ''); draw(); if (keep) { end = Date.now() + left; loop(); } else { running = false; clearTimeout(t); go.textContent = 'Start'; } };
  const loop = () => { clearTimeout(t); left = end - Date.now(); if (left <= 0) return next(); draw(); if (root.isConnected) t = setTimeout(loop, 250); };
  const go = btn('Start', () => { if (running) { running = false; clearTimeout(t); go.textContent = 'Resume'; return; } try { Notification.requestPermission?.(); } catch {} running = true; end = Date.now() + left; go.textContent = 'Pause'; loop(); }, 'primary');
  const skip = btn('Skip', () => { end = Date.now(); if (!running) { next(); } });
  const reset = btn('Reset', () => { running = false; clearTimeout(t); phase = 'work'; round = 0; left = len('work'); go.textContent = 'Start'; draw(); });
  [w, s, l, e].forEach(x => x.addEventListener('change', () => { store.set('pomo.cfg', { work: +w.value, short: +s.value, long: +l.value, every: +e.value, auto: auto.input.checked }); if (!running) { left = len(phase); draw(); } }));
  auto.input.addEventListener('change', () => store.set('pomo.cfg', { work: +w.value, short: +s.value, long: +l.value, every: +e.value, auto: auto.input.checked }));
  draw();
  root.append(label, disp, h('div', { class: 'row center timer-btns' }, go, skip, reset), count, h('div', { class: 'row' }, field('Focus (min)', w), field('Short break (min)', s), field('Long break (min)', l), field('Long break every', e), auto));
}
export default function mount(root, ctx) { ({ stopwatch, countdown, pomodoro })[ctx.cfg.mode || 'stopwatch'](root); }
