// Privacy tools: find and remove hidden personal data, check that blacked-out text is really gone,
// and give each person their own traceable copy. Everything runs in this browser.
import { h, btn, download, toast, err, lib, fmtBytes, escapeHTML, statGrid, rand, hex } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { openJs, openLib, saveLib, newLib, renderPage, pdfZone, pdfInfoLine, encNote, embedFont, pageText } from '../assets/js/pdfkit.js';
import { readPage } from '../assets/js/pdftext.js';
import { store } from '../assets/js/store.js';

export default function mount(root, ctx) { const m = ctx.cfg.mode; return m === 'redcheck' ? redcheck(root, ctx) : m === 'fingerprint' ? fingerprint(root, ctx) : scanner(root, ctx); }

const risk = (lvl, title, detail, fix) => ({ lvl, title, detail, fix });
const riskRow = (f, onToggle) => { const box = f.fix ? h('input', { type: 'checkbox', checked: true, onchange: e => onToggle(f, e.target.checked) }) : null; f.on = !!f.fix;
  return h('div', { class: 'risk' }, h('span', { class: 'lvl ' + (f.lvl === 'medium' ? 'med' : f.lvl) }, f.lvl), h('div', { style: { flex: 1 } }, h('b', {}, f.title), h('div', { class: 'note' }, f.detail)), box ? h('label', { class: 'row', style: { gap: '6px' } }, box, 'Remove') : h('span', { class: 'note' }, 'Info only')); };

/* ---------- privacy scanner ---------- */
function asArray(v) { return v == null ? [] : Array.isArray(v) ? v : [v]; }
function stripJpegMeta(b) { if (b[0] !== 0xFF || b[1] !== 0xD8) return null; const out = [b.subarray(0, 2)]; let i = 2, changed = false;
  while (i + 4 <= b.length && b[i] === 0xFF) { const mk = b[i + 1]; if (mk === 0xDA) break; const len = (b[i + 2] << 8) | b[i + 3];
    const seg = b.subarray(i, i + 2 + len); const isExif = mk === 0xE1 || mk === 0xED || mk === 0xFE; if (isExif) changed = true; else out.push(seg); i += 2 + len; }
  if (!changed) return null; out.push(b.subarray(i)); const n = out.reduce((a, x) => a + x.length, 0); const r = new Uint8Array(n); let o = 0; for (const x of out) { r.set(x, o); o += x.length; } return r; }

