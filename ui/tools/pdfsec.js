// PDF security and compression with qpdf compiled to WebAssembly (cfg.op): protect, unlock, password, restrict, compress.
import { h, btn, download, toast, spinner, err, fmtBytes, statGrid } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { qpdf, pdfZone, pdfInfoLine, openJs, renderPage, newLib, saveLib, readBytes } from '../assets/js/pdfkit.js';
import { lib } from '../assets/js/ui.js';

const PERMS = [['print', 'Printing', 'full', [['full', 'Allowed'], ['low', 'Low quality only'], ['none', 'Not allowed']]], ['modify', 'Changing the document', 'all', [['all', 'Allowed'], ['annotate', 'Comments and forms only'], ['form', 'Filling forms only'], ['assembly', 'Page assembly only'], ['none', 'Not allowed']]], ['extract', 'Copying text and images', 'y', [['y', 'Allowed'], ['n', 'Not allowed']]]];
const permArgs = s => [`--print=${s.print}`, `--modify=${s.modify}`, `--extract=${s.extract}`];
const qerr = (r, what) => { const m = r.out.split('\n').filter(l => /invalid password|not encrypted|error|damaged/i.test(l)).join(' ').replace(/\/in\.pdf:?/g, 'The PDF'); return new Error(/invalid password/i.test(r.out) ? 'That password is not right for this PDF.' : `${what} did not work. ${m}`.trim()); };

