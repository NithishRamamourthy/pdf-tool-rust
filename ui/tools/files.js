// File tools: inspect, detect type, sizes, batch rename, duplicates, compare, folders, hex, hashes and archives.
import { h, field, btn, select, check, input, num, table, statGrid, err, spinner, fileZone, fileRow, download, zipBlob, toast, copy, fmtBytes, extOf, baseName, lib, hex, debounce, escapeHTML, progressBar, textarea } from '../assets/js/ui.js';
import { detect, extMatches, entropy } from '../assets/js/magic.js';
import { digest, ALGOS, crc32, md5 } from '../assets/js/hashlib.js';

const MODES = { inspect, type: typeMode, size: sizeMode, rename, dupes, compare, folder, hex: hexMode, hash: hashMode, zipx, zipc, browse };
export default function mount(root, ctx) { return MODES[ctx.cfg.mode || 'inspect'](root, ctx); }

const head = async (f, n = 65536) => new Uint8Array(await f.slice(0, n).arrayBuffer());
const pathOf = f => f.webkitRelativePath || f._path || f.name;
const when = ms => ms ? new Date(ms).toLocaleString() : '—';
const hexDump = (b, base = 0, rows = 8) => { const out = []; for (let r = 0; r < Math.min(rows, Math.ceil(b.length / 16)); r++) { const row = b.subarray(r * 16, r * 16 + 16); out.push((base + r * 16).toString(16).padStart(8, '0') + '  ' + [...row].map(x => x.toString(16).padStart(2, '0')).join(' ').padEnd(48) + '  ' + [...row].map(x => x >= 32 && x < 127 ? String.fromCharCode(x) : '.').join('')); } return out.join('\n'); };

// Hash a file in pieces where we can (CRC32 and MD5 need the whole buffer; files are read once).
async function hashFile(f, algos, onProgress) { const buf = new Uint8Array(await f.arrayBuffer()); const out = {}; let i = 0; for (const a of algos) { out[a] = a === 'CRC32' ? crc32(buf) : hex(await digest(a, buf)); onProgress && onProgress(++i / algos.length); } return out; }

