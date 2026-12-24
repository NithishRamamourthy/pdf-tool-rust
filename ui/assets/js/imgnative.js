// Pictures and the Rust engine: sending files or canvases, keeping opened pictures there for quick previews, and getting pixels back.
import { call } from './native.js';
import { makeCanvas } from './ui.js';

/** Is it a kind the engine opens itself? AVIF, HEIC and SVG are opened by the page instead. */
export async function sniff(file) {
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer()); const at = (o, ...v) => v.every((x, i) => b[o + i] === x); const s = (o, t) => at(o, ...[...t].map(c => c.charCodeAt(0)));
  return at(0, 0xff, 0xd8, 0xff) ? 'jpeg' : at(0, 0x89, 0x50, 0x4e, 0x47) ? 'png' : s(0, 'GIF8') ? 'gif' : s(0, 'RIFF') && s(8, 'WEBP') ? 'webp' : s(0, 'BM') ? 'bmp' : at(0, 0, 0, 1, 0) || at(0, 0, 0, 2, 0) ? 'ico' : at(0, 0x49, 0x49, 42, 0) || at(0, 0x4d, 0x4d, 0, 42) ? 'tiff' : '';
}
/** A canvas as an engine input. */
export function pixels(c) { const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data; return { name: `${c.width}x${c.height}`, mime: 'application/x-rgba', data: new Uint8Array(d.buffer) }; }
/** A file (or canvas) as an engine input. */
export async function input(f) { if (f.mime) return f; if (f instanceof HTMLCanvasElement) return pixels(f); const k = await sniff(f); if (k && (k !== 'tiff' || (await call('img.info', {}, [f])).meta[0].code !== 'unsupported')) return f; const { fileToCanvas } = await import('./imgio.js'); return pixels(await fileToCanvas(f)); }
/** Pixels the engine sent back, as a canvas. */
export async function toCanvas(f) { const [w, hh] = f.name.split('x').map(Number); const [c, x] = makeCanvas(w, hh); x.putImageData(new ImageData(new Uint8ClampedArray(await f.blob.arrayBuffer()), w, hh), 0, 0); return c; }

const open = new Map(); let seq = 0; const page = Date.now().toString(36);
/** Like call(), but pictures the engine has closed to save memory are opened again. */
export async function ncall(op, params, inputs, opts) { for (let tries = 0; ; tries++) { try { return await call(op, params, inputs, opts); } catch (e) { const p = e.code === 'gone' && open.get(e.message); if (!p || tries > open.size + 1) throw e.code === 'gone' ? new Error('That picture is no longer open. Add it again.') : e; await p.reopen(); } } }

/** A picture kept open in the engine. { id, w, h (as kept), fullW, fullH, fmt, view: canvas or null } */
export class Pic {
  /** max: keep it at most this big. view: also get its pixels, at most this big (0 = all). file: keep the file too, so it can be saved unchanged. */
  static async open(src, { max = 0, view, file = false } = {}) { const p = new Pic(); p.id = `${page}-${++seq}`; p.source = src; const load = async v => call('img.load', { id: p.id, max, file, ...(v == null ? {} : { view: v }) }, [await input(p.source)]); p.reopen = () => load(); const r = await load(view); Object.assign(p, r.meta); p.view = r.files[0] ? await toCanvas(r.files[0]) : null; open.set(p.id, p); return p; }
  /** The result of steps on this picture, kept open as a new one (at most `max` px). fullW and fullH are its real size. */
  async derive(steps, max) { const p = new Pic(); p.id = `${page}-${++seq}`; p.fmt = this.fmt; const make = () => this.run(steps, { fmt: 'raw', view: max, hold: p.id }); p.reopen = make; const r = await make(); p.view = await toCanvas(r.files[0]); Object.assign(p, { w: p.view.width, h: p.view.height, fullW: r.meta.w, fullH: r.meta.h }); open.set(p.id, p); return p; }
  run(steps, out, inputs, opts) { return ncall('img.run', { id: this.id, steps, out }, inputs, opts); }
  /** Pixels after these steps, as a canvas of at most `max` px. */
  async look(steps, max = 0, inputs) { return toCanvas((await this.run(steps, { fmt: 'raw', view: max }, inputs)).files[0]); }
  close() { open.delete(this.id); call('img.drop', { ids: [this.id] }).catch(() => { }); }
}
// Leaving a tool closes its pictures.
window.addEventListener('hashchange', () => { if (!open.size) return; const ids = [...open.keys()]; open.clear(); call('img.drop', { ids }).catch(() => { }); });

/** Save steps on a file or canvas: { blob, meta }. */
export async function save(src, steps, out, inputs = [], opts) { const r = await call('img.run', { steps, out }, [await input(src), ...inputs], opts); return { blob: r.files[0].blob, meta: r.meta }; }
/** Runs fn for the newest request only: while one is busy, later ones replace each other. */
export function latest(fn) { let busy = false, next = null; const run = async (...a) => { if (busy) { next = a; return; } busy = true; try { await fn(...a); } catch (e) { console.error(e); } finally { busy = false; if (next) { const n = next; next = null; run(...n); } } }; return run; }