async function inspect(bytes) { const L = await lib.pdflib(); const { PDFName, PDFDict, PDFArray, PDFRawStream, PDFRef, PDFString, PDFHexString } = L; const doc = await openLib(bytes); const C = doc.context; const cat = doc.catalog;
  const N = n => PDFName.of(n); const get = (d, k) => { const v = d?.get?.(N(k)); return v instanceof PDFRef ? C.lookup(v) : v; }; const str = v => v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : v?.toString?.() || '';
  const finds = [];
  // document info
  const info = []; for (const [k, f] of [['Title', 'getTitle'], ['Author', 'getAuthor'], ['Subject', 'getSubject'], ['Keywords', 'getKeywords'], ['Creator', 'getCreator'], ['Producer', 'getProducer']]) { try { const v = doc[f](); if (v && String(v).trim()) info.push(`${k}: ${v}`); } catch { } }
  try { const d = doc.getCreationDate(); if (d) info.push('Created: ' + d.toLocaleString()); } catch { }
  if (info.length) finds.push(risk(info.some(x => /^Author/.test(x)) ? 'high' : 'medium', 'Document details', info.join(' · '), 'info'));
  if (get(cat, 'Metadata')) finds.push(risk('medium', 'Hidden XMP metadata', 'An extra block of details (author, software, edit history) stored inside the file.', 'xmp'));
  // JavaScript and automatic actions
  let js = 0; const isJs = a => a instanceof PDFDict && /JavaScript/.test(str(get(a, 'S')));
  const names = get(cat, 'Names'); if (names && get(names, 'JavaScript')) js++; const oa = get(cat, 'OpenAction'); if (isJs(oa)) js++; if (get(cat, 'AA')) js++;
  // annotations
  const authors = new Set(), hosts = new Set(); let comments = 0, attachAnnots = 0;
  for (const p of doc.getPages()) { if (p.node.get(N('AA'))) js++; const annots = p.node.Annots?.(); if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) { const a = C.lookup(annots.get(i)); if (!(a instanceof PDFDict)) continue; const sub = str(get(a, 'Subtype')).replace('/', '');
      const act = get(a, 'A'); if (isJs(act) || get(a, 'AA') && sub !== 'Widget') js++; if (sub === 'FileAttachment') attachAnnots++;
      if (sub === 'Link' && act) { const u = str(get(act, 'URI')); try { if (u) hosts.add(new URL(u).host); } catch { } }
      if (!['Link', 'Widget', 'Popup'].includes(sub)) { comments++; const t = get(a, 'T'); if (t) authors.add(str(t)); } } }
  if (js) finds.push(risk('high', 'JavaScript or automatic actions', `${js} place${js === 1 ? '' : 's'} where code can run when the file opens or is clicked.`, 'js'));
  const ef = names && get(names, 'EmbeddedFiles'); let efNames = []; if (ef) { const arr = get(ef, 'Names'); if (arr instanceof PDFArray) for (let i = 0; i < arr.size(); i += 2) efNames.push(str(C.lookup(arr.get(i)))); }
  if (efNames.length || attachAnnots) finds.push(risk('high', 'Attached files', (efNames.length ? efNames.join(', ') : '') + (attachAnnots ? `${efNames.length ? ' and ' : ''}${attachAnnots} attachment note${attachAnnots === 1 ? '' : 's'}` : '') + ' travel inside this PDF.', 'files'));
  if (comments) finds.push(risk(authors.size ? 'medium' : 'low', 'Comments and markup', `${comments} comment${comments === 1 ? '' : 's'}${authors.size ? ', written by ' + [...authors].join(', ') : ''}.`, 'comments'));
  if (hosts.size) finds.push(risk('low', 'Web links', 'Links to ' + [...hosts].join(', ') + '. Opening them can tell those sites the file was read.', null));
  try { const f = doc.getForm(); const filled = f.getFields().filter(x => { try { return x.getText?.() || x.isChecked?.() || x.getSelected?.()?.length; } catch { return false; } }); if (filled.length) finds.push(risk('medium', 'Filled-in form', `${filled.length} form field${filled.length === 1 ? '' : 's'} hold answers (${filled.slice(0, 4).map(x => x.getName()).join(', ')}).`, 'form')); } catch { }
  if (get(cat, 'OCProperties')) finds.push(risk('medium', 'Layers', 'The file has layers, and some may be switched off so their content is hidden from view.', null));
  // pictures with camera details or location
  const exifr = await lib.exifr(); const pics = []; for (const [ref, obj] of C.enumerateIndirectObjects()) { if (!(obj instanceof PDFRawStream)) continue; const d = obj.dict;
    if (str(d.get(N('Subtype'))) !== '/Image') continue; const flt = d.get(N('Filter')); const fl = flt instanceof PDFArray ? flt.asArray().map(str) : [str(flt)]; if (fl.length !== 1 || fl[0] !== '/DCTDecode') continue;
    const b = obj.contents; let ex = null; try { ex = await exifr.parse(b, { gps: true, tiff: true, xmp: false }); } catch { } const meta = stripJpegMeta(b); if (!meta && !ex) continue;
    const bits = []; if (ex?.latitude != null) bits.push(`location ${ex.latitude.toFixed(4)}, ${ex.longitude.toFixed(4)}`); if (ex?.Make || ex?.Model) bits.push(`camera ${[ex.Make, ex.Model].filter(Boolean).join(' ')}`); if (ex?.DateTimeOriginal || ex?.ModifyDate) bits.push('date taken');
    pics.push({ ref, gps: ex?.latitude != null, bits }); }
  if (pics.length) finds.push(risk(pics.some(p => p.gps) ? 'high' : 'medium', 'Photo details', `${pics.length} picture${pics.length === 1 ? '' : 's'} carry hidden photo data` + (pics[0].bits.length ? ': ' + [...new Set(pics.flatMap(p => p.bits))].join(', ') : '') + '.', 'photos'));
  // older versions kept by incremental saves
  const tail = new TextDecoder('latin1').decode(bytes); const eofs = (tail.match(/%%EOF/g) || []).length;
  if (eofs > 1) finds.push(risk('medium', 'Older versions inside', `The file was saved over itself ${eofs - 1} time${eofs === 2 ? '' : 's'}, so earlier versions of the content may still be inside.`, 'revisions'));
  // personal details in the text
  try { const jsd = await openJs(bytes); let t = ''; for (let i = 1; i <= Math.min(jsd.numPages, 60); i++) t += (await pageText(jsd, i)) + '\n';
    const emails = [...new Set(t.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || [])], phones = [...new Set((t.match(/(?:\+?\d[\d ()-]{7,}\d)/g) || []).filter(x => x.replace(/\D/g, '').length >= 8))];
    if (emails.length || phones.length) finds.push(risk('low', 'Contact details in the text', [emails.length && `${emails.length} email address${emails.length === 1 ? '' : 'es'} (${emails.slice(0, 3).join(', ')})`, phones.length && `${phones.length} phone number${phones.length === 1 ? '' : 's'}`].filter(Boolean).join(' and ') + '. These are part of the visible text; use a redaction tool to remove them.', null)); } catch { }
  return { doc, finds, pics, L }; }

