// Repair PDF: rebuild a damaged file. pdf.repair (crates/pdf) puts the structure back together from the objects it can
// find; if pages still do not show, pdf.js draws the ones it can into a new, picture-based PDF.
import { h, btn, download, err, fmtBytes, fileZone, baseName, statGrid, readBuf } from '../assets/js/ui.js';
import { openJs, renderPage } from '../assets/js/pdfkit.js';
import { one } from '../assets/js/pdfnative.js';

// Opens the file the way a viewer would and counts the pages that can be shown.
async function check(blob) { let js; try { js = await openJs(await readBuf(blob)); let ok = 0; for (let i = 1; i <= js.numPages; i++) { try { const p = await js.getPage(i); await p.getOperatorList(); p.cleanup(); ok++; } catch { } } return { pages: js.numPages, ok }; } catch { return null; } finally { js?.destroy?.(); } }
async function redraw(blob) { const js = await openJs(await readBuf(blob)); const pics = [], sizes = []; for (let i = 1; i <= js.numPages; i++) { try { const pg = await js.getPage(i); const v = pg.getViewport({ scale: 1 }); const c = await renderPage(js, i, { dpi: 200 }); pics.push({ name: `${i}.jpg`, data: await new Promise(r => c.toBlob(r, 'image/jpeg', .9)) }); sizes.push([v.width, v.height]); } catch { } }
  js.destroy?.(); if (!pics.length) throw new Error('No page could be read.'); const r = await one('pdf.from_pictures', { sizes }, pics); return { blob: r.blob, how: `Redrew ${pics.length} readable page${pics.length === 1 ? '' : 's'} as pictures (text can no longer be selected)` }; }

export default function mount(root, ctx) { const out = h('div', { class: 'stack' });
  const zone = fileZone({ accept: 'application/pdf,.pdf', label: 'Choose a damaged PDF', sub: 'Files that will not open, show blank pages or report errors', onFiles: async ([f]) => { out.replaceChildren(h('div', { class: 'note' }, 'Repairing…'));
    try { let res = null, why = null;
      try { const r = await one('pdf.repair', {}, [f]); const after = await check(r.blob); if (after?.ok) res = { blob: r.blob, how: r.meta.how, notes: r.meta.notes, after }; } catch (e) { if (!f.size || e.code === 'password' || /does not look like a PDF/.test(e.message)) throw e; why = e; }
      const before = await check(f);
      if (!res || res.after.ok < res.after.pages) for (const from of [res?.blob, f].filter(Boolean)) { try { const r = await redraw(from); const c = await check(r.blob); if (c?.ok && (!res || c.ok > res.after.ok)) res = { ...r, after: c }; } catch (e) { why ??= e; } }
      if (!res) { console.warn(why); throw new Error('This PDF is too damaged to recover. No page could be read.'); }
      const blob = res.blob; const name = baseName(f.name) + '-repaired.pdf'; download(blob, name);
      out.replaceChildren(statGrid([['Pages recovered', `${res.after.ok} of ${res.after.pages}`], ['Before', before ? `${before.ok} page${before.ok === 1 ? '' : 's'} readable` : 'Would not open'], ['Size', fmtBytes(blob.size)]]), h('div', { class: 'ok-box' }, res.how + '.' + (res.notes ? ` Fixed ${res.notes} problem${res.notes === 1 ? '' : 's'} on the way.` : '')),
        h('div', { class: 'row' }, btn('Download repaired PDF', () => download(blob, name), 'primary')));
    } catch (e) { console.error(e); out.replaceChildren(err(e)); } } });
  root.append(zone, h('div', { class: 'note' }, 'Fixes broken cross-reference tables, missing endings and damaged objects. If the structure cannot be saved, it recovers each page it can still read. Everything runs on this computer.'), out);
  if (ctx.files?.length) zone.take(ctx.files); }
