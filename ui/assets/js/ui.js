// Shared helpers for every tool.
import { saveFile, reveal, callBlob } from './native.js';
export const BASE = new URL('../../', import.meta.url).href; // site root

// Let tool code pass null or false to append/replaceChildren/before/after to mean "nothing" (the DOM would print "null").
for (const P of [Element.prototype, DocumentFragment.prototype]) for (const m of ['append', 'prepend', 'replaceChildren']) { const orig = P[m]; if (orig && !orig.__og) { P[m] = function (...k) { return orig.apply(this, k.filter(x => x != null && x !== false)); }; P[m].__og = true; } }
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Tiny element builder: h('div', {class:'x', onclick}, child, 'text') */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) if (sv != null) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv); }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && !['list', 'form', 'type'].includes(k) && typeof v !== 'string') el[k] = v;
    else if (k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const svgNS = 'http://www.w3.org/2000/svg';
export function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const c of kids.flat()) if (c != null) el.append(c);
  return el;
}

export function fmtBytes(n) {
  if (n == null || isNaN(n)) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; n = Number(n);
  while (Math.abs(n) >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i ? n.toFixed(n < 10 ? 2 : 1) : n) + ' ' + u[i];
}
export const fmtNum = (n, d = 2) => Number.isFinite(n) ? Number(n.toFixed(d)).toLocaleString(undefined, { maximumFractionDigits: d }) : '—';
export const pct = (a, b) => b ? ((1 - a / b) * 100) : 0;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const escapeHTML = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function debounce(fn, ms = 200) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

export const baseName = n => (n || 'file').replace(/\.[^.]+$/, '');
export const extOf = n => ((n || '').match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
export const swapExt = (n, e) => baseName(n) + (e ? '.' + e.replace(/^\./, '') : '');

const scripts = new Map();
/** Load a vendored classic script once. Path is relative to the site root. */
export function loadScript(path) {
  if (!scripts.has(path)) scripts.set(path, new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = BASE + path; el.onload = res; el.onerror = () => { scripts.delete(path); rej(new Error('Could not load ' + path)); };
    document.head.append(el);
  }));
  return scripts.get(path);
}
const styles = new Set();
export function loadCSS(path) {
  if (styles.has(path)) return; styles.add(path);
  document.head.append(h('link', { rel: 'stylesheet', href: BASE + path }));
}
/** Libraries we vendor, loaded on demand. Each returns the global. */
export const lib = {
  pdflib: () => loadScript('vendor/pdf-lib.min.js').then(() => window.PDFLib),
  fflate: () => loadScript('vendor/fflate.min.js').then(() => window.fflate),
  yaml: () => loadScript('vendor/js-yaml.min.js').then(() => window.jsyaml),
  diff: () => loadScript('vendor/diff.min.js').then(() => window.Diff),
  sql: () => loadScript('vendor/sql-formatter.min.js').then(() => window.sqlFormatter),
  papa: () => loadScript('vendor/papaparse.min.js').then(() => window.Papa),
  qrcode: () => loadScript('vendor/qrcode.js').then(() => window.qrcode),
  marked: () => loadScript('vendor/marked.umd.js').then(() => window.marked),
  purify: () => loadScript('vendor/purify.min.js').then(() => window.DOMPurify),
  turndown: () => loadScript('vendor/turndown.js').then(() => window.TurndownService),
  beautify: () => Promise.all(['vendor/beautify.js', 'vendor/beautify-css.js', 'vendor/beautify-html.js'].map(loadScript)).then(() => ({ js: window.js_beautify, css: window.css_beautify, html: window.html_beautify })),
  chart: () => loadScript('vendor/chart.umd.min.js').then(() => window.Chart),
  barcode: () => loadScript('vendor/JsBarcode.all.min.js').then(() => window.JsBarcode),
  jsqr: () => loadScript('vendor/jsQR.js').then(() => window.jsQR),
  hljs: () => { loadCSS('vendor/hljs-theme.css'); return loadScript('vendor/highlight.min.js').then(() => window.hljs); },
  katex: () => { loadCSS('vendor/katex/katex.min.css'); return loadScript('vendor/katex/katex.min.js').then(() => window.katex); },
  mammoth: () => loadScript('vendor/mammoth.browser.min.js').then(() => window.mammoth),
  xlsx: () => loadScript('vendor/xlsx.full.min.js').then(() => window.XLSX),
  utif: async () => { if (!window.pako) { const f = await lib.fflate(); window.pako = { inflate: d => f.unzlibSync(d) }; } return loadScript('vendor/UTIF.js').then(() => window.UTIF); },
  exifr: () => loadScript('vendor/exifr.umd.js').then(() => window.exifr),
  jsonpath: () => loadScript('vendor/jsonpath-plus.min.js').then(() => window.JSONPath.JSONPath || window.JSONPath),
  cronstrue: () => loadScript('vendor/cronstrue.min.js').then(() => window.cronstrue),
  fontkit: () => loadScript('vendor/fontkit.umd.min.js').then(() => window.fontkit),
  gifenc: () => import(BASE + 'vendor/gifenc.esm.js'),
  gifuct: () => import(BASE + 'vendor/gifuct.esm.js'),
  svgo: () => import(BASE + 'vendor/svgo.browser.js'),
  pdfjs: async () => {
    const m = await import(BASE + 'vendor/pdfjs/pdf.min.mjs');
    m.GlobalWorkerOptions.workerSrc = BASE + 'vendor/pdfjs/pdf.worker.min.mjs';
    return m;
  },
};

