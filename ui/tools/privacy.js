// Privacy tools: find and remove hidden personal data, check that blacked-out text is really gone,
// and give each person their own traceable copy. Rust (crates/pdfx) reads, checks and writes the files; pdf.js only reads words for the lists on the screen.
import { h, btn, download, toast, err, fmtBytes, statGrid, rand, hex, zipBlob } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { openJs, renderPage, pdfZone, pdfInfoLine, encNote, pageText } from '../assets/js/pdfkit.js';
import { readPage } from '../assets/js/pdftext.js';
import { store } from '../assets/js/store.js';
import { call, callMeta } from '../assets/js/native.js';
import { rebuildPages, wasCancelled, working } from '../assets/js/pdfxnative.js';

const src = b => [{ name: 'in.pdf', data: b }];
export default function mount(root, ctx) { const m = ctx.cfg.mode; return m === 'redcheck' ? redcheck(root, ctx) : m === 'fingerprint' ? fingerprint(root, ctx) : scanner(root, ctx); }

const riskRow = (f, onToggle) => { const box = f.fix ? h('input', { type: 'checkbox', checked: true, onchange: e => onToggle(f, e.target.checked) }) : null; f.on = !!f.fix;
  return h('div', { class: 'risk' }, h('span', { class: 'lvl ' + (f.lvl === 'medium' ? 'med' : f.lvl) }, f.lvl), h('div', { style: { flex: 1 } }, h('b', {}, f.title), h('div', { class: 'note' }, f.detail)), box ? h('label', { class: 'row', style: { gap: '6px' } }, box, 'Remove') : h('span', { class: 'note' }, 'Info only')); };

/* ---------- privacy scanner ---------- */
async function inspect(bytes) { const finds = await callMeta('pdfx.scan', {}, src(bytes)); for (const f of finds) if (f.created) f.detail = [f.detail, 'Created: ' + new Date(f.created).toLocaleString()].filter(Boolean).join(' · ');
  // personal details in the text
  try { const jsd = await openJs(bytes); let t = ''; for (let i = 1; i <= Math.min(jsd.numPages, 60); i++) t += (await pageText(jsd, i)) + '\n'; jsd.destroy?.();
    const emails = [...new Set(t.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || [])], phones = [...new Set((t.match(/(?:\+?\d[\d ()-]{7,}\d)/g) || []).filter(x => x.replace(/\D/g, '').length >= 8))];
    if (emails.length || phones.length) finds.push({ lvl: 'low', title: 'Contact details in the text', fix: null, detail: [emails.length && `${emails.length} email address${emails.length === 1 ? '' : 'es'} (${emails.slice(0, 3).join(', ')})`, phones.length && `${phones.length} phone number${phones.length === 1 ? '' : 's'}`].filter(Boolean).join(' and ') + '. These are part of the visible text; use a redaction tool to remove them.' }); } catch { }
  return finds; }

function scanner(root, ctx) { let item = null; const info = h('div'); const out = h('div', { class: 'stack' });
  const zone = pdfZone({ onLoad: async r => { item = r; info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); out.replaceChildren(h('div', { class: 'note' }, 'Scanning…')); if (r.encrypted) return out.replaceChildren();
    try { const finds = await inspect(r.bytes); if (item !== r) return; const high = finds.filter(f => f.lvl === 'high').length, med = finds.filter(f => f.lvl === 'medium').length;
      const head = h('div', { class: 'stack' }, statGrid([['Found', finds.length], ['High risk', high], ['Medium', med]]), h('b', {}, finds.length ? (high ? 'This PDF carries personal or risky data you may not want to share.' : 'A few details could tell people more than you mean to.') : 'Nothing hidden was found. This PDF looks clean.'));
      const rows = h('div', { class: 'stack' }, ...finds.map(f => riskRow(f, (x, v) => { x.on = v; })));
      out.replaceChildren(head, rows, finds.some(f => f.fix) ? h('div', { class: 'row' }, btn('Remove selected and download', async () => { try { const { meta: { done }, files: [{ blob }] } = await call('pdfx.clean', { on: finds.filter(f => f.fix && f.on).map(f => f.fix) }, src(r.bytes)); const name = r.name + '-clean.pdf'; download(blob, name);
        const again = (await callMeta('pdfx.scan', {}, src(blob))).filter(f => f.fix); out.append(h('div', { class: 'ok-box' }, `Removed ${done.join(', ') || 'nothing'}. Checked the new file again: ${again.length} removable item${again.length === 1 ? '' : 's'} left. `, btn('Download again', () => download(blob, name)), h('span', { class: 'note' }, ' ' + fmtBytes(blob.size)))); } catch (e) { console.error(e); out.append(err(e)); } }, 'primary')) : '');
    } catch (e) { console.error(e); out.replaceChildren(err(e)); } } });
  root.append(zone, info, h('div', { class: 'note' }, 'Looks for author names, hidden metadata, photo locations, scripts, attached files, comments, form answers and older versions saved inside the file. Nothing leaves this computer.'), out);
  if (ctx.files?.length) zone.take(ctx.files); }