export async function protect(bytes, { user = '', owner = '', perms, current = '' }) { if (!user && !owner) throw new Error('Type a password.'); const pw = current ? [`--password=${current}`] : []; const r = await qpdf([...pw, '--encrypt', user, owner || user, '256', ...(perms ? permArgs(perms) : []), '--', '/in.pdf', '/out.pdf'], { 'in.pdf': bytes }); const out = r.read('out.pdf'); if (r.rc === 2 || !out) throw qerr(r, 'Protecting'); return out; }
export async function unlock(bytes, password = '') { const r = await qpdf([`--password=${password}`, '--decrypt', '/in.pdf', '/out.pdf'], { 'in.pdf': bytes }); const out = r.read('out.pdf'); if (r.rc === 2 || !out) throw qerr(r, 'Unlocking'); return out; }
export async function encInfo(bytes, password = '') { const r = await qpdf([`--password=${password}`, '--show-encryption', '/in.pdf'], { 'in.pdf': bytes }); return r; }
export async function lossless(bytes, { linear = false } = {}) { const r = await qpdf(['--object-streams=generate', '--compress-streams=y', '--recompress-flate', '--compression-level=9', '--remove-unreferenced-resources=yes', ...(linear ? ['--linearize'] : []), '/in.pdf', '/out.pdf'], { 'in.pdf': bytes }); const out = r.read('out.pdf'); if (r.rc === 2 || !out) throw qerr(r, 'Compressing'); return out; }
// Strong compression: redraw every page as a JPEG at the given DPI (text stops being selectable).
export async function rasterize(bytes, { dpi = 110, quality = .7, gray = false, onPage } = {}) { const js = await openJs(bytes); const out = await newLib(); for (let i = 1; i <= js.numPages; i++) { onPage && onPage(i, js.numPages); const pg = await js.getPage(i); const v = pg.getViewport({ scale: 1 }); const c = await renderPage(js, i, { dpi }); if (gray) { const x = c.getContext('2d'); x.filter = 'grayscale(1)'; x.drawImage(c, 0, 0); }
    const jpg = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', quality))).arrayBuffer()); const img = await out.embedJpg(jpg); const p = out.addPage([v.width, v.height]); p.drawImage(img, { x: 0, y: 0, width: v.width, height: v.height }); } return new Uint8Array(await out.save()); }

export default function mount(root, ctx) {
  const op = ctx.cfg.op; const s = {}; let item = null; const info = h('div'); const status = h('div');
  const permSpec = PERMS.map(([key, label, value, options]) => ({ key, type: 'select', label, options, value }));
  const spec = { protect: [{ key: 'user', label: 'Password to open', value: '', placeholder: 'Required to open the file' }, { key: 'owner', label: 'Owner password (optional)', value: '', placeholder: 'Needed to change permissions' }, ...permSpec],
    unlock: [{ key: 'pw', label: 'Current password', value: '', placeholder: 'Leave empty if it opens without one' }],
    password: [{ key: 'pw', label: 'Current password', value: '' }, { key: 'user', label: 'New password to open', value: '' }, { key: 'owner', label: 'New owner password (optional)', value: '' }, { key: 'remove', type: 'check', label: 'Remove the password instead', value: false }],
    restrict: [{ key: 'owner', label: 'Owner password', value: '', hint: 'People can open the file freely. This password is needed to lift the limits.' }, ...permSpec.map(p => ({ ...p, value: p.key === 'print' ? 'low' : p.key === 'modify' ? 'none' : 'n' }))],
    compress: [{ key: 'how', type: 'seg', options: [['light', 'Light'], ['medium', 'Medium'], ['heavy', 'Heavy'], ['pages', 'Pages as pictures']], value: 'medium' }, { key: 'dpi', type: 'select', label: 'Picture pages at', options: [['150', '150 DPI'], ['110', '110 DPI'], ['72', '72 DPI (smallest)']], value: '110' }, { key: 'gray', type: 'check', label: 'Greyscale', value: false }, { key: 'linear', type: 'check', label: 'Optimise for fast web viewing', value: false }] }[op];
  const LEVEL_NOTE = { light: 'Light: lossless. Tidies and recompresses the file without changing how anything looks.', medium: 'Medium: also re-saves the pictures inside at up to 1600 pixels and good JPEG quality. Text stays sharp and selectable.', heavy: 'Heavy: pictures go down to 1000 pixels at lower JPEG quality. Text stays selectable; photos look softer.', pages: 'Pages as pictures: every page is redrawn as one JPEG. Best for scans; text can no longer be selected.' };
  const levelNote = h('div', { class: 'note' });
  const vis = () => { if (op !== 'compress') return; levelNote.textContent = LEVEL_NOTE[s.how]; ctl.querySelector('[data-key="dpi"]').style.display = s.how === 'pages' ? '' : 'none'; };
  const ctl = controls(spec, s, vis); if (['protect', 'unlock', 'password', 'restrict'].includes(op)) ctl.querySelectorAll('[data-key="user"] input,[data-key="owner"] input,[data-key="pw"] input').forEach(i => { i.type = 'password'; i.autocomplete = 'new-password'; });
  const zone = pdfZone({ onLoad: r => { item = r; info.replaceChildren(pdfInfoLine(r)); if (op === 'protect' && r.encrypted) info.append(h('div', { class: 'note' }, 'This PDF already has a password. Use Change PDF Password instead.')); if (op === 'unlock' && !r.encrypted) info.append(h('div', { class: 'note' }, 'This PDF does not seem to be protected, but you can still run it to remove any leftover restrictions.')); } });
  const show = (bytes, suffix, extra = []) => { const b = new Blob([bytes], { type: 'application/pdf' }); download(b, `${item.name}-${suffix}.pdf`); status.replaceChildren(statGrid([['Before', fmtBytes(item.file.size)], ['After', fmtBytes(b.size)], ...extra]), h('div', { class: 'row' }, btn('Download again', () => download(b, `${item.name}-${suffix}.pdf`), 'small'))); };
  async function run() { if (!item) return toast('Add a PDF first.', 'bad'); status.replaceChildren(spinner()); try {
      if (op === 'protect') { if (s.user && s.owner && s.user === s.owner) toast('Using different open and owner passwords is safer.'); show(await protect(item.bytes, { user: s.user, owner: s.owner, perms: s }), 'protected', [['Encryption', 'AES-256']]); }
      else if (op === 'unlock') show(await unlock(item.bytes, s.pw), 'unlocked');
      else if (op === 'password') { const open = await unlock(item.bytes, s.pw); show(s.remove ? open : await protect(open, { user: s.user, owner: s.owner }), s.remove ? 'unlocked' : 'new-password'); }
      else if (op === 'restrict') { if (!s.owner) throw new Error('Type an owner password.'); const src = item.encrypted ? await unlock(item.bytes, '') : item.bytes; show(await protect(src, { user: '', owner: s.owner, perms: s }), 'restricted'); }
      else if (op === 'compress') { if (item.encrypted) throw new Error('Unlock the PDF first.'); let out, imgs = null;
        if (s.how === 'pages') { out = await rasterize(item.bytes, { dpi: +s.dpi, quality: +s.dpi >= 150 ? .78 : +s.dpi >= 110 ? .68 : .55, gray: s.gray, onPage: (i, n) => status.replaceChildren(spinner(`Page ${i} of ${n}…`)) }); out = await lossless(out, { linear: s.linear }); }
        else { let src = item.bytes; if (s.how !== 'light' || s.gray) { const r = await shrinkImages(src, { maxPx: s.how === 'heavy' ? 1000 : s.how === 'medium' ? 1600 : 1e6, quality: s.how === 'heavy' ? .5 : s.how === 'medium' ? .72 : .85, gray: s.gray, onImage: (i, n) => status.replaceChildren(spinner(`Picture ${i} of ${n}…`)) }); src = r.bytes; imgs = r; } out = await lossless(src, { linear: s.linear }); }
        if (out.length >= item.bytes.length) { status.replaceChildren(h('div', { class: 'note' }, s.how === 'light' ? 'This PDF is already well compressed, so Light could not make it smaller. Try Medium or Heavy.' : s.how === 'pages' ? 'Redrawing the pages as pictures made the file bigger, so keep the original. A lower DPI may help.' : 'This PDF could not be made smaller this way. If it is a scan, try Pages as pictures.')); return; }
        show(out, 'compressed', [['Saved', Math.max(0, Math.round((1 - out.length / item.bytes.length) * 100)) + '%'], ...(imgs ? [['Pictures re-saved', `${imgs.changed} of ${imgs.total}`]] : [])]); }
    } catch (e) { console.error(e); status.replaceChildren(err(e)); } }
  root.append(zone, info, ctl, op === 'compress' ? levelNote : '', op === 'restrict' ? h('div', { class: 'note' }, 'PDF permissions are honoured by most readers, but they are not a lock: some programs ignore them. Use a password to open for real protection.') : '', h('div', { class: 'row' }, btn({ protect: 'Protect PDF', unlock: 'Unlock PDF', password: 'Change password', restrict: 'Apply restrictions', compress: 'Compress PDF' }[op], run, 'primary')), status, h('div', { class: 'note' }, 'Your file and password never leave this computer.'));
  vis(); if (ctx.files?.length) zone.take(ctx.files);
}

// Re-save the pictures inside a PDF as smaller JPEGs, leaving text and drawings untouched.
// Handles 8-bit RGB and grey images stored as JPEG (DCTDecode) or Flate (with or without PNG predictors).
export async function shrinkImages(bytes, { maxPx = 1600, quality = .72, gray = false, onImage } = {}) {
  const L = await lib.pdflib(); const { PDFName, PDFRawStream, PDFNumber, PDFArray, PDFDict } = L; const ff = await lib.fflate();
  const doc = await L.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }); const ctxp = doc.context;
  const N = n => PDFName.of(n); const list = [];
  for (const [ref, obj] of ctxp.enumerateIndirectObjects()) if (obj instanceof PDFRawStream && obj.dict.get(N('Subtype')) === N('Image')) list.push([ref, obj]);
  let changed = 0, i = 0;
  for (const [ref, obj] of list) { i++; onImage?.(i, list.length); const d = obj.dict;
    try {
      if (d.get(N('ImageMask'))?.toString() === 'true' || d.get(N('Mask')) instanceof PDFArray || d.get(N('Decode'))) continue;
      const bpc = d.lookup(N('BitsPerComponent')); if (!(bpc instanceof PDFNumber) || bpc.asNumber() !== 8) continue;
      let cs = d.lookup(N('ColorSpace')); let comps = 0;
      if (cs === N('DeviceRGB')) comps = 3; else if (cs === N('DeviceGray')) comps = 1;
      else if (cs instanceof PDFArray && cs.lookup(0) === N('ICCBased')) { const icc = cs.lookup(1); const n = icc?.dict?.lookup(N('N'))?.asNumber?.(); if (n === 3 || n === 1) comps = n; }
      if (!comps) continue;
      let filter = d.lookup(N('Filter')); if (filter instanceof PDFArray) { if (filter.size() !== 1) continue; filter = filter.lookup(0); }
      const W = d.lookup(N('Width')).asNumber(), H = d.lookup(N('Height')).asNumber(); if (W * H < 4096) continue;
      let bmp;
      if (filter === N('DCTDecode')) bmp = await createImageBitmap(new Blob([obj.contents], { type: 'image/jpeg' }));
      else if (filter === N('FlateDecode')) { let raw = ff.unzlibSync(obj.contents); const dp = d.lookup(N('DecodeParms')); const pred = dp instanceof PDFDict ? dp.lookup(N('Predictor'))?.asNumber?.() || 1 : 1; if (pred >= 10) raw = unpredict(raw, W, comps); else if (pred !== 1) continue; if (raw.length < W * H * comps) continue;
        const rgba = new Uint8ClampedArray(W * H * 4); for (let p = 0, q = 0; p < W * H; p++, q += comps) { const r = raw[q], g = comps === 3 ? raw[q + 1] : r, b = comps === 3 ? raw[q + 2] : r; rgba.set([r, g, b, 255], p * 4); } bmp = await createImageBitmap(new ImageData(rgba, W, H)); }
      else continue;
      const k = Math.min(1, maxPx / Math.max(W, H)); const w = Math.max(1, Math.round(W * k)), hh = Math.max(1, Math.round(H * k));
      const c = new OffscreenCanvas(w, hh); const x = c.getContext('2d'); if (gray || comps === 1) x.filter = 'grayscale(1)'; x.fillStyle = '#fff'; x.fillRect(0, 0, w, hh); x.drawImage(bmp, 0, 0, w, hh);
      const jpg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer());
      if (jpg.length > obj.contents.length * .9) continue;
      const nd = ctxp.obj({ Type: 'XObject', Subtype: 'Image', Width: w, Height: hh, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', Length: jpg.length });
      for (const key of ['SMask', 'Intent', 'Interpolate']) { const v = d.get(N(key)); if (v) nd.set(N(key), v); }
      ctxp.assign(ref, PDFRawStream.of(nd, jpg)); changed++;
    } catch (e) { console.warn('Skipped a picture', e); } }
  return { bytes: await doc.save({ useObjectStreams: true }), changed, total: list.length };
}
// Undo PNG row filters (PDF Predictor 10-15).
function unpredict(data, w, comps) { const stride = w * comps, rows = Math.floor(data.length / (stride + 1)); const out = new Uint8Array(rows * stride); let prev = new Uint8Array(stride);
  for (let r = 0; r < rows; r++) { const t = data[r * (stride + 1)], src = data.subarray(r * (stride + 1) + 1, (r + 1) * (stride + 1)), cur = out.subarray(r * stride, (r + 1) * stride);
    for (let i = 0; i < stride; i++) { const a = i >= comps ? cur[i - comps] : 0, b = prev[i], c = i >= comps ? prev[i - comps] : 0; let v = src[i];
      if (t === 1) v += a; else if (t === 2) v += b; else if (t === 3) v += (a + b) >> 1; else if (t === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; } cur[i] = v & 255; }
    prev = cur; } return out; }
