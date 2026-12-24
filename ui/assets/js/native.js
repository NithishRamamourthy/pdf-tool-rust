// The bridge between the screens and the Rust engine.
//
//   const { meta, files } = await call('pdf.merge', { ranges: ['1-3', ''] }, [fileA, fileB]);
//   files -> [{ name, mime, blob }]
//
// One call is one binary frame each way:  u32 LE header length | JSON header | file bytes, one after another.
//   request header  { op, params, job, inputs: [{ name, mime, size } | { name, mime, spool }] }
//   reply header    { meta, files: [{ name, mime, size } | { name, mime, size, spool }] }   or   { error }
// Big files ("spool") are sent and fetched in pieces through a temporary file, so nothing has to fit in one message.
const INLINE_MAX = 24 * 1024 * 1024, CHUNK = 8 * 1024 * 1024;
const T = window.__TAURI_INTERNALS__;
export const inApp = !!T;
/** An empty page with rules of its own, for frames that run people's code (see src-tauri/src/sandbox.html). */
export const sandboxURL = () => (T ? T.convertFileSrc('', 'sandbox') : '/__sandbox/');
const enc = new TextEncoder(), dec = new TextDecoder();

// In the app this goes over Tauri's own channel. The test bridge (crates/testbridge) answers the same frames over HTTP; it is never part of the app.
async function send(frame) {
  if (T) { const r = await T.invoke('native_call', frame); return r instanceof ArrayBuffer ? new Uint8Array(r) : new Uint8Array(r); }
  const r = await fetch('/__native', { method: 'POST', body: frame });
  if (!r.ok) throw new Error('The engine did not answer (' + r.status + ').');
  return new Uint8Array(await r.arrayBuffer());
}
function pack(header, parts) {
  const head = enc.encode(JSON.stringify(header)); let n = 4 + head.length; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); new DataView(out.buffer).setUint32(0, head.length, true); out.set(head, 4);
  let o = 4 + head.length; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
function unpack(buf) {
  const len = new DataView(buf.buffer, buf.byteOffset, 4).getUint32(0, true); const head = JSON.parse(dec.decode(buf.subarray(4, 4 + len)));
  if (head.error) throw Object.assign(new Error(head.error), { code: head.code }); let o = 4 + len;
  const files = (head.files || []).map(f => { if (f.spool) return f; const b = buf.subarray(o, o + f.size); o += f.size; return { ...f, bytes: b }; });
  return { meta: head.meta ?? null, files };
}
const raw = (op, params = {}, inputs = [], parts = [], job) => send(pack({ op, params, inputs, job }, parts)).then(unpack);
const asBlob = d => d instanceof Blob ? d : new Blob([d]);
let seq = 0; const newId = () => Date.now().toString(36) + '-' + (++seq) + '-' + Math.random().toString(36).slice(2, 8);

// Big results also stay on disk until they are saved or used again, so saving one does not send it a second time.
const kept = new WeakMap(); const gone = new FinalizationRegistry(id => raw('core.spool_drop', { id }).catch(() => { }));
const stopIf = signal => { if (signal?.aborted) throw Object.assign(new Error('Cancelled.'), { code: 'cancelled' }); };
async function prepare(inputs, { onProgress, signal } = {}) {
  const heads = [], parts = []; let room = INLINE_MAX;
  for (const it of inputs) {
    if (it == null) continue;
    const src = it instanceof Blob || it instanceof Uint8Array || it instanceof ArrayBuffer || typeof it === 'string' ? { data: it } : it; // or { name, data }
    const data = typeof src.data === 'string' ? enc.encode(src.data) : src.data;
    const name = src.name || data.name || ''; const mime = src.mime || data.type || ''; const size = data.size ?? data.byteLength;
    const id0 = kept.get(data); if (id0) { kept.delete(data); gone.unregister(data); heads.push({ name, mime, spool: id0 }); continue; }
    if (size <= room) { room -= size; const b = data instanceof Uint8Array ? data : new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data); heads.push({ name, mime, size: b.length }); parts.push(b); }
    else { const id = newId(); const blob = asBlob(data); for (let o = 0; o < blob.size; o += CHUNK) { if (signal?.aborted) await raw('core.spool_drop', { id }).catch(() => { }); stopIf(signal); onProgress?.(0, `reading the file, ${Math.round(o / blob.size * 100)}%`); const b = new Uint8Array(await blob.slice(o, o + CHUNK).arrayBuffer()); await raw('core.spool_put', { id, offset: o }, [{ size: b.length }], [b]); } heads.push({ name, mime, spool: id }); }
  }
  return { heads, parts };
}
async function collect(f) {
  if (!f.spool) return new Blob([f.bytes.slice()], { type: f.mime || '' });
  const parts = []; for (let o = 0; o < f.size; o += CHUNK) { const r = await raw('core.spool_get', { id: f.spool, offset: o, len: Math.min(CHUNK, f.size - o) }); parts.push(new Blob([r.files[0].bytes.slice()])); }
  const blob = new Blob(parts, { type: f.mime || '' }); kept.set(blob, f.spool); gone.register(blob, f.spool, blob); return blob;
}

/**
 * Run one engine operation.
 * inputs: File | Blob | Uint8Array | string | { name, data, mime }
 * opts: { onProgress(fraction, message), signal: AbortSignal }
 */
export async function call(op, params = {}, inputs = [], { onProgress, signal } = {}) {
  stopIf(signal); const { heads, parts } = await prepare(inputs, { onProgress, signal }); stopIf(signal); const job = newId(); let done = false;
  const stop = () => raw('core.cancel', { job }).catch(() => { }); signal?.addEventListener('abort', stop);
  if (onProgress) (async () => { while (!done) { await new Promise(r => setTimeout(r, 200)); if (done) break; try { const r = await raw('core.progress', { job }); if (r.meta && !done) onProgress(r.meta.p, r.meta.msg || ''); } catch { } } })();
  try {
    const r = await raw(op, params, heads, parts, job);
    const files = []; for (const f of r.files) files.push({ name: f.name, mime: f.mime, blob: await collect(f) });
    return { meta: r.meta, files };
  } finally { done = true; signal?.removeEventListener('abort', stop); }
}
/** Run an operation that makes one file and get its Blob. */
export const callBlob = async (...a) => (await call(...a)).files[0].blob;
/** Run an operation that only returns facts. */
export const callMeta = async (...a) => (await call(...a)).meta;

/** Save a file to the person's Downloads folder (or where they choose, if they turned that on in Settings). Resolves to { path } or null when cancelled. */
export async function saveFile(blob, name) {
  const { meta } = await call('core.save', { name }, [{ name, data: blob }]);
  if (meta?.path) { window.__lastSaved = meta; window.dispatchEvent(new CustomEvent('native-saved', { detail: meta })); }
  return meta?.path ? meta : null;
}
export const reveal = path => callMeta('core.reveal', { path });
export const openFile = path => callMeta('core.open', { path });
export const pickFolder = async () => (await callMeta('core.pick_folder'))?.path || null;
/** Write many files under a folder the person picked. entries: [{ name (may contain /), data }] */
export const saveMany = (dir, entries) => callMeta('core.save_many', { dir }, entries.map(e => ({ name: e.name, data: e.data ?? e.blob })));
export const settings = { get: () => callMeta('core.settings_get'), set: v => callMeta('core.settings_set', v) };