/* ---------- redaction checker ---------- */
// Only for a page Rust could not draw well.
async function findCovered(js, n) { const r = await readPage(js, n, { images: false }); const sc = 2; const c = await renderPage(js, n, { scale: sc, rotation: 0 }); const x = c.getContext('2d', { willReadFrequently: true });
  const hits = []; for (const ln of r.lines) for (const it of ln.items || ln) { const str = it.str?.trim(); if (!str) continue; const bx = { x: it.x, y: it.y - it.size * .7, w: Math.max(it.w, 2), h: it.size * .8 };
    const px = Math.max(0, Math.round(bx.x * sc) + 1), py = Math.max(0, Math.round(bx.y * sc) + 1), pw = Math.min(c.width - px, Math.round(bx.w * sc) - 2), ph = Math.min(c.height - py, Math.round(bx.h * sc) - 2); if (pw < 2 || ph < 2) continue;
    const d = x.getImageData(px, py, pw, ph).data; let dark = 0, light = 0, tot = 0; for (let i = 0; i < d.length; i += 16) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; tot++; if (v < 40) dark++; else if (v > 245) light++; }
    const kind = dark / tot > .97 ? 'black' : light / tot > .995 ? 'white' : null; if (kind) hits.push({ str, kind, box: bx }); }
  // merge pieces on the same line
  const merged = []; for (const hgt of hits) { const last = merged[merged.length - 1]; if (last && last.kind === hgt.kind && Math.abs(last.box.y - hgt.box.y) < 3) { last.str += ' ' + hgt.str; last.box.w = hgt.box.x + hgt.box.w - last.box.x; } else merged.push({ ...hgt, box: { ...hgt.box } }); }
  return merged; }
const boxed = hgt => hgt.kind === 'white' ? ['hidden', 'Invisible on the page (white box or white text), but still in the file.'] : ['under box', `Covered by a ${hgt.kind === 'black' ? 'dark' : 'coloured'} box, but the words are still in the file and can be copied or searched.`];

