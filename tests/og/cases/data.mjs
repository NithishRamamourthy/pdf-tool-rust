// CSV, JSON and statistics tools: every download is read back with Python's csv module or
// openpyxl, and every figure is checked against Python's statistics module or a hand count.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const py = (code, ...args) => JSON.parse(execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', code, ...args]).toString());
const csvRows = f => py('import csv,json,sys;print(json.dumps(list(csv.reader(open(sys.argv[1],newline="",encoding="utf-8-sig")))))', f);
const xlsxRows = f => py('import json,sys,openpyxl;ws=openpyxl.load_workbook(sys.argv[1]).active;print(json.dumps([[c for c in r] for r in ws.iter_rows(values_only=True)],default=str))', f);
const MESSY = '  Full Name ,Amount, Joined ,Note\n"Ana  Silva","$1,200.50",25/12/2025,“VIP”\nBen Okafor, 300 ,3/1/2026,NA\n,,,\n"Ana  Silva","$1,200.50",25/12/2025,“VIP”\nchen wei,  45.5,14/02/2026,null';
// The CSV tools keep their drop zone hidden behind an Open file button.
const up = async (t, f) => { await t.page.locator('.tool-body .fz input[type=file]').first().setInputFiles(t.FX(f)); await t.wait(600); };
const cell = (t, row, col) => t.page.locator(`.tool-body table.tbl tbody tr:nth-child(${row}) td:nth-child(${col + 2})`);
const th = (t, name) => t.page.locator('.tool-body table.tbl thead th', { hasText: new RegExp('^' + name + '$') }).first();
const chartData = t => t.page.evaluate(async () => { const { lib } = await import('./assets/js/ui.js'); const C = await lib.chart(); const ch = C.getChart(document.querySelector('.tool-body canvas')); return { type: ch.config.type, labels: ch.data.labels, sets: ch.data.datasets.map(d => ({ label: d.label, data: d.data })) }; });
const multi = async (t, label, values) => { await t.field(label).selectOption(values.map(v => ({ label: v }))); await t.field(label).dispatchEvent('change'); await t.wait(300); };
const stat = py('import statistics as s,json,sys;a=[2,4,4,4,5,5,7,9,13.5];import numpy as n;print(json.dumps({"mean":s.mean(a),"median":s.median(a),"sdS":s.stdev(a),"sdP":s.pstdev(a),"varS":s.variance(a),"varP":s.pvariance(a),"geo":s.geometric_mean(a),"harm":s.harmonic_mean(a),"q1":float(n.percentile(a,25)),"q3":float(n.percentile(a,75)),"p90":float(n.percentile(a,90)),"p10":float(n.percentile(a,10))}))');
const STAT_IN = '2,4,4,4,5,5,7,9,13.5';
const f4 = x => String(+x.toFixed(4));

