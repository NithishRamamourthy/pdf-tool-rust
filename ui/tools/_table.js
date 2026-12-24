// Shared helpers for CSV/table tools: input panel, parsing, column typing, rendering.
import { h, field, textarea, btn, fileZone, lib, download, toast, debounce, select, input } from '../assets/js/ui.js';
import { callBlob } from '../assets/js/native.js';

export const SAMPLE_CSV = `order_id,date,customer,city,product,qty,unit_price,status
1001,2026-01-04,Ana Silva,Sydney,Desk Lamp,2,49.50,shipped
1002,2026-01-05,Ben Okafor,Melbourne,Notebook,10,4.20,shipped
1003,2026-01-05,Chen Wei,Sydney,Keyboard,1,89.00,returned
1004,2026-01-07,Dana Ruiz,,Mouse,3,25.00,shipped
1005,2026-01-08,Ana Silva,Sydney,Monitor,1,329.00,pending
1006,2026-01-09,Eli Novak,Brisbane,Desk Lamp,1,49.50,shipped
1007,2026-01-10,Ben Okafor,Melbourne,Headphones,2,,shipped
1003,2026-01-05,Chen Wei,Sydney,Keyboard,1,89.00,returned
1008,2026-01-12,Farah Khan,Perth,Backpack,1,79.95,cancelled
1009,2026-01-13,Gus Lee,Sydney,Mug,6,12.00,shipped`;

