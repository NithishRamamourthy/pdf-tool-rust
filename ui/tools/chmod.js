// Unix permissions calculator.
import { h, field, input, check, kv, statGrid, copy, btn } from '../assets/js/ui.js';

export default function mount(root) {
  const who = ['Owner', 'Group', 'Others'], what = [['Read', 4], ['Write', 2], ['Execute', 1]];
  const boxes = who.map(() => what.map(() => h('input', { type: 'checkbox' })));
  const special = [['setuid', 4], ['setgid', 2], ['sticky', 1]].map(([l, v]) => { const c = check(l); c.v = v; return c; });
  const oct = input({ value: '755', class: 'mono', style: { width: '110px' } }); const out = h('div');
  const sym = () => boxes.map((r, i) => r.map((b, j) => { const sp = special[i].input.checked; const ch = 'rwx'[j]; if (j === 2 && sp) return i === 2 ? (b.checked ? 't' : 'T') : (b.checked ? 's' : 'S'); return b.checked ? ch : '-'; }).join('')).join('');
  function fromBoxes() { const sp = special.reduce((a, c) => a + (c.input.checked ? c.v : 0), 0); const o = boxes.map(r => r.reduce((a, b, j) => a + (b.checked ? what[j][1] : 0), 0)).join(''); oct.value = (sp ? sp : '') + o; show(); }
  function fromOct() { const s = oct.value.trim(); if (!/^[0-7]{3,4}$/.test(s)) return; const d = s.padStart(4, '0').split('').map(Number); special.forEach(c => c.input.checked = !!(d[0] & c.v)); boxes.forEach((r, i) => r.forEach((b, j) => b.checked = !!(d[i + 1] & what[j][1]))); show(); }
  function show() { const s = sym(); out.replaceChildren(statGrid([['Octal', oct.value], ['Symbolic', '-' + s, 1]]), kv([['Command', `chmod ${oct.value} file`], ['Symbolic command', `chmod u=${s.slice(0, 3).replace(/-/g, '')},g=${s.slice(3, 6).replace(/-/g, '')},o=${s.slice(6).replace(/-/g, '')} file`], ['Meaning', who.map((w, i) => `${w}: ${what.filter((_, j) => boxes[i][j].checked).map(x => x[0].toLowerCase()).join(', ') || 'nothing'}`).join(' · ')]]), btn('Copy command', () => copy(`chmod ${oct.value} `), 'small')); }
  boxes.flat().forEach(b => b.addEventListener('change', fromBoxes)); special.forEach(c => c.input.addEventListener('change', fromBoxes)); oct.addEventListener('input', fromOct);
  const grid = h('div', { class: 'perm-grid' }, h('div'), what.map(w => h('b', null, w[0])), who.flatMap((w, i) => [h('b', null, w), ...boxes[i].map(b => h('label', null, b))]));
  const presets = h('div', { class: 'chips' }, [['644', 'Files'], ['755', 'Scripts & folders'], ['600', 'Private key'], ['700', 'Private folder'], ['775', 'Shared group'], ['777', 'Everyone (avoid)'], ['1777', '/tmp style']].map(([o, l]) => h('button', { class: 'chip', type: 'button', onclick: () => { oct.value = o; fromOct(); } }, `${o} · ${l}`)));
  root.append(presets, h('div', { class: 'row' }, field('Octal', oct)), grid, h('div', { class: 'row' }, special), out);
  fromOct();
}
