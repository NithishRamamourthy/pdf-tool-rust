// Chart tabular data with Chart.js.
import { h, field, select, btn, check, lib, download, toBlob } from '../assets/js/ui.js';
import { csvInput, loadInitial, isNum, toNum, colType } from './_table.js';

export const PALETTE = ['#f2b33d', '#4fb3d9', '#7bd389', '#e86f5c', '#a98be8', '#f28fb8', '#5fd0c4', '#c7b16a', '#8aa1b1', '#e09b4f'];
export default async function mount(root, ctx) {
  const Chart = await lib.chart(); let D, chart;
  const type = select([['bar', 'Bar'], ['line', 'Line'], ['pie', 'Pie'], ['doughnut', 'Doughnut'], ['scatter', 'Scatter'], ['radar', 'Radar'], ['polarArea', 'Polar area']], 'bar');
  const xs = select([], ''); const ys = select([], ''); ys.multiple = true; ys.size = 4;
  const agg = select([['none', 'Plot each row'], ['sum', 'Sum by label'], ['avg', 'Average by label'], ['count', 'Count rows by label']], 'sum');
  const horiz = check('Horizontal bars', false, () => draw()); const stacked = check('Stacked', false, () => draw());
  const canvas = h('canvas'); const box = h('div', { class: 'chart-box' }, canvas);
  const inp = csvInput(d => { D = d; const opts = d.header.map((c, i) => h('option', { value: i }, c)); xs.replaceChildren(...opts.map(o => o.cloneNode(true))); ys.replaceChildren(...opts);
    const types = d.header.map((_, i) => colType(d.rows.map(r => r[i]))); const firstText = types.findIndex(t => t === 'text' || t === 'date'); const nums = types.map((t, i) => ['integer', 'number'].includes(t) ? i : -1).filter(i => i >= 0 && i !== firstText);
    xs.value = String(Math.max(0, firstText)); [...ys.options].forEach(o => o.selected = nums.slice(-1).includes(+o.value) || (!nums.length && o.value === '1')); draw(); });
  function draw() {
    if (!D) return; const xi = +xs.value; const yi = [...ys.selectedOptions].map(o => +o.value); if (!yi.length) return;
    const css = getComputedStyle(document.documentElement); const ink = css.getPropertyValue('--ink2').trim() || '#999', grid = css.getPropertyValue('--line').trim() || '#333';
    let labels, sets;
    if (agg.value === 'none' || type.value === 'scatter') { labels = D.rows.map(r => r[xi]); sets = yi.map(i => D.rows.map(r => isNum(r[i]) ? toNum(r[i]) : null)); }
    else { const m = new Map(); D.rows.forEach(r => { const k = r[xi] ?? ''; if (!m.has(k)) m.set(k, yi.map(() => ({ s: 0, n: 0, c: 0 }))); m.get(k).forEach((a, j) => { a.c++; if (isNum(r[yi[j]])) { a.s += toNum(r[yi[j]]); a.n++; } }); });
      labels = [...m.keys()]; sets = yi.map((_, j) => [...m.values()].map(acc => acc[j]).map(a => agg.value === 'sum' ? a.s : agg.value === 'avg' ? (a.n ? a.s / a.n : null) : a.c)); }
    const round = ['pie', 'doughnut', 'polarArea'].includes(type.value);
    const datasets = yi.map((i, j) => ({ label: agg.value === 'count' ? 'Count' : D.header[i], data: type.value === 'scatter' ? D.rows.map(r => ({ x: toNum(r[xi]), y: toNum(r[i]) })) : sets[j],
      backgroundColor: round ? labels.map((_, k) => PALETTE[k % PALETTE.length]) : PALETTE[j % PALETTE.length] + (type.value === 'line' ? '33' : 'cc'), borderColor: round ? 'transparent' : PALETTE[j % PALETTE.length], borderWidth: 2, tension: .25, fill: type.value === 'line' && stacked.input.checked }));
    chart?.destroy();
    chart = new Chart(canvas, { type: type.value, data: { labels, datasets: agg.value === 'count' ? datasets.slice(0, 1) : datasets }, options: { responsive: true, maintainAspectRatio: false, indexAxis: horiz.input.checked && type.value === 'bar' ? 'y' : 'x',
      plugins: { legend: { labels: { color: ink } } }, scales: round || type.value === 'radar' ? {} : { x: { stacked: stacked.input.checked, ticks: { color: ink }, grid: { color: grid } }, y: { stacked: stacked.input.checked, ticks: { color: ink }, grid: { color: grid } } } } });
  }
  [type, xs, ys, agg].forEach(x => x.addEventListener('change', draw));
  const png = async () => { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; const x = c.getContext('2d'); x.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--panel'); x.fillRect(0, 0, c.width, c.height); x.drawImage(canvas, 0, 0); download(await toBlob(c), 'chart.png'); };
  root.append(inp, h('div', { class: 'row' }, field('Chart type', type), field('Labels (X axis)', xs), field('Values (Ctrl/Cmd-click for more)', ys), field('Combine rows', agg), horiz, stacked), box, h('div', { class: 'row' }, btn('Download PNG', png, 'primary')));
  await loadInitial(ctx, inp);
}