export async function readText(f) { return await f.text(); }
export async function readBuf(f) { return new Uint8Array(await f.arrayBuffer()); }
export function readDataURL(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); }); }

/** Load an image from File/Blob/URL. */
export function loadImg(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = src instanceof Blob ? URL.createObjectURL(src) : src;
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('This browser could not decode that image.'));
    img.decoding = 'async';
    img.src = url;
  });
}
export function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return [c, c.getContext('2d', { willReadFrequently: true })]; }
export function imgToCanvas(img, w = img.naturalWidth || img.width, hh = img.naturalHeight || img.height) { const [c, x] = makeCanvas(w, hh); x.drawImage(img, 0, 0, c.width, c.height); return c; }
export function toBlob(canvas, type = 'image/png', q = 0.92) {
  return new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('Could not encode ' + type + ' in this browser.')), type, q));
}
export const mimeExt = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif', 'image/bmp': 'bmp' };

/** Save a result to disk through the engine and say where it went. */
export async function download(data, name, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
  try {
    const r = await saveFile(blob, name || 'download');
    if (r) toast(h('span', null, 'Saved ', h('b', null, r.name), ' ', h('button', { class: 'linkish', onclick: () => reveal(r.path) }, 'Show in folder')));
    return r;
  } catch (e) { console.error(e); toast('Could not save the file: ' + e.message, 'bad'); }
}
// TEMPORARY: lets a test bridge built with a single other engine crate (t.sh) save ZIPs. The app always has files.zip, so remove this and the catch in zipBlob once every area is merged.
async function zipWithoutEngine(list) { const { zipSync } = await lib.fflate(); const o = {}; for (const e of list) { let n = e.name, i = 1; while (o[n]) n = baseName(e.name) + ` (${i++})` + (extOf(e.name) ? '.' + extOf(e.name) : ''); o[n] = new Uint8Array(await new Blob([e.data]).arrayBuffer()); } return new Blob([zipSync(o)], { type: 'application/zip' }); }
/** Pack results into one ZIP. entries: [{ name (may hold folders), data or blob }]. Names that repeat get (1), (2) and so on. */
export async function zipBlob(entries, opts) {
  const files = [...entries].map(e => { const data = e.data ?? e.blob; // results from fileTool and the image tools carry .blob
    if (!(data instanceof Blob || data instanceof Uint8Array || data instanceof ArrayBuffer || typeof data === 'string')) throw new Error(`Nothing to save for ${e.name}.`);
    return { name: e.name, data }; });
  if (!files.length) throw new Error('There is nothing to put in the ZIP.');
  const now = Date.now() - new Date().getTimezoneOffset() * 60000; // ZIP keeps local time
  try { return await callBlob('files.zip', { now }, files, opts); } catch (e) { if (e.code !== 'unknown_op') throw e; return zipWithoutEngine(files); }
}

