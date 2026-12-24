// File work the Files, Security and Data screens share, on top of native.js.
import { call, callMeta } from './native.js';
import { h, btn, progressBar } from './ui.js';

const PIECE = 8 << 20;
let seq = 0;
/** Checksums of one file as { 'SHA-256': 'hex…' }. Big files go to Rust in pieces, so a file of any size works without being held in memory. */
export async function hashFile(file, algos, { onProgress, signal } = {}) {
  if (file.size <= PIECE) return (await callMeta('files.hash', { algos }, [{ name: '', data: file }]))[0];
  const id = `h${Date.now()}-${++seq}`; let r = null;
  try {
    for (let o = 0; o < file.size; o += PIECE) {
      if (signal?.aborted) throw Object.assign(new Error('Cancelled.'), { code: 'cancelled' });
      r = await callMeta('files.hash_part', { id, algos, first: o === 0, last: o + PIECE >= file.size }, [{ name: '', data: file.slice(o, o + PIECE) }]);
      onProgress?.(Math.min(1, (o + PIECE) / file.size));
    }
    return r;
  } catch (e) { callMeta('files.hash_part', { id, drop: true }).catch(() => { }); throw readable(e); }
}
/** Checksums of many files, in the same order. Small ones travel together. onProgress(fraction of all bytes). */
export async function hashFiles(files, algos, { onProgress, signal } = {}) {
  const out = []; const total = files.reduce((a, f) => a + f.size, 0) || 1; let done = 0;
  for (let i = 0; i < files.length;) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled.'), { code: 'cancelled' });
    const group = []; let size = 0; while (i < files.length && files[i].size <= PIECE && size + files[i].size <= PIECE * 2 && group.length < 400) { size += files[i].size; group.push(files[i++]); }
    if (group.length) { try { out.push(...await callMeta('files.hash', { algos }, group.map(f => ({ name: '', data: f })))); } catch (e) { throw readable(e); } done += size; }
    else { const f = files[i++]; const before = done; out.push(await hashFile(f, algos, { signal, onProgress: p => onProgress?.((before + p * f.size) / total) })); done += f.size; }
    onProgress?.(done / total);
  }
  return out;
}
// The page's own words for a file that was moved, deleted or locked after it was chosen.
export const readable = e => e?.name === 'NotReadableError' || e?.name === 'NotFoundError' ? new Error('A file could not be read. It may have been moved, deleted, or be open in another program. Choose it again.') : e;
export const cancelled = e => e?.code === 'cancelled' || e?.name === 'AbortError';

/** A progress bar with a line of text and a Cancel button. Pass { onProgress, signal } on to call(). */
export function working(label = 'Working…') {
  const stop = new AbortController(); const bar = progressBar(); const text = h('span', { class: 'note' }, label);
  const el = h('div', { class: 'stack' }, h('div', { class: 'row center' }, text, btn('Cancel', () => { stop.abort(); text.textContent = 'Stopping…'; }, 'small ghost')), bar);
  return { el, signal: stop.signal, onProgress: (p, msg) => { bar.set(p); if (msg && !stop.signal.aborted) text.textContent = msg + '…'; } };
}
/** Milliseconds as ZIP wants them: in this computer's own time zone. */
export const localMs = ms => ms - new Date(ms).getTimezoneOffset() * 60000;

/** Open an archive in Rust. Entries are { name, size }; read(i) gives one as a Blob. Call close() when done with it. */
export async function openArchive(file, { onProgress, signal } = {}) {
  let r; try { r = await callMeta('files.arc_open', {}, [{ name: file.name, data: file }], { onProgress, signal }); } catch (e) { throw readable(e); }
  let password = '';
  const a = {
    get kind() { return r.kind; }, get entries() { return r.entries; }, get locked() { return r.locked; }, get links() { return r.links; }, get fixed() { return r.fixed; },
    /** Throws an error with code 'password' when it is wrong. */
    async unlock(pw, opts) { r = await callMeta('files.arc_open', { id: r.id, password: pw }, [], opts); password = pw; },
    async read(i, max) { return (await call('files.arc_read', { id: r.id, password, items: [i], ...(max ? { max } : {}) })).files[0].blob; },
    async readMany(items, opts) { return (await call('files.arc_read', { id: r.id, password, items }, [], opts)).files; },
    async zip(opts) { return (await call('files.arc_zip', { id: r.id, password, now: localMs(Date.now()) }, [], opts)).files[0].blob; },
    close() { callMeta('files.arc_close', { id: r.id }).catch(() => { }); },
  };
  return a;
}
/** Run fn once, when the element has left the page. */
export function whenGone(el, fn) { let seen = el.isConnected; const o = new MutationObserver(() => { if (el.isConnected) seen = true; else if (seen) { o.disconnect(); fn(); } }); o.observe(document.body, { childList: true, subtree: true }); }
