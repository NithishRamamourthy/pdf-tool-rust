// Descriptive statistics from a list of numbers (cfg.mode: all | stdev | percentile).
import { h, field, textarea, statGrid, kv, table, input, seg, fmtNum, debounce } from '../assets/js/ui.js';

// A comma always separates numbers ("1,2,3" is three numbers); use a dot for decimals.
export const nums = s => (s.match(/[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number);
export const sum = a => a.reduce((x, y) => x + y, 0);
export const mean = a => sum(a) / a.length;
export function quantile(sorted, p) { if (!sorted.length) return NaN; const i = (sorted.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); }
export function describe(a) {
  const n = a.length, s = [...a].sort((x, y) => x - y), m = mean(a);
  const ss = sum(a.map(x => (x - m) ** 2)); const vp = ss / n, vs = n > 1 ? ss / (n - 1) : NaN;
  const cnt = new Map(); a.forEach(x => cnt.set(x, (cnt.get(x) || 0) + 1)); const top = Math.max(...cnt.values()); const modes = top > 1 ? [...cnt].filter(([, c]) => c === top).map(([v]) => v) : [];
  const q1 = quantile(s, .25), q3 = quantile(s, .75);
  const sd = Math.sqrt(vs); const skew = n > 2 ? (n / ((n - 1) * (n - 2))) * sum(a.map(x => ((x - m) / sd) ** 3)) : NaN;
  return { n, sum: sum(a), mean: m, median: quantile(s, .5), modes, min: s[0], max: s[n - 1], range: s[n - 1] - s[0], q1, q3, iqr: q3 - q1, varP: vp, varS: vs, sdP: Math.sqrt(vp), sdS: sd, se: sd / Math.sqrt(n), cv: sd / m * 100, skew, geo: a.every(x => x > 0) ? Math.exp(mean(a.map(Math.log))) : NaN, harm: a.every(x => x > 0) ? n / sum(a.map(x => 1 / x)) : NaN, outliers: a.filter(x => x < q1 - 1.5 * (q3 - q1) || x > q3 + 1.5 * (q3 - q1)), sorted: s };
}
export default function mount(root, ctx) {
  const mode = ctx.cfg.mode || 'all';
  const ta = textarea({ value: '12, 15, 11, 18, 21, 15, 9, 30, 14, 16, 15, 13' }); ta.style.minHeight = '110px';
  const pIn = input({ value: '25, 50, 75, 90, 95, 99' }); const val = input({ placeholder: 'optional: a value to rank' });
  const out = h('div', { class: 'stack' });
  function run() {
    const a = nums(ta.value); if (!a.length) return out.replaceChildren(h('div', { class: 'note' }, 'Enter some numbers, separated by commas, spaces or new lines.'));
    const d = describe(a); const f = x => fmtNum(x, 4);
    if (mode === 'stdev') return out.replaceChildren(statGrid([['Sample SD (s)', f(d.sdS)], ['Population SD (σ)', f(d.sdP)], ['Mean', f(d.mean)], ['Count', d.n]]), kv([['Sample variance (s²)', f(d.varS)], ['Population variance (σ²)', f(d.varP)], ['Standard error of mean', f(d.se)], ['Coefficient of variation', fmtNum(d.cv, 2) + '%'], ['Sum of squared deviations', f(d.varP * d.n)]]), h('div', { class: 'note' }, 'Use the sample figure when your numbers are a sample of a bigger group; use the population figure when they are the whole group.'));
    if (mode === 'percentile') {
      const ps = nums(pIn.value).filter(p => p >= 0 && p <= 100);
      const rows = ps.map(p => [`P${p}`, f(quantile(d.sorted, p / 100))]);
      const extra = []; if (val.value.trim() !== '' && !isNaN(+val.value)) { const v = +val.value; const below = a.filter(x => x < v).length, eq = a.filter(x => x === v).length; extra.push(h('div', { class: 'big-out' }, `${v} is at the ${fmtNum((below + 0.5 * eq) / a.length * 100, 1)}th percentile`)); }
      return out.replaceChildren(...extra, table(['Percentile', 'Value'], rows, { numeric: [1] }), kv([['Quartiles (Q1 / Q2 / Q3)', `${f(d.q1)} / ${f(d.median)} / ${f(d.q3)}`], ['Interquartile range', f(d.iqr)], ['Count', d.n]]), h('div', { class: 'note' }, 'Uses linear interpolation between values (the same method as Excel PERCENTILE.INC).'));
    }
    out.replaceChildren(statGrid([['Count', d.n], ['Mean', f(d.mean)], ['Median', f(d.median)], ['Mode', d.modes.length ? d.modes.slice(0, 4).join(', ') : 'none']]),
      kv([['Sum', f(d.sum)], ['Minimum', f(d.min)], ['Maximum', f(d.max)], ['Range', f(d.range)], ['Q1 / Q3', `${f(d.q1)} / ${f(d.q3)}`], ['Interquartile range', f(d.iqr)], ['Sample standard deviation', f(d.sdS)], ['Population standard deviation', f(d.sdP)], ['Sample variance', f(d.varS)], ['Standard error', f(d.se)], ['Coefficient of variation', fmtNum(d.cv, 2) + '%'], ['Skewness', f(d.skew)], ['Geometric mean', f(d.geo)], ['Harmonic mean', f(d.harm)], ['Outliers (1.5 × IQR rule)', d.outliers.join(', ') || 'none'], ['Sorted', d.sorted.join(', ')]]));
  }
  const deb = debounce(run, 150); [ta, pIn, val].forEach(x => x.addEventListener('input', deb));
  root.append(field('Numbers', ta), mode === 'percentile' ? h('div', { class: 'row' }, field('Percentiles to show', pIn), field('Find the rank of', val)) : null, out);
  if (ctx.files?.[0]) ctx.files[0].text().then(t => { ta.value = t; run(); }); else run();
}