async function clean(bytes, finds, pics) { const L = await lib.pdflib(); const { PDFName, PDFDict, PDFRawStream, PDFRef, PDFNumber } = L; const doc = await openLib(bytes); const C = doc.context; const cat = doc.catalog; const N = n => PDFName.of(n); const on = k => finds.some(f => f.fix === k && f.on); const done = [];
  const look = v => v instanceof PDFRef ? C.lookup(v) : v;
  if (on('info')) { try { const d = doc.getInfoDict(); for (const k of d.keys()) d.delete(k); done.push('document details'); } catch { } }
  if (on('xmp')) { cat.delete(N('Metadata')); done.push('XMP metadata'); }
  if (on('js')) { const names = look(cat.get(N('Names'))); if (names instanceof PDFDict) names.delete(N('JavaScript')); const oa = look(cat.get(N('OpenAction'))); if (oa instanceof PDFDict) cat.delete(N('OpenAction')); cat.delete(N('AA'));
    for (const p of doc.getPages()) { p.node.delete(N('AA')); const an = p.node.Annots?.(); if (!an) continue; for (let i = 0; i < an.size(); i++) { const a = look(an.get(i)); if (!(a instanceof PDFDict)) continue; const act = look(a.get(N('A'))); if (act instanceof PDFDict && /JavaScript/.test(String(act.get(N('S'))))) a.delete(N('A')); a.delete(N('AA')); } }
    const af = look(cat.get(N('AcroForm'))); if (af instanceof PDFDict) { /* field scripts */ for (const [, o] of C.enumerateIndirectObjects()) if (o instanceof PDFDict && o.get(N('FT'))) o.delete(N('AA')); } done.push('JavaScript'); }
  if (on('files') || on('comments')) { if (on('files')) { const names = look(cat.get(N('Names'))); if (names instanceof PDFDict) names.delete(N('EmbeddedFiles')); cat.delete(N('AF')); }
    for (const p of doc.getPages()) { const an = p.node.Annots?.(); if (!an) continue; const keep = []; for (let i = 0; i < an.size(); i++) { const a = look(an.get(i)); const sub = a instanceof PDFDict ? String(a.get(N('Subtype'))).replace('/', '') : '';
      const drop = (on('files') && sub === 'FileAttachment') || (on('comments') && sub && !['Link', 'Widget', 'FileAttachment'].includes(sub)); if (!drop) keep.push(an.get(i)); }
      if (keep.length !== an.size()) { if (keep.length) p.node.set(N('Annots'), C.obj(keep)); else p.node.delete(N('Annots')); } }
    if (on('files')) done.push('attached files'); if (on('comments')) done.push('comments'); }
  if (on('form')) { try { const f = doc.getForm(); for (const x of f.getFields()) { try { if (x.setText) x.setText(''); else if (x.uncheck) x.uncheck(); else if (x.clear) x.clear(); } catch { } } done.push('form answers'); } catch { } }
  if (on('photos')) { let n = 0; for (const p of pics) { const o = C.lookup(p.ref); if (!(o instanceof PDFRawStream)) continue; const nb = stripJpegMeta(o.contents); if (!nb) continue; const d = o.dict; d.set(N('Length'), PDFNumber.of(nb.length)); C.assign(p.ref, PDFRawStream.of(d, nb)); n++; } if (n) done.push(`photo data from ${n} picture${n === 1 ? '' : 's'}`); }
  if (on('revisions')) done.push('older versions');
  // a fresh save writes one clean version and leaves out anything no longer used
  return { blob: await saveLib(doc, { useObjectStreams: true }), done }; }

