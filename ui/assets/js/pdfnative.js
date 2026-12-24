// PDF helpers that go through the Rust engine: choosing PDFs, and running a long job with a bar and a Cancel button.
import { h, btn, fileZone, baseName, fmtBytes, progressBar, err } from './ui.js';
import { call, callMeta } from './native.js';

/** Facts about one PDF: { pages, encrypted, needsPassword, sizes, rotations, version } and `error` when it cannot be read. */
export const pdfInfo = (file, password) => callMeta('pdf.info', { password }, [file]);
/** Choose PDFs. onLoad gets { file, name, pages, encrypted, needsPassword, sizes, rotations, error } (a list with `multiple`). */
export function pdfZone({ multiple = false, label, sub, onLoad }) {
  const zone = fileZone({ accept: 'application/pdf,.pdf', multiple, label: label || (multiple ? 'Choose PDF files' : 'Choose a PDF'), sub, onFiles: async fs => {
    const small = zone.querySelector('small'), was = small.textContent; const wait = setTimeout(() => { small.textContent = 'Reading…'; }, 250); // big files take a moment
    const res = []; for (const f of fs) { let i; try { i = await pdfInfo(f); } catch (e) { i = { error: e.message }; } const { files, ...facts } = i; res.push({ ...facts, pages: i.pages || 0, encrypted: !!i.encrypted, file: f, name: baseName(f.name) }); }
    clearTimeout(wait); small.textContent = was; onLoad(multiple ? res : res[0]); } });
  return zone; }
/** A line under a chosen file when it cannot be read at all (a password is a different matter). */
export const pdfTrouble = p => p.error && !p.encrypted ? err(p.error) : '';

/** Run work(opts) while `box` shows a bar and a Cancel button; pass opts on to call(). `show` changes the words. Resolves to undefined when cancelled. */
export async function job(box, words, work) {
  const bar = progressBar(), text = h('span', { class: 'note' }, words), stop = new AbortController(); bar.style.flex = '1 1 160px';
  const show = (p, msg) => { bar.set(p); if (msg) text.textContent = msg; };
  box.replaceChildren(h('div', { class: 'row', style: { alignItems: 'center' } }, h('span', { class: 'spin' }), text, bar, btn('Cancel', () => stop.abort(), 'small ghost')));
  try { return await work({ onProgress: show, signal: stop.signal, show }); }
  catch (e) { if (e.code === 'cancelled' || stop.signal.aborted) { box.replaceChildren(h('div', { class: 'note' }, 'Cancelled.')); return undefined; } throw e; }
}
/** call(), for operations that make one file: resolves to { blob, name, meta }. */
export async function one(op, params, inputs, opts) { const { meta, files } = await call(op, params, inputs, opts); return { blob: files[0].blob, name: files[0].name, meta }; }
export const sizeLine = (name, pages, size) => `${name} · ${pages} page${pages === 1 ? '' : 's'} · ${fmtBytes(size)}`;
