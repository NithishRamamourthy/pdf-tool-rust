// Turn a PDF into other formats (cfg.op): docx, pptx, xlsx, csv, epub, zip, tiff, invert.
import { h, btn, download, toast, spinner, err, fmtBytes, lib, toBlob, zipBlob, progressBar } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { openJs, openLib, saveLib, newLib, renderPage, parseRanges, pdfZone, pdfInfoLine, encNote } from '../assets/js/pdfkit.js';
import { readPage, paragraphs, crop, tableRows } from '../assets/js/pdftext.js';
import { buildDocx, buildPptx, buildEpub, xe } from '../assets/js/ooxml.js';
import { encodeTiff } from '../assets/js/tiff.js';

const bytesOf = async c => new Uint8Array(await (await toBlob(c, 'image/jpeg', .85)).arrayBuffer());
const pngOf = async c => new Uint8Array(await (await toBlob(c, 'image/png')).arrayBuffer());
const range = { key: 'range', label: 'Pages', value: 'all', width: '150px', hint: 'e.g. 1-3, 5' };

const OPS = {
  docx: { label: 'Convert to Word', note: 'Editable mode rebuilds headings, paragraphs, bold and italic text and pictures, so you can edit the words in Word. Exact mode puts a picture of each page in the file: it looks the same but the text is not editable.',
    spec: [{ key: 'mode', type: 'seg', label: 'Mode', options: [['edit', 'Editable text'], ['exact', 'Exact look (pictures)']], value: 'edit' }, { key: 'pics', type: 'check', label: 'Include pictures', value: true }, { key: 'breaks', type: 'check', label: 'Start each PDF page on a new page', value: true }, { key: 'lines', type: 'check', label: 'Keep line breaks', value: false }, range],
    async run(js, s, idx, tick, name) { const blocks = []; let W = 595.28, H = 841.89;
      for (const [k, n] of idx.entries()) { tick(k); const pg = await readPage(js, n + 1, { images: s.pics }); if (k === 0) { W = pg.width; H = pg.height; } if (k && s.breaks) blocks.push({ type: 'pagebreak' });
        if (s.mode === 'exact') { const c = await renderPage(js, n + 1, { dpi: 150 }); const mw = W - 2 * 28, scale = Math.min(mw / pg.width, (H - 2 * 28) / pg.height); blocks.push({ type: 'img', data: await bytesOf(c), ext: 'jpeg', w: pg.width * scale, h: pg.height * scale, align: 'center' }); continue; }
        const canvas = pg.images.length ? await renderPage(js, n + 1, { dpi: 150, rotation: 0 }) : null; const flow = paragraphs(pg.lines, { keepBreaks: s.lines }).map(p => ({ y: p.y, p })); for (const b of pg.images) flow.push({ y: b.y, img: b }); flow.sort((a, b) => a.y - b.y);
        for (const f of flow) { if (f.img) { const maxW = W - 2 * 56; const k2 = Math.min(1, maxW / f.img.w); blocks.push({ type: 'img', data: await bytesOf(crop(canvas, f.img, 150 / 72)), ext: 'jpeg', w: f.img.w * k2, h: f.img.h * k2 }); continue; } const p = f.p;
          blocks.push({ type: 'p', style: p.level ? 'Heading' + p.level : p.list ? 'ListBullet' : null, runs: p.runs.map(r => r.br ? r : { ...r, size: p.level ? null : Math.round(r.size * 2) / 2 }) }); } }
      return { blob: new Blob([await buildDocx(blocks, { width: W, height: H, margin: s.mode === 'exact' ? 28 : 56, title: name })], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), ext: 'docx' }; } },
  pptx: { label: 'Convert to PowerPoint', note: 'Exact mode puts each page on a slide as a picture. Editable mode places the text in text boxes where it sits on the page, with the pictures, so you can change it in PowerPoint.',
    spec: [{ key: 'mode', type: 'seg', label: 'Mode', options: [['exact', 'Exact look (pictures)'], ['edit', 'Editable text boxes']], value: 'exact' }, { key: 'dpi', type: 'select', label: 'Picture quality', options: [['110', 'Normal'], ['160', 'High'], ['220', 'Very high']], value: '160' }, range],
    async run(js, s, idx, tick, name) { const slides = []; let W = 720, H = 405;
      for (const [k, n] of idx.entries()) { tick(k); const pg = await readPage(js, n + 1, { images: s.mode === 'edit' }); if (k === 0) { W = pg.width; H = pg.height; } const sx = W / pg.width, sy = H / pg.height; const sc = Math.min(sx, sy);
        if (s.mode === 'exact') { const c = await renderPage(js, n + 1, { dpi: +s.dpi }); slides.push({ items: [{ type: 'pic', data: await bytesOf(c), ext: 'jpeg', x: (W - pg.width * sc) / 2, y: (H - pg.height * sc) / 2, w: pg.width * sc, h: pg.height * sc }] }); continue; }
        const items = []; const canvas = pg.images.length ? await renderPage(js, n + 1, { dpi: +s.dpi, rotation: 0 }) : null;
        for (const b of pg.images) items.push({ type: 'pic', data: await bytesOf(crop(canvas, b, +s.dpi / 72)), ext: 'jpeg', x: b.x * sc, y: b.y * sc, w: b.w * sc, h: b.h * sc });
        for (const p of paragraphs(pg.lines, { keepBreaks: true })) { const x0 = Math.min(...p.lines.map(l => l.x0)), x1 = Math.max(...p.lines.map(l => l.x1)); const top = p.lines[0].y - p.lines[0].size * .95; const bot = p.lines[p.lines.length - 1].y + p.lines[p.lines.length - 1].size * .3;
          items.push({ type: 'text', x: x0 * sc, y: top * sc, w: (x1 - x0) * sc + 6, h: (bot - top) * sc + 2, paras: p.lines.map(l => ({ runs: l.items.reduce((rs, it, i) => { const t = (i && it.x - (l.items[i - 1].x + l.items[i - 1].w) > it.size * .18 ? ' ' : '') + it.str; const last = rs[rs.length - 1]; if (last && last.bold === it.bold && last.italic === it.italic && Math.abs(last.size - it.size) < .6) last.text += t; else rs.push({ text: t, bold: it.bold, italic: it.italic, size: it.size * sc }); return rs; }, []) })) }); }
        slides.push({ items }); }
      return { blob: new Blob([await buildPptx(slides, { width: W, height: H, title: name })], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), ext: 'pptx' }; } },
  xlsx: { label: 'Convert to Excel', note: 'Text that lines up in columns becomes table cells. Numbers stay numbers, so you can add them up. Scanned pages have no text: run OCR first.',
    spec: [{ key: 'sheets', type: 'seg', label: 'Sheets', options: [['page', 'One sheet per page'], ['one', 'All pages in one sheet']], value: 'page' }, { key: 'numbers', type: 'check', label: 'Turn numbers into real numbers', value: true }, { key: 'gap', type: 'select', label: 'Column gap', options: [['0.6', 'Narrow'], ['1', 'Normal'], ['2', 'Wide']], value: '1' }, range],
    async run(js, s, idx, tick, name) { const X = await lib.xlsx(); const wb = X.utils.book_new(); let all = [];
      for (const [k, n] of idx.entries()) { tick(k); const pg = await readPage(js, n + 1, { images: false }); const rows = tableRows(pg.lines, { gapFactor: +s.gap }).map(r => r.map(v => s.numbers ? toNum(v) : v));
        if (s.sheets === 'page') X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows.length ? rows : [['(no text on this page)']]), `Page ${n + 1}`); else { if (all.length) all.push([]); all = all.concat(rows); } }
      if (s.sheets === 'one') X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(all.length ? all : [['(no text found)']]), 'PDF');
      return { blob: new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), ext: 'xlsx' }; } },
  csv: { label: 'Convert to CSV', note: 'Columns are found from how the text lines up. Each row of text becomes a row in the file.',
    spec: [{ key: 'sep', type: 'select', label: 'Separator', options: [[',', 'Comma'], [';', 'Semicolon'], ['\t', 'Tab']], value: ',' }, { key: 'split', type: 'check', label: 'One file per page (ZIP)', value: false }, { key: 'gap', type: 'select', label: 'Column gap', options: [['0.6', 'Narrow'], ['1', 'Normal'], ['2', 'Wide']], value: '1' }, range],
    async run(js, s, idx, tick, name) { const files = []; let all = [];
      for (const [k, n] of idx.entries()) { tick(k); const pg = await readPage(js, n + 1, { images: false }); const rows = tableRows(pg.lines, { gapFactor: +s.gap }); if (s.split) files.push({ name: `${name}-page${n + 1}.csv`, blob: new Blob(['\ufeff' + toCsv(rows, s.sep)], { type: 'text/csv' }) }); else all = all.concat(rows); }
      if (s.split) return { blob: await zipBlob(files), ext: 'zip' }; return { blob: new Blob(['\ufeff' + toCsv(all, s.sep)], { type: 'text/csv' }), ext: 'csv' }; } },
  epub: { label: 'Convert to EPUB', note: 'Reflowing mode makes an e-book whose text fits any screen, with chapters at headings. Fixed mode keeps each page as a picture.',
    spec: [{ key: 'mode', type: 'seg', label: 'Mode', options: [['flow', 'Reflowing text'], ['fixed', 'Pages as pictures']], value: 'flow' }, { key: 'chap', type: 'select', label: 'New chapter at', options: [['head', 'Big headings'], ['page', 'Every page']], value: 'head' }, { key: 'title', label: 'Title', value: '', placeholder: 'From the PDF' }, { key: 'author', label: 'Author', value: '' }, { key: 'cover', type: 'check', label: 'Use page 1 as the cover', value: true }, range],
    async run(js, s, idx, tick, name) { const meta = (await js.getMetadata().catch(() => null))?.info || {}; const title = s.title || meta.Title || name; const images = {}; const chapters = []; let cur = null; let n2 = 0;
      const start = t => { cur = { title: t, html: '' }; chapters.push(cur); };
      if (s.cover) { const c = await renderPage(js, idx[0] + 1, { dpi: 110 }); images['cover.jpeg'] = await bytesOf(c); }
      for (const [k, n] of idx.entries()) { tick(k);
        if (s.mode === 'fixed') { const c = await renderPage(js, n + 1, { dpi: 130 }); const f = `page${n + 1}.jpeg`; images[f] = await bytesOf(c); chapters.push({ title: `Page ${n + 1}`, html: `<figure><img class="page-img" src="${f}" alt="Page ${n + 1}"/></figure>` }); continue; }
        const pg = await readPage(js, n + 1); const canvas = pg.images.length ? await renderPage(js, n + 1, { dpi: 130, rotation: 0 }) : null; const flow = paragraphs(pg.lines).map(p => ({ y: p.y, p })); for (const b of pg.images) flow.push({ y: b.y, img: b }); flow.sort((a, b) => a.y - b.y);
        if (s.chap === 'page' || !cur) start(s.chap === 'page' ? `Page ${n + 1}` : title);
        for (const f of flow) { if (f.img) { n2++; const fn = `img${n2}.jpeg`; images[fn] = await bytesOf(crop(canvas, f.img, 130 / 72)); cur.html += `<figure><img src="${fn}" alt=""/></figure>`; continue; } const p = f.p;
          if (p.level === 1 && s.chap === 'head' && cur.html) start(p.text.slice(0, 80)); else if (p.level === 1 && s.chap === 'head') cur.title = p.text.slice(0, 80);
          const inner = p.runs.map(r => r.br ? '<br/>' : r.bold && r.italic ? `<b><i>${xe(r.text)}</i></b>` : r.bold && !p.level ? `<b>${xe(r.text)}</b>` : r.italic ? `<i>${xe(r.text)}</i>` : xe(r.text)).join('');
          cur.html += p.level ? `<h${p.level}>${inner}</h${p.level}>` : `<p>${inner}</p>`; } }
      chapters.forEach(c => { if (!c.html) c.html = '<p></p>'; });
      return { blob: new Blob([await buildEpub(chapters, images, { title, author: s.author || meta.Author, cover: s.cover ? 'cover.jpeg' : null })], { type: 'application/epub+zip' }), ext: 'epub' }; } },
  zip: { label: 'Make ZIP', note: 'Each page becomes a picture in the ZIP. You can add the text of each page and each page as its own PDF too.',
    spec: [{ key: 'fmt', type: 'select', label: 'Picture type', options: [['png', 'PNG'], ['jpeg', 'JPG']], value: 'png' }, { key: 'dpi', type: 'select', label: 'Resolution', options: [['72', '72 DPI'], ['150', '150 DPI'], ['300', '300 DPI']], value: '150' }, { key: 'pdfs', type: 'check', label: 'Each page as a PDF', value: false }, { key: 'text', type: 'check', label: 'Text of each page', value: false }, range],
    async run(js, s, idx, tick, name, item) { const out = []; const src = s.pdfs ? await openLib(item.bytes) : null; const pad = String(Math.max(...idx) + 1).length;
      for (const [k, n] of idx.entries()) { tick(k); const no = String(n + 1).padStart(pad, '0'); const c = await renderPage(js, n + 1, { dpi: +s.dpi }); out.push({ name: `${name}-page${no}.${s.fmt === 'png' ? 'png' : 'jpg'}`, blob: await toBlob(c, 'image/' + s.fmt, .9) });
        if (s.pdfs) { const d = await newLib(); const [p] = await d.copyPages(src, [n]); d.addPage(p); out.push({ name: `pdf/${name}-page${no}.pdf`, blob: await saveLib(d) }); }
        if (s.text) { const pg = await readPage(js, n + 1, { images: false }); out.push({ name: `text/${name}-page${no}.txt`, blob: new Blob([pg.lines.map(l => l.text).join('\n')], { type: 'text/plain' }) }); } }
      return { blob: await zipBlob(out), ext: 'zip' }; } },
  tiff: { label: 'Convert to TIFF', note: 'All pages go into one multi-page TIFF file, the kind fax and archive systems take.',
    spec: [{ key: 'mode', type: 'select', label: 'Colour', options: [['rgb', 'Colour'], ['gray', 'Greyscale'], ['bw', 'Black and white (smallest)']], value: 'rgb' }, { key: 'dpi', type: 'select', label: 'Resolution', options: [['100', '100 DPI'], ['150', '150 DPI'], ['200', '200 DPI (fax)'], ['300', '300 DPI']], value: '150' }, { key: 'compress', type: 'check', label: 'Compress (lossless)', value: true }, { key: 'single', type: 'check', label: 'One TIFF per page (ZIP)', value: false }, range],
    async run(js, s, idx, tick, name) { const pages = []; for (const [k, n] of idx.entries()) { tick(k); const c = await renderPage(js, n + 1, { dpi: +s.dpi }); pages.push({ width: c.width, height: c.height, rgba: c.getContext('2d').getImageData(0, 0, c.width, c.height).data }); }
      const opt = { mode: s.mode, compress: s.compress, dpi: +s.dpi }; if (s.single) { const out = []; for (const [i, p] of pages.entries()) out.push({ name: `${name}-page${idx[i] + 1}.tif`, blob: new Blob([await encodeTiff([p], opt)], { type: 'image/tiff' }) }); return { blob: await zipBlob(out), ext: 'zip' }; }
      return { blob: new Blob([await encodeTiff(pages, opt)], { type: 'image/tiff' }), ext: 'tif' }; } },
  invert: { label: 'Change colours', note: 'Invert keeps the PDF sharp and the text selectable. Dark mode, greyscale and sepia redraw each page as a picture with the original text kept underneath, so you can still search and copy it.',
    spec: [{ key: 'mode', type: 'select', label: 'Style', options: [['invert', 'Invert (white on black)'], ['dark', 'Dark mode (keeps colours)'], ['gray', 'Greyscale'], ['sepia', 'Sepia'], ['contrast', 'High contrast']], value: 'invert' }, { key: 'dpi', type: 'select', label: 'Picture quality', options: [['110', 'Normal'], ['160', 'High'], ['220', 'Very high']], value: '160' }, range],
    async run(js, s, idx, tick, name, item) { const L = await lib.pdflib(); const src = await openLib(item.bytes); const doc = await newLib(); const all = new Set(idx);
      for (let i = 0; i < src.getPageCount(); i++) { if (!all.has(i)) { const [p] = await doc.copyPages(src, [i]); doc.addPage(p); continue; } tick([...all].indexOf(i));
        const sp = src.getPage(i); const { width: W, height: H } = sp.getSize(); const emb = await doc.embedPage(sp); const rot = sp.getRotation().angle % 360; const page = doc.addPage([W, H]); page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: L.rgb(1, 1, 1) }); page.drawPage(emb, { x: 0, y: 0, width: W, height: H }); if (rot) page.setRotation(L.degrees(rot));
        if (s.mode === 'invert') { page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: L.rgb(1, 1, 1), blendMode: L.BlendMode.Difference }); continue; }
        const c = await renderPage(js, i + 1, { dpi: +s.dpi }); const f = { dark: 'invert(1) hue-rotate(180deg)', gray: 'grayscale(1)', sepia: 'sepia(1)', contrast: 'grayscale(1) contrast(2.2)' }[s.mode]; const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'); g.filter = f; g.drawImage(c, 0, 0);
        const im = await doc.embedJpg(await bytesOf(o)); const vw = rot % 180 ? H : W, vh = rot % 180 ? W : H; // the picture shows the page as viewed; undo the rotation for drawing
        if (!rot) page.drawImage(im, { x: 0, y: 0, width: W, height: H }); else if (rot === 90) page.drawImage(im, { x: W, y: 0, width: vw, height: vh, rotate: L.degrees(90) }); else if (rot === 180) page.drawImage(im, { x: W, y: H, width: W, height: H, rotate: L.degrees(180) }); else page.drawImage(im, { x: 0, y: H, width: vw, height: vh, rotate: L.degrees(-90) }); }
      return { blob: await saveLib(doc), ext: 'pdf', suffix: { invert: 'inverted', dark: 'dark', gray: 'greyscale', sepia: 'sepia', contrast: 'contrast' }[s.mode] }; } },
};
function toNum(v) { const t = String(v).trim(); if (/^[-+(]?[$€£₹¥]?\s?\d{1,3}(,\d{3})*(\.\d+)?\)?%?$|^[-+]?\d+(\.\d+)?%?$/.test(t)) { let neg = /^\(.*\)$/.test(t) || t.startsWith('-'); let n = parseFloat(t.replace(/[^\d.]/g, '')); if (t.endsWith('%')) n /= 100; return neg ? -n : n; } return v; }
const toCsv = (rows, sep) => rows.map(r => r.map(v => { v = String(v ?? ''); return v.includes(sep) || /["\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(sep)).join('\r\n');

export default function mount(root, ctx) { const op = OPS[ctx.cfg.mode || ctx.cfg.op]; const s = {}; let item = null; const info = h('div'); const out = h('div'); const bar = progressBar(); bar.style.display = 'none';
  const ctl = controls(op.spec, s); const zone = pdfZone({ onLoad: r => { item = r; info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); out.replaceChildren(); } });
  const run = async () => { if (!item) return toast('Add a PDF first.', 'bad'); if (item.encrypted) return toast('Unlock the protected PDF first.', 'bad'); out.replaceChildren(spinner('Converting…')); bar.style.display = ''; bar.set(0);
    try { const js = await openJs(item.bytes); const idx = parseRanges(s.range || 'all', js.numPages); if (!idx.length) throw new Error('No pages in that range.'); const t0 = performance.now();
      const r = await op.run(js, s, idx, k => bar.set((k + 1) / idx.length), item.name, item); const fname = `${item.name}${r.suffix ? '-' + r.suffix : ''}.${r.ext}`; download(r.blob, fname);
      out.replaceChildren(h('div', { class: 'row' }, btn('Download again', () => download(r.blob, fname), 'primary'), h('span', { class: 'note' }, `${fname} · ${fmtBytes(r.blob.size)} · ${idx.length} page${idx.length === 1 ? '' : 's'} in ${((performance.now() - t0) / 1000).toFixed(1)} s`)));
    } catch (e) { console.error(e); out.replaceChildren(err(e)); } bar.style.display = 'none'; };
  root.append(zone, info, ctl, h('div', { class: 'note' }, op.note), h('div', { class: 'row' }, btn(op.label, run, 'primary')), bar, out);
  if (ctx.files?.length) zone.take(ctx.files); }