function scanner(root, ctx) { let item = null, res = null; const info = h('div'); const out = h('div', { class: 'stack' });
  const zone = pdfZone({ onLoad: async r => { item = r; info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); out.replaceChildren(h('div', { class: 'note' }, 'Scanning…')); if (r.encrypted) return out.replaceChildren();
    try { res = await inspect(r.bytes); const { finds } = res; const high = finds.filter(f => f.lvl === 'high').length, med = finds.filter(f => f.lvl === 'medium').length;
      const head = h('div', { class: 'stack' }, statGrid([['Found', finds.length], ['High risk', high], ['Medium', med]]), h('b', {}, finds.length ? (high ? 'This PDF carries personal or risky data you may not want to share.' : 'A few details could tell people more than you mean to.') : 'Nothing hidden was found. This PDF looks clean.'));
      const rows = h('div', { class: 'stack' }, ...finds.map(f => riskRow(f, (x, v) => { x.on = v; })));
      out.replaceChildren(head, rows, finds.some(f => f.fix) ? h('div', { class: 'row' }, btn('Remove selected and download', async () => { try { const { blob, done } = await clean(item.bytes, finds, res.pics); const name = item.name + '-clean.pdf'; download(blob, name);
        const again = await inspect(new Uint8Array(await blob.arrayBuffer())); out.append(h('div', { class: 'ok-box' }, `Removed ${done.join(', ') || 'nothing'}. Checked the new file again: ${again.finds.filter(f => f.fix).length} removable item${again.finds.filter(f => f.fix).length === 1 ? '' : 's'} left. `, btn('Download again', () => download(blob, name)), h('span', { class: 'note' }, ' ' + fmtBytes(blob.size)))); } catch (e) { console.error(e); out.append(err(e)); } }, 'primary')) : '');
    } catch (e) { console.error(e); out.replaceChildren(err(e)); } } });
  root.append(zone, info, h('div', { class: 'note' }, 'Looks for author names, hidden metadata, photo locations, scripts, attached files, comments, form answers and older versions saved inside the file. Nothing leaves this browser.'), out);
  if (ctx.files?.length) zone.take(ctx.files); }

