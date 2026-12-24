// Cron expression builder, explainer and next-run preview.
import { h, field, input, select, btn, table, err, copy } from '../assets/js/ui.js';
import { lib } from '../assets/js/ui.js';

const PRESETS = [['* * * * *', 'Every minute'], ['*/5 * * * *', 'Every 5 minutes'], ['0 * * * *', 'Every hour'], ['0 9 * * *', 'Every day at 9:00'], ['0 9 * * 1-5', 'Weekdays at 9:00'], ['30 18 * * 5', 'Fridays at 18:30'], ['0 0 1 * *', 'First of every month'], ['0 0 * * 0', 'Every Sunday midnight'], ['0 */6 * * *', 'Every 6 hours'], ['15 3 1 1 *', 'Once a year, 1 Jan 03:15']];
const RANGES = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
const NAMES = [null, null, null, 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' '), 'SUN MON TUE WED THU FRI SAT'.split(' ')];
export function parseField(s, i) {
  const [lo, hi] = RANGES[i]; const set = new Set();
  for (let part of s.toUpperCase().split(',')) {
    if (NAMES[i]) NAMES[i].forEach((n, k) => { part = part.replace(new RegExp('\\b' + n + '\\b', 'g'), String(k + (i === 3 ? 1 : 0))); });
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/); if (!m) throw new Error(`Cannot read "${part}" in field ${i + 1}.`);
    let [a, b] = m[1] === '*' ? [lo, hi] : m[1].split('-').map(Number); if (b == null) b = m[2] ? hi : a;
    const step = +(m[2] || 1); if (a < lo || b > hi || a > b || !step) throw new Error(`Value out of range in field ${i + 1} (${lo}–${hi}).`);
    for (let v = a; v <= b; v += step) set.add(i === 4 && v === 7 ? 0 : v);
  }
  return set;
}
export function nextRuns(expr, n = 8, from = new Date()) {
  const f = expr.trim().split(/\s+/); if (f.length !== 5) throw new Error('A cron expression has 5 fields: minute hour day month weekday.');
  const [mi, hr, dom, mon, dow] = f.map(parseField); const domAny = f[2] === '*', dowAny = f[4] === '*';
  const out = []; const d = new Date(from); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
  for (let guard = 0; out.length < n && guard < 600000; guard++) {
    if (!mon.has(d.getMonth() + 1)) { d.setMonth(d.getMonth() + 1, 1); d.setHours(0, 0); continue; }
    const dm = dom.has(d.getDate()), dw = dow.has(d.getDay());
    const dayOk = domAny && dowAny ? true : domAny ? dw : dowAny ? dm : dm || dw;
    if (!dayOk) { d.setDate(d.getDate() + 1); d.setHours(0, 0); continue; }
    if (!hr.has(d.getHours())) { d.setHours(d.getHours() + 1, 0); continue; }
    if (!mi.has(d.getMinutes())) { d.setMinutes(d.getMinutes() + 1); continue; }
    out.push(new Date(d)); d.setMinutes(d.getMinutes() + 1);
  }
  return out;
}
export default async function mount(root, ctx) {
  const cronstrue = await lib.cronstrue();
  const ex = input({ value: '0 9 * * 1-5', class: 'mono' });
  const desc = h('div', { class: 'big-out' }); const runs = h('div'); const msg = h('div');
  const parts = ['Minute', 'Hour', 'Day of month', 'Month', 'Day of week'].map((l, i) => { const x = input({ class: 'mono', style: { width: '110px' } }); x.addEventListener('input', () => { ex.value = parts.map(p => p.value || '*').join(' '); run(); }); return [l, x]; });
  const pre = select([['', 'Pick a preset…'], ...PRESETS.map(p => [p[0], `${p[1]}  (${p[0]})`])], '');
  pre.addEventListener('change', () => { if (pre.value) { ex.value = pre.value; run(); } });
  function run() {
    msg.replaceChildren(); runs.replaceChildren();
    const f = ex.value.trim().split(/\s+/); parts.forEach(([, x], i) => { if (document.activeElement !== x) x.value = f[i] || ''; });
    try { desc.textContent = cronstrue.toString(ex.value.trim(), { use24HourTimeFormat: true, verbose: true }); } catch (e) { desc.textContent = ''; msg.replaceChildren(err(String(e).replace(/^Error: /, ''))); return; }
    try { const r = nextRuns(ex.value); runs.replaceChildren(h('h3', null, 'Next runs (your local time)'), table(['#', 'When'], r.map((d, i) => [i + 1, d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })]))); } catch (e) { msg.replaceChildren(err(e)); }
  }
  ex.addEventListener('input', run);
  root.append(h('div', { class: 'row' }, field('Cron expression', ex), field('Presets', pre), btn('Copy', () => copy(ex.value), 'small')),
    h('div', { class: 'row' }, parts.map(([l, x]) => field(l, x))), desc, msg, runs,
    h('div', { class: 'note' }, 'Syntax: * any · 5 exact · 1-5 range · */15 every 15 · 1,15 list · names like MON or JAN work too. Standard 5-field cron (no seconds).'));
  run();
}
