// Clean tabular data with a list of switchable steps.
import { h, check, select, input, field, statGrid } from '../assets/js/ui.js';
import { csvInput, loadInitial, dataTable, exportBar, isBlank, isNum, toNum } from './_table.js';

const STEPS = [
  ['trim', 'Trim spaces in every cell', true], ['collapse', 'Collapse repeated spaces inside cells', true], ['emptyRows', 'Remove empty rows', true], ['emptyCols', 'Remove empty columns', false],
  ['dupes', 'Remove duplicate rows', true], ['nulls', 'Turn NA / null / N/A into blank cells', false], ['numbers', 'Clean numbers (remove $ , and spaces)', false], ['header', 'Tidy header names (snake_case)', false],
  ['dates', 'Standardise dates to YYYY-MM-DD (from D/M/Y)', false], ['quotes', 'Replace smart quotes with plain quotes', true],
];
export default async function mount(root, ctx) {
  let D; const st = {}; const out = h('div', { class: 'stack' });
  const caseSel = select([['', 'Keep text case'], ['lower', 'lowercase'], ['upper', 'UPPERCASE'], ['title', 'Title Case']], '');
  const fill = input({ placeholder: 'leave blank to skip' });
  const boxes = h('div', { class: 'chips' }, STEPS.map(([k, l, v]) => { st[k] = v; return check(l, v, e => { st[k] = e.target.checked; run(); }); }));
  const inp = csvInput(d => { D = d; run(); }, { sample: '  Name ,Amount, Joined ,Note\n"Ana  Silva","$1,200.50",25/12/2025,“VIP”\nBen Okafor, 300 ,3/1/2026,NA\n,,,\n"Ana  Silva","$1,200.50",25/12/2025,“VIP”\nchen wei,  45.5,14/02/2026,null' });
  function run() {
    if (!D) return; let header = [...D.header], rows = D.rows.map(r => header.map((_, i) => r[i] ?? ''));
    const before = { rows: rows.length, cols: header.length }; let changed = 0;
    const map = fn => { rows = rows.map(r => r.map(c => { const n = fn(c); if (n !== c) changed++; return n; })); };
    if (st.quotes) map(c => c.replace(/[“”„]/g, '"').replace(/[‘’‚]/g, "'"));
    if (st.trim) { map(c => c.trim()); header = header.map(x => x.trim()); }
    if (st.collapse) map(c => c.replace(/\s{2,}/g, ' '));
    if (st.nulls) map(c => /^(na|n\/a|null|nan|none|-|#n\/a)$/i.test(c.trim()) ? '' : c);
    if (st.numbers) map(c => /^\s*[-+]?[$€£₹¥]?\s*[\d,]+(\.\d+)?\s*%?\s*$/.test(c) && /\d/.test(c) ? c.replace(/[$€£₹¥,\s%]/g, '') : c);
    if (st.dates) map(c => { const m = c.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : c; });
    if (caseSel.value) map(c => isNum(c) ? c : caseSel.value === 'lower' ? c.toLowerCase() : caseSel.value === 'upper' ? c.toUpperCase() : c.toLowerCase().replace(/(^|\s|-)(\p{L})/gu, (m, a, b) => a + b.toUpperCase()));
    if (st.emptyRows) rows = rows.filter(r => r.some(c => !isBlank(c) || c.trim()));
    if (st.emptyCols) { const keep = header.map((_, i) => rows.some(r => String(r[i]).trim() !== '')); header = header.filter((_, i) => keep[i]); rows = rows.map(r => r.filter((_, i) => keep[i])); }
    // Fill after empty rows and columns are gone, so filling never brings an empty row back.
    if (fill.value) map(c => c === '' ? fill.value : c);
    if (st.dupes) { const s = new Set(); rows = rows.filter(r => { const k = JSON.stringify(r); if (s.has(k)) return false; s.add(k); return true; }); }
    if (st.header) header = header.map((x, i) => x.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || `column_${i + 1}`);
    out.replaceChildren(statGrid([['Rows', `${before.rows} → ${rows.length}`], ['Columns', `${before.cols} → ${header.length}`], ['Cells changed', changed.toLocaleString()]]), dataTable(header, rows), exportBar(() => ({ header, rows }), D.name + '-clean'));
  }
  caseSel.addEventListener('change', run); fill.addEventListener('input', run);
  root.append(inp, h('h3', null, 'Cleaning steps'), boxes, h('div', { class: 'row' }, field('Text case', caseSel), field('Fill blank cells with', fill)), out);
  await loadInitial(ctx, inp);
}