const studio = async (t, filter) => {
  await up(t, 'data.csv'); await t.wait(400); await t.noErrors();
  let s = await t.stats(); t.eq(s.Rows, '6'); t.eq(s.Showing, '6');
  await filter(); s = await t.stats(); return s;
};
export default {
  'csv-studio': async t => {
    const s = await studio(t, async () => { await t.fill('Filter column', 'score'); await t.fill('Condition', '>'); await t.fill('Value', '80'); });
    t.eq(s.Showing, '2', 'rows with score above 80');
    await th(t, 'score').click(); await t.wait(300); t.has((await t.stats())['Sorted by'], 'score ↑');
    await cell(t, 1, 2).click(); await t.page.keyboard.press('Control+A'); await t.page.keyboard.type('Hobart'); await t.page.locator('.tool-body h1, .tool-body .note').first().click({ force: true }).catch(() => t.page.mouse.click(5, 5)); await t.wait(200);
    const c = csvRows((await t.download('Download CSV')).file);
    t.eq(JSON.stringify(c), JSON.stringify([['id', 'name', 'city', 'score', 'joined'], ['4', 'Dana Kim', 'Hobart', '88', '2024-06-11'], ['1', 'Ana Silva', 'Sydney', '92.5', '2024-01-15']]), 'filtered, sorted and edited CSV');
    const j = JSON.parse((await t.download('Download JSON')).text); t.ok(j.length === 2 && j[0].city === 'Hobart' && j[1].score === '92.5', 'JSON rows ' + JSON.stringify(j));
    const x = xlsxRows((await t.download('Download Excel')).file); t.ok(x.length === 3 && x[2][3] === 92.5 && x[1][2] === 'Hobart', 'Excel rows ' + JSON.stringify(x));
  },
  'csv-sort-filter': async t => {
    const s = await studio(t, async () => { await t.fill('Search', 'perth'); }); t.eq(s.Showing, '2', 'search for Perth');
    await t.fill('Search', ''); await t.fill('Filter column', 'score'); await t.fill('Condition', 'is empty'); await t.wait(300); t.eq((await t.stats()).Showing, '1', 'empty score');
    await t.click('Reset'); await th(t, 'name').click(); await th(t, 'name').click(); await t.wait(300);
    const c = csvRows((await t.download('Download CSV')).file); t.eq(c.slice(1).map(r => r[1]).join('|'), 'Eli Park|Dana Kim|Chen Wei|Ben Ong|Ben Ong|Ana Silva', 'sorted Z to A by name');
    await t.fill('Filter column', 'joined'); await t.fill('Condition', 'matches regex'); await t.fill('Value', '^2024-0[56]'); await t.wait(300); t.eq((await t.stats()).Showing, '2', 'regex filter on dates');
  },
  'json-studio': async t => {
    const src = JSON.parse(fs.readFileSync(t.FX('data.json'), 'utf8'));
    await t.page.locator('.tool-body input[type=file]').first().setInputFiles(t.FX('data.json')); await t.wait(500); await t.noErrors();
    t.has(await t.text(), '✓ Valid JSON', '21 values · depth 2 · 4 distinct keys');
    await t.seg('Minified'); t.eq(await t.out(), JSON.stringify(src), 'minified');
    await t.seg('Formatted'); await t.seg('4 spaces'); t.eq(await t.out(), JSON.stringify(src, null, 4), 'formatted with 4 spaces');
    await t.seg('JSONPath query'); await t.fill('JSONPath', '$[?(@.score > 80)].name'); await t.wait(500);
    t.eq(JSON.stringify(JSON.parse(await t.out())), '["Ana Silva","Dana Kim"]', 'JSONPath result');
    const d = await t.download('Download'); t.eq(JSON.stringify(JSON.parse(d.text)), '["Ana Silva","Dana Kim"]', 'download of the query result');
    await t.type('{\n  "a": 1,\n  "b": [1, 2,]\n}'); await t.wait(400); t.has(await t.text(), 'Invalid JSON', 'line 3, column 14');
  },
  'json-viewer': async t => {
    await t.page.locator('.tool-body input[type=file]').first().setInputFiles(t.FX('data.json')); await t.wait(500); await t.noErrors();
    const n = () => t.page.locator('.tool-body .json-tree details').count(); t.eq(await n(), 5, 'one branch for the list and one per record');
    await t.click('Expand all'); t.eq(await t.page.locator('.tool-body .json-tree details[open]').count(), 5, 'all open');
    const leaves = await t.page.locator('.tool-body .json-tree .leaf').allInnerTexts(); t.eq(leaves.length, 16, 'leaf values'); t.has(leaves.join('\n'), '"name": "Chen Wei"', '"score": null', '"score": 92.5');
    await t.click('Collapse all'); t.eq(await t.page.locator('.tool-body .json-tree details[open]').count(), 0, 'all closed');
  },
  'csv-analyzer': async t => {
    await up(t, 'data.csv'); await t.wait(400); await t.noErrors();
    const s = await t.stats(); t.ok(s.Rows === '6' && s['Empty cells'] === '1' && s['Duplicate rows'] === '1', JSON.stringify(s));
    const rows = await t.page.locator('.tool-body table tbody tr').allInnerTexts(); const r = Object.fromEntries(rows.map(x => [x.split('\t')[0], x.split('\t')]));
    t.eq(r.score.slice(1, 5).join(','), 'number,5,1,4', 'score column profile'); t.has(r.score[5], 'min 65.5', 'max 92.5', 'mean 80.4', 'median 78', 'sum 402');
    t.has(r.id[5], 'mean 2.83', 'median 2.5'); t.eq(r.joined[1], 'date'); t.eq(r.city[4], '4', 'unique cities'); t.has(r.city[5], 'Sydney (2)', 'Perth (2)');
  },
  'duplicate-row-finder': async t => {
    await up(t, 'data.csv'); await t.wait(400); await t.noErrors();
    let s = await t.stats(); t.ok(s['Duplicate groups'] === '1' && s['Extra copies'] === '1' && s['Unique rows'] === '5', JSON.stringify(s));
    const c = csvRows((await t.download('Download CSV')).file); t.eq(c.length, 6, 'header and five unique rows'); t.eq(c.filter(r => r[1] === 'Ben Ong').length, 1);
    for (const col of ['id', 'name', 'score', 'joined']) await t.checkbox(col, false);
    s = await t.stats(); t.ok(s['Duplicate groups'] === '2' && s['Extra copies'] === '2', 'by city only: ' + JSON.stringify(s));
    await t.type('name,team\nAna,red\n ana ,RED\nBen,blue'); await t.wait(500); s = await t.stats(); t.eq(s['Extra copies'], '1', 'case and spaces ignored');
    await t.checkbox('Ignore upper/lower case', false); s = await t.stats(); t.eq(s['Extra copies'], '0', 'case counted');
  },
  'missing-value-analyzer': async t => {
    await up(t, 'data.csv'); await t.wait(400); await t.noErrors();
    let s = await t.stats(); t.ok(s['Missing cells'] === '1' && s['Share of all cells'] === '3.3%' && s['Rows with gaps'] === '1' && s['Complete rows'] === '5', JSON.stringify(s));
    const c = csvRows((await t.download('Download CSV')).file); t.eq(c.length, 6); t.ok(!c.some(r => r[1] === 'Chen Wei'), 'row with a gap left out');
    await t.type('a,b,c\n1,NA,3\n4,5,null\n-,8,9\n10,11,12'); await t.wait(500); s = await t.stats(); t.ok(s['Missing cells'] === '3' && s['Complete rows'] === '1', 'NA, null and - count: ' + JSON.stringify(s));
  },
  'csv-cleaner': async t => {
    await t.type(MESSY); await t.wait(400);
    for (const l of ['Turn NA / null / N/A into blank cells', 'Clean numbers', 'Tidy header names', 'Standardise dates']) await t.checkbox(l, true);
    await t.fill('Text case', 'UPPERCASE'); await t.fill('Fill blank cells with', 'unknown'); await t.wait(300); await t.noErrors();
    const s = await t.stats(); t.eq(s.Rows, '4 → 3', 'duplicate row removed (the all-blank row is dropped on reading)');
    const c = csvRows((await t.download('Download CSV')).file);
    t.eq(JSON.stringify(c), JSON.stringify([['full_name', 'amount', 'joined', 'note'], ['ANA SILVA', '1200.50', '2025-12-25', '"VIP"'], ['BEN OKAFOR', '300', '2026-01-03', 'unknown'], ['CHEN WEI', '45.5', '2026-02-14', 'unknown']]), 'cleaned table');
    const x = xlsxRows((await t.download('Download Excel')).file); t.eq(x[1][1], 1200.5, 'amount is a number in Excel');
  },
  'csv-charts': async t => {
    await up(t, 'data.csv'); await t.wait(800); await t.noErrors();
    let d = await chartData(t); t.eq(d.type, 'bar'); t.eq(d.labels.join('|'), 'Ana Silva|Ben Ong|Chen Wei|Dana Kim|Eli Park'); t.eq(d.sets[0].label, 'score'); t.eq(d.sets[0].data.join(','), '92.5,156,0,88,65.5', 'score summed by name');
    await t.fill('Labels (X axis)', 'city'); await t.fill('Combine rows', 'Average by label'); await t.fill('Chart type', 'Pie'); await t.wait(500);
    d = await chartData(t); t.eq(d.type, 'pie'); t.eq(d.labels.join('|'), 'Sydney|Perth|Melbourne|Brisbane'); t.eq(d.sets[0].data.join(','), '92.5,78,88,65.5', 'average by city, blanks skipped');
    await t.fill('Combine rows', 'Count rows by label'); await t.wait(400); d = await chartData(t); t.eq(d.sets[0].data.join(','), '2,2,1,1', 'rows per city');
    const p = await t.download('Download PNG'); t.eq(p.ext, 'png'); t.ok(p.w > 300 && p.colors > 20, `chart picture ${p.w}×${p.h}, ${p.colors} colours`);
  },
  'csv-column-splitter': async t => {
    await up(t, 'data.csv'); await t.wait(400); await t.fill('Column to split', 'name'); await t.fill('Split on', ' '); await t.fill('New column names', 'first, last'); await t.wait(300); await t.noErrors();
    let c = csvRows((await t.download('Download CSV')).file); t.eq(c[0].join(','), 'id,first,last,city,score,joined'); t.eq(c[3].slice(1, 3).join(','), 'Chen,Wei');
    await t.fill('Column to split', 'joined'); await t.fill('Split on', '-'); await t.fill('New column names', ''); await t.fill('Max pieces', '2'); await t.checkbox('Keep the original column', true); await t.wait(300);
    c = csvRows((await t.download('Download CSV')).file); t.eq(c[0].slice(-3).join(','), 'joined,joined_1,joined_2'); t.eq(c[1].slice(-3).join(','), '2024-01-15,2024,01-15', 'split into two pieces at most');
  },
  'csv-column-merger': async t => {
    await up(t, 'data.csv'); await t.wait(400); await multi(t, 'Columns to merge', ['city', 'score']); await t.fill('Join with', ' / '); await t.fill('New column name', 'where'); await t.wait(300); await t.noErrors();
    let c = csvRows((await t.download('Download CSV')).file); t.eq(c[0].join(','), 'id,name,joined,where'); t.eq(c[1][3], 'Sydney / 92.5'); t.eq(c[3][3], 'Sydney', 'blank score skipped');
    await t.checkbox('Skip blank values', false); await t.checkbox('Keep the original columns', true); await t.wait(300);
    c = csvRows((await t.download('Download CSV')).file); t.eq(c[0].length, 6, 'original columns kept'); t.eq(c[3][5], 'Sydney / ');
  },
  'text-statistics-calculator': async t => {
    await t.type(STAT_IN); await t.wait(400); const s = await t.stats();
    t.ok(s.Count === '9' && +s.Mean === +f4(stat.mean) && +s.Median === stat.median && s.Mode === '4', JSON.stringify(s));
    t.near(+s['Sample standard deviation'], stat.sdS, 1e-4); t.near(+s['Population standard deviation'], stat.sdP, 1e-4); t.near(+s['Geometric mean'], stat.geo, 1e-4); t.near(+s['Harmonic mean'], stat.harm, 1e-4);
    t.eq(s['Q1 / Q3'], `${f4(stat.q1)} / ${f4(stat.q3)}`); t.eq(s['Outliers (1.5 × IQR rule)'], '13.5');
    await t.type('1,2,3,4'); await t.wait(400); t.eq((await t.stats()).Count, '4', 'commas without spaces separate numbers');
  },
  'standard-deviation-calculator': async t => {
    await t.type(STAT_IN); await t.wait(400); const s = await t.stats();
    t.near(+s['Sample SD (s)'], stat.sdS, 1e-4); t.near(+s['Population SD (σ)'], stat.sdP, 1e-4); t.near(+s['Sample variance (s²)'], stat.varS, 1e-4); t.near(+s['Population variance (σ²)'], stat.varP, 1e-4);
    t.near(+s['Standard error of mean'], stat.sdS / 3, 1e-4);
  },
  'percentile-calculator': async t => {
    await t.type(STAT_IN); await t.fill('Percentiles to show', '10, 90'); await t.fill('Find the rank of', '5'); await t.wait(400);
    const rows = await t.page.locator('.tool-body table tbody tr').allInnerTexts();
    t.eq(rows.map(r => r.replace(/\s+/g, ' ')).join('|'), `P10 ${f4(stat.p10)}|P90 ${f4(stat.p90)}`, 'percentiles match numpy (Excel PERCENTILE.INC)');
    t.has(await t.text(), '5 is at the 55.6th percentile');
  },
};