/* ---------- redaction checker ---------- */
async function findCovered(js, n) { const r = await readPage(js, n, { images: false }); const sc = 2; const c = await renderPage(js, n, { scale: sc, rotation: 0 }); const x = c.getContext('2d', { willReadFrequently: true });
  const hits = []; for (const ln of r.lines) for (const it of ln.items || ln) { const str = it.str?.trim(); if (!str) continue; const bx = { x: it.x, y: it.y - it.size * .7, w: Math.max(it.w, 2), h: it.size * .8 };
    const px = Math.max(0, Math.round(bx.x * sc) + 1), py = Math.max(0, Math.round(bx.y * sc) + 1), pw = Math.min(c.width - px, Math.round(bx.w * sc) - 2), ph = Math.min(c.height - py, Math.round(bx.h * sc) - 2); if (pw < 2 || ph < 2) continue;
    const d = x.getImageData(px, py, pw, ph).data; let dark = 0, light = 0, tot = 0; for (let i = 0; i < d.length; i += 16) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; tot++; if (v < 40) dark++; else if (v > 245) light++; }
    const kind = dark / tot > .97 ? 'black' : light / tot > .995 ? 'white' : null; if (kind) hits.push({ str, kind, box: bx }); }
  // merge pieces on the same line
  const merged = []; for (const hgt of hits) { const last = merged[merged.length - 1]; if (last && last.kind === hgt.kind && Math.abs(last.box.y - hgt.box.y) < 3) { last.str += ' ' + hgt.str; last.box.w = hgt.box.x + hgt.box.w - last.box.x; } else merged.push({ ...hgt, box: { ...hgt.box } }); }
  return { hits: merged, canvas: c, sc }; }

function redcheck(root, ctx) { let item = null; const info = h('div'); const out = h('div', { class: 'stack' });
  const zone = pdfZone({ onLoad: async r => { item = r; info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); if (r.encrypted) return; out.replaceChildren(h('div', { class: 'note' }, 'Checking every page…'));
    try { const js = await openJs(r.bytes); const pages = []; for (let n = 1; n <= js.numPages; n++) { const f = await findCovered(js, n); if (f.hits.length) pages.push({ n, ...f }); }
      const total = pages.reduce((a, p) => a + p.hits.length, 0);
      if (!total) return out.replaceChildren(h('div', { class: 'ok-box' }, `Checked ${js.numPages} page${js.numPages === 1 ? '' : 's'}. No text is hiding under black or white boxes.`));
      const list = h('div', { class: 'stack' }); for (const p of pages) { const x = p.canvas.getContext('2d'); x.strokeStyle = '#e0362b'; x.lineWidth = 3; for (const hgt of p.hits) x.strokeRect(hgt.box.x * p.sc - 4, hgt.box.y * p.sc - 4, hgt.box.w * p.sc + 8, hgt.box.h * p.sc + 8);
        p.canvas.style.cssText = 'max-width:100%;border:1px solid var(--line);background:#fff';
        list.append(h('b', {}, `Page ${p.n}`), ...p.hits.map(hgt => h('div', { class: 'risk' }, h('span', { class: 'lvl high' }, hgt.kind === 'black' ? 'under box' : 'hidden'), h('div', {}, h('code', {}, hgt.str), h('div', { class: 'note' }, hgt.kind === 'black' ? 'Covered by a dark box, but the words are still in the file and can be copied or searched.' : 'Invisible on the page (white box or white text), but still in the file.')))), p.canvas); }
      const fix = btn('Make these pages into pictures and download', async () => { fix.disabled = true; try { const doc = await openLib(r.bytes); const L = await lib.pdflib(); for (const p of pages) { const c = await renderPage(js, p.n, { dpi: 200 }); const png = await doc.embedJpg(await (await new Promise(res => c.toBlob(res, 'image/jpeg', .92))).arrayBuffer()); const old = doc.getPage(p.n - 1); const { width: W, height: H } = old.getSize(); const rot = old.getRotation().angle % 360; const [w, hh] = rot % 180 ? [H, W] : [W, H];
          const np = doc.insertPage(p.n - 1, [w, hh]); np.drawImage(png, { x: 0, y: 0, width: w, height: hh }); doc.removePage(p.n); }
        const blob = await saveLib(doc); const name = item.name + '-redacted.pdf'; download(blob, name); out.append(h('div', { class: 'ok-box' }, `Turned ${pages.length} page${pages.length === 1 ? '' : 's'} into pictures, so the covered words are gone for good. Other pages are unchanged. `, btn('Download again', () => download(blob, name)))); } catch (e) { out.append(err(e)); } fix.disabled = false; }, 'primary');
      out.replaceChildren(h('div', { class: 'err' }, `Found ${total} piece${total === 1 ? '' : 's'} of hidden text on ${pages.length} page${pages.length === 1 ? '' : 's'}. Blacking out text in an editor does not delete it.`), h('div', { class: 'row' }, fix), list);
    } catch (e) { console.error(e); out.replaceChildren(err(e)); } } });
  root.append(zone, info, h('div', { class: 'note' }, 'Checks whether words that look blacked out (or whited out) can still be copied out of the PDF, and fixes the pages where they can.'), out);
  if (ctx.files?.length) zone.take(ctx.files); }

