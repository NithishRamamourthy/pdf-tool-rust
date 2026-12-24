// Compare two texts (cfg.mode: 'text' | 'code' | 'markdown' | 'json').
import { h, textarea, field, seg, check, lib, escapeHTML, debounce, fileZone, btn, err, table } from '../assets/js/ui.js';

const SAMPLES = {
  text: ['The quick brown fox jumps over the lazy dog.\nIt was a sunny day.\nEveryone was happy.', 'The quick red fox jumped over the lazy dog.\nIt was a sunny day.\nMost people were happy.\nThe end.'],
  markdown: ['# Plan\n\n- Ship on Friday\n- Write docs', '# Plan\n\n- Ship on Monday\n- Write docs\n- Tell the team'],
  json: ['{"name":"Offgrid","version":1,"tags":["local","fast"],"owner":{"city":"Sydney"}}', '{"name":"Offgrid","version":2,"tags":["local","private"],"owner":{"city":"Sydney","country":"AU"}}'],
};
function sortKeys(v) { return Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])])) : v; }
function jsonChanges(a, b, path = '$', out = []) {
  if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b) || a === null || b === null || typeof a !== 'object') {
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push([a === undefined ? 'Added' : b === undefined ? 'Removed' : 'Changed', path, a === undefined ? '' : JSON.stringify(a), b === undefined ? '' : JSON.stringify(b)]);
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) jsonChanges(a[k], b[k], Array.isArray(a) ? `${path}[${k}]` : `${path}.${k}`, out);
  return out;
}

export default async function mount(root, ctx) {
  const mode = ctx.cfg.mode || 'text';
  const Diff = await lib.diff();
  const [sa, sb] = SAMPLES[mode] || SAMPLES.text;
  const A = textarea({ value: sa }), B = textarea({ value: sb });
  const gran = seg([['lines', 'Lines'], ['words', 'Words'], ['chars', 'Characters']], mode === 'text' ? 'words' : 'lines', () => run());
  const ws = check('Ignore whitespace', false, () => run()), ci = check('Ignore case', false, () => run());
  const view = mode === 'markdown' ? seg([['source', 'Source'], ['rendered', 'Rendered']], 'source', () => run()) : null;
  const out = h('div'), stats = h('div', { class: 'row note' });
  const loadInto = ta => fileZone({ accept: '', onFiles: async ([f]) => { ta.value = await f.text(); run(); } });
  const fa = loadInto(A), fb = loadInto(B); fa.style.display = fb.style.display = 'none';
  async function run() {
    let a = A.value, b = B.value; out.replaceChildren(); stats.replaceChildren();
    try {
      if (mode === 'json') {
        const ja = JSON.parse(a), jb = JSON.parse(b);
        const changes = jsonChanges(ja, jb);
        a = JSON.stringify(sortKeys(ja), null, 2); b = JSON.stringify(sortKeys(jb), null, 2);
        stats.append(`${changes.length} difference${changes.length === 1 ? '' : 's'} by path`);
        out.append(changes.length ? table(['Change', 'Path', 'Left', 'Right'], changes) : h('div', { class: 'ok' }, 'Both JSON documents hold the same data.'), h('h3', { style: { margin: '16px 0 8px' } }, 'Line view (keys sorted)'));
      }
      if (view?.value === 'rendered') { const m = await lib.marked(); a = m.parse(a).replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' '); b = m.parse(b).replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' '); }
      if (ci.input.checked) { a = a.toLowerCase(); b = b.toLowerCase(); }
      const g = mode === 'json' ? 'lines' : gran.value;
      if (g === 'lines') { if (a && !a.endsWith('\n')) a += '\n'; if (b && !b.endsWith('\n')) b += '\n'; }
      const parts = g === 'lines' ? Diff.diffLines(a, b, { ignoreWhitespace: ws.input.checked }) : g === 'words' ? (ws.input.checked ? Diff.diffWords(a, b) : Diff.diffWordsWithSpace(a, b)) : Diff.diffChars(a, b);
      let add = 0, del = 0;
      const pre = h('pre', { class: 'out-pre', style: { maxHeight: '600px' } });
      if (g === 'lines') {
        for (const p of parts) {
          const ls = p.value.replace(/\n$/, '').split('\n');
          for (const l of ls) { const cls = p.added ? 'diff-ins' : p.removed ? 'diff-del' : ''; if (p.added) add++; if (p.removed) del++; pre.append(h('div', { class: cls, style: { textDecoration: 'none' } }, (p.added ? '+ ' : p.removed ? '− ' : '  ') + l)); }
        }
      } else {
        pre.innerHTML = parts.map(p => { if (p.added) add++; if (p.removed) del++; const v = escapeHTML(p.value); return p.added ? `<ins class="diff-ins" style="text-decoration:none">${v}</ins>` : p.removed ? `<del class="diff-del">${v}</del>` : v; }).join('');
      }
      stats.append(h('span', { class: 'badge good' }, `+${add} added`), h('span', { class: 'badge bad' }, `−${del} removed`), add + del === 0 ? h('span', { class: 'ok' }, 'No differences') : '');
      out.append(pre);
    } catch (e) { out.replaceChildren(err(mode === 'json' ? 'JSON error: ' + e.message : e)); }
  }
  const d = debounce(run, 200); A.addEventListener('input', d); B.addEventListener('input', d);
  root.append(h('div', { class: 'cols' }, field('Original', A), field('Changed', B)),
    h('div', { class: 'row center' }, mode !== 'json' ? gran : null, view, ws, ci, btn('Open left file', () => fa.open(), 'small'), btn('Open right file', () => fb.open(), 'small'), btn('Swap', () => { [A.value, B.value] = [B.value, A.value]; run(); }, 'small ghost')),
    stats, out, fa, fb);
  if (ctx.files?.length >= 2) { A.value = await ctx.files[0].text(); B.value = await ctx.files[1].text(); }
  run();
}