function redcheck(root, ctx) { let item = null; const info = h('div'); const out = h('div', { class: 'stack' });
  const zone = pdfZone({ onLoad: async r => { item = r; info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); out.replaceChildren(); if (r.encrypted) return;
    const w = working('Reading the words…'); out.replaceChildren(w.el);
    try { const js = await openJs(r.bytes); const items = []; for (let n = 1; n <= js.numPages; n++) { const p = await readPage(js, n, { images: false }); const shown = p.page.getViewport({ scale: 1 }); const at = (x, y) => shown.convertToViewportPoint(...p.vp.convertToPdfPoint(x, y)); // the page as it is shown, turned or not
        items.push(p.items.map(i => { const [a, b] = at(i.x, i.y - i.size * .7), [c, d] = at(i.x + Math.max(i.w, 2), i.y + i.size * .1); return { s: i.str, x: Math.min(a, c), y: Math.min(b, d), w: Math.abs(c - a), h: Math.abs(d - b) }; })); }
      const found = await callMeta('pdfx.redcheck', { items }, src(r.bytes), w.opts); if (item !== r) return; const pages = found.pages.map(p => ({ n: p.page + 1, hits: p.hits, rotation: undefined }));
      for (const p of found.need) { const hits = await findCovered(js, p + 1); if (hits.length) pages.push({ n: p + 1, hits, rotation: 0 }); } pages.sort((a, b) => a.n - b.n);
      const total = pages.reduce((a, p) => a + p.hits.length, 0);
      if (!total) return out.replaceChildren(h('div', { class: 'ok-box' }, `Checked ${js.numPages} page${js.numPages === 1 ? '' : 's'}. No text is hiding under black or white boxes.`));
      const list = h('div', { class: 'stack' }); for (const p of pages) { const sc = 2; const c = await renderPage(js, p.n, { scale: sc, rotation: p.rotation }); const x = c.getContext('2d'); x.strokeStyle = '#e0362b'; x.lineWidth = 3; for (const hgt of p.hits) x.strokeRect(hgt.box.x * sc - 4, hgt.box.y * sc - 4, hgt.box.w * sc + 8, hgt.box.h * sc + 8);
        c.style.cssText = 'max-width:100%;border:1px solid var(--line);background:#fff';
        list.append(h('b', {}, `Page ${p.n}`), ...p.hits.map(hgt => h('div', { class: 'risk' }, h('span', { class: 'lvl high' }, boxed(hgt)[0]), h('div', {}, h('code', {}, hgt.str), h('div', { class: 'note' }, boxed(hgt)[1])))), c); }
      const fix = btn('Make these pages into pictures and download', async () => { fix.disabled = true; const w2 = working('Making pictures…'); out.append(w2.el); try { const { blob } = await rebuildPages({ bytes: r.bytes, js }, { pages: pages.map(p => p.n - 1), dpi: 200, quality: 92, keep_details: true }, w2.opts);
        const name = r.name + '-redacted.pdf'; download(blob, name); out.append(h('div', { class: 'ok-box' }, `Turned ${pages.length} page${pages.length === 1 ? '' : 's'} into pictures, so the covered words are gone for good. Other pages are unchanged. `, btn('Download again', () => download(blob, name)))); } catch (e) { if (!wasCancelled(e)) { console.error(e); out.append(err(e)); } } w2.el.remove(); fix.disabled = false; }, 'primary');
      out.replaceChildren(h('div', { class: 'err' }, `Found ${total} piece${total === 1 ? '' : 's'} of hidden text on ${pages.length} page${pages.length === 1 ? '' : 's'}. Blacking out text in an editor does not delete it.`), h('div', { class: 'row' }, fix), list);
    } catch (e) { if (wasCancelled(e)) return out.replaceChildren(h('div', { class: 'note' }, 'Stopped.')); console.error(e); out.replaceChildren(err(e)); } } });
  root.append(zone, info, h('div', { class: 'note' }, 'Checks whether words that look blacked out (or whited out) can still be copied out of the PDF, and fixes the pages where they can.'), out);
  if (ctx.files?.length) zone.take(ctx.files); }

