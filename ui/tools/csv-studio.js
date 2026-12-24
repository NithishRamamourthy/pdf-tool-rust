// View, sort, filter and edit tabular data; export to CSV, JSON or Excel.
import { h, field, input, select, btn, statGrid } from '../assets/js/ui.js';
import { csvInput, loadInitial, dataTable, exportBar, isNum, toNum, colType } from './_table.js';

export default async function mount(root, ctx) {
  let D = { header: [], rows: [], name: 'data' }, view = [], sortCol = -1, sortDir = 1;
  const q = input({ type: 'search', placeholder: 'Search all columns…' });
  const col = select([['', 'Any column']], ''); const op = select([['contains', 'contains'], ['eq', 'equals'], ['ne', 'is not'], ['gt', '>'], ['lt', '<'], ['empty', 'is empty'], ['notempty', 'is not empty'], ['re', 'matches regex']], 'contains');
  const val = input({ placeholder: 'value' });
  const info = h('div'); const tbl = h('div');
  const inp = csvInput(d => { D = d; sortCol = -1; col.replaceChildren(...[['', 'Any column'], ...d.header.map((c, i) => [i, c])].map(([v, l]) => h('option', { value: v }, l))); apply(); });
  function test(r) {
    const s = q.value.trim().toLowerCase(); if (s && !r.some(c => String(c).toLowerCase().includes(s))) return false;
    if (!val.value && !['empty', 'notempty'].includes(op.value)) return true;
    const cells = col.value === '' ? r : [r[+col.value]];
    return cells.some(c => { c = c ?? ''; const v = val.value;
      switch (op.value) { case 'eq': return String(c).toLowerCase() === v.toLowerCase(); case 'ne': return String(c).toLowerCase() !== v.toLowerCase(); case 'gt': return isNum(c) && isNum(v) ? toNum(c) > toNum(v) : String(c) > v; case 'lt': return isNum(c) && isNum(v) ? toNum(c) < toNum(v) : String(c) < v; case 'empty': return String(c).trim() === ''; case 'notempty': return String(c).trim() !== ''; case 're': try { return new RegExp(v, 'i').test(c); } catch { return true; } default: return String(c).toLowerCase().includes(v.toLowerCase()); } });
  }
  function apply() {
    view = D.rows.filter(test);
    if (sortCol >= 0) { const num = ['integer', 'number'].includes(colType(D.rows.map(r => r[sortCol]))); view.sort((a, b) => { const x = a[sortCol] ?? '', y = b[sortCol] ?? ''; return (num ? (toNum(x || 0) - toNum(y || 0)) : String(x).localeCompare(String(y), undefined, { numeric: true })) * sortDir; }); }
    info.replaceChildren(statGrid([['Rows', D.rows.length.toLocaleString()], ['Columns', D.header.length], ['Showing', view.length.toLocaleString()], ['Sorted by', sortCol >= 0 ? `${D.header[sortCol]} ${sortDir > 0 ? '↑' : '↓'}` : '—', 1]]));
    tbl.replaceChildren(dataTable(D.header, view, { editable: true, onSort: i => { sortDir = sortCol === i ? -sortDir : 1; sortCol = i; apply(); } }));
  }
  [q, val].forEach(x => x.addEventListener('input', apply)); [col, op].forEach(x => x.addEventListener('change', apply));
  root.append(inp, h('div', { class: 'row' }, field('Search', q), field('Filter column', col), field('Condition', op), field('Value', val), btn('Reset', () => { q.value = val.value = ''; col.value = ''; op.value = 'contains'; sortCol = -1; apply(); }, 'small ghost')),
    info, h('div', { class: 'note' }, 'Click a column heading to sort. Click any cell to edit it. Downloads use the filtered and sorted rows.'), tbl, exportBar(() => ({ header: D.header, rows: view }), D.name + '-edited'));
  await loadInitial(ctx, inp);
}
