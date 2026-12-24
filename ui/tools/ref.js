// Searchable reference tables (cfg.data: http | mime | headers | git | ascii).
import { h, input, table, copy, btn } from '../assets/js/ui.js';
import { HTTP, MIME, HEADERS, GIT, ASCII } from '../assets/js/refdata.js';

const SETS = {
  http: { head: ['Code', 'Name', 'Meaning'], rows: () => HTTP.map(r => [String(r[0]), r[1], r[2]]), group: r => ({ 1: '1xx Informational', 2: '2xx Success', 3: '3xx Redirection', 4: '4xx Client error', 5: '5xx Server error' })[r[0][0]] },
  mime: { head: ['Extension', 'MIME type', ''], rows: () => Object.entries(MIME).map(([e, m]) => ['.' + e, m, btn('Copy', () => copy(m), 'small')]) },
  headers: { head: ['Header', 'Used in', 'What it does', 'Example'], rows: () => HEADERS.map(r => [r[0], r[1], r[2], h('code', { class: 'mono' }, r[3])]) },
  git: { head: ['Command', 'What it does', ''], rows: () => GIT.map(r => [h('code', { class: 'mono' }, r[1]), r[2], btn('Copy', () => copy(r[1]), 'small')]), group: (r, i) => GIT[i][0] },
  ascii: { head: ['Dec', 'Hex', 'Oct', 'Binary', 'Char', 'HTML'], rows: () => ASCII.map(r => r.map(String)) },
};
export default function mount(root, ctx) {
  const set = SETS[ctx.cfg.data];
  const q = input({ type: 'search', placeholder: 'Search…' });
  const out = h('div', { class: 'stack' });
  const all = set.rows();
  const txt = r => r.map(c => c instanceof Node ? c.textContent : c).join(' ').toLowerCase();
  function draw() {
    const f = q.value.trim().toLowerCase();
    const hit = all.map((r, i) => [r, i]).filter(([r]) => !f || txt(r).includes(f));
    if (!hit.length) return out.replaceChildren(h('div', { class: 'note' }, 'Nothing matches.'));
    if (!set.group) return out.replaceChildren(table(set.head, hit.map(x => x[0])));
    const groups = new Map(); for (const [r, i] of hit) { const g = set.group(r, i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
    out.replaceChildren(...[...groups].flatMap(([g, rs]) => [h('h3', null, g), table(set.head, rs)]));
  }
  q.addEventListener('input', draw);
  if (ctx.cfg.data === 'mime') root.append(h('div', { class: 'note' }, 'Type an extension like pdf or a type like image/ to filter.'));
  root.append(q, out); draw();
}