/* ---------- fingerprint ---------- */
function fingerprint(root, ctx) { const s = { mode: 'mark' }; let item = null; const info = h('div'); const out = h('div', { class: 'stack' }); const ledger = () => store.get('fingerprints', []);
  const names = h('textarea', { rows: 5, placeholder: 'One person per line, for example:\nPriya (finance)\nSam Lee\nOutside lawyer' });
  const markPane = h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Who gets a copy'), names), h('div', { class: 'row' }, btn('Make copies', async () => { if (!item) return toast('Add a PDF first.', 'bad'); const who = names.value.split('\n').map(x => x.trim()).filter(Boolean); if (!who.length) return toast('Add at least one name.', 'bad');
    const w0 = working('Marking copies…'); out.replaceChildren(w0.el); try { const L = ledger(); const copies = who.map(w => ({ code: hex(rand.bytes(4)), name: `${item.name}-${w.replace(/[^\w-]+/g, '_').slice(0, 40)}.pdf` })); const { files } = await call('pdfx.mark', { copies }, src(item.bytes), w0.opts); who.forEach((w, i) => L.unshift({ code: copies[i].code, who: w, file: item.file.name, at: new Date().toISOString() }));
      store.set('fingerprints', L.slice(0, 500)); const z = files.length > 1 ? await zipBlob(files) : null;
      out.replaceChildren(h('div', { class: 'ok-box' }, `Made ${files.length} marked cop${files.length === 1 ? 'y' : 'ies'}. Each looks the same as the original, but carries its own code. This computer keeps the list, so you can trace a leaked copy later.`),
        h('div', { class: 'row' }, z ? btn('Download all (.zip)', () => download(z, item.name + '-marked.zip'), 'primary') : '', ...files.map(f => btn(f.name, () => download(f.blob, f.name)))), ledgerView()); if (z) download(z, item.name + '-marked.zip'); else download(files[0].blob, files[0].name); } catch (e) { if (wasCancelled(e)) return out.replaceChildren(ledgerView()); console.error(e); out.replaceChildren(err(e)); } }, 'primary')));
  const ledgerView = () => { const L = ledger(); return L.length ? h('details', {}, h('summary', {}, `Copies you have marked (${L.length})`), h('div', { class: 'stack' }, ...L.slice(0, 50).map(e => h('div', { class: 'note' }, `${e.code} · ${e.who} · ${e.file} · ${new Date(e.at).toLocaleDateString()}`)), btn('Export list (.csv)', () => download(new Blob(['code,person,file,date\n' + L.map(e => [e.code, e.who, e.file, e.at].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' }), 'marked-copies.csv')))) : ''; };
  const tracePane = h('div', { class: 'stack' }, h('div', { class: 'note' }, 'Add the leaked PDF above to find out whose copy it is.'));
  const trace = async () => { const it = item; out.replaceChildren(h('div', { class: 'note' }, 'Looking for a mark…')); const f = await callMeta('pdfx.trace', {}, src(it.bytes)); if (item !== it || s.mode !== 'trace') return; if (!f.length) return out.replaceChildren(h('div', { class: 'err' }, 'No Offgrid or Foliobench mark was found in this PDF.'));
    const code = f[0].code; const e = ledger().find(x => x.code === code); out.replaceChildren(h('div', { class: e ? 'ok-box' : 'err' }, e ? `This is the copy made for ${e.who} on ${new Date(e.at).toLocaleDateString()} (from ${e.file}).` : `This copy carries the code ${code}, but it is not in the list on this computer. It may have been marked on another one.`), h('div', { class: 'note' }, `Found by: ${[...new Set(f.map(x => x.how))].join(', ')} · code ${code}`)); };
  const zone = pdfZone({ onLoad: r => { item = r; info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); out.replaceChildren(); if (s.mode === 'trace' && !r.encrypted) trace().catch(e => out.replaceChildren(err(e))); } });
  const ctl = controls([{ key: 'mode', type: 'seg', label: 'What to do', options: [['mark', 'Mark copies'], ['trace', 'Trace a leak']], value: 'mark' }], s, () => { markPane.style.display = s.mode === 'mark' ? '' : 'none'; tracePane.style.display = s.mode === 'trace' ? '' : 'none'; out.replaceChildren(s.mode === 'mark' ? ledgerView() : ''); if (s.mode === 'trace' && item && !item.encrypted) trace().catch(e => out.replaceChildren(err(e))); });
  tracePane.style.display = 'none'; root.append(ctl, zone, info, markPane, tracePane, out, h('div', { class: 'note' }, 'Each copy gets an invisible code three ways: hidden text, a faint dot pattern along the bottom edge, and a note in the file details. Someone who knows about it could still remove it.'));
  out.append(ledgerView()); if (ctx.files?.length) zone.take(ctx.files); }