export function toast(msg, kind) {
  const t = h('div', { class: 'toast' + (kind ? ' ' + kind : '') }, msg);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), kind === 'bad' || msg instanceof Node ? 6000 : 2400);
}
export async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch { const t = h('textarea', { value: text, style: { position: 'fixed', opacity: 0 } }); document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
  toast('Copied');
}

/* ---------- Form controls ---------- */
export function field(label, control, hint) {
  return h('label', { class: 'field' }, label ? h('span', { class: 'lbl' }, label) : null, control, hint ? h('span', { class: 'hint' }, hint) : null);
}
export function btn(label, onclick, variant = '') { return h('button', { type: 'button', class: 'btn ' + variant, onclick }, label); }
export function input(props = {}) { return h('input', { type: 'text', ...props }); }
export function num(value, props = {}) { return h('input', { type: 'number', value, step: 'any', ...props }); }
export function textarea(props = {}) { return h('textarea', { spellcheck: false, ...props }); }
export function select(options, value, props = {}) {
  const el = h('select', props);
  for (const o of options) {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    el.append(h('option', { value: v }, l));
  }
  if (value != null) el.value = value;
  return el;
}
export function check(label, checked = false, onchange) {
  const cb = h('input', { type: 'checkbox', checked });
  if (onchange) cb.addEventListener('change', onchange);
  const l = h('label', { class: 'field inline' }, cb, h('span', null, label));
  l.input = cb; return l;
}
export function range(label, { min = 0, max = 100, step = 1, value = 50, unit = '', oninput } = {}) {
  const out = h('span', { class: 'mono', style: { color: 'var(--ink)' } }, value + unit);
  const r = h('input', { type: 'range', min, max, step, value });
  r.addEventListener('input', () => { out.textContent = r.value + unit; oninput && oninput(+r.value); });
  const f = h('label', { class: 'field', style: { minWidth: '160px', flex: 1 } }, h('span', { class: 'lbl', style: { display: 'flex', justifyContent: 'space-between' } }, label, out), r);
  f.input = r; Object.defineProperty(f, 'value', { get: () => +r.value, set: v => { r.value = v; out.textContent = v + unit; } });
  return f;
}
export function seg(options, value, onchange) {
  const wrap = h('div', { class: 'seg' });
  let cur = value;
  for (const o of options) {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    wrap.append(h('button', { type: 'button', class: v === cur ? 'on' : '', onclick: e => { cur = v; [...wrap.children].forEach(b => b.classList.toggle('on', b === e.currentTarget)); onchange && onchange(v); } }, l));
  }
  Object.defineProperty(wrap, 'value', { get: () => cur });
  return wrap;
}
export function color(value = '#f2b33d', oninput) { const c = h('input', { type: 'color', value }); if (oninput) c.addEventListener('input', () => oninput(c.value)); return c; }