/* ---------- fingerprint ---------- */
const SYNC = [1, 0, 1, 1, 0, 0, 1, 0]; const DOT = 2, DX = 20, DY = 6;
const bitsOf = code => [...SYNC, ...[...Array(32)].map((_, i) => (parseInt(code, 16) >>> (31 - i)) & 1)];
async function markCopy(bytes, code, who) { const L = await lib.pdflib(); const { rgb, PDFName, PDFString } = L; const doc = await openLib(bytes); const font = await embedFont(doc, 'sans'); const tag = `FBMARK:${code}`;
  for (const p of doc.getPages()) { const box = p.getCropBox(); const rot = p.getRotation().angle % 360; p.drawText(tag, { x: box.x + 4, y: box.y + 2, size: 2, font, color: rgb(1, 1, 1), opacity: 0 });
    // a row of near-white dots that encode the code, even in a printed or flattened copy (drawn in the page's own corner, unturned pages only)
    if (rot === 0) bitsOf(code).forEach((b, i) => { if (b) p.drawRectangle({ x: box.x + DX + i * DOT, y: box.y + DY, width: DOT, height: DOT, color: rgb(250 / 255, 250 / 255, 250 / 255) }); }); }
  try { doc.getInfoDict().set(PDFName.of('FolioMark'), PDFString.of(code)); } catch { }
  return saveLib(doc); }
async function readMark(bytes) { const found = []; try { const js = await openJs(bytes); for (let n = 1; n <= Math.min(js.numPages, 20); n++) { const t = await pageText(js, n); const m = t.match(/FBMARK:([0-9a-f]{8})/i); if (m) { found.push({ code: m[1].toLowerCase(), how: 'hidden text' }); break; } }
  if (!found.length) for (let n = 1; n <= Math.min(js.numPages, 5); n++) { const c = await renderPage(js, n, { scale: 2, rotation: 0 }); const x = c.getContext('2d'); const bits = []; for (let i = 0; i < 40; i++) { const px = Math.round((DX + i * DOT + DOT / 2) * 2), py = Math.round(c.height - (DY + DOT / 2) * 2); const d = x.getImageData(px, py, 1, 1).data; bits.push(d[0] < 254 && d[0] > 230 ? 1 : 0); }
    if (bits.slice(0, 8).join('') === SYNC.join('')) { const v = bits.slice(8).reduce((a, b) => (a * 2 + b), 0); found.push({ code: v.toString(16).padStart(8, '0'), how: 'dot pattern' }); break; } } } catch { }
  try { const doc = await openLib(bytes); const v = doc.getInfoDict().get((await lib.pdflib()).PDFName.of('FolioMark')); if (v) found.push({ code: v.decodeText().toLowerCase(), how: 'file details' }); } catch { }
  return found; }

