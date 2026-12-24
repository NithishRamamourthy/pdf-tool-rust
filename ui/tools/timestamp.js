// Unix timestamp converter (cfg.mode 'now' shows a live clock).
import { h, field, input, select, btn, kv, copy, statGrid } from '../assets/js/ui.js';

const rel = ms => { const s = Math.round((ms - Date.now()) / 1000), a = Math.abs(s); const u = [[31536000, 'year'], [2592000, 'month'], [86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']].find(([n]) => a >= n) || [1, 'second']; return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(Math.round(s / u[0]), u[1]); };
const ZONES = ['UTC', 'Australia/Sydney', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles'];
function rows(ms) {
  const d = new Date(ms); if (isNaN(d)) return [['Error', 'Not a valid date']];
  return [['Unix seconds', Math.floor(ms / 1000)], ['Unix milliseconds', ms], ['ISO 8601 (UTC)', d.toISOString()], ['Local time', d.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'long' })], ['RFC 2822 / HTTP', d.toUTCString()], ['Relative', rel(ms)],
    ['Day of year', Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5)], ['ISO week', isoWeek(d)], ...ZONES.map(z => [z, d.toLocaleString('en-AU', { timeZone: z, dateStyle: 'medium', timeStyle: 'medium' })])];
}
const isoWeek = d => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return Math.ceil(((t - y) / 864e5 + 1) / 7); };
function parse(v, unit) {
  v = v.trim(); if (!v) return Date.now();
  if (/^-?\d+(\.\d+)?$/.test(v)) { const n = +v; const u = unit === 'auto' ? (Math.abs(n) >= 1e14 ? 'us' : Math.abs(n) >= 1e11 ? 'ms' : 's') : unit; return u === 's' ? n * 1000 : u === 'us' ? n / 1000 : n; }
  return Date.parse(v);
}
export default function mount(root, ctx) {
  if (ctx.cfg.mode === 'now') {
    const big = h('div', { class: 'big-num mono' }); const sub = h('div', { class: 'note' });
    const tick = () => { if (!big.isConnected && big.dataset.init) return; big.dataset.init = 1; const n = Date.now(); big.textContent = Math.floor(n / 1000); sub.textContent = `${n} ms · ${new Date(n).toISOString()}`; setTimeout(tick, 250); };
    root.append(big, sub, h('div', { class: 'row' }, btn('Copy seconds', () => copy(String(Math.floor(Date.now() / 1000))), 'primary'), btn('Copy milliseconds', () => copy(String(Date.now())))), h('hr'));
    tick();
  }
  const v = input({ placeholder: 'e.g. 1765500000, 1765500000000 or 2026-12-12 09:30', value: ctx.cfg.mode === 'now' ? '' : String(Math.floor(Date.now() / 1000)) });
  const unit = select([['auto', 'Auto-detect'], ['s', 'Seconds'], ['ms', 'Milliseconds'], ['us', 'Microseconds']], 'auto');
  const out = h('div');
  const run = () => out.replaceChildren(kv(rows(parse(v.value, unit.value))));
  v.addEventListener('input', run); unit.addEventListener('change', run);
  const dt = h('input', { type: 'datetime-local', step: 1 });
  dt.addEventListener('input', () => { v.value = String(Math.floor(new Date(dt.value).getTime() / 1000)); run(); });
  root.append(h('div', { class: 'row' }, field('Timestamp or date text', v), field('Unit', unit), btn('Now', () => { v.value = String(Math.floor(Date.now() / 1000)); run(); }, 'small')),
    h('div', { class: 'row' }, field('Or pick a date and time (local)', dt)), out);
  run();
}