/** Output box with copy button. Use .set(text) */
export function outBox(text = '', { lang, rows } = {}) {
  const pre = h('pre', { class: 'out-pre' + (lang ? ' lang-' + lang : '') }, text);
  if (rows) pre.style.minHeight = rows * 20 + 'px';
  const box = h('div', { class: 'out' }, pre, h('button', { type: 'button', class: 'btn small copy-btn', onclick: () => copy(pre.textContent) }, 'Copy'));
  box.set = t => { pre.textContent = t; }; box.pre = pre;
  Object.defineProperty(box, 'text', { get: () => pre.textContent });
  return box;
}
export function statGrid(items) {
  return h('div', { class: 'stat-grid' }, items.map(([k, v, small]) => h('div', { class: 'stat' }, h('div', { class: 'k' }, k), h('div', { class: 'v' + (small ? ' small' : '') }, v))));
}
export function kv(obj) {
  const el = h('div', { class: 'kv' });
  for (const [k, v] of (Array.isArray(obj) ? obj : Object.entries(obj))) el.append(h('div', null, k), h('div', null, v == null || v === '' ? '—' : String(v)));
  return el;
}
export function table(headers, rows, { numeric = [] } = {}) {
  return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
    h('thead', null, h('tr', null, headers.map(x => h('th', null, x)))),
    h('tbody', null, rows.map(r => h('tr', null, r.map((c, i) => h('td', { class: numeric.includes(i) ? 'num' : '' }, c instanceof Node ? c : String(c ?? ''))))))));
}
export function err(msg) { return h('div', { class: 'err' }, msg instanceof Error ? msg.message : String(msg)); }
export function spinner(label = 'Working…') { return h('div', { class: 'row center note' }, h('span', { class: 'spin' }), label); }
export function progressBar() { const inner = h('div'); const el = h('div', { class: 'progress' }, inner); el.set = p => inner.style.width = clamp(p, 0, 1) * 100 + '%'; return el; }

/** File picker with drag and drop and paste. onFiles(File[]) */
export function fileZone({ accept = '', multiple = false, label, sub, onFiles, directory = false } = {}) {
  const inp = h('input', { type: 'file', accept, multiple, hidden: true });
  if (directory) { inp.webkitdirectory = true; inp.multiple = true; }
  const z = h('div', { class: 'fz', tabindex: 0, role: 'button' },
    h('b', null, label || (multiple ? 'Choose files' : 'Choose a file')), ' or drop ', multiple ? 'them' : 'it', ' here',
    h('small', null, sub || describeAccept(accept)), inp);
  const take = list => { const fs = [...list].filter(f => matchAccept(f, accept)); if (!fs.length && list.length) toast('That file type does not fit this tool.', 'bad'); if (fs.length) onFiles(multiple || directory ? fs : [fs[0]]); };
  z.addEventListener('click', () => inp.click());
  z.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
  inp.addEventListener('change', () => { take(inp.files); inp.value = ''; });
  z.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over'));
  z.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); z.classList.remove('over'); take(e.dataTransfer.files); });
  const onPaste = e => { if (!z.isConnected) return document.removeEventListener('paste', onPaste); const fs = [...(e.clipboardData?.files || [])]; if (fs.length) take(fs); };
  document.addEventListener('paste', onPaste);
  z.open = () => inp.click(); z.take = take;
  return z;
}
export function describeAccept(a) {
  if (!a) return 'Any file type';
  return a.split(',').map(x => x.trim().replace('image/*', 'images').replace('audio/*', 'audio').replace('video/*', 'video').replace('application/pdf', 'PDF')).join(', ');
}
export function matchAccept(file, accept) {
  if (!accept) return true;
  const name = file.name.toLowerCase(); const type = (file.type || '').toLowerCase();
  return accept.split(',').map(s => s.trim().toLowerCase()).some(a =>
    a.startsWith('.') ? name.endsWith(a) : a.endsWith('/*') ? type.startsWith(a.slice(0, -1)) : type === a);
}