export async function parseCSV(text, opts = {}) {
  const Papa = await lib.papa();
  const r = Papa.parse(text.replace(/^﻿/, ''), { skipEmptyLines: opts.skipEmpty ?? 'greedy', delimiter: opts.delimiter || '' });
  const rows = r.data; const header = opts.header === false ? rows[0].map((_, i) => `Column ${i + 1}`) : rows.shift() || [];
  const width = Math.max(header.length, ...rows.map(x => x.length));
  while (header.length < width) header.push(`Column ${header.length + 1}`);
  return { header, rows, delimiter: r.meta.delimiter, errors: r.errors };
}
export async function toCSV(header, rows, delimiter = ',') { const Papa = await lib.papa(); return Papa.unparse({ fields: header, data: rows }, { delimiter, newline: '\n' }); }
export const isNum = v => v !== '' && v != null && /^\s*[-+]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?([eE][-+]?\d+)?\s*$/.test(v) && /\d/.test(v);
export const toNum = v => +String(v).replace(/,/g, '');
export const isDate = v => /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?/.test(v) || /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(v);
export const isBlank = v => v == null || String(v).trim() === '' || /^(null|na|n\/a|nan|none|-)$/i.test(String(v).trim());
export function colType(vals) {
  const f = vals.filter(v => !isBlank(v)); if (!f.length) return 'empty';
  if (f.every(isNum)) return f.every(v => /^\s*[-+]?\d+\s*$/.test(String(v).replace(/,/g, ''))) ? 'integer' : 'number';
  if (f.every(v => /^(true|false|yes|no|y|n|0|1)$/i.test(v))) return 'boolean';
  if (f.every(isDate)) return 'date';
  return 'text';
}
// Spreadsheets are read with SheetJS because it gives each cell as Excel shows it (dates, currency, percentages), which the Rust readers do not. Writing is done in Rust.
/** Input panel: paste or open a CSV/TSV/XLSX file. onData({header, rows, name}) */
export function csvInput(onData, { sample = SAMPLE_CSV, label = 'Data (CSV, TSV, or paste from a spreadsheet)', excel = true } = {}) {
  const ta = textarea({ value: sample, class: 'mono' }); ta.style.minHeight = '150px';
  let name = 'data';
  const hasHeader = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true }), ' First row is headers');
  const go = async () => { try { const d = await parseCSV(ta.value, { header: hasHeader.firstChild.checked }); onData({ ...d, name }); } catch (e) { toast(e.message, 'bad'); } };
  const fz = fileZone({ accept: excel ? '.csv,.tsv,.txt,.xlsx,.xls,.ods' : '.csv,.tsv,.txt', onFiles: async ([f]) => {
    name = f.name.replace(/\.[^.]+$/, '');
    if (/\.(xlsx|xls|ods)$/i.test(f.name)) { const X = await lib.xlsx(); const wb = X.read(await f.arrayBuffer()); ta.value = X.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]); if (wb.SheetNames.length > 1) toast(`Loaded the first sheet, "${wb.SheetNames[0]}".`); }
    else ta.value = await f.text();
    go(); } });
  fz.style.display = 'none';
  ta.addEventListener('input', debounce(go, 300)); hasHeader.firstChild.addEventListener('change', go);
  const el = h('div', { class: 'stack' }, field(label, ta), h('div', { class: 'row' }, btn('Open file', () => fz.open(), 'small'), hasHeader, btn('Clear', () => { ta.value = ''; go(); }, 'small ghost')), fz);
  el.load = go; el.ta = ta; el.setFiles = fs => fs?.[0] && fz.dispatchEvent(Object.assign(new Event('drop'), { dataTransfer: { files: fs } }));
  return el;
}
export async function loadInitial(ctx, el) {
  const f = ctx.files?.[0];
  if (!f) return el.load();
  if (/\.(xlsx|xls|ods)$/i.test(f.name)) { const X = await lib.xlsx(); const wb = X.read(await f.arrayBuffer()); el.ta.value = X.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]); }
  else el.ta.value = await f.text();
  el.load();
}
export function exportBar(get, name = 'data') {
  return h('div', { class: 'row' },
    btn('Download CSV', async () => { const { header, rows } = get(); download(await toCSV(header, rows), name + '.csv', 'text/csv'); }, 'small'),
    btn('Download JSON', () => { const { header, rows } = get(); download(JSON.stringify(rows.map(r => Object.fromEntries(header.map((k, i) => [k, r[i] ?? '']))), null, 2), name + '.json', 'application/json'); }, 'small'),
    btn('Download Excel', async () => { const { header, rows } = get(); try { download(await callBlob('files.xlsx', {}, [{ name: '', data: JSON.stringify([{ name: 'Sheet1', rows: [header, ...rows.map(r => r.map(v => isNum(v) ? toNum(v) : v))] }]) }]), name + '.xlsx'); } catch (e) { toast(e.message, 'bad'); } }, 'small'));
}
export function dataTable(header, rows, { limit = 200, highlight, editable, onEdit, onSort } = {}) {
  const t = h('table', { class: 'tbl' });
  t.append(h('thead', null, h('tr', null, h('th', { class: 'num' }, '#'), header.map((c, i) => h('th', { style: { cursor: onSort ? 'pointer' : null }, onclick: onSort ? () => onSort(i) : null, title: onSort ? 'Click to sort' : null }, c)))));
  const tb = h('tbody');
  rows.slice(0, limit).forEach((r, ri) => tb.append(h('tr', { class: highlight?.(r, ri) ? 'hl' : '' }, h('td', { class: 'num muted' }, ri + 1), header.map((_, ci) => {
    const td = h('td', { class: isNum(r[ci]) ? 'num' : '' }, r[ci] ?? '');
    if (isBlank(r[ci])) td.classList.add('blank');
    if (editable) { td.contentEditable = 'true'; td.addEventListener('blur', () => { if (td.textContent !== (r[ci] ?? '')) { r[ci] = td.textContent; onEdit && onEdit(ri, ci); } }); }
    return td; }))));
  t.append(tb);
  return h('div', { class: 'stack' }, h('div', { class: 'tbl-wrap', style: { maxHeight: '480px' } }, t), rows.length > limit ? h('div', { class: 'note' }, `Showing the first ${limit} of ${rows.length.toLocaleString()} rows. Downloads include every row.`) : null);
}
export const colSelect = (header, value, multi) => { const s = select(header.map((c, i) => [i, c]), value ?? 0); if (multi) { s.multiple = true; s.size = Math.min(6, header.length); } return s; };
