// File tools: inspect, detect type, sizes, batch rename, duplicates, compare, folders, hex, hashes and archives.
import { h, field, btn, select, check, input, num, table, statGrid, err, spinner, fileZone, fileRow, download, zipBlob, toast, copy, fmtBytes, extOf, baseName, lib, debounce, escapeHTML } from '../assets/js/ui.js';
import { call, callMeta, pickFolder, saveMany } from '../assets/js/native.js';
import { detect, extMatches, entropy } from '../assets/js/magic.js';
import { hashFile, hashFiles, openArchive, working, readable, cancelled, whenGone, localMs } from '../assets/js/filesnative.js';

const MODES = { inspect, type: typeMode, size: sizeMode, rename, dupes, compare, folder, hex: hexMode, hash: hashMode, zipx, zipc, browse };
export default function mount(root, ctx) { return MODES[ctx.cfg.mode || 'inspect'](root, ctx); }

const head = async (f, n = 65536) => new Uint8Array(await f.slice(0, n).arrayBuffer());
const pathOf = f => f.webkitRelativePath || f._path || f.name;
const when = ms => ms ? new Date(ms).toLocaleString() : '—';
const hexDump = (b, base = 0, rows = 8) => { const out = []; for (let r = 0; r < Math.min(rows, Math.ceil(b.length / 16)); r++) { const row = b.subarray(r * 16, r * 16 + 16); out.push((base + r * 16).toString(16).padStart(8, '0') + '  ' + [...row].map(x => x.toString(16).padStart(2, '0')).join(' ').padEnd(48) + '  ' + [...row].map(x => x >= 32 && x < 127 ? String.fromCharCode(x) : '.').join('')); } return out.join('\n'); };

// What to show when a job stops: a quiet line when it was cancelled, otherwise the reason.
const stopped = e => cancelled(e) ? h('div', { class: 'note' }, 'Cancelled.') : err(readable(e));