/** A file row with name, size and optional actions. */
export function fileRow(file, extra = [], thumb) {
  return h('div', { class: 'file-item' }, thumb ? h('img', { class: 'thumb', src: thumb, alt: '' }) : null,
    h('span', { class: 'fname', title: file.name }, file.name), h('span', { class: 'fsize' }, fmtBytes(file.size)), extra);
}
/** Result row: name, sizes, download button. */
export function resultRow({ name, blob, before, thumb }) {
  const delta = before ? pct(blob.size, before) : null;
  return h('div', { class: 'file-item' }, thumb ? h('img', { class: 'thumb', src: thumb, alt: '' }) : null,
    h('span', { class: 'fname', title: name }, name),
    before ? h('span', { class: 'fsize' }, fmtBytes(before) + ' → ' + fmtBytes(blob.size)) : h('span', { class: 'fsize' }, fmtBytes(blob.size)),
    delta != null ? h('span', { class: delta >= 0 ? 'gain' : 'loss' }, (delta >= 0 ? '−' : '+') + Math.abs(delta).toFixed(1) + '%') : null,
    btn('Download', () => download(blob, name), 'small'));
}

/**
 * Generic batch file tool.
 * opts: { accept, multiple, label, controls: Node|null, process: async (file, i, files) => [{name, blob, thumb?}] | {name, blob},
 *         runLabel, auto (bool: run as soon as files chosen), zipName, showBefore (bool), onFiles(files) }
 */
export function fileTool(root, ctx, opts) {
  let files = [];
  const list = h('div', { class: 'file-list' });
  const results = h('div', { class: 'results' });
  const status = h('div');
  const runBtn = btn(opts.runLabel || 'Process', run, 'primary');
  const zone = fileZone({ accept: opts.accept, multiple: opts.multiple, label: opts.label, onFiles: fs => setFiles(opts.multiple ? files.concat(fs) : fs) });
  function setFiles(fs) {
    files = fs; list.replaceChildren(...files.map((f, i) => fileRow(f, opts.multiple ? [btn('Remove', () => setFiles(files.filter((_, j) => j !== i)), 'small ghost')] : [])));
    results.replaceChildren(); status.replaceChildren();
    opts.onFiles && opts.onFiles(files);
    if (opts.auto && files.length) run();
  }
  async function run() {
    if (!files.length) return toast('Add a file first.', 'bad');
    runBtn.disabled = true; results.replaceChildren(); status.replaceChildren(spinner());
    const out = [];
    try {
      for (let i = 0; i < files.length; i++) {
        status.replaceChildren(spinner(files.length > 1 ? `Working on ${i + 1} of ${files.length}…` : 'Working…'));
        const r = await opts.process(files[i], i, files);
        for (const item of [].concat(r || [])) {
          if (!item) continue;
          out.push(item);
          results.append(resultRow({ ...item, before: opts.showBefore ? files[i].size : null }));
        }
      }
      status.replaceChildren(out.length > 1 ? h('div', { class: 'row' }, btn(`Download all (${out.length}) as ZIP`, async () => download(await zipBlob(out), opts.zipName || 'offgrid-files.zip'), 'primary')) : '');
      opts.done && opts.done(out);
    } catch (e) { console.error(e); status.replaceChildren(err(e)); }
    runBtn.disabled = false;
  }
  root.append(zone, list);
  if (opts.controls) root.append(opts.controls);
  if (!opts.auto) root.append(h('div', { class: 'row' }, runBtn));
  root.append(status, results);
  if (ctx?.files?.length) setFiles(ctx.files.filter(f => matchAccept(f, opts.accept)).slice(0, opts.multiple ? 999 : 1));
  return { run, get files() { return files; }, setFiles };
}

/**
 * Text in → text out tool.
 * opts: { run(input, ctrl) => string | {text}|{html}|Node | Promise, controls: Node, sample, placeholder, live (default true),
 *         inputLabel, outputLabel, layout: 'cols'|'stack', fileAccept, outputKind:'text'|'node', downloadName }
 */
