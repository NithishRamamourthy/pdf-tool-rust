// Spreadsheet-like grid to SQL INSERT statements.
import { h, field, input, select, check, outBox, btn, textarea, debounce } from '../assets/js/ui.js';

export default function mount(root) {
  const table = input({ value: 'customers' });
  const dialect = select([['ansi', 'Standard SQL'], ['mysql', 'MySQL (`backticks`)'], ['pg', 'PostgreSQL'], ['mssql', 'SQL Server ([brackets])']], 'ansi');
  const multi = check('One statement with many rows', true);
  const grid = textarea({ class: 'mono', value: 'id,name,email,joined,active\n1,Ana Silva,ana@example.com,2026-01-15,true\n2,Ben O\'Neil,ben@example.com,2026-03-02,false\n3,Chen Wei,,2026-06-30,true' }); grid.style.minHeight = '150px';
  const out = outBox('');
  const q = n => dialect.value === 'mysql' ? '`' + n + '`' : dialect.value === 'mssql' ? '[' + n + ']' : /^[a-z_][a-z0-9_]*$/.test(n) ? n : `"${n.replace(/"/g, '""')}"`;
  const val = v => { const t = v.trim(); if (t === '' || /^null$/i.test(t)) return 'NULL'; if (/^-?\d+(\.\d+)?$/.test(t) && !/^0\d/.test(t)) return t; if (/^(true|false)$/i.test(t)) return dialect.value === 'mssql' ? (/^t/i.test(t) ? '1' : '0') : t.toUpperCase(); return `'${t.replace(/'/g, "''")}'`; };
  function split(line, d) { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === d) { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
  function run() {
    const ls = grid.value.split(/\r?\n/).filter(l => l.trim()); if (ls.length < 2) return out.set('-- Paste a header row and at least one data row (comma or tab separated).');
    const d = ls[0].includes('\t') ? '\t' : ','; const cols = split(ls[0], d).map(c => c.trim()); const rows = ls.slice(1).map(l => split(l, d));
    const head = `INSERT INTO ${q(table.value.trim() || 'my_table')} (${cols.map(q).join(', ')})`;
    const tuples = rows.map(r => `(${cols.map((_, i) => val(r[i] ?? '')).join(', ')})`);
    out.set(multi.input.checked ? `${head}\nVALUES\n  ${tuples.join(',\n  ')};` : tuples.map(t => `${head} VALUES ${t};`).join('\n'));
  }
  const deb = debounce(run, 120); [table, grid].forEach(x => x.addEventListener('input', deb)); dialect.addEventListener('change', run); multi.input.addEventListener('change', run);
  root.append(h('div', { class: 'row' }, field('Table name', table), field('Dialect', dialect), multi), field('Rows (CSV or paste from a spreadsheet; first row is column names)', grid), out,
    h('div', { class: 'note' }, 'Numbers and true/false stay unquoted, empty cells become NULL, and single quotes are escaped.'));
  run();
}