function fingerprint(root, ctx) { const s = { mode: 'mark' }; let item = null; const info = h('div'); const out = h('div', { class: 'stack' }); const ledger = () => store.get('fingerprints', []);
  const names = h('textarea', { rows: 5, placeholder: 'One person per line, for example:\nPriya (finance)\nSam Lee\nOutside lawyer' });
  const markPane = h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Who gets a copy'), names), h('div', { class: 'row' }, btn('Make copies', async () => { if (!item) return toast('Add a PDF first.', 'bad'); const who = names.value.split('\n').map(x => x.trim()).filter(Boolean); if (!who.length) return toast('Add at least one name.', 'bad');
    out.replaceChildren(h('div', { class: 'note' }, 'Marking copies…')); try { const L = ledger(); const files = []; for (const w of who) { const code = hex(rand.bytes(4)); const blob = await markCopy(item.bytes, code, w); const name = `${item.name}-${w.replace(/[^\w-]+/g, '_').slice(0, 40)}.pdf`; files.push({ name, blob }); L.unshift({ code, who: w, file: item.file.name, at: new Date().toISOString() }); }
      store.set('fingerprints', L.slice(0, 500)); const { zipBlob } = await import('../assets/js/ui.js'); const z = files.length > 1 ? await zipBlob(files) : null;
      out.replaceChildren(h('div', { class: 'ok-box' }, `Made ${files.length} marked cop${files.length === 1 ? 'y' : 'ies'}. Each looks the same as the original, but carries its own code. This browser keeps the list, so you can trace a leaked copy later.`),
        h('div', { class: 'row' }, z ? btn('Download all (.zip)', () => download(z, item.name + '-marked.zip'), 'primary') : '', ...files.map(f => btn(f.name, () => download(f.blob, f.name)))), ledgerView()); if (z) download(z, item.name + '-marked.zip'); else download(files[0].blob, files[0].name); } catch (e) { console.error(e); out.replaceChildren(err(e)); } }, 'primary')));
  const ledgerView = () => { const L = ledger(); return L.length ? h('details', {}, h('summary', {}, `Copies you have marked (${L.length})`), h('div', { class: 'stack' }, ...L.slice(0, 50).map(e => h('div', { class: 'note' }, `${e.code} · ${e.who} · ${e.file} · ${new Date(e.at).toLocaleDateString()}`)), btn('Export list (.csv)', () => download(new Blob(['code,person,file,date\n' + L.map(e => [e.code, e.who, e.file, e.at].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' }), 'marked-copies.csv')))) : ''; };
  const tracePane = h('div', { class: 'stack' }, h('div', { class: 'note' }, 'Add the leaked PDF above to find out whose copy it is.'));
  const trace = async () => { out.replaceChildren(h('div', { class: 'note' }, 'Looking for a mark…')); const f = await readMark(item.bytes); if (!f.length) return out.replaceChildren(h('div', { class: 'err' }, 'No Foliobench mark was found in this PDF.'));
    const code = f[0].code; const e = ledger().find(x => x.code === code); out.replaceChildren(h('div', { class: e ? 'ok-box' : 'err' }, e ? `This is the copy made for ${e.who} on ${new Date(e.at).toLocaleDateString()} (from ${e.file}).` : `This copy carries the code ${code}, but it is not in this browser's list. It may have been marked on another device.`), h('div', { class: 'note' }, `Found by: ${[...new Set(f.map(x => x.how))].join(', ')} · code ${code}`)); };
  const zone = pdfZone({ onLoad: r => { item = r; info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); out.replaceChildren(); if (s.mode === 'trace' && !r.encrypted) trace().catch(e => out.replaceChildren(err(e))); } });
  const ctl = controls([{ key: 'mode', type: 'seg', label: 'What to do', options: [['mark', 'Mark copies'], ['trace', 'Trace a leak']], value: 'mark' }], s, () => { markPane.style.display = s.mode === 'mark' ? '' : 'none'; tracePane.style.display = s.mode === 'trace' ? '' : 'none'; out.replaceChildren(s.mode === 'mark' ? ledgerView() : ''); if (s.mode === 'trace' && item) trace(); });
  tracePane.style.display = 'none'; root.append(ctl, zone, info, markPane, tracePane, out, h('div', { class: 'note' }, 'Each copy gets an invisible code three ways: hidden text, a faint dot pattern along the bottom edge, and a note in the file details. Someone who knows about it could still remove it.'));
  out.append(ledgerView()); if (ctx.files?.length) zone.take(ctx.files); }
