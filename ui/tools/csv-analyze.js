// Column profiling (analyze), missing values (missing) and duplicate rows (dupes).
import { h, field, table, statGrid, fmtNum, check, btn } from '../assets/js/ui.js';
import { csvInput, loadInitial, colType, isBlank, isNum, toNum, dataTable, exportBar } from './_table.js';

const pctS = (a, b) => b ? (a / b * 100).toFixed(1) + '%' : '0%';
export default async function mount(root, ctx) {
  const mode = ctx.cfg.mode || 'analyze'; const out = h('div', { class: 'stack' });
  let D;
  const opts = h('div', { class: 'row' }); let ignoreCase, trim, keyCols = new Set();
  if (mode === 'dupes') { ignoreCase = check('Ignore upper/lower case', true, () => run()); trim = check('Ignore spaces at the ends', true, () => run()); opts.append(ignoreCase, trim); }
  const inp = csvInput(d => { D = d; keyCols = new Set(d.header.map((_, i) => i)); run(); });
  function run() {
    if (!D) return; const { header, rows } = D;
    if (mode === 'analyze') {
      const prof = header.map((c, i) => { const vals = rows.map(r => r[i]); const t = colType(vals); const f = vals.filter(v => !isBlank(v)); const u = new Set(f);
        let extra = ''; if (['integer', 'number'].includes(t)) { const n = f.map(toNum); const mean = n.reduce((a, b) => a + b, 0) / n.length; const s = [...n].sort((a, b) => a - b); const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; extra = `min ${fmtNum(s[0])} · max ${fmtNum(s.at(-1))} · mean ${fmtNum(mean)} · median ${fmtNum(med)} · sum ${fmtNum(n.reduce((a, b) => a + b, 0))}`; }
        else { const cnt = {}; f.forEach(v => cnt[v] = (cnt[v] || 0) + 1); const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 3); extra = top.map(([v, n]) => `${String(v).slice(0, 24)} (${n})`).join(' · '); if (t === 'text') { const L = f.map(v => String(v).length); extra += L.length ? ` · length ${Math.min(...L)}–${Math.max(...L)}` : ''; } }
        return [c, t, f.length, rows.length - f.length, u.size, extra]; });
      const dupes = rows.length - new Set(rows.map(r => JSON.stringify(r))).size;
      out.replaceChildren(statGrid([['Rows', rows.length.toLocaleString()], ['Columns', header.length], ['Empty cells', prof.reduce((a, p) => a + p[3], 0).toLocaleString()], ['Duplicate rows', dupes]]),
        table(['Column', 'Type', 'Filled', 'Missing', 'Unique', 'Summary / most common'], prof, { numeric: [2, 3, 4] }));
    } else if (mode === 'missing') {
      const miss = header.map((c, i) => [c, rows.filter(r => isBlank(r[i])).length]);
      const total = rows.length * header.length, m = miss.reduce((a, x) => a + x[1], 0); const badRows = rows.filter(r => header.some((_, i) => isBlank(r[i])));
      out.replaceChildren(statGrid([['Missing cells', m.toLocaleString()], ['Share of all cells', pctS(m, total)], ['Rows with gaps', badRows.length.toLocaleString()], ['Complete rows', (rows.length - badRows.length).toLocaleString()]]),
        table(['Column', 'Missing', 'Share', ''], miss.map(([c, n]) => [c, n, pctS(n, rows.length), h('div', { class: 'progress', style: { width: '160px' } }, h('div', { style: { width: pctS(n, rows.length), background: 'var(--bad)' } }))]), { numeric: [1, 2] }),
        h('h3', null, 'Rows with missing values'), dataTable(header, badRows), h('div', { class: 'note' }, 'Blank cells and values like NA, N/A, null, NaN, none and - count as missing.'),
        exportBar(() => ({ header, rows: rows.filter(r => !header.some((_, i) => isBlank(r[i]))) }), D.name + '-complete-rows'));
    } else {
      const norm = v => { let s = String(v ?? ''); if (trim.input.checked) s = s.trim(); if (ignoreCase.input.checked) s = s.toLowerCase(); return s; };
      const key = r => JSON.stringify([...keyCols].map(i => norm(r[i])));
      const seen = new Map(); rows.forEach((r, i) => { const k = key(r); if (!seen.has(k)) seen.set(k, []); seen.get(k).push(i); });
      const groups = [...seen.values()].filter(g => g.length > 1); const dupIdx = new Set(groups.flatMap(g => g.slice(1)));
      const colPick = h('div', { class: 'chips' }, h('span', { class: 'note' }, 'Compare columns:'), header.map((c, i) => check(c, keyCols.has(i), e => { const on = e?.target ? e.target.checked : !keyCols.has(i); on ? keyCols.add(i) : keyCols.delete(i); if (!keyCols.size) keyCols.add(i); run(); })));
      out.replaceChildren(colPick, statGrid([['Rows', rows.length], ['Duplicate groups', groups.length], ['Extra copies', dupIdx.size], ['Unique rows', rows.length - dupIdx.size]]),
        groups.length ? h('div', { class: 'stack' }, h('h3', null, 'Duplicates (highlighted rows are extra copies)'), dataTable(header, groups.flat().map(i => rows[i]), { highlight: (r, ri) => dupIdx.has(groups.flat()[ri]) })) : h('div', { class: 'note' }, 'No duplicate rows found.'),
        h('h3', null, 'Download without the extra copies'), exportBar(() => ({ header, rows: rows.filter((_, i) => !dupIdx.has(i)) }), D.name + '-deduplicated'));
    }
  }
  root.append(inp, opts, out);
  await loadInitial(ctx, inp);
}
