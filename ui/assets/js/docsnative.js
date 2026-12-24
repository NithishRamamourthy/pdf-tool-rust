// Making documents through the engine: a working line with progress and a Cancel button, and HTML to PDF.
import { h, btn, err, loadImg, makeCanvas, toBlob, progressBar } from './ui.js';
import { call } from './native.js';

/** For PDFs that are only pictures of pages. */
export const SCAN = 'This PDF is a scan with no text in it (or its pages are blank), and this version of the app can\'t read text from pictures.';
/** Show that work is going on in `out`, and give the work { signal, onProgress, step, check }. */
export async function working(out, label, work) {
  const ac = new AbortController(); const msg = h('span', null, label); const bar = progressBar(); bar.style.visibility = 'hidden';
  out.replaceChildren(h('div', { class: 'stack' }, h('div', { class: 'row center note' }, h('span', { class: 'spin' }), msg, btn('Cancel', () => ac.abort(), 'small ghost')), bar));
  const step = (p, text) => { if (text) msg.textContent = text; if (p > 0) { bar.style.visibility = ''; bar.set(p); } };
  const check = () => { if (ac.signal.aborted) throw Object.assign(new Error('Cancelled.'), { code: 'cancelled' }); };
  return work({ signal: ac.signal, onProgress: step, step, check });
}
/** Say what went wrong, or just that it was cancelled. */
export function failed(out, e) { if (e?.code === 'cancelled') return out.replaceChildren(h('div', { class: 'note' }, 'Cancelled.')); console.error(e); out.replaceChildren(err(e)); }

/** A picture the engine can't decode (SVG, AVIF, HEIC…) drawn here. SVGs are drawn at twice their size so they stay sharp. Gives { blob, scale }. */
export async function drawPicture(src, type = src.type || '', quality = .9) {
  const im = await loadImg(src).catch(() => { throw new Error(`${src.name ? src.name + ': t' : 'T'}his picture could not be opened. Save it as PNG or JPG first.`); }); const svg = /svg/i.test(type); const w = im.naturalWidth || im.width || 800, hh = im.naturalHeight || im.height || 600; const k = svg ? Math.max(1, Math.min(4, 2000 / Math.max(w, hh))) : 1;
  const [c, x] = makeCanvas(w * k, hh * k); const alpha = /png|webp|gif|svg|ico/i.test(type); if (!alpha) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); } x.drawImage(im, 0, 0, c.width, c.height); return { blob: await toBlob(c, alpha ? 'image/png' : 'image/jpeg', quality), scale: 1 / k, w, h: hh };
}
// Pictures inside HTML that the engine can't decode become PNGs first.
async function readyHtml(html) {
  if (!/data:image\/(svg|avif|heic|heif|jxl)/i.test(html)) return html; const d = new DOMParser().parseFromString(html, 'text/html');
  for (const im of d.querySelectorAll('img[src^="data:image/"]')) { const m = im.getAttribute('src').match(/^data:(image\/(?:svg|avif|heic|heif|jxl)[^;,]*)/i); if (!m) continue; try { const r = await drawPicture(im.getAttribute('src'), m[1]); if (!im.getAttribute('width') && !/width/.test(im.getAttribute('style') || '')) im.setAttribute('width', r.w); im.setAttribute('src', await new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(r.blob); })); } catch { im.remove(); } }
  return d.documentElement.outerHTML;
}
/**
 * A document as a PDF: kind is html, markdown, text, word, csv or ebook; src is the text or the file.
 * opts: size, landscape, margin (mm), fontSize, family, pageNumbers, title, tableScale, keep, cover, titles. Gives { blob, meta }.
 */
export async function toPdf(kind, src, opts = {}, { font, ...run } = {}) {
  if (typeof src === 'string') { if (kind === 'html' || kind === 'markdown') src = kind === 'html' ? await readyHtml(src) : src; src = { name: opts.title || 'document', data: src }; }
  const r = await call('docs.to_pdf', { ...opts, kind }, [src, font && { name: 'font', data: font }], run); return { blob: r.files[0].blob, meta: r.meta };
}
