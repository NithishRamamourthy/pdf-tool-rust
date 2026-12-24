// Split one column into several (split) or merge several into one (merge).
import { h, field, select, input, check, statGrid } from '../assets/js/ui.js';
import { csvInput, loadInitial, dataTable, exportBar } from './_table.js';

export default async function mount(root, ctx) {
  const merge = ctx.cfg.mode === 'merge'; let D; const out = h('div', { class: 'stack' });
  const col = select([], ''); if (merge) { col.multiple = true; col.size = 5; }
  const sep = input({ value: merge ? ' ' : ' ', style: { width: '90px' } }); const name = input({ value: merge ? 'full_name' : '' , placeholder: merge ? 'new column name' : 'new names, comma separated (optional)' });
  const keep = check('Keep the original column' + (merge ? 's' : ''), false, () => run()); const skipBlank = merge ? check('Skip blank values', true, () => run()) : null;
  const max = input({ type: 'number', value: '', placeholder: 'all', style: { width: '90px' } });
  const inp = csvInput(d => { D = d; col.replaceChildren(...d.header.map((c, i) => h('option', { value: i, selected: merge ? i < 2 : i === 0 }, c))); run(); },
    { sample: merge ? 'first,last,city\nAna,Silva,Sydney\nBen,Okafor,Melbourne\nChen,,Perth' : 'full_name,email\nAna Maria Silva,ana@example.com\nBen Okafor,ben@example.com\nChen Wei,chen@example.com' });
  function run() {
    if (!D) return; let header, rows;
    if (merge) {
      const idx = [...col.selectedOptions].map(o => +o.value); if (!idx.length) return;
      const s = sep.value.replace(/\\t/g, '\t').replace(/\\n/g, '\n');
      const merged = D.rows.map(r => idx.map(i => r[i] ?? '').filter(v => !skipBlank.input.checked || String(v).trim() !== '').join(s));
      const keepIdx = D.header.map((_, i) => i).filter(i => keep.input.checked || !idx.includes(i));
      header = [...keepIdx.map(i => D.header[i]), name.value || 'merged']; rows = D.rows.map((r, k) => [...keepIdx.map(i => r[i] ?? ''), merged[k]]);
    } else {
      const ci = +col.value; const s = sep.value.replace(/\\t/g, '\t'); const lim = +max.value || 0;
      const parts = D.rows.map(r => { const v = String(r[ci] ?? ''); if (!s) return [v]; let p = v.split(s); if (lim && p.length > lim) p = [...p.slice(0, lim - 1), p.slice(lim - 1).join(s)]; return p; });
      const n = Math.max(1, ...parts.map(p => p.length)); const names = name.value.split(',').map(x => x.trim()).filter(Boolean);
      const newCols = Array.from({ length: n }, (_, i) => names[i] || `${D.header[ci]}_${i + 1}`);
      header = []; D.header.forEach((h0, i) => { if (i === ci) { if (keep.input.checked) header.push(h0); header.push(...newCols); } else header.push(h0); });
      rows = D.rows.map((r, k) => { const o = []; D.header.forEach((_, i) => { if (i === ci) { if (keep.input.checked) o.push(r[i] ?? ''); for (let j = 0; j < n; j++) o.push(parts[k][j] ?? ''); } else o.push(r[i] ?? ''); }); return o; });
    }
    out.replaceChildren(statGrid([['Columns', `${D.header.length} → ${header.length}`], ['Rows', rows.length]]), dataTable(header, rows), exportBar(() => ({ header, rows }), D.name + (merge ? '-merged' : '-split')));
  }
  [col].forEach(x => x.addEventListener('change', run)); [sep, name, max].forEach(x => x.addEventListener('input', run));
  root.append(inp, h('div', { class: 'row' }, field(merge ? 'Columns to merge (Ctrl/Cmd-click)' : 'Column to split', col), field(merge ? 'Join with' : 'Split on', sep), merge ? null : field('Max pieces', max), field(merge ? 'New column name' : 'New column names', name), keep, skipBlank), h('div', { class: 'note' }, 'Use \\t for a tab.'), out);
  await loadInitial(ctx, inp);
}