// ---------- Inspect ----------
function inspect(root) {
  const out = h('div');
  const zone = fileZone({ multiple: true, label: 'Choose files to inspect', sub: 'Nothing is uploaded: files are read on this computer.', onFiles: async fs => {
    const busy = working('Reading…'); out.replaceChildren(busy.el);
    const cards = [];
    try { for (const f of fs) {
      const b = await head(f, 1 << 20); const d = detect(b); const ext = extOf(f.name); const m = extMatches(ext, d); const ent = entropy(b);
      const sha = (await hashFile(f, ['SHA-256'], { signal: busy.signal, onProgress: p => busy.onProgress(p, 'Reading ' + f.name) }))['SHA-256'];
      let extra = [];
      if (d.mime.startsWith('image/') && d.ext !== 'psd' && d.ext !== 'heic') { try { const bm = await createImageBitmap(f); extra.push(['Dimensions', `${bm.width} × ${bm.height} px`]); bm.close(); } catch (e) { } }
      if (/^(audio|video)\//.test(d.mime)) { const el = document.createElement(d.mime.startsWith('video') ? 'video' : 'audio'); el.preload = 'metadata'; el.src = URL.createObjectURL(f); const dur = await new Promise(r => { el.onloadedmetadata = () => r(el.duration); el.onerror = () => r(null); setTimeout(() => r(null), 4000); }); if (dur && isFinite(dur)) extra.push(['Duration', dur.toFixed(2) + ' s']); if (el.videoWidth) extra.push(['Video size', `${el.videoWidth} × ${el.videoHeight}`]); URL.revokeObjectURL(el.src); }
      if (d.how === 'content') { const txt = new TextDecoder().decode(b); extra.push(['Lines', (txt.match(/\n/g) || []).length + 1 + (f.size > b.length ? '+ (first 1 MB)' : '')], ['Line endings', /\r\n/.test(txt) ? 'Windows (CRLF)' : /\r/.test(txt) ? 'Old Mac (CR)' : 'Unix (LF)'], ['Byte order mark', txt.charCodeAt(0) === 0xfeff ? 'Yes' : 'No']); }
      cards.push(h('div', { class: 'panel stack' }, h('h3', null, f.name),
        table(['Property', 'Value'], [
          ['Size', `${fmtBytes(f.size)} (${f.size.toLocaleString()} bytes)`],
          ['Detected type', `${d.name}${d.ext ? ' (.' + d.ext + ')' : ''}`],
          ['How it was detected', d.how === 'signature' ? 'File signature (magic bytes)' : d.how === 'content' ? 'Looks like text' : 'Not recognised'],
          ['MIME type (detected)', d.mime], ['MIME type (from the name)', f.type || '—'],
          ['Extension', ext ? '.' + ext : 'none'],
          ['Extension matches content', m == null ? 'Cannot tell' : m ? 'Yes' : h('b', { class: 'loss' }, `No: the content looks like .${d.ext}`)],
          ['Last modified', when(f.lastModified)],
          ['Entropy', `${ent.toFixed(3)} bits per byte ${ent > 7.9 ? '(compressed or encrypted)' : ent < 5 ? '(text or simple data)' : ''}`],
          ...extra, ['SHA-256', h('code', { class: 'mono wrap' }, sha)]]),
        h('details', null, h('summary', null, 'First 128 bytes'), h('pre', { class: 'mono small' }, hexDump(b)))));
    } } catch (e) { cards.push(stopped(e)); }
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
  const list = h('div'); const status = h('div');
  const renamed = () => { const o = ordered(); return names().map((name, i) => ({ name, data: o[i] })); };
  const doing = fn => async () => { if (!files.length) return; go.disabled = into.disabled = true; try { await fn(); } catch (e) { status.replaceChildren(stopped(e)); } go.disabled = into.disabled = false; };
  const go = btn('Download renamed files (ZIP)', doing(async () => { const busy = working('Packing…'); status.replaceChildren(busy.el); const o = ordered(); const r = await call('files.pack', { format: 'zip', name: 'renamed-files', times: o.map(f => localMs(f.lastModified)) }, renamed(), busy); status.replaceChildren(); await download(r.files[0].blob, 'renamed-files.zip'); }), 'primary');
  const into = btn('Save renamed copies to a folder…', doing(async () => { const dir = await pickFolder(); if (!dir) return; const seen = new Set(); const all = renamed(); const busy = working('Saving…'); status.replaceChildren(busy.el); let n = 0;
    for (const e of all) { if (busy.signal.aborted) break; let name = e.name, k = 1; while (seen.has(name.toLowerCase())) name = `${baseName(e.name)} (${k++})${extOf(e.name) ? '.' + extOf(e.name) : ''}`; seen.add(name.toLowerCase()); await saveMany(dir, [{ name, data: e.data }]); busy.onProgress(++n / all.length, `Saved ${n} of ${all.length}`); }
    status.replaceChildren(h('div', { class: 'ok-box' }, `Saved ${n} renamed ${n === 1 ? 'copy' : 'copies'} in ${dir}.`)); }));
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
  function draw() { if (!files.length) return list.replaceChildren(); const ns = names(); const dup = ns.filter((n, i) => ns.indexOf(n) !== i).length; list.replaceChildren(dup ? h('div', { class: 'err' }, `${dup} names repeat. They get (1), (2) added.`) : '', table(['Before', 'After'], ordered().map((f, i) => [f.name, h('b', null, ns[i])])), h('div', { class: 'row' }, go, into), status); }
  const deb = debounce(draw, 100); [pat, find, repl, start, pad].forEach(x => x.addEventListener('input', deb)); [rx.input, kase, sort].forEach(x => x.addEventListener('change', draw));
  root.append(fileZone({ multiple: true, label: 'Choose files to rename', onFiles: fs => { files = fs; draw(); } }),
    h('div', { class: 'row' }, field('New name pattern', pat, 'Tokens: {name} {n} {ext} {date} {time} {size} {parent}'), field('Case', kase), field('Order', sort), field('Start at', start), field('Digits', pad)),
    h('div', { class: 'row' }, field('Find', find), field('Replace', repl), rx), list,
    h('div', { class: 'note' }, 'You get renamed copies, in a ZIP or in a folder you choose. The originals are left as they are.'));
}

// ---------- Duplicate finder ----------
function dupes(root) {
  const out = h('div');
  const run = async fs => {
    const busy = working('Comparing sizes, then hashing files that share a size…'); out.replaceChildren(busy.el);
    const bySize = new Map(); for (const f of fs) { if (!f.size) continue; (bySize.get(f.size) || bySize.set(f.size, []).get(f.size)).push(f); }
    const cands = [...bySize.values()].filter(g => g.length > 1).flat(); const byHash = new Map();
    let sums; try { sums = await hashFiles(cands, ['SHA-256'], busy); } catch (e) { return out.replaceChildren(stopped(e)); }
    cands.forEach((f, i) => { const k = sums[i]['SHA-256']; (byHash.get(k) || byHash.set(k, []).get(k)).push(f); });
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
    if (!slots[0] || !slots[1]) return; const [fa, fb] = slots; const busy = working('Comparing…'); out.replaceChildren(busy.el);
    let r, a, b; try { [a, b] = await Promise.all([head(fa), head(fb)]); r = await callMeta('files.compare', {}, [fa, fb], busy); } catch (e) { return out.replaceChildren(stopped(e)); }
    const same = r.same; const [ha, hb] = r.sha; const rows = [['Size', fmtBytes(fa.size), fmtBytes(fb.size)], ['SHA-256', h('code', { class: 'wrap mono' }, ha), h('code', { class: 'wrap mono' }, hb)], ['Type', detect(a).name, detect(b).name]];
    const parts = [h('div', { class: same ? 'ok-box' : 'err' }, same ? 'The files are identical, byte for byte.' : 'The files are different.'), table(['', slots[0].name, slots[1].name], rows)];
    if (!same) {
      const { first, diff } = r;
      parts.push(statGrid([['First difference at byte', first.toLocaleString() + ' (0x' + first.toString(16) + ')'], ['Bytes that differ', diff.toLocaleString()], ['Similarity', (100 - diff / Math.max(fa.size, fb.size) * 100).toFixed(2) + '%']]));
      const isText = detect(a).how === 'content' && detect(b).how === 'content';
      if (isText && fa.size < 2e6 && fb.size < 2e6) {
        const D = await lib.diff(); const pa = D.diffLines(await fa.text(), await fb.text()); let add = 0, del = 0;
        const pre = h('pre', { class: 'diff mono' }); for (const p of pa) { const ls = p.value.replace(/\n$/, '').split('\n'); if (!p.added && !p.removed && ls.length > 6) { ls.slice(0, 2).forEach(l => pre.append(h('div', null, '  ' + l))); pre.append(h('div', { class: 'note' }, `  … ${ls.length - 4} unchanged lines …`)); ls.slice(-2).forEach(l => pre.append(h('div', null, '  ' + l))); continue; } for (const l of ls) { if (p.added) add++; if (p.removed) del++; pre.append(h('div', { class: p.added ? 'diff-ins' : p.removed ? 'diff-del' : '' }, (p.added ? '+ ' : p.removed ? '− ' : '  ') + l)); } }
        parts.push(h('h3', null, `Text differences: ${add} lines added, ${del} removed`), pre);
      } else {
        const s = Math.max(0, first - (first % 16) - 16);
        parts.push(h('h3', null, 'Bytes around the first difference'), h('div', { class: 'grid2' }, h('pre', { class: 'mono small' }, hexDump(await head(fa.slice(s, s + 64)), s, 4)), h('pre', { class: 'mono small' }, hexDump(await head(fb.slice(s, s + 64)), s, 4))));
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
  root.append(fileZone({ directory: true, label: 'Choose a folder', sub: 'Every file inside, with subfolders. Files stay on your computer.', onFiles: show }), out);
}

// ---------- Hex viewer ----------
function hexMode(root) {
  let file = null, size = 0, kind = '';
  const ROW = 16, VIS = 40, STEP = 4 << 20; let top = 0; let hits = [], hi = -1, needle = 0, turn = 0, search_ = null;
  // Only the part on screen is read, so the size of the file does not matter.
  let part = new Uint8Array(0), from = 0;
  const bytes = async (a, b) => { if (a < from || b > from + part.length) { const f = file; const start = Math.max(0, a - (64 << 10)); const got = new Uint8Array(await f.slice(start, Math.max(b, start + (256 << 10))).arrayBuffer()); if (f !== file) return got.subarray(0, 0); part = got; from = start; } return part.subarray(a - from, b - from); };
  const view = h('pre', { class: 'mono hexview', tabindex: 0, style: { minHeight: (VIS * 1.45) + 'em' } });
  const info = h('div', { class: 'note' }); const go = input({ placeholder: 'Go to offset (decimal or 0x…)', style: { width: '200px' } });
  const q = input({ placeholder: 'Find text or hex bytes (e.g. 50 4b 03 04)' }); const asHex = check('Search as hex bytes');
  const status = h('span', { class: 'note' });
  const scroll = h('input', { type: 'range', min: 0, max: 0, value: 0, style: { width: '100%' } });
  async function draw() {
    if (!file) return; const mine = ++turn; const rows = Math.ceil(size / ROW); top = Math.max(0, Math.min(top, rows - VIS)); scroll.max = Math.max(0, rows - VIS); scroll.value = top;
    const at = top * ROW, end = Math.min(size, at + VIS * ROW); let b; try { b = await bytes(at, end); } catch (e) { return view.replaceChildren(err(readable(e))); } if (mine !== turn) return;
    const mark = hi >= 0 ? [hits[hi], hits[hi] + needle] : [-1, -1]; const lines = [];
    for (let o = at; o < end; o += ROW) { const row = b.subarray(o - at, o - at + ROW); let hx = '', tx = '';
      row.forEach((v, i) => { const on = o + i >= mark[0] && o + i < mark[1]; const hh = v.toString(16).padStart(2, '0'); const c = v >= 32 && v < 127 ? escapeHTML(String.fromCharCode(v)) : '.'; hx += (on ? `<mark>${hh}</mark>` : hh) + (i === 7 ? '  ' : ' '); tx += on ? `<mark>${c}</mark>` : c; });
      lines.push(`<span class="note">${o.toString(16).padStart(8, '0')}</span>  ${hx.padEnd(49 + (hx.length - hx.replace(/<\/?mark>/g, '').length))}  ${tx}`); }
    view.innerHTML = lines.join('\n'); info.textContent = `${file.name} · ${size.toLocaleString()} bytes · showing bytes ${at}–${end} · ${kind}`;
  }
  const qbytes = () => { if (asHex.input.checked) return new Uint8Array((q.value.replace(/0x/gi, '').match(/[0-9a-f]{2}/gi) || []).map(x => parseInt(x, 16))); return new TextEncoder().encode(q.value); };
  // Reads the file piece by piece. Pieces overlap by the length of what is looked for, so nothing is missed at a join.
  async function search() { const id = search_ = {}; const f = file; hits = []; hi = -1; const n = qbytes(); needle = n.length; if (!f || !n.length) { status.textContent = ''; return draw(); }
    try { outer: for (let o = 0; o + n.length <= size; o += STEP) { const b = new Uint8Array(await f.slice(o, o + STEP + n.length - 1).arrayBuffer()); if (id !== search_) return;
      next: for (let i = b.indexOf(n[0]); i >= 0 && i < STEP && i + n.length <= b.length; i = b.indexOf(n[0], i + 1)) { for (let j = 1; j < n.length; j++) if (b[i + j] !== n[j]) continue next; hits.push(o + i); if (hits.length === 10000) break outer; }
      if (size > STEP) status.textContent = `Searching… ${Math.min(100, Math.round((o + STEP) / size * 100))}%`; } } catch (e) { status.textContent = readable(e).message; return; }
    status.textContent = hits.length ? `${hits.length}${hits.length === 10000 ? '+' : ''} matches` : 'No matches'; if (hits.length) step(1); else draw(); }
  function step(d) { if (!hits.length) return; hi = (hi + d + hits.length) % hits.length; top = Math.floor(hits[hi] / ROW) - 4; status.textContent = `Match ${hi + 1} of ${hits.length} at 0x${hits[hi].toString(16)}`; draw(); }
  view.addEventListener('wheel', e => { e.preventDefault(); top += Math.sign(e.deltaY) * 3; draw(); }, { passive: false });
  view.addEventListener('keydown', e => { const k = { ArrowDown: 1, ArrowUp: -1, PageDown: VIS, PageUp: -VIS }[e.key]; if (k) { e.preventDefault(); top += k; draw(); } if (e.key === 'Home') { top = 0; draw(); } if (e.key === 'End') { top = 1e12; draw(); } });
  scroll.addEventListener('input', () => { top = +scroll.value; draw(); });
  go.addEventListener('keydown', e => { if (e.key === 'Enter') { const v = go.value.trim(); const n = /^0x/i.test(v) ? parseInt(v, 16) : parseInt(v, 10); if (Number.isFinite(n)) { top = Math.floor(n / ROW); draw(); } } });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') search(); });
  const tools = h('div', { class: 'stack', hidden: true }, h('div', { class: 'row' }, go, q, asHex, btn('Find', search), btn('Previous', () => step(-1)), btn('Next', () => step(1)), status), info, view, scroll);
  root.append(fileZone({ label: 'Choose any file', sub: 'Large files are fine: only the visible rows are read', onFiles: async ([f]) => { search_ = null; status.textContent = ''; file = f; size = f.size; part = new Uint8Array(0); from = 0; top = 0; hits = []; hi = -1; tools.hidden = false; try { kind = detect(await head(f)).name; } catch (e) { kind = ''; } draw(); view.focus(); } }), tools,
    h('div', { class: 'note' }, 'Scroll with the mouse wheel, arrow keys or Page Up and Down.'));
}

// ---------- File hash / checksum ----------
function hashMode(root, ctx) {
  const list = h('div'); const exp = input({ placeholder: 'Paste an expected checksum to compare (optional)' });
  const pick = ['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512', 'CRC32']; const boxes = pick.map(a => check(a, ['MD5', 'SHA-1', 'SHA-256'].includes(a) || ctx.cfg.algo === a));
  const upper = check('Uppercase'); let results = [];
  async function run(fs) {
    const busy = working('Hashing…'); list.replaceChildren(busy.el); const algos = pick.filter((a, i) => boxes[i].input.checked);
    if (!algos.length) return list.replaceChildren(err('Tick at least one kind of checksum.'));
    try { const sums = await hashFiles(fs, algos, busy); results = fs.map((f, i) => ({ f, r: Object.fromEntries(algos.map(a => [a, sums[i][a]])) })); } catch (e) { return list.replaceChildren(stopped(e)); }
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
// Opened in Rust (crates/files/src/archive.rs), which keeps the archive at hand, so files come out one at a time as they are asked for.
const ARCHIVES = '.zip,.7z,.tar,.gz,.tgz,.bz2,.tbz2,.xz,.txz,.zst,.jar,.epub,.docx,.xlsx,.pptx,.apk';
const mimeFor = n => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf', mp3: 'audio/mpeg', mp4: 'video/mp4', wav: 'audio/wav' })[extOf(n)] || 'application/octet-stream';
/** Opens the chosen file, asks for a password when it is locked, then calls show(archive, file). */
function opener(root, out, show) {
  let current = null; const drop = () => { current?.close(); current = null; }; whenGone(root, drop); let turn = 0;
  return async ([f]) => {
    const mine = ++turn; drop(); const busy = working('Opening…'); out.replaceChildren(busy.el);
    try {
      const a = await openArchive(f, busy); if (mine !== turn || !root.isConnected) return a.close(); current = a;
      const d = detect(await head(f)); a.label = a.kind === 'ZIP' && /zip|office|jar|apk|epub|open/i.test(d.mime + d.ext) ? d.name.replace(/ archive$/, '').toUpperCase() : a.kind;
      if (!a.locked) return show(a, f);
      const pw = input({ type: 'password', placeholder: 'Password', autocomplete: 'off' }); const seen = check('Show', false, () => { pw.type = seen.input.checked ? 'text' : 'password'; }); const msg = h('div');
      const go = btn('Unlock', async () => { if (!pw.value) return msg.replaceChildren(err('Enter a password.')); go.disabled = true; const w = working('Unlocking…'); msg.replaceChildren(w.el);
        try { await a.unlock(pw.value, w); if (current === a) show(a, f); } catch (e) { msg.replaceChildren(stopped(e)); } go.disabled = false; }, 'primary');
      pw.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
      out.replaceChildren(h('div', { class: 'panel stack' }, h('b', null, `${f.name} is locked with a password.`), h('div', { class: 'row' }, field('Password', pw), seen, go), msg)); pw.focus();
    } catch (e) { if (mine === turn) out.replaceChildren(stopped(e)); }
  };
}
// Things worth knowing about what was left out or changed.
const remarks = a => [a.fixed ? `${a.fixed} ${a.fixed === 1 ? 'name points' : 'names point'} outside the folder it would be unpacked to. ${a.fixed === 1 ? 'It was' : 'They were'} shortened to stay inside.` : '', a.links ? `${a.links} ${a.links === 1 ? 'link to another file was' : 'links to other files were'} left out.` : ''].filter(Boolean).map(t => h('div', { class: 'note' }, t));
const PREVIEW_MAX = 64 << 20;
function preview(e, bytes) {
  const d = detect(bytes); const blob = new Blob([bytes], { type: d.mime }); const whole = bytes.length === e.size;
  if (whole && /^image\//.test(d.mime) && d.ext !== 'psd') return h('img', { src: URL.createObjectURL(blob), style: { maxWidth: '100%', maxHeight: '420px' } });
  if (d.how === 'content') { const t = new TextDecoder().decode(bytes.subarray(0, 200000)); return h('pre', { class: 'mono wrap', style: { maxHeight: '420px', overflow: 'auto' } }, t + (e.size > 200000 ? '\n…' : '')); }
  if (whole && /^(audio|video)\//.test(d.mime)) return h(d.mime.startsWith('video') ? 'video' : 'audio', { controls: true, src: URL.createObjectURL(blob), style: { maxWidth: '100%' } });
  return h('div', null, h('div', { class: 'note' }, d.name + '. First bytes:'), h('pre', { class: 'mono small' }, hexDump(bytes)));
}
const saveEntry = async (a, i) => { const e = a.entries[i]; try { await download(new Blob([await a.read(i)], { type: mimeFor(e.name) }), e.name.split('/').pop()); } catch (x) { toast(x.message, 'bad'); } };

function zipx(root, ctx) {
  const out = h('div');
  const run = opener(root, out, (a, f) => {
    const files = a.entries; const total = files.reduce((n, e) => n + e.size, 0); const status = h('div');
    const all = fn => async () => { const busy = working('Unpacking…'); status.replaceChildren(busy.el); acts.forEach(b => b.disabled = true); try { status.replaceChildren(await fn(busy) || ''); } catch (e) { status.replaceChildren(stopped(e)); } acts.forEach(b => b.disabled = false); };
    const acts = [btn('Save all as a new ZIP', all(async busy => { await download(await a.zip(busy), baseName(f.name) + '-extracted.zip'); }), 'primary'),
      btn('Extract to a folder…', all(async busy => {
        const dir = await pickFolder(); if (!dir) return; let done = 0, n = 0;
        // In groups, so a big archive never has to be in memory all at once.
        for (let i = 0; i < files.length;) { const group = []; let size = 0; while (i < files.length && (!group.length || size + files[i].size <= 48 << 20) && group.length < 200) { size += files[i].size; group.push(i++); }
          if (busy.signal.aborted) return h('div', { class: 'note' }, `Stopped. ${n} of ${files.length} files are in ${dir}.`);
          const got = await a.readMany(group, { signal: busy.signal }); await saveMany(dir, got); n += got.length; done += size; busy.onProgress(total ? done / total : 1, `Extracted ${n.toLocaleString()} of ${files.length.toLocaleString()} files`); }
        return h('div', { class: 'ok-box' }, `Extracted ${n.toLocaleString()} ${n === 1 ? 'file' : 'files'} to ${dir}.`); }))];
    const rows = files.slice(0, 2000).map((e, i) => [e.name, fmtBytes(e.size), h('div', { class: 'row' }, btn('Save', () => saveEntry(a, i), 'small'))]);
    out.replaceChildren(statGrid([['Archive', a.label], ['Files', files.length], ['Unpacked size', fmtBytes(total)], ['Packed size', fmtBytes(f.size)]]),
      files.length ? h('div', { class: 'row' }, ...acts) : '', status, ...remarks(a), files.length ? table(['File', 'Size', ''], rows) : h('div', { class: 'note' }, 'There are no files in this archive.'), files.length > 2000 ? h('div', { class: 'note' }, `Showing 2,000 of ${files.length}.`) : '');
  });
  root.append(fileZone({ accept: ARCHIVES, label: 'Choose an archive', onFiles: run }), out,
    h('div', { class: 'note' }, 'Opens ZIP (including Office files, EPUB and JAR), 7z, TAR, TAR.GZ and GZ, also when a ZIP or 7z is locked with a password you know. RAR is not supported.'));
  if (ctx.files?.[0]) run(ctx.files);
}

function browse(root, ctx) {
  const out = h('div');
  const run = opener(root, out, (a, f) => {
    const entries = a.entries.map((e, i) => ({ ...e, i })); const tree = { d: Object.create(null), files: [] };
    for (const e of entries) { const parts = e.name.split('/').filter(Boolean); let n = tree; for (const p of parts.slice(0, -1)) n = n.d[p] ||= { d: Object.create(null), files: [] }; n.files.push(e); }
    const pane = h('div', { class: 'panel', style: { minHeight: '200px' } }, h('div', { class: 'note' }, 'Pick a file on the left to preview it.'));
    const filter = input({ placeholder: 'Filter by name' }); let turn = 0;
    const open = e => async ev => { ev.preventDefault(); const mine = ++turn; const hd = h('div', { class: 'row' }, h('b', null, e.name), h('span', { class: 'note' }, fmtBytes(e.size)), btn('Save', () => saveEntry(a, e.i), 'small')); pane.replaceChildren(hd, spinner('Unpacking…'));
      let el; try { el = preview(e, new Uint8Array(await (await a.read(e.i, e.size > PREVIEW_MAX ? 200000 : 0)).arrayBuffer())); } catch (x) { el = err(x); } if (mine === turn) pane.replaceChildren(hd, el); };
    const side = h('div', { class: 'panel', style: { maxHeight: '560px', overflow: 'auto' } });
    const node = (name, n, depth) => { const det = h('details', { open: depth < 1 }, h('summary', null, '▸ ' + name)); const fill = () => { if (det.children.length > 1) return; const list = n.files.sort((x, y) => x.name.localeCompare(y.name)); det.append(h('div', { style: { paddingLeft: '14px' } }, ...Object.entries(n.d).sort((x, y) => x[0] < y[0] ? -1 : 1).map(([k, v]) => node(k, v, depth + 1)), ...list.slice(0, 2000).map(e => h('div', null, h('a', { href: '#', onclick: open(e) }, e.name.split('/').pop()), h('span', { class: 'note' }, ' ' + fmtBytes(e.size)))), list.length > 2000 ? h('div', { class: 'note' }, `…and ${(list.length - 2000).toLocaleString()} more. Use the filter to find them.`) : '')); }; if (depth < 1) fill(); else det.addEventListener('toggle', fill); return det; };
    const drawTree = () => { const q = filter.value.toLowerCase(); if (!q) return side.replaceChildren(node(f.name, tree, 0)); side.replaceChildren(...entries.filter(e => e.name.toLowerCase().includes(q)).slice(0, 500).map(e => h('div', null, h('a', { href: '#', onclick: open(e) }, e.name)))); };
    filter.addEventListener('input', debounce(drawTree, 120)); drawTree();
    out.replaceChildren(h('div', { class: 'note' }, `${a.label} · ${entries.length} files`), ...remarks(a), filter, h('div', { class: 'grid2', style: { gridTemplateColumns: 'minmax(220px,1fr) 2fr' } }, side, pane));
  });
  root.append(fileZone({ accept: ARCHIVES, label: 'Choose an archive to browse', onFiles: run }), out);
  if (ctx.files?.[0]) run(ctx.files);
}

function zipc(root, ctx) {
  let items = []; const list = h('div'); const name = input({ value: 'archive' }); const status = h('div');
  const level = select([['0', 'Store only (fastest)'], ['1', 'Fast'], ['6', 'Normal'], ['9', 'Smallest']], '6');
  const KIND = { zip: ['ZIP', 'zip'], tar: ['TAR', 'tar'], tgz: ['TAR.GZ', 'tar.gz'] }; const kind = select([['zip', 'ZIP'], ['tgz', 'TAR.GZ'], ['tar', 'TAR (not compressed)']], 'zip');
  const keep = check('Keep folder structure', true);
  const draw = () => list.replaceChildren(...items.slice(0, 1000).map((f, i) => fileRow(f, [h('span', { class: 'note' }, pathOf(f) !== f.name ? pathOf(f) : ''), btn('Remove', () => { items.splice(i, 1); draw(); }, 'small')])),
    items.length > 1000 ? h('div', { class: 'note' }, `…and ${(items.length - 1000).toLocaleString()} more files.`) : '',
    items.length ? h('div', { class: 'row' }, h('span', { class: 'note' }, `${items.length} files · ${fmtBytes(items.reduce((a, f) => a + f.size, 0))}`), btn('Clear', () => { items = []; draw(); }, 'small'), make) : '');
  const make = btn('Create ZIP', async () => {
    make.disabled = true; const busy = working('Packing…'); status.replaceChildren(busy.el); const [label, ext] = KIND[kind.value];
    try {
      const files = [...items]; const stem = (name.value || 'archive').replace(/\.(zip|tar|tgz|tar\.gz)$/i, '');
      const r = await call('files.pack', { format: kind.value, name: stem, level: +level.value, times: files.map(f => kind.value === 'zip' ? localMs(f.lastModified) : f.lastModified) }, files.map(f => ({ name: keep.input.checked ? pathOf(f) : f.name, data: f })), busy); // ZIP keeps local time, TAR keeps UTC
      const blob = r.files[0].blob; const total = files.reduce((a, f) => a + f.size, 0); status.replaceChildren();
      if (await download(blob, `${stem}.${ext}`)) toast(`${label} made: ${fmtBytes(blob.size)} from ${fmtBytes(total)}.`);
    } catch (e) { status.replaceChildren(stopped(e)); } make.disabled = false;
  }, 'primary');
  kind.addEventListener('change', () => { make.textContent = 'Create ' + KIND[kind.value][0]; level.disabled = kind.value === 'tar'; });
  const add = fs => { items.push(...fs); draw(); };
  root.append(h('div', { class: 'row' }, fileZone({ multiple: true, label: 'Add files', onFiles: add }), fileZone({ directory: true, label: 'Add a folder', onFiles: add })),
    h('div', { class: 'row' }, field('ZIP name', name), field('Compression', level), field('Kind of archive', kind), keep), list, status,
    h('div', { class: 'note' }, 'Files that are already compressed (images, video, Office files) are stored as they are, since squeezing them again saves almost nothing.'));
  if (ctx.files?.length) add(ctx.files);
}
