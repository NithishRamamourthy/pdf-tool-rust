// JSON studio: format, minify, validate, explore as a tree and query with JSONPath. cfg.mode 'viewer' opens on the tree.
import { h, field, textarea, btn, seg, outBox, err, statGrid, copy, download, debounce, lib, input, escapeHTML } from '../assets/js/ui.js';

export const SAMPLE_JSON = '{"store":{"name":"Offgrid Books","open":true,"rating":4.7,"address":{"city":"Sydney","postcode":"2000"},"books":[{"title":"Local First","author":"A. Rivera","price":29.99,"tags":["software","offline"]},{"title":"Quiet Tools","author":"M. Chen","price":18.5,"tags":["design"]},{"title":"Paper Maps","author":null,"price":12,"tags":[]}]}}';
export function tree(v, key, depth = 0) {
  const k = key != null ? h('span', null, h('span', { class: 'k' }, JSON.stringify(key)), ': ') : null;
  if (v && typeof v === 'object') {
    const arr = Array.isArray(v); const ents = Object.entries(v);
    const d = h('details', { open: depth < 2 }, h('summary', null, k, arr ? '[' : '{', h('span', { class: 'meta' }, ` ${ents.length} ${arr ? 'item' : 'key'}${ents.length === 1 ? '' : 's'} `), arr ? ']' : '}'));
    ents.forEach(([kk, vv]) => d.append(tree(vv, arr ? +kk : kk, depth + 1)));
    return d;
  }
  const cls = v === null ? 'z' : typeof v === 'string' ? 's' : typeof v === 'number' ? 'n' : 'b';
  return h('div', { class: 'leaf' }, k, h('span', { class: cls }, JSON.stringify(v)));
}
// Where a JSON text first goes wrong. Browsers word parse errors differently and newer ones give no
// position, so this small scanner finds it the same way everywhere.
export function errorAt(t) {
  let i = 0; const ws = () => { while (' \t\n\r'.includes(t[i]) && i < t.length) i++; };
  const fail = () => { throw i; };
  const value = () => {
    ws(); const c = t[i];
    if (c === '{') { i++; ws(); if (t[i] === '}') { i++; return; } for (;;) { ws(); if (t[i] !== '"') fail(); str(); ws(); if (t[i] !== ':') fail(); i++; value(); ws(); if (t[i] === ',') { i++; continue; } if (t[i] === '}') { i++; return; } fail(); } }
    if (c === '[') { i++; ws(); if (t[i] === ']') { i++; return; } for (;;) { value(); ws(); if (t[i] === ',') { i++; continue; } if (t[i] === ']') { i++; return; } fail(); } }
    if (c === '"') return str();
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?/.exec(t.slice(i)) || /^(true|false|null)/.exec(t.slice(i)); if (!m) fail(); i += m[0].length;
  };
  const str = () => { i++; while (i < t.length) { const c = t[i]; if (c === '"') { i++; return; } if (c === '\\') { if (!/^(["\\/bfnrt]|u[0-9a-fA-F]{4})/.test(t.slice(i + 1))) { i++; fail(); } i += t[i + 1] === 'u' ? 6 : 2; continue; } if (c < ' ') fail(); i++; } fail(); };
  try { value(); ws(); if (i < t.length) fail(); return -1; } catch (p) { if (typeof p !== 'number') throw p; return p; }
}
export function locate(text, e) {
  const m = String(e.message).match(/position (\d+)/); const pos = m ? +m[1] : errorAt(text);
  const msg = String(e.message).replace(/ in JSON at position \d+.*$/, '').replace(/, ".*" is not valid JSON$/s, '');
  if (pos < 0) return e.message;
  const before = text.slice(0, pos); const line = before.split('\n').length; const col = pos - before.lastIndexOf('\n');
  return `${msg} at line ${line}, column ${col}.\n${text.split('\n')[line - 1]}\n${' '.repeat(Math.max(0, col - 1))}^`;
}
function stats(v) { let n = 0, depth = 0, keys = new Set(); const walk = (x, d) => { n++; depth = Math.max(depth, d); if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) { if (!Array.isArray(x)) keys.add(k); walk(y, d + 1); } }; walk(v, 0); return { n, depth, keys: keys.size }; }
export default async function mount(root, ctx) {
  const ta = textarea({ value: SAMPLE_JSON, class: 'mono' }); ta.style.minHeight = '220px';
  const view = seg([['tree', 'Tree'], ['pretty', 'Formatted'], ['min', 'Minified'], ['query', 'JSONPath query']], ctx.cfg.mode === 'viewer' ? 'tree' : 'pretty', () => run());
  const indent = seg([['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tab']], '2', () => run());
  const path = input({ value: '$.store.books[?(@.price < 20)].title', class: 'mono', style: { minWidth: '320px' } });
  const out = h('div'); const info = h('div'); const qRow = h('div', { class: 'row' }, field('JSONPath', path), h('span', { class: 'note' }, 'e.g. $..author · $.store.books[0] · $..books[?(@.price>20)]'));
  let last = '';
  async function run() {
    qRow.hidden = view.value !== 'query'; let v;
    try { v = JSON.parse(ta.value); } catch (e) { info.replaceChildren(h('span', { class: 'badge bad' }, 'Invalid JSON')); out.replaceChildren(h('pre', { class: 'err' }, locate(ta.value, e))); return; }
    const s = stats(v); info.replaceChildren(h('div', { class: 'row' }, h('span', { class: 'badge ok' }, '✓ Valid JSON'), h('span', { class: 'note' }, `${s.n} values · depth ${s.depth} · ${s.keys} distinct keys · ${new Blob([ta.value]).size} bytes → ${new Blob([JSON.stringify(v)]).size} minified`)));
    const ind = indent.value === 'tab' ? '\t' : +indent.value;
    if (view.value === 'tree') out.replaceChildren(h('div', { class: 'row' }, btn('Expand all', () => out.querySelectorAll('details').forEach(d => d.open = true), 'small'), btn('Collapse all', () => out.querySelectorAll('details').forEach(d => d.open = false), 'small')), h('div', { class: 'json-tree' }, tree(v)));
    else if (view.value === 'query') { const JP = await lib.jsonpath(); let r; try { r = JP({ path: path.value, json: v }); last = JSON.stringify(r, null, ind); out.replaceChildren(h('div', { class: 'note' }, `${r.length} result${r.length === 1 ? '' : 's'}`), outBox(last)); } catch (e) { out.replaceChildren(err('Query error: ' + e.message)); } }
    else { last = view.value === 'min' ? JSON.stringify(v) : JSON.stringify(v, null, ind); out.replaceChildren(outBox(last)); }
  }
  const deb = debounce(run, 200); ta.addEventListener('input', deb); path.addEventListener('input', deb);
  const fz = h('input', { type: 'file', accept: '.json,application/json,.txt', hidden: true, onchange: async () => { ta.value = await fz.files[0].text(); run(); } });
  root.append(field('JSON', ta), h('div', { class: 'row' }, btn('Open file', () => fz.click(), 'small'), btn('Format in place', () => { try { ta.value = JSON.stringify(JSON.parse(ta.value), null, indent.value === 'tab' ? '\t' : +indent.value); run(); } catch { } }, 'small'), btn('Download', () => download(last || ta.value, 'data.json', 'application/json'), 'small'), btn('Copy result', () => copy(last || ta.value), 'small'), fz),
    info, h('div', { class: 'row' }, view, indent), qRow, out);
  if (ctx.files?.[0]) { ta.value = await ctx.files[0].text(); }
  run();
}
