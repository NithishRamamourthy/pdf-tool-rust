// The PDF viewer, editor and privacy screens' way into the Rust operations named pdfx.*.
// Rust draws the pages. A page it can't draw well (a font that is not in the file, for example) is drawn here with pdf.js instead, and Rust still does the saving.
import { call } from './native.js';
import { renderPage } from './pdfkit.js';
import { h, btn } from './ui.js';

const pixels = c => ({ data: new Uint8Array(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.buffer), w: c.width, h: c.height });
/** The file inside a data: address. */
export const fromDataURL = u => { const [head, body] = u.split(','); const b = atob(body); const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return new Blob([out], { type: head.slice(5).split(';')[0] }); };
const asPng = c => new Promise(r => c.toBlob(r, 'image/png'));
const pad = (n, total) => String(n).padStart(String(total).length, '0');
export const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp' };

/** A canvas as a picture file, cut to `crop` ([x, y, w, h] in pixels) when given. */
export async function encodeCanvas(c, { fmt, quality = 90, name = 'picture', dpi, crop, of } = {}) { const p = pixels(c); return (await call('pdfx.encode', { fmt, quality, name, dpi, crop, of, w: p.w, h: p.h }, [{ name: 'pixels', data: p.data }])).files[0].blob; }

/**
 * Pages (0-based) as picture files: { files: [{ name, blob, page }], zip: Blob | null, smaller, fallback }.
 * doc: { bytes, js, password, name }. o: { pages, dpi | scale, fmt, quality, crop: [x, y, w, h] on a picture of size `of`: [w, h], zip: 'name.zip' }.
 */
export async function pagePictures(doc, o, opts = {}) {
  const name = o.name || doc.name; const { meta, files } = await call('pdfx.render', { ...o, name, password: doc.password || undefined }, [{ name: 'in.pdf', data: doc.bytes }], opts);
  if (o.zip && !meta.need.length && meta.pages.length > 1) return { files: meta.pages, zip: files[0].blob, smaller: meta.smaller, fallback: 0 };
  const out = files.map((f, i) => ({ name: f.name, blob: f.blob, page: meta.pages[i].page })); const total = doc.js.numPages;
  for (const [i, q] of meta.need.entries()) { if (opts.signal?.aborted) throw Object.assign(new Error('Cancelled.'), { code: 'cancelled' }); opts.onProgress?.(i / meta.need.length, `Page ${i + 1} of ${meta.need.length}…`);
    const c = await renderPage(doc.js, q.page + 1, o.dpi ? { dpi: o.dpi, maxPx: 14000 } : { scale: o.scale }); const n = `${name}-${pad(q.page + 1, total)}.${EXT[o.fmt]}`; out.push({ name: n, page: q.page, blob: await encodeCanvas(c, { fmt: o.fmt, quality: o.quality, name: n, dpi: o.dpi, crop: o.crop, of: o.of }) }); c.width = c.height = 0; }
  const order = new Map(o.pages.map((p, i) => [p, i])); out.sort((a, b) => order.get(a.page) - order.get(b.page));
  const zip = o.zip && out.length > 1 ? (await call('pdfx.zip', { name: o.zip }, out.map(f => ({ name: f.name, data: f.blob })))).files[0].blob : null; return { files: out, zip, smaller: meta.smaller, fallback: meta.need.length };
}

/** Rebuild marked pages as pictures. Settings as for pdfx.redact; the pages Rust can't draw are drawn here and sent along. */
export async function rebuildPages(doc, params, opts = {}) {
  const src = { name: 'in.pdf', data: doc.bytes }; const first = await call('pdfx.redact', params, [src], opts); if (!first.meta?.need) return { blob: first.files[0].blob, ...first.meta };
  const given = []; const pics = []; for (const p of first.meta.need) { const c = await renderPage(doc.js, p + 1, { dpi: params.dpi }); given.push(p); pics.push({ name: p + '.png', data: await asPng(c) }); c.width = c.height = 0; }
  const r = await call('pdfx.redact', { ...params, given }, [src, ...pics], opts); return { blob: r.files[0].blob, ...r.meta };
}

/** Progress with a Cancel button: const w = working('Page 1…'); host.replaceChildren(w.el); await call(op, …, w.opts). */
export function working(text = '') { const bar = h('div', { style: { height: '100%', width: '0%', background: 'var(--accent)', borderRadius: '4px', transition: 'width .2s' } }); const msg = h('span', { class: 'note' }, text); const stop = new AbortController();
  const cancel = btn('Cancel', () => { stop.abort(); cancel.disabled = true; msg.textContent = 'Stopping…'; }, 'small ghost');
  return { el: h('div', { class: 'stack', role: 'status' }, h('div', { class: 'row', style: { alignItems: 'center', justifyContent: 'space-between' } }, msg, cancel), h('div', { style: { height: '8px', background: 'var(--line)', borderRadius: '4px', overflow: 'hidden' } }, bar)), opts: { signal: stop.signal, onProgress: (p, m) => { bar.style.width = Math.round(p * 100) + '%'; if (m && !stop.signal.aborted) msg.textContent = m; } } }; }
export const wasCancelled = e => e?.code === 'cancelled';
/** A line about letters the bundled fonts do not have, or ''. */
export const missingNote = m => m ? `The built-in fonts do not have ${[...m].slice(0, 12).join(' ')}${[...m].length > 12 ? ' and others' : ''}, so a small box stands in for ${[...m].length === 1 ? 'it' : 'them'}.` : '';

/**
 * Print a PDF from this window. Every page is drawn at 300 DPI into a hidden frame, which then opens the print dialog, so no second window is needed.
 */
export async function printPdf(doc, opts = {}) {
  const n = doc.js.numPages; const size = []; for (let i = 1; i <= n; i++) { const v = (await doc.js.getPage(i)).getViewport({ scale: 1 }); size.push([v.width, v.height]); }
  const { files } = await pagePictures(doc, { pages: [...Array(n).keys()], dpi: 300, fmt: 'jpeg', quality: 92 }, opts); document.querySelector('iframe.print-pdf')?.remove();
  const f = h('iframe', { class: 'print-pdf', title: 'Print', style: { position: 'fixed', right: 0, bottom: 0, width: '0', height: '0', border: 0 } }); document.body.append(f); const d = f.contentDocument; const urls = files.map(x => URL.createObjectURL(x.blob));
  const kinds = [...new Set(size.map(([w, hh]) => `${w.toFixed(1)}pt ${hh.toFixed(1)}pt`))]; const kind = i => kinds.indexOf(`${size[i][0].toFixed(1)}pt ${size[i][1].toFixed(1)}pt`);
  const css = d.createElement('style'); css.textContent = kinds.map((k, i) => `@page s${i}{size:${k};margin:0}.s${i}{page:s${i}}`).join('') + 'body{margin:0}img{display:block;width:100%;height:100vh;object-fit:contain;break-after:page;break-inside:avoid}img:last-child{break-after:auto}'; d.head.append(css); d.title = doc.name || 'document';
  await Promise.all(urls.map((u, i) => new Promise(r => { const im = d.createElement('img'); im.className = 's' + kind(i); im.onload = im.onerror = r; im.src = u; d.body.append(im); })));
  f.contentWindow.addEventListener('afterprint', () => setTimeout(() => { urls.forEach(URL.revokeObjectURL); f.remove(); }, 1000)); f.contentWindow.focus(); f.contentWindow.print();
}
