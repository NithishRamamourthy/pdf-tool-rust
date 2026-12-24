// PDF security and compression (cfg.op): protect, unlock, password, restrict, compress. Done by pdf.protect, pdf.unlock, pdf.password, pdf.restrict and pdf.compress in crates/pdf.
// "Pages as pictures" draws the pages here with pdf.js and pdf.from_pictures builds the file.
import { h, btn, download, toast, err, fmtBytes, statGrid, readBuf } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { pdfInfoLine, openJs, renderPage } from '../assets/js/pdfkit.js';
import { pdfZone, pdfTrouble, job, one } from '../assets/js/pdfnative.js';

const PERMS = [['print', 'Printing', 'full', [['full', 'Allowed'], ['low', 'Low quality only'], ['none', 'Not allowed']]], ['modify', 'Changing the document', 'all', [['all', 'Allowed'], ['annotate', 'Comments and forms only'], ['form', 'Filling forms only'], ['assembly', 'Page assembly only'], ['none', 'Not allowed']]], ['extract', 'Copying text and images', 'y', [['y', 'Allowed'], ['n', 'Not allowed']]]];

// Strong compression: redraw every page as a JPEG at the given DPI (text stops being selectable).
async function asPictures(file, { dpi, quality, gray, linear }, { show, signal }) {
  const js = await openJs(await readBuf(file)); const pics = [], sizes = [];
  try { for (let i = 1; i <= js.numPages; i++) { if (signal.aborted) throw Object.assign(new Error('Cancelled.'), { code: 'cancelled' }); show((i - 1) / js.numPages, `Page ${i} of ${js.numPages}…`); const pg = await js.getPage(i); const v = pg.getViewport({ scale: 1 }); let c = await renderPage(js, i, { dpi });
    if (gray) { const g = new OffscreenCanvas(c.width, c.height); const x = g.getContext('2d'); x.filter = 'grayscale(1)'; x.drawImage(c, 0, 0); c = g; }
    pics.push({ name: `${i}.jpg`, data: c.convertToBlob ? await c.convertToBlob({ type: 'image/jpeg', quality }) : await new Promise(r => c.toBlob(r, 'image/jpeg', quality)) }); sizes.push([v.width, v.height]); pg.cleanup(); } } finally { js.destroy?.(); }
  return one('pdf.from_pictures', { sizes, linear }, pics, { signal }); }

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
  const zone = pdfZone({ onLoad: r => { item = r; info.replaceChildren(pdfInfoLine(r), pdfTrouble(r)); if (op === 'protect' && r.encrypted) info.append(h('div', { class: 'note' }, 'This PDF already has a password. Use Change PDF Password instead.')); if (op === 'unlock' && !r.encrypted) info.append(h('div', { class: 'note' }, 'This PDF does not seem to be protected, but you can still run it to remove any leftover restrictions.')); } });
  const show = (b, suffix, extra = []) => { download(b, `${item.name}-${suffix}.pdf`); status.replaceChildren(statGrid([['Before', fmtBytes(item.file.size)], ['After', fmtBytes(b.size)], ...extra]), h('div', { class: 'row' }, btn('Download again', () => download(b, `${item.name}-${suffix}.pdf`), 'small'))); };
  const work = (name, params, words = 'Working…') => job(status, words, o => one(name, params, [item.file], o));
  async function run() { if (!item) return toast('Add a PDF first.', 'bad'); status.replaceChildren(); try { let r;
      if (op === 'protect') { if (s.user && s.owner && s.user === s.owner) toast('Using different open and owner passwords is safer.'); if (r = await work('pdf.protect', s)) show(r.blob, 'protected', [['Encryption', 'AES-256']]); }
      else if (op === 'unlock') { if (r = await work('pdf.unlock', { password: s.pw })) show(r.blob, 'unlocked'); }
      else if (op === 'password') { if (r = await work('pdf.password', { password: s.pw, user: s.user, owner: s.owner, remove: s.remove })) show(r.blob, s.remove ? 'unlocked' : 'new-password'); }
      else if (op === 'restrict') { if (r = await work('pdf.restrict', s)) show(r.blob, 'restricted'); }
      else if (op === 'compress') { if (item.encrypted) throw new Error('Unlock the PDF first.');
        r = s.how === 'pages' ? await job(status, 'Drawing the pages…', o => asPictures(item.file, { dpi: +s.dpi, quality: +s.dpi >= 150 ? .78 : +s.dpi >= 110 ? .68 : .55, gray: s.gray, linear: s.linear }, o)) : await work('pdf.compress', s, 'Compressing…'); if (!r) return; const imgs = s.how === 'pages' || (s.how === 'light' && !s.gray) ? null : r.meta;
        if (r.blob.size >= item.file.size) { status.replaceChildren(h('div', { class: 'note' }, s.how === 'light' ? 'This PDF is already well compressed, so Light could not make it smaller. Try Medium or Heavy.' : s.how === 'pages' ? 'Redrawing the pages as pictures made the file bigger, so keep the original. A lower DPI may help.' : 'This PDF could not be made smaller this way. If it is a scan, try Pages as pictures.')); return; }
        show(r.blob, 'compressed', [['Saved', Math.max(0, Math.round((1 - r.blob.size / item.file.size) * 100)) + '%'], ...(imgs ? [['Pictures re-saved', `${imgs.changed} of ${imgs.total}`]] : [])]); }
    } catch (e) { console.error(e); status.replaceChildren(err(e)); } }
  root.append(zone, info, ctl, op === 'compress' ? levelNote : '', op === 'restrict' ? h('div', { class: 'note' }, 'PDF permissions are honoured by most readers, but they are not a lock: some programs ignore them. Use a password to open for real protection.') : '', h('div', { class: 'row' }, btn({ protect: 'Protect PDF', unlock: 'Unlock PDF', password: 'Change password', restrict: 'Apply restrictions', compress: 'Compress PDF' }[op], run, 'primary')), status, h('div', { class: 'note' }, 'Your file and password never leave this computer.'));
  vis(); if (ctx.files?.length) zone.take(ctx.files);
}
