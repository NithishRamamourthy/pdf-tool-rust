// Repair PDF: rebuild a damaged file. First qpdf rebuilds the cross-reference table and drops broken
// objects; if that fails, pdf-lib copies whatever pages it can read; as a last resort pdf.js draws the
// pages it can still show into a new, image-based PDF.
import { h, btn, download, toast, err, fmtBytes, fileZone, baseName, statGrid } from '../assets/js/ui.js';
import { openJs, openLib, newLib, saveLib, renderPage, qpdf } from '../assets/js/pdfkit.js';

const looksPdf = b => new TextDecoder('latin1').decode(b.subarray(0, 1024)).includes('%PDF');
async function check(bytes) { try { const js = await openJs(bytes); let ok = 0; for (let i = 1; i <= js.numPages; i++) { try { const p = await js.getPage(i); await p.getOperatorList(); ok++; } catch { } } return { pages: js.numPages, ok }; } catch { return null; } }

async function viaQpdf(bytes) { const r = await qpdf(['--warning-exit-0', '--object-streams=generate', '--', 'in.pdf', 'out.pdf'], { 'in.pdf': bytes }); const out = r.read('out.pdf');
  const notes = r.out.split('\n').filter(l => /warning|error|recover|attempting/i.test(l)).length; return out && out.length ? { bytes: out, how: 'Rebuilt the file structure', notes } : null; }
// Find every "n g obj ... endobj" in the file and write a fresh cross-reference table and trailer for them.
// This brings back files whose ending was cut off or whose table points to the wrong places.
function rebuildXref(bytes) { const s = new TextDecoder('latin1').decode(bytes); const re = /(?:^|[\r\n\s])(\d+)\s+(\d+)\s+obj\b/g; const objs = new Map(); let m; let root = 0, info = 0;
  while ((m = re.exec(s))) { const start = m.index + m[0].length - m[0].trimStart().length; const end = s.indexOf('endobj', start); if (end < 0) break; const next = s.slice(start, end); if (/\d+\s+\d+\s+obj\b/.test(next.slice(10))) continue;
    const n = +m[1]; objs.set(n, start); if (/\/Type\s*\/Catalog\b/.test(next)) root = n; if (/\/Producer|\/Creator/.test(next) && !/\/Type/.test(next)) info = n; }
  if (!root || !objs.size) return null; let lastEnd = 0; for (const off of objs.values()) { const e = s.indexOf('endobj', off); if (e > lastEnd) lastEnd = e + 6; }
  const body = bytes.subarray(0, lastEnd); const size = Math.max(...objs.keys()) + 1; let x = '\nxref\n0 ' + size + '\n'; const pad = n => String(n).padStart(10, '0');
  for (let i = 0; i < size; i++) x += objs.has(i) ? `${pad(objs.get(i))} 00000 n \n` : '0000000000 65535 f \n';
  const xoff = body.length + 1; x += `trailer\n<< /Size ${size} /Root ${root} 0 R${info ? ` /Info ${info} 0 R` : ''} >>\nstartxref\n${xoff}\n%%EOF\n`; const tail = new TextEncoder().encode(x); const out = new Uint8Array(body.length + tail.length); out.set(body); out.set(tail, body.length); return out; }
async function viaPdfLib(bytes) { const src = await openLib(bytes, { throwOnInvalidObject: false }); const doc = await newLib(); let ok = 0; for (const i of src.getPageIndices()) { try { const [p] = await doc.copyPages(src, [i]); doc.addPage(p); ok++; } catch { } } if (!ok) return null; return { bytes: new Uint8Array(await (await saveLib(doc)).arrayBuffer()), how: 'Copied every readable page into a new file' }; }
async function viaRender(bytes) { const js = await openJs(bytes); const doc = await newLib(); let ok = 0; for (let i = 1; i <= js.numPages; i++) { try { const pg = await js.getPage(i); const v = pg.getViewport({ scale: 1 }); const c = await renderPage(js, i, { dpi: 200 });
    const jpg = await doc.embedJpg(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .9))).arrayBuffer()); doc.addPage([v.width, v.height]).drawImage(jpg, { x: 0, y: 0, width: v.width, height: v.height }); ok++; } catch { } }
  if (!ok) throw new Error('No page could be read.'); return { bytes: new Uint8Array(await (await saveLib(doc)).arrayBuffer()), how: `Redrew ${ok} readable page${ok === 1 ? '' : 's'} as pictures (text can no longer be selected; run OCR to get it back)` }; }

export default function mount(root, ctx) { const out = h('div', { class: 'stack' });
  const zone = fileZone({ accept: 'application/pdf,.pdf', label: 'Choose a damaged PDF', sub: 'Files that will not open, show blank pages or report errors', onFiles: async ([f]) => { out.replaceChildren(h('div', { class: 'note' }, 'Repairing…'));
    try { const bytes = new Uint8Array(await f.arrayBuffer()); if (!bytes.length) throw new Error('This file is empty (0 bytes), so there is nothing to recover.'); if (!looksPdf(bytes)) throw new Error('This file does not look like a PDF at all. It may be a different kind of file, or only partly downloaded.');
      const before = await check(bytes); let res = null; const tried = [];
      const rebuilt = rebuildXref(bytes); const steps = [[viaQpdf, bytes], ...(rebuilt ? [[viaQpdf, rebuilt]] : []), [viaPdfLib, bytes], ...(rebuilt ? [[viaPdfLib, rebuilt]] : []), [viaRender, bytes], ...(rebuilt ? [[viaRender, rebuilt]] : [])];
      for (const [step, input] of steps) { try { const r = await step(input); if (!r) continue; const c = await check(r.bytes); if (c && c.ok && (!res || c.ok > res.after.ok)) { res = { ...r, after: c }; if (c.ok === c.pages) break; } tried.push(r.how); } catch (e) { tried.push(String(e.message || e)); } }
      if (!res) throw new Error('This PDF is too damaged to recover. No page could be read.');
      const blob = new Blob([res.bytes], { type: 'application/pdf' }); const name = baseName(f.name) + '-repaired.pdf'; download(blob, name);
      out.replaceChildren(statGrid([['Pages recovered', `${res.after.ok} of ${res.after.pages}`], ['Before', before ? `${before.ok} page${before.ok === 1 ? '' : 's'} readable` : 'Would not open'], ['Size', fmtBytes(blob.size)]]), h('div', { class: 'ok-box' }, res.how + '.' + (res.notes ? ` Fixed ${res.notes} problem${res.notes === 1 ? '' : 's'} on the way.` : '')),
        h('div', { class: 'row' }, btn('Download repaired PDF', () => download(blob, name), 'primary')));
    } catch (e) { console.error(e); out.replaceChildren(err(e)); } } });
  root.append(zone, h('div', { class: 'note' }, 'Fixes broken cross-reference tables, missing endings and damaged objects. If the structure cannot be saved, it recovers each page it can still read. Everything runs in this browser.'), out);
  if (ctx.files?.length) zone.take(ctx.files); }
