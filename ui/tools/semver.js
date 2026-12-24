// Semantic versioning: parse, bump, compare and range check.
import { h, field, input, kv, table, err, statGrid } from '../assets/js/ui.js';

const RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
export function parse(v) { const m = String(v).trim().match(RE); if (!m) return null; return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.') : [], build: m[5] || '' }; }
const str = p => `${p.major}.${p.minor}.${p.patch}${p.pre.length ? '-' + p.pre.join('.') : ''}`;
export function cmp(a, b) {
  for (const k of ['major', 'minor', 'patch']) if (a[k] !== b[k]) return a[k] > b[k] ? 1 : -1;
  if (!a.pre.length && b.pre.length) return 1; if (a.pre.length && !b.pre.length) return -1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) { const x = a.pre[i], y = b.pre[i]; if (x === undefined) return -1; if (y === undefined) return 1; if (x === y) continue; const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y); if (nx && ny) return +x > +y ? 1 : -1; if (nx) return -1; if (ny) return 1; return x > y ? 1 : -1; }
  return 0;
}
function bump(p, kind, id = 'beta') {
  const q = { ...p, pre: [...p.pre] };
  if (kind === 'major') return { ...q, major: q.major + (q.minor || q.patch || !q.pre.length ? 1 : 0), minor: 0, patch: 0, pre: [] };
  if (kind === 'minor') return { ...q, minor: q.minor + (q.patch || !q.pre.length ? 1 : 0), patch: 0, pre: [] };
  if (kind === 'patch') return { ...q, patch: q.patch + (q.pre.length ? 0 : 1), pre: [] };
  if (kind === 'pre') { if (q.pre[0] === id && /^\d+$/.test(q.pre.at(-1))) { q.pre[q.pre.length - 1] = String(+q.pre.at(-1) + 1); return q; } return { ...q, patch: q.pre.length ? q.patch : q.patch + 1, pre: [id, '0'] }; }
}
function comparators(range) {
  return range.split('||').map(set => set.trim().replace(/\s+-\s+/g, '-HYPHEN-').split(/\s+/).filter(Boolean).flatMap(tok => {
    if (tok.includes('-HYPHEN-')) { const [a, b] = tok.split('-HYPHEN-'); return [['>=', full(a)], ['<=', full(b)]]; }
    const m = tok.match(/^(\^|~|>=|<=|>|<|=)?v?(.*)$/); const op = m[1] || ''; const v = m[2];
    if (v === '*' || v === 'x' || v === '') return [['>=', parse('0.0.0')]];
    const parts = v.split('-')[0].split('.'); const wild = parts.length < 3 || parts.some(x => /^[x*]$/i.test(x));
    const nums = parts.map(x => /^[x*]$/i.test(x) ? null : +x); const [M, mi, pa] = [nums[0], nums[1] ?? null, nums[2] ?? null];
    const P = (a, b, c, pre = []) => ({ major: a, minor: b, patch: c, pre, build: '' });
    if (wild && !op) { if (mi == null) return [['>=', P(M, 0, 0)], ['<', P(M + 1, 0, 0)]]; return [['>=', P(M, mi, 0)], ['<', P(M, mi + 1, 0)]]; }
    const base = parse(v) || P(M, mi ?? 0, pa ?? 0);
    if (op === '^') { const up = base.major ? P(base.major + 1, 0, 0) : base.minor ? P(0, base.minor + 1, 0) : P(0, 0, base.patch + 1); return [['>=', base], ['<', up]]; }
    if (op === '~') return [['>=', base], ['<', P(base.major, base.minor + 1, 0)]];
    return [[op || '=', base]];
  }));
}
const full = v => parse(v) || parse(v.split('.').concat(['0', '0']).slice(0, 3).join('.'));
export function satisfies(v, range) { const p = parse(v); if (!p) return false;
  return comparators(range).some(set => set.every(([op, b]) => { const c = cmp(p, b); return op === '>=' ? c >= 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : op === '<' ? c < 0 : c === 0; }) && (!p.pre.length || set.some(([, b]) => b.pre.length && b.major === p.major && b.minor === p.minor && b.patch === p.patch))); }

export default function mount(root, ctx) {
  if (ctx.cfg.mode === 'parse') {
    const v = input({ value: '2.4.1-rc.3+build.2026' }); const out = h('div');
    const run = () => { const p = parse(v.value); out.replaceChildren(p ? h('div', { class: 'stack' }, statGrid([['Major', p.major], ['Minor', p.minor], ['Patch', p.patch]]), kv([['Pre-release', p.pre.join('.') || 'none'], ['Build metadata', p.build || 'none'], ['Stable release', !p.pre.length && p.major > 0 ? 'Yes' : p.major === 0 ? 'No (0.x is initial development)' : 'No (pre-release)'], ['Normalised', str(p) + (p.build ? '+' + p.build : '')]])) : err('Not a valid semantic version (MAJOR.MINOR.PATCH).')); };
    v.addEventListener('input', run); root.append(field('Version', v), out); return run();
  }
  const v = input({ value: '1.4.2' }); const bumpOut = h('div');
  const a = input({ value: '1.10.0' }), b = input({ value: '1.9.3' }); const cmpOut = h('div');
  const rv = input({ value: '1.4.2' }), rr = input({ value: '^1.2.0 || >=2.0.0 <2.5.0' }); const rOut = h('div');
  const run = () => {
    const p = parse(v.value);
    bumpOut.replaceChildren(p ? table(['Bump', 'New version'], [['Patch (bug fixes)', str(bump(p, 'patch'))], ['Minor (new features)', str(bump(p, 'minor'))], ['Major (breaking)', str(bump(p, 'major'))], ['Pre-release', str(bump(p, 'pre'))]]) : err('Not a valid version.'));
    const pa = parse(a.value), pb = parse(b.value);
    cmpOut.replaceChildren(pa && pb ? h('div', { class: 'big-out' }, `${str(pa)} ${['<', '=', '>'][cmp(pa, pb) + 1]} ${str(pb)}`) : err('Enter two valid versions.'));
    try { rOut.replaceChildren(h('div', { class: 'big-out' }, satisfies(rv.value, rr.value) ? `✓ ${rv.value} matches ${rr.value}` : `✗ ${rv.value} does not match ${rr.value}`)); } catch (e) { rOut.replaceChildren(err(e)); }
  };
  [v, a, b, rv, rr].forEach(x => x.addEventListener('input', run));
  root.append(h('h3', null, 'Bump'), field('Current version', v), bumpOut, h('h3', null, 'Compare'), h('div', { class: 'row' }, field('Version A', a), field('Version B', b)), cmpOut,
    h('h3', null, 'Range check'), h('div', { class: 'row' }, field('Version', rv), field('Range (npm style: ^ ~ > < >= <= - ||)', rr)), rOut);
  run();
}