export function textTool(root, ctx, opts) {
  const inp = textarea({ placeholder: opts.placeholder || 'Paste or type here…', value: opts.sample ?? '' });
  if (opts.rows) inp.style.minHeight = opts.rows * 20 + 'px';
  const out = outBox('');
  const nodeOut = h('div', { class: 'node-out' });
  const msg = h('div');
  const go = async () => {
    msg.replaceChildren();
    try {
      const r = await opts.run(inp.value, opts.state || {});
      if (r instanceof Node) { nodeOut.replaceChildren(r); out.hidden = true; nodeOut.hidden = false; }
      else if (r && typeof r === 'object' && 'html' in r) { nodeOut.innerHTML = r.html; out.hidden = true; nodeOut.hidden = false; }
      else { out.set(r && typeof r === 'object' ? r.text : (r ?? '')); out.hidden = false; nodeOut.hidden = true; if (r && typeof r === 'object' && r.note) msg.replaceChildren(h('div', { class: 'note' }, r.note)); }
    } catch (e) { out.set(''); nodeOut.replaceChildren(); msg.replaceChildren(err(e)); }
  };
  const live = opts.live !== false;
  const deb = debounce(go, opts.delay ?? 120);
  if (live) inp.addEventListener('input', deb);
  const actions = h('div', { class: 'row' },
    live ? null : btn(opts.runLabel || 'Run', go, 'primary'),
    opts.fileAccept !== false ? btn('Open file', () => fz.open(), 'small') : null,
    btn('Clear', () => { inp.value = ''; go(); }, 'small ghost'),
    opts.downloadName ? btn('Download result', () => download(out.text, opts.downloadName, 'text/plain'), 'small') : null,
    opts.extraActions || null);
  const fz = fileZone({ accept: opts.fileAccept || '', onFiles: async ([f]) => { inp.value = await f.text(); go(); } });
  fz.hidden = true; fz.style.display = 'none';
  const inBlock = h('div', { class: 'stack' }, field(opts.inputLabel || 'Input', inp), actions);
  const outBlock = h('div', { class: 'stack' }, field(opts.outputLabel || 'Result', h('div', null, out, nodeOut)), msg);
  nodeOut.hidden = true;
  if (opts.controls) root.append(opts.controls);
  root.append(h('div', { class: opts.layout === 'stack' ? 'stack' : 'cols' }, inBlock, outBlock), fz);
  if (opts.controls) opts.controls.addEventListener('input', deb), opts.controls.addEventListener('change', deb), opts.controls.addEventListener('click', e => { if (e.target.closest('.seg button')) deb(); });
  if (ctx?.files?.length) ctx.files[0].text().then(t => { inp.value = t; go(); }); else go();
  return { input: inp, out, go, nodeOut };
}

/** Render a list of computed rows into a results area. */
export function resultsView(rows) {
  return h('div', { class: 'stat-grid' }, rows.map(([k, v, opt = {}]) => h('div', { class: 'stat', style: opt.wide ? { gridColumn: '1/-1' } : null },
    h('div', { class: 'k' }, k), h('div', { class: 'v' + (String(v).length > 16 || opt.small ? ' small' : '') }, v))));
}

export const rand = {
  int(n) { const a = new Uint32Array(1); const lim = Math.floor(0x100000000 / n) * n; let x; do { crypto.getRandomValues(a); x = a[0]; } while (x >= lim); return x % n; },
  pick(arr) { return arr[rand.int(arr.length)]; },
  float() { const a = new Uint32Array(2); crypto.getRandomValues(a); return (a[0] * 2 ** 21 + (a[1] >>> 11)) / 2 ** 53; },
  shuffle(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rand.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; },
  bytes(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; },
};
export const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
export const b64 = {
  enc(bytes) { let s = ''; const B = 0x8000; for (let i = 0; i < bytes.length; i += B) s += String.fromCharCode.apply(null, bytes.subarray(i, i + B)); return btoa(s); },
  dec(str) { const s = atob(str.replace(/[\s]/g, '').replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.replace(/\s/g, '').length / 4) * 4, '=')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; },
  url(bytes) { return b64.enc(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
};
export const utf8 = { enc: s => new TextEncoder().encode(s), dec: b => new TextDecoder().decode(b) };
