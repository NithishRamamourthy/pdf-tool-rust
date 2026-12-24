// Time zone converter (cfg.mode 'convert') and world clock (cfg.mode 'clock').
import { h, field, input, select, btn, table, toast } from '../assets/js/ui.js';
import { store } from '../assets/js/store.js';

// Browsers list some zones by their old names (Asia/Calcutta, Europe/Kiev). Show the names people use today.
const RENAMED = { 'Africa/Asmera': 'Africa/Asmara', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires', 'America/Catamarca': 'America/Argentina/Catamarca', 'America/Coral_Harbour': 'America/Atikokan', 'America/Cordoba': 'America/Argentina/Cordoba', 'America/Godthab': 'America/Nuuk', 'America/Indiana/Knox': 'America/Indiana/Knox', 'America/Indianapolis': 'America/Indiana/Indianapolis', 'America/Jujuy': 'America/Argentina/Jujuy', 'America/Louisville': 'America/Kentucky/Louisville', 'America/Mendoza': 'America/Argentina/Mendoza', 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Atlantic/Faeroe': 'Atlantic/Faroe', 'Europe/Kiev': 'Europe/Kyiv', 'Pacific/Enderbury': 'Pacific/Kanton', 'Pacific/Ponape': 'Pacific/Pohnpei', 'Pacific/Truk': 'Pacific/Chuuk' };
const works = z => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch { return false; } };
export const modern = z => RENAMED[z] && works(RENAMED[z]) ? RENAMED[z] : z;
export const ZONES = (Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : ['UTC', 'Australia/Sydney', 'Europe/London', 'America/New_York', 'Asia/Kolkata', 'Asia/Tokyo']).map(modern).concat(['UTC']).filter((z, i, a) => a.indexOf(z) === i).sort();
const here = modern(Intl.DateTimeFormat().resolvedOptions().timeZone);
export function offsetMin(tz, d = new Date()) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map(x => [x.type, x.value])); return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(d.getTime() / 1000) * 1000) / 60000; }
export function zonedToUtc(dateStr, timeStr, tz) { const [y, m, d] = dateStr.split('-').map(Number); const [hh, mm] = timeStr.split(':').map(Number); let guess = Date.UTC(y, m - 1, d, hh, mm); for (let i = 0; i < 3; i++) guess = Date.UTC(y, m - 1, d, hh, mm) - offsetMin(tz, new Date(guess)) * 60000; return new Date(guess); }
const off = m => `UTC${m >= 0 ? '+' : '−'}${String(Math.floor(Math.abs(m) / 60)).padStart(2, '0')}:${String(Math.abs(m) % 60).padStart(2, '0')}`;
const label = z => z.replace(/_/g, ' ').replace(/\//g, ' / ');
const zoneSelect = (v) => { const s = select(ZONES.map(z => [z, label(z)]), v); return s; };
const fmt = (d, tz) => d.toLocaleString('en-AU', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const DEFAULTS = [here, 'UTC', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo'].filter((z, i, a) => a.indexOf(z) === i);
export default function mount(root, ctx) {
  const list = store.get('tz.list', DEFAULTS).map(modern).filter((z, i, a) => a.indexOf(z) === i);
  const save = () => store.set('tz.list', list);
  const add = zoneSelect('Europe/Berlin');
  const addRow = h('div', { class: 'row' }, field('Add a city or zone', add), btn('Add', () => { if (!list.includes(add.value)) { list.push(add.value); save(); draw(); } else toast('Already in the list.'); }, 'small'));
  const out = h('div');
  if (ctx.cfg.mode === 'clock') {
    const draw0 = () => { const now = new Date(); out.replaceChildren(h('div', { class: 'clock-grid' }, list.map(z => { const hr = +now.toLocaleString('en-US', { timeZone: z, hour: 'numeric', hourCycle: 'h23' }); const day = hr >= 7 && hr < 19;
      return h('div', { class: 'clock-card' + (day ? '' : ' night') }, h('div', { class: 'k' }, label(z.split('/').pop()), btn('×', () => { list.splice(list.indexOf(z), 1); save(); draw0(); }, 'small ghost')), h('div', { class: 'big-num ink' }, now.toLocaleTimeString('en-AU', { timeZone: z, hour: '2-digit', minute: '2-digit' })), h('div', { class: 'note' }, `${now.toLocaleDateString('en-AU', { timeZone: z, weekday: 'long', day: 'numeric', month: 'short' })} · ${off(offsetMin(z, now))}${z === here ? ' · your zone' : ''}`)); }))); };
    var draw = draw0; let t; const tick = () => { if (!root.isConnected && t) return; draw0(); t = setTimeout(tick, 1000 * (60 - new Date().getSeconds())); }; tick();
    root.append(addRow, out); return;
  }
  const now = new Date();
  const from = zoneSelect(here); const date = h('input', { type: 'date', value: now.toLocaleDateString('en-CA') }); const time = h('input', { type: 'time', value: now.toTimeString().slice(0, 5) });
  function draw() {
    if (!date.value || !time.value) return; const t0 = zonedToUtc(date.value, time.value, from.value);
    out.replaceChildren(h('div', { class: 'lead-out' }, `${time.value} on ${date.value} in ${label(from.value)} is ${t0.toISOString().replace('T', ' ').slice(0, 16)} UTC`),
      table(['Place', 'Local time', 'Offset', ''], list.map(z => { const hr = +t0.toLocaleString('en-US', { timeZone: z, hour: 'numeric', hourCycle: 'h23' }); return [label(z), fmt(t0, z) + (hr >= 9 && hr < 17 ? '  ✓ work hours' : hr < 7 || hr >= 22 ? '  · night' : ''), off(offsetMin(z, t0)), btn('Remove', () => { list.splice(list.indexOf(z), 1); save(); draw(); }, 'small ghost')]; })),
      h('h3', null, 'Meeting planner (24 hours from the chosen time)'), table(['', ...list.map(z => label(z.split('/').pop()))], Array.from({ length: 24 }, (_, i) => { const d = new Date(t0.getTime() + i * 3600000); return [i === 0 ? 'Start' : `+${i}h`, ...list.map(z => { const hr = +d.toLocaleString('en-US', { timeZone: z, hour: 'numeric', hourCycle: 'h23' }); return h('span', { class: hr >= 9 && hr < 17 ? 'good' : hr < 7 || hr >= 22 ? 'muted' : '' }, d.toLocaleTimeString('en-AU', { timeZone: z, hour: 'numeric', minute: '2-digit' })); })]; })));
  }
  [from, date, time].forEach(x => x.addEventListener('input', draw));
  root.append(h('div', { class: 'row' }, field('Time zone', from), field('Date', date), field('Time', time), btn('Now', () => { const n = new Date(); date.value = n.toLocaleDateString('en-CA'); time.value = n.toTimeString().slice(0, 5); from.value = here; draw(); }, 'small')), addRow, out);
  draw();
}