// ---------- Inspect ----------
function inspect(root) {
  const out = h('div');
  const zone = fileZone({ multiple: true, label: 'Choose files to inspect', sub: 'Nothing is uploaded: files are read in this browser.', onFiles: async fs => {
    out.replaceChildren(spinner('Reading…'));
    const cards = [];
    for (const f of fs) {
      const b = await head(f, 1 << 20); const d = detect(b); const ext = extOf(f.name); const m = extMatches(ext, d); const ent = entropy(b);
      const sha = f.size <= 512 << 20 ? hex(await digest('SHA-256', new Uint8Array(await f.arrayBuffer()))) : 'File over 512 MB: use File Hash.';
      let extra = [];
      if (d.mime.startsWith('image/') && d.ext !== 'psd' && d.ext !== 'heic') { try { const bm = await createImageBitmap(f); extra.push(['Dimensions', `${bm.width} × ${bm.height} px`]); bm.close(); } catch (e) { } }
      if (/^(audio|video)\//.test(d.mime)) { const el = document.createElement(d.mime.startsWith('video') ? 'video' : 'audio'); el.preload = 'metadata'; el.src = URL.createObjectURL(f); const dur = await new Promise(r => { el.onloadedmetadata = () => r(el.duration); el.onerror = () => r(null); setTimeout(() => r(null), 4000); }); if (dur && isFinite(dur)) extra.push(['Duration', dur.toFixed(2) + ' s']); if (el.videoWidth) extra.push(['Video size', `${el.videoWidth} × ${el.videoHeight}`]); URL.revokeObjectURL(el.src); }
      if (d.how === 'content') { const txt = new TextDecoder().decode(b); extra.push(['Lines', (txt.match(/\n/g) || []).length + 1 + (f.size > b.length ? '+ (first 1 MB)' : '')], ['Line endings', /\r\n/.test(txt) ? 'Windows (CRLF)' : /\r/.test(txt) ? 'Old Mac (CR)' : 'Unix (LF)'], ['Byte order mark', txt.charCodeAt(0) === 0xfeff ? 'Yes' : 'No']); }
      cards.push(h('div', { class: 'panel stack' }, h('h3', null, f.name),
        table(['Property', 'Value'], [
          ['Size', `${fmtBytes(f.size)} (${f.size.toLocaleString()} bytes)`],
          ['Detected type', `${d.name}${d.ext ? ' (.' + d.ext + ')' : ''}`],
          ['How it was detected', d.how === 'signature' ? 'File signature (magic bytes)' : d.how === 'content' ? 'Looks like text' : 'Not recognised'],
          ['MIME type (detected)', d.mime], ['MIME type (browser says)', f.type || '—'],
          ['Extension', ext ? '.' + ext : 'none'],
          ['Extension matches content', m == null ? 'Cannot tell' : m ? 'Yes' : h('b', { class: 'loss' }, `No: the content looks like .${d.ext}`)],
          ['Last modified', when(f.lastModified)],
          ['Entropy', `${ent.toFixed(3)} bits per byte ${ent > 7.9 ? '(compressed or encrypted)' : ent < 5 ? '(text or simple data)' : ''}`],
          ...extra, ['SHA-256', h('code', { class: 'mono wrap' }, sha)]]),
        h('details', null, h('summary', null, 'First 128 bytes'), h('pre', { class: 'mono small' }, hexDump(b)))));
    }
    out.replaceChildren(...cards);
  } });
  root.append(zone, out);
}

// ---------- File type detector ----------
function typeMode(root) {
  const out = h('div'); let rows = [];
  const zone = fileZone({ multiple: true, label: 'Choose files', sub: 'Checks the real type from the bytes, not the name', onFiles: async fs => {
    out.replaceChildren(spinner());
    rows = [];
    for (const f of fs) { const d = detect(await head(f)); const m = extMatches(extOf(f.name), d); rows.push({ name: f.name, size: f.size, d, m }); }
    const bad = rows.filter(r => r.m === false).length;
    out.replaceChildren(statGrid([['Files', rows.length], ['Extension mismatches', bad]]),
      table(['File', 'Real type', 'MIME', 'Ext OK?'], rows.map(r => [r.name, r.d.name, h('code', null, r.d.mime), r.m == null ? '?' : r.m ? 'Yes' : h('b', { class: 'loss' }, 'No → .' + r.d.ext)])),
      h('div', { class: 'row' }, btn('Download report (CSV)', () => download('file,real type,mime,suggested extension,extension ok\n' + rows.map(r => [r.name, r.d.name, r.d.mime, r.d.ext, r.m == null ? '' : r.m].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'), 'file-types.csv', 'text/csv'))));
  } });
  root.append(zone, out, h('div', { class: 'note' }, 'Recognises about 70 formats: images, documents, archives, audio, video, fonts, programs and common text formats.'));
}

// ---------- Size analyzer ----------
function sizeMode(root) {
  const out = h('div');
  const show = fs => {
    const total = fs.reduce((a, f) => a + f.size, 0); const byExt = {};
    for (const f of fs) { const e = extOf(f.name) || '(none)'; (byExt[e] ||= { n: 0, s: 0 }); byExt[e].n++; byExt[e].s += f.size; }
    const exts = Object.entries(byExt).sort((a, b) => b[1].s - a[1].s);
    const big = [...fs].sort((a, b) => b.size - a.size).slice(0, 25);
    const buckets = [['Under 10 KB', 0, 1e4], ['10–100 KB', 1e4, 1e5], ['100 KB–1 MB', 1e5, 1e6], ['1–10 MB', 1e6, 1e7], ['10–100 MB', 1e7, 1e8], ['Over 100 MB', 1e8, Infinity]];
    const bar = (v, max) => h('div', { class: 'bar' }, h('i', { style: { width: (max ? v / max * 100 : 0) + '%' } }));
    out.replaceChildren(statGrid([['Files', fs.length.toLocaleString()], ['Total size', fmtBytes(total)], ['Average', fmtBytes(fs.length ? total / fs.length : 0)], ['Largest', fmtBytes(big[0]?.size || 0)]]),
      h('h3', null, 'By file type'), table(['Type', 'Files', 'Size', 'Share', ''], exts.map(([e, v]) => ['.' + e, v.n, fmtBytes(v.s), (v.s / total * 100 || 0).toFixed(1) + '%', bar(v.s, exts[0][1].s)])),
      h('h3', null, 'By size'), table(['Range', 'Files'], buckets.map(([l, a, b]) => [l, fs.filter(f => f.size >= a && f.size < b).length])),
      h('h3', null, 'Largest files'), table(['File', 'Size'], big.map(f => [pathOf(f), fmtBytes(f.size)])));
  };
  root.append(h('div', { class: 'row' }, fileZone({ multiple: true, label: 'Choose files', onFiles: show }), fileZone({ directory: true, label: 'Choose a folder', sub: 'Every file inside, with subfolders', onFiles: show })), out);
}

// ---------- Batch rename ----------
function rename(root) {
  let files = [];
  const pat = input({ value: '{name}', placeholder: '{name} {n} {ext} {date} {size}' });
  const find = input({ placeholder: 'Find (optional)' }); const repl = input({ placeholder: 'Replace with' }); const rx = check('Use a regular expression');
  const kase = select([['', 'Keep case'], ['lower', 'lowercase'], ['upper', 'UPPERCASE'], ['title', 'Title Case'], ['kebab', 'kebab-case'], ['snake', 'snake_case']], '');
  const start = num(1, { min: 0, style: { width: '80px' } }); const pad = num(2, { min: 1, max: 8, style: { width: '70px' } });
  const sort = select([['orig', 'Order chosen'], ['name', 'Name'], ['date', 'Date modified'], ['size', 'Size']], 'name');
  const list = h('div'); const go = btn('Download renamed files (ZIP)', async () => { if (!files.length) return; go.disabled = true; download(await zipBlob(names().map((n, i) => ({ name: n, data: ordered()[i] }))), 'renamed-files.zip'); go.disabled = false; }, 'primary');
  const ordered = () => { const a = [...files]; const s = sort.value; if (s === 'name') a.sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true })); if (s === 'date') a.sort((x, y) => x.lastModified - y.lastModified); if (s === 'size') a.sort((x, y) => x.size - y.size); return a; };
  const tcase = (s, k) => k === 'lower' ? s.toLowerCase() : k === 'upper' ? s.toUpperCase() : k === 'title' ? s.toLowerCase().replace(/(^|[\s_-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : k === 'kebab' ? s.trim().toLowerCase().replace(/[\s_]+/g, '-') : k === 'snake' ? s.trim().toLowerCase().replace(/[\s-]+/g, '_') : s;
  function names() {
    return ordered().map((f, i) => {
      let base = baseName(f.name); const ext = extOf(f.name);
      if (find.value) { try { base = rx.input.checked ? base.replace(new RegExp(find.value, 'g'), repl.value) : base.split(find.value).join(repl.value); } catch (e) { } }
      const d = new Date(f.lastModified); const date = d.toISOString().slice(0, 10);
      let n = pat.value.replace(/\{name\}/g, base).replace(/\{n\}/g, String(+start.value + i).padStart(+pad.value, '0')).replace(/\{ext\}/g, ext).replace(/\{date\}/g, date).replace(/\{time\}/g, d.toTimeString().slice(0, 8).replace(/:/g, '-')).replace(/\{size\}/g, Math.round(f.size / 1024) + 'KB').replace(/\{parent\}/g, (pathOf(f).split('/').slice(-2, -1)[0] || ''));
      n = tcase(n, kase.value).replace(/[\\/:*?"<>|]/g, '_');
      return n + (ext && !/\{ext\}/.test(pat.value) ? '.' + ext : '');
    });
  }
  function draw() { if (!files.length) return list.replaceChildren(); const ns = names(); const dup = ns.filter((n, i) => ns.indexOf(n) !== i).length; list.replaceChildren(dup ? h('div', { class: 'err' }, `${dup} names repeat. In the ZIP they get (1), (2) added.`) : '', table(['Before', 'After'], ordered().map((f, i) => [f.name, h('b', null, ns[i])])), h('div', { class: 'row' }, go)); }
  const deb = debounce(draw, 100); [pat, find, repl, start, pad].forEach(x => x.addEventListener('input', deb)); [rx.input, kase, sort].forEach(x => x.addEventListener('change', draw));
  root.append(fileZone({ multiple: true, label: 'Choose files to rename', onFiles: fs => { files = fs; draw(); } }),
    h('div', { class: 'row' }, field('New name pattern', pat, 'Tokens: {name} {n} {ext} {date} {time} {size} {parent}'), field('Case', kase), field('Order', sort), field('Start at', start), field('Digits', pad)),
    h('div', { class: 'row' }, field('Find', find), field('Replace', repl), rx), list,
    h('div', { class: 'note' }, 'A web page cannot rename files on your disk, so you get the renamed copies in a ZIP. The originals are left as they are.'));
}

// ---------- Duplicate finder ----------
function dupes(root) {
  const out = h('div');
  const run = async fs => {
    const bar = progressBar(); out.replaceChildren(h('div', { class: 'note' }, 'Comparing sizes, then hashing files that share a size…'), bar);
    const bySize = new Map(); for (const f of fs) { if (!f.size) continue; (bySize.get(f.size) || bySize.set(f.size, []).get(f.size)).push(f); }
    const cands = [...bySize.values()].filter(g => g.length > 1).flat(); const byHash = new Map(); let i = 0;
    for (const f of cands) { const hsh = hex(await digest('SHA-256', new Uint8Array(await f.arrayBuffer()))); (byHash.get(hsh) || byHash.set(hsh, []).get(hsh)).push(f); bar.set(++i / cands.length * 100); }
    const groups = [...byHash.values()].filter(g => g.length > 1).sort((a, b) => b[0].size * b.length - a[0].size * a.length);
    const wasted = groups.reduce((a, g) => a + g[0].size * (g.length - 1), 0);
    const empty = fs.filter(f => !f.size);
    out.replaceChildren(statGrid([['Files checked', fs.length], ['Duplicate groups', groups.length], ['Extra copies', groups.reduce((a, g) => a + g.length - 1, 0)], ['Space used by copies', fmtBytes(wasted)]]),
      groups.length ? h('div', { class: 'stack' }, groups.map((g, k) => h('div', { class: 'panel' }, h('b', null, `Group ${k + 1}: ${g.length} identical files, ${fmtBytes(g[0].size)} each`), h('ul', null, g.map(f => h('li', null, pathOf(f))))))) : h('div', { class: 'note' }, 'No duplicates found.'),
      empty.length ? h('div', { class: 'note' }, `${empty.length} empty files were left out.`) : '',
      groups.length ? h('div', { class: 'row' }, btn('Download list (CSV)', () => download('group,size,path\n' + groups.flatMap((g, k) => g.map(f => `${k + 1},${f.size},"${pathOf(f).replace(/"/g, '""')}"`)).join('\n'), 'duplicates.csv', 'text/csv'))) : '');
  };
  root.append(h('div', { class: 'row' }, fileZone({ multiple: true, label: 'Choose files', onFiles: run }), fileZone({ directory: true, label: 'Choose a folder', onFiles: run })), out,
    h('div', { class: 'note' }, 'Files count as duplicates only when every byte matches (same SHA-256). Nothing is deleted: you get a list to act on.'));
}

// ---------- Compare two files ----------
function compare(root) {
  const slots = [null, null]; const out = h('div');
  const mk = i => fileZone({ label: i ? 'Second file' : 'First file', onFiles: ([f]) => { slots[i] = f; z[i].querySelector('small').textContent = f.name + ' · ' + fmtBytes(f.size); run(); } });
  const z = [mk(0), mk(1)];
  async function run() {
    if (!slots[0] || !slots[1]) return; out.replaceChildren(spinner());
    const [a, b] = await Promise.all(slots.map(async f => new Uint8Array(await f.arrayBuffer())));
    const [ha, hb] = await Promise.all([a, b].map(x => digest('SHA-256', x).then(hex)));
    const same = ha === hb; const rows = [['Size', fmtBytes(a.length), fmtBytes(b.length)], ['SHA-256', h('code', { class: 'wrap mono' }, ha), h('code', { class: 'wrap mono' }, hb)], ['Type', detect(a).name, detect(b).name]];
    const parts = [h('div', { class: same ? 'ok-box' : 'err' }, same ? 'The files are identical, byte for byte.' : 'The files are different.'), table(['', slots[0].name, slots[1].name], rows)];
    if (!same) {
      let first = -1, diff = 0; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) { diff++; if (first < 0) first = i; }
      diff += Math.abs(a.length - b.length); if (first < 0) first = n;
      parts.push(statGrid([['First difference at byte', first.toLocaleString() + ' (0x' + first.toString(16) + ')'], ['Bytes that differ', diff.toLocaleString()], ['Similarity', (100 - diff / Math.max(a.length, b.length) * 100).toFixed(2) + '%']]));
      const isText = detect(a).how === 'content' && detect(b).how === 'content';
      if (isText && a.length < 2e6 && b.length < 2e6) {
        const D = await lib.diff(); const pa = D.diffLines(new TextDecoder().decode(a), new TextDecoder().decode(b)); let add = 0, del = 0;
        const pre = h('pre', { class: 'diff mono' }); for (const p of pa) { const ls = p.value.replace(/\n$/, '').split('\n'); if (!p.added && !p.removed && ls.length > 6) { ls.slice(0, 2).forEach(l => pre.append(h('div', null, '  ' + l))); pre.append(h('div', { class: 'note' }, `  … ${ls.length - 4} unchanged lines …`)); ls.slice(-2).forEach(l => pre.append(h('div', null, '  ' + l))); continue; } for (const l of ls) { if (p.added) add++; if (p.removed) del++; pre.append(h('div', { class: p.added ? 'diff-ins' : p.removed ? 'diff-del' : '' }, (p.added ? '+ ' : p.removed ? '− ' : '  ') + l)); } }
        parts.push(h('h3', null, `Text differences: ${add} lines added, ${del} removed`), pre);
      } else {
        const s = Math.max(0, first - (first % 16) - 16);
        parts.push(h('h3', null, 'Bytes around the first difference'), h('div', { class: 'grid2' }, h('pre', { class: 'mono small' }, hexDump(a.subarray(s, s + 64), s, 4)), h('pre', { class: 'mono small' }, hexDump(b.subarray(s, s + 64), s, 4))));
      }
    }
    out.replaceChildren(...parts);
  }
  root.append(h('div', { class: 'grid2' }, ...z), out);
}

// ---------- Folder overview ----------
function folder(root) {
  const out = h('div');
  const show = fs => {
    if (!fs.length) return; const tree = { d: {}, files: [], size: 0, count: 0 };
    for (const f of fs) { const parts = pathOf(f).split('/'); let n = tree; n.size += f.size; n.count++; for (const p of parts.slice(0, -1)) { n = n.d[p] ||= { d: {}, files: [], size: 0, count: 0 }; n.size += f.size; n.count++; } n.files.push(f); }
    const rootName = Object.keys(tree.d)[0]; const top = tree.d[rootName] || tree;
    const node = (name, n, depth) => { const kids = Object.entries(n.d).sort((a, b) => b[1].size - a[1].size); const det = h('details', { open: depth < 1 }, h('summary', null, h('b', null, '▸ ' + name), h('span', { class: 'note' }, `  ${n.count} files · ${fmtBytes(n.size)}`)));
      det.append(h('div', { style: { paddingLeft: '18px' } }, ...kids.map(([k, v]) => node(k, v, depth + 1)), ...n.files.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 300).map(f => h('div', { class: 'small' }, f.name, h('span', { class: 'note' }, '  ' + fmtBytes(f.size)))), n.files.length > 300 ? h('div', { class: 'note' }, `…and ${n.files.length - 300} more`) : ''));
      return det; };
    const dirs = new Set(fs.map(f => pathOf(f).split('/').slice(0, -1).join('/'))); const newest = fs.reduce((a, f) => f.lastModified > a.lastModified ? f : a); const oldest = fs.reduce((a, f) => f.lastModified < a.lastModified ? f : a);
    const listing = fs.map(f => `${pathOf(f)}\t${f.size}\t${new Date(f.lastModified).toISOString()}`).join('\n');
    out.replaceChildren(statGrid([['Folder', rootName || '—'], ['Files', fs.length.toLocaleString()], ['Folders', dirs.size.toLocaleString()], ['Total size', fmtBytes(top.size)], ['Newest file', newest.name], ['Oldest file', oldest.name]]),
      h('div', { class: 'row' }, btn('Copy file list', () => copy(listing)), btn('Download list (TSV)', () => download('path\tbytes\tmodified\n' + listing, 'folder-listing.tsv', 'text/tab-separated-values'))),
      h('div', { class: 'panel' }, node(rootName || 'Files', top, 0)));
  };
  root.append(fileZone({ directory: true, label: 'Choose a folder', sub: 'The browser asks you to confirm. Files stay on your computer.', onFiles: show }), out);
}

// ---------- Hex viewer ----------
function hexMode(root) {
  let buf = null, name = '';
  const ROW = 16, VIS = 40; let top = 0; let hits = [], hi = -1;
  const view = h('pre', { class: 'mono hexview', tabindex: 0, style: { minHeight: (VIS * 1.45) + 'em' } });
  const info = h('div', { class: 'note' }); const go = input({ placeholder: 'Go to offset (decimal or 0x…)', style: { width: '200px' } });
  const q = input({ placeholder: 'Find text or hex bytes (e.g. 50 4b 03 04)' }); const asHex = check('Search as hex bytes');
  const status = h('span', { class: 'note' });
  const scroll = h('input', { type: 'range', min: 0, max: 0, value: 0, style: { width: '100%' } });
  function draw() {
    if (!buf) return; const rows = Math.ceil(buf.length / ROW); top = Math.max(0, Math.min(top, rows - VIS)); scroll.max = Math.max(0, rows - VIS); scroll.value = top;
    const mark = hi >= 0 ? [hits[hi], hits[hi] + qbytes().length] : [-1, -1]; const lines = [];
    for (let r = top; r < Math.min(rows, top + VIS); r++) { const o = r * ROW; const row = buf.subarray(o, o + ROW); let hx = '', tx = '';
      row.forEach((b, i) => { const on = o + i >= mark[0] && o + i < mark[1]; const hh = b.toString(16).padStart(2, '0'); const c = b >= 32 && b < 127 ? escapeHTML(String.fromCharCode(b)) : '.'; hx += (on ? `<mark>${hh}</mark>` : hh) + (i === 7 ? '  ' : ' '); tx += on ? `<mark>${c}</mark>` : c; });
      lines.push(`<span class="note">${o.toString(16).padStart(8, '0')}</span>  ${hx.padEnd(49 + (hx.length - hx.replace(/<\/?mark>/g, '').length))}  ${tx}`); }
    view.innerHTML = lines.join('\n'); info.textContent = `${name} · ${buf.length.toLocaleString()} bytes · showing bytes ${top * ROW}–${Math.min(buf.length, (top + VIS) * ROW)} · ${detect(buf.subarray(0, 65536)).name}`;
  }
  const qbytes = () => { if (asHex.input.checked) return new Uint8Array((q.value.replace(/0x/gi, '').match(/[0-9a-f]{2}/gi) || []).map(x => parseInt(x, 16))); return new TextEncoder().encode(q.value); };
  function search() { hits = []; hi = -1; const n = qbytes(); if (!buf || !n.length) { status.textContent = ''; return draw(); }
    outer: for (let i = 0; i <= buf.length - n.length && hits.length < 10000; i++) { for (let j = 0; j < n.length; j++) if (buf[i + j] !== n[j]) continue outer; hits.push(i); }
    status.textContent = hits.length ? `${hits.length}${hits.length === 10000 ? '+' : ''} matches` : 'No matches'; if (hits.length) step(1); else draw(); }
  function step(d) { if (!hits.length) return; hi = (hi + d + hits.length) % hits.length; top = Math.floor(hits[hi] / ROW) - 4; status.textContent = `Match ${hi + 1} of ${hits.length} at 0x${hits[hi].toString(16)}`; draw(); }
  view.addEventListener('wheel', e => { e.preventDefault(); top += Math.sign(e.deltaY) * 3; draw(); }, { passive: false });
  view.addEventListener('keydown', e => { const k = { ArrowDown: 1, ArrowUp: -1, PageDown: VIS, PageUp: -VIS }[e.key]; if (k) { e.preventDefault(); top += k; draw(); } if (e.key === 'Home') { top = 0; draw(); } if (e.key === 'End') { top = 1e12; draw(); } });
  scroll.addEventListener('input', () => { top = +scroll.value; draw(); });
  go.addEventListener('keydown', e => { if (e.key === 'Enter') { const v = go.value.trim(); const n = /^0x/i.test(v) ? parseInt(v, 16) : parseInt(v, 10); if (Number.isFinite(n)) { top = Math.floor(n / ROW); draw(); } } });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') search(); });
  const tools = h('div', { class: 'stack', hidden: true }, h('div', { class: 'row' }, go, q, asHex, btn('Find', search), btn('Previous', () => step(-1)), btn('Next', () => step(1)), status), info, view, scroll);
  root.append(fileZone({ label: 'Choose any file', sub: 'Large files are fine: only the visible rows are drawn', onFiles: async ([f]) => { buf = new Uint8Array(await f.arrayBuffer()); name = f.name; top = 0; hits = []; hi = -1; tools.hidden = false; draw(); view.focus(); } }), tools,
    h('div', { class: 'note' }, 'Scroll with the mouse wheel, arrow keys or Page Up and Down.'));
}

// ---------- File hash / checksum ----------
function hashMode(root, ctx) {
  const list = h('div'); const exp = input({ placeholder: 'Paste an expected checksum to compare (optional)' });
  const pick = ['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512', 'CRC32']; const boxes = pick.map(a => check(a, ['MD5', 'SHA-1', 'SHA-256'].includes(a) || ctx.cfg.algo === a));
  const upper = check('Uppercase'); let results = [];
  async function run(fs) {
    results = []; list.replaceChildren(spinner('Hashing…')); const algos = pick.filter((a, i) => boxes[i].input.checked);
    for (const f of fs) { const r = await hashFile(f, algos); results.push({ f, r }); }
    draw();
  }
  function draw() {
    const want = exp.value.trim().toLowerCase().replace(/^.*\s/, ''); const cards = [];
    for (const { f, r } of results) { const rows = Object.entries(r).map(([a, v]) => { v = upper.input.checked ? v.toUpperCase() : v; const match = want && v.toLowerCase() === want; return [a, h('code', { class: 'mono wrap' + (match ? ' gain' : '') }, v), match ? h('b', { class: 'gain' }, 'Matches') : btn('Copy', () => copy(v), 'small')]; });
      const any = want && Object.values(r).some(v => v.toLowerCase() === want);
      cards.push(h('div', { class: 'panel stack' }, h('b', null, f.name, h('span', { class: 'note' }, '  ' + fmtBytes(f.size))), table(['Algorithm', 'Checksum', ''], rows), want ? h('div', { class: any ? 'ok-box' : 'err' }, any ? 'The file matches the expected checksum.' : 'No checksum matches the expected value.') : '')); }
    if (results.length > 1) { const a = Object.keys(results[0].r).includes('SHA-256') ? 'SHA-256' : Object.keys(results[0].r)[0]; cards.push(h('div', { class: 'row' }, btn(`Download ${a} list`, () => download(results.map(x => `${x.r[a]}  ${x.f.name}`).join('\n') + '\n', a.toLowerCase().replace('-', '') + 'sums.txt', 'text/plain')))); }
    list.replaceChildren(...cards);
  }
  exp.addEventListener('input', debounce(draw, 100)); upper.input.addEventListener('change', draw);
  root.append(h('div', { class: 'row' }, ...boxes, upper), fileZone({ multiple: true, label: 'Choose files to hash', onFiles: run }), field('Expected checksum', exp), list,
    h('div', { class: 'note' }, 'Use SHA-256 to check a download. MD5 and SHA-1 still work as checksums but are not safe against deliberate tampering.'));
  if (ctx.files?.length) run(ctx.files);
}

// ---------- Archives ----------
function parseTar(b) {
  const out = []; let o = 0; let longName = null;
  while (o + 512 <= b.length) {
    const hd = b.subarray(o, o + 512); if (hd.every(x => x === 0)) break;
    const str = (s, l) => new TextDecoder().decode(hd.subarray(s, s + l)).replace(/\0.*$/s, '');
    let name = str(0, 100); const prefix = str(345, 155); if (prefix && str(257, 5) === 'ustar') name = prefix + '/' + name;
    const size = parseInt(str(124, 12).trim() || '0', 8) || 0; const type = String.fromCharCode(hd[156] || 48); const mtime = parseInt(str(136, 12).trim() || '0', 8) * 1000;
    const data = b.subarray(o + 512, o + 512 + size); o += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') { longName = new TextDecoder().decode(data).replace(/\0.*$/s, ''); continue; }
    if (type === 'x' || type === 'g') { const m = new TextDecoder().decode(data).match(/\d+ path=([^\n]+)\n/); if (m) longName = m[1]; continue; }
    if (longName) { name = longName; longName = null; }
    out.push({ name, dir: type === '5' || name.endsWith('/'), size, mtime, data: type === '5' ? null : data });
  }
  return out;
}
// Read zip, tar, tar.gz/tgz and plain .gz into a list of entries.
async function openArchive(f, password) {
  const F = await lib.fflate(); const b = new Uint8Array(await f.arrayBuffer()); const d = detect(b);
  if (d.ext === 'gz' || /\.t?gz$/i.test(f.name)) { const raw = F.gunzipSync(b); if (raw.length > 262 && new TextDecoder().decode(raw.subarray(257, 262)) === 'ustar') return { kind: 'TAR.GZ', entries: parseTar(raw) }; return { kind: 'GZIP', entries: [{ name: f.name.replace(/\.gz$/i, '') || 'file', size: raw.length, data: raw }] }; }
  if (d.ext === 'tar') return { kind: 'TAR', entries: parseTar(b) };
  if (b[0] === 0x50 && b[1] === 0x4b) {
    // Check for encryption flags in the central directory before unzipping.
    let enc = false; for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6) { let p = b[i + 16] | b[i + 17] << 8 | b[i + 18] << 16 | b[i + 19] << 24; const n = b[i + 10] | b[i + 11] << 8; for (let k = 0; k < n && p + 46 <= b.length; k++) { if (b[p + 8] & 1) enc = true; p += 46 + (b[p + 28] | b[p + 29] << 8) + (b[p + 30] | b[p + 31] << 8) + (b[p + 32] | b[p + 33] << 8); } break; }
    if (enc) throw new Error('This ZIP is password-protected. Offgrid cannot open encrypted ZIP files yet.');
    const files = F.unzipSync(b); return { kind: d.name.replace(/ archive$/, '').toUpperCase(), entries: Object.entries(files).map(([name, data]) => ({ name, dir: name.endsWith('/'), size: data.length, data: name.endsWith('/') ? null : data })) };
  }
  if (['7z', 'rar', 'xz', 'bz2', 'zst'].includes(d.ext)) throw new Error(`${d.name} files are not supported. Offgrid opens ZIP, TAR, TAR.GZ and GZ.`);
  throw new Error('This does not look like a ZIP, TAR or GZ archive.');
}
const mimeFor = n => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf', mp3: 'audio/mpeg', mp4: 'video/mp4', wav: 'audio/wav' })[extOf(n)] || 'application/octet-stream';
function preview(e) {
  const d = detect(e.data); const blob = new Blob([e.data], { type: d.mime });
  if (/^image\//.test(d.mime) && d.ext !== 'psd') return h('img', { src: URL.createObjectURL(blob), style: { maxWidth: '100%', maxHeight: '420px' } });
  if (d.how === 'content') { const t = new TextDecoder().decode(e.data.subarray(0, 200000)); return h('pre', { class: 'mono wrap', style: { maxHeight: '420px', overflow: 'auto' } }, t + (e.data.length > 200000 ? '\n…' : '')); }
  if (/^(audio|video)\//.test(d.mime)) return h(d.mime.startsWith('video') ? 'video' : 'audio', { controls: true, src: URL.createObjectURL(blob), style: { maxWidth: '100%' } });
  return h('div', null, h('div', { class: 'note' }, d.name + '. First bytes:'), h('pre', { class: 'mono small' }, hexDump(e.data)));
}

function zipx(root, ctx) {
  const out = h('div');
  const run = async ([f]) => {
    out.replaceChildren(spinner('Opening…'));
    try {
      const { kind, entries } = await openArchive(f); const files = entries.filter(e => !e.dir); const total = files.reduce((a, e) => a + e.size, 0);
      const rows = files.map(e => [e.name, fmtBytes(e.size), h('div', { class: 'row' }, btn('Save', () => download(new Blob([e.data], { type: mimeFor(e.name) }), e.name.split('/').pop()), 'small'))]);
      out.replaceChildren(statGrid([['Archive', kind], ['Files', files.length], ['Unpacked size', fmtBytes(total)], ['Packed size', fmtBytes(f.size)]]),
        h('div', { class: 'row' }, btn('Save all as a new ZIP', async () => download(await zipBlob(files.map(e => ({ name: e.name, data: e.data }))), baseName(f.name) + '-extracted.zip'), 'primary'),
          'showDirectoryPicker' in window ? btn('Extract to a folder…', async () => { try { const dir = await showDirectoryPicker({ mode: 'readwrite' }); let n = 0; for (const e of files) { const parts = e.name.split('/').filter(Boolean); let d = dir; for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true }); const fh = await d.getFileHandle(parts.at(-1), { create: true }); const w = await fh.createWritable(); await w.write(e.data); await w.close(); n++; } toast(`Extracted ${n} files.`); } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'bad'); } }) : ''),
        table(['File', 'Size', ''], rows.slice(0, 2000)), rows.length > 2000 ? h('div', { class: 'note' }, `Showing 2,000 of ${rows.length}.`) : '');
    } catch (e) { out.replaceChildren(err(e)); }
  };
  root.append(fileZone({ accept: '.zip,.tar,.gz,.tgz,.jar,.epub,.docx,.xlsx,.pptx,.apk', label: 'Choose an archive', onFiles: run }), out,
    h('div', { class: 'note' }, 'Opens ZIP (including Office files, EPUB and JAR), TAR, TAR.GZ and GZ. 7z and RAR are not supported.'));
  if (ctx.files?.[0]) run(ctx.files);
}

function browse(root, ctx) {
  const out = h('div');
  const run = async ([f]) => {
    out.replaceChildren(spinner('Opening…'));
    try {
      const { kind, entries } = await openArchive(f); const tree = { d: {}, files: [] };
      for (const e of entries) { if (e.dir) continue; const parts = e.name.split('/').filter(Boolean); let n = tree; for (const p of parts.slice(0, -1)) n = n.d[p] ||= { d: {}, files: [] }; n.files.push(e); }
      const pane = h('div', { class: 'panel', style: { minHeight: '200px' } }, h('div', { class: 'note' }, 'Pick a file on the left to preview it.'));
      const filter = input({ placeholder: 'Filter by name' });
      const side = h('div', { class: 'panel', style: { maxHeight: '560px', overflow: 'auto' } });
      const node = (name, n, depth) => { const det = h('details', { open: depth < 1 }, h('summary', null, '▸ ' + name)); det.append(h('div', { style: { paddingLeft: '14px' } }, ...Object.entries(n.d).sort().map(([k, v]) => node(k, v, depth + 1)), ...n.files.sort((a, b) => a.name.localeCompare(b.name)).map(e => h('div', null, h('a', { href: '#', onclick: ev => { ev.preventDefault(); pane.replaceChildren(h('div', { class: 'row' }, h('b', null, e.name), h('span', { class: 'note' }, fmtBytes(e.size)), btn('Save', () => download(new Blob([e.data]), e.name.split('/').pop()), 'small')), preview(e)); } }, e.name.split('/').pop()), h('span', { class: 'note' }, ' ' + fmtBytes(e.size)))))); return det; };
      const drawTree = () => { const q = filter.value.toLowerCase(); if (!q) return side.replaceChildren(node(f.name, tree, 0)); side.replaceChildren(...entries.filter(e => !e.dir && e.name.toLowerCase().includes(q)).slice(0, 500).map(e => h('div', null, h('a', { href: '#', onclick: ev => { ev.preventDefault(); pane.replaceChildren(h('b', null, e.name), preview(e)); } }, e.name)))); };
      filter.addEventListener('input', debounce(drawTree, 120)); drawTree();
      out.replaceChildren(h('div', { class: 'note' }, `${kind} · ${entries.filter(e => !e.dir).length} files`), filter, h('div', { class: 'grid2', style: { gridTemplateColumns: 'minmax(220px,1fr) 2fr' } }, side, pane));
    } catch (e) { out.replaceChildren(err(e)); }
  };
  root.append(fileZone({ accept: '.zip,.tar,.gz,.tgz,.jar,.epub,.docx,.xlsx,.pptx,.apk', label: 'Choose an archive to browse', onFiles: run }), out);
  if (ctx.files?.[0]) run(ctx.files);
}

function zipc(root, ctx) {
  let items = []; const list = h('div'); const name = input({ value: 'archive' });
  const level = select([['0', 'Store only (fastest)'], ['1', 'Fast'], ['6', 'Normal'], ['9', 'Smallest']], '6');
  const keep = check('Keep folder structure', true);
  const draw = () => list.replaceChildren(...items.map((f, i) => fileRow(f, [h('span', { class: 'note' }, pathOf(f) !== f.name ? pathOf(f) : ''), btn('Remove', () => { items.splice(i, 1); draw(); }, 'small')])),
    items.length ? h('div', { class: 'row' }, h('span', { class: 'note' }, `${items.length} files · ${fmtBytes(items.reduce((a, f) => a + f.size, 0))}`), btn('Clear', () => { items = []; draw(); }, 'small'), make) : '');
  const make = btn('Create ZIP', async () => {
    make.disabled = true; try {
      const F = await lib.fflate(); const files = {}; const used = new Set();
      for (const f of items) { let n = keep.input.checked ? pathOf(f) : f.name; let k = 1; while (used.has(n)) n = baseName(f.name) + ` (${k++})` + (extOf(f.name) ? '.' + extOf(f.name) : ''); used.add(n); const pre = /\.(zip|png|jpe?g|webp|gif|mp4|mp3|webm|avif|gz|7z|rar|docx|xlsx|pptx)$/i.test(n); files[n] = [new Uint8Array(await f.arrayBuffer()), { level: pre ? 0 : +level.value, mtime: f.lastModified }]; }
      const z = F.zipSync(files); const total = items.reduce((a, f) => a + f.size, 0);
      download(new Blob([z], { type: 'application/zip' }), (name.value || 'archive').replace(/\.zip$/i, '') + '.zip');
      toast(`ZIP made: ${fmtBytes(z.length)} from ${fmtBytes(total)}.`);
    } catch (e) { toast(e.message, 'bad'); } make.disabled = false;
  }, 'primary');
  const add = fs => { items.push(...fs); draw(); };
  root.append(h('div', { class: 'row' }, fileZone({ multiple: true, label: 'Add files', onFiles: add }), fileZone({ directory: true, label: 'Add a folder', onFiles: add })),
    h('div', { class: 'row' }, field('ZIP name', name), field('Compression', level), keep), list,
    h('div', { class: 'note' }, 'Files that are already compressed (images, video, Office files) are stored as they are, since squeezing them again saves almost nothing.'));
  if (ctx.files?.length) add(ctx.files);
}
