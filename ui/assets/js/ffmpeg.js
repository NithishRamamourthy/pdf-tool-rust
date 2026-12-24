// Audio and video jobs: the ffmpeg program beside the app does the work, started and checked by Rust (crates/media).
import { call, callMeta } from './native.js';
import { h, btn, progressBar } from './ui.js';

/**
 * Run one ffmpeg command. inputs: { name: File|Blob }, used under that name in args. outputs: a name, or a list of names.
 * opts: { onProgress(fraction, text), signal, expect: seconds the result should last, passes: 2 to meet a bit rate closely }
 * Resolves to a Blob (or { name: Blob } for a list) with .short set when much less came out than the file promised.
 */
export async function ffrun(args, inputs, outputs, { onProgress, signal, expect, passes } = {}) {
  const many = Array.isArray(outputs); const r = await call('media.ffmpeg', { args, outputs: [].concat(outputs), expect: expect > 0 && isFinite(expect) ? expect : null, passes: passes || 1 }, Object.entries(inputs).map(([name, data]) => ({ name, data })), { onProgress, signal });
  const res = Object.fromEntries(r.files.map(f => [f.name, Object.assign(f.blob, { short: !!r.meta.short })])); return many ? res : res[outputs];
}
const END = 8 * 1024 * 1024;
/** What is in a file: { duration, w, h (as shown), video, audio, container, kbps, tags, streams, log }. For a big file only its start and end are read. */
export async function probe(f, opts) {
  if (f.size > 3 * END) try { const at = f.size - END; const m = await callMeta('media.probe', { size: f.size, offsets: [0, at] }, [{ name: f.name, data: f.slice(0, END) }, f.slice(at)], opts); if (m.duration && (m.w || m.audio)) return m; } catch (e) { if (e.code === 'no_ffmpeg' || e.code === 'cancelled') throw e; }
  return callMeta('media.probe', {}, [f], opts);
}
/** A "Working…" row with a bar and a Cancel button. Pass job.opts to call() or ffrun(). Leaving the screen cancels the work. */
export function job(root, text = 'Working…') {
  const ac = new AbortController(); const bar = progressBar(); const label = h('span', null, text); const stop = btn('Cancel', () => { stop.disabled = true; label.textContent = 'Stopping…'; ac.abort(); }, 'small ghost');
  const gone = setInterval(() => { if (!root.isConnected) { clearInterval(gone); ac.abort(); } }, 500);
  return { el: h('div', { class: 'stack' }, h('div', { class: 'row center note' }, h('span', { class: 'spin' }), label, stop), bar), end: () => clearInterval(gone),
    opts: { signal: ac.signal, onProgress: (p, msg) => { if (ac.signal.aborted) return; bar.set(p); label.textContent = text + (p > 0 ? ` ${Math.round(p * 100)}%` : '') + (msg ? ` · ${msg}` : ''); } } };
}
export const CUT_SHORT = 'The result is shorter than the file says it should be, so the file is probably damaged or was cut off.';
