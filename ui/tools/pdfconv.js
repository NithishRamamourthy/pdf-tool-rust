// Turn a PDF into other formats (cfg.op): docx, pptx, xlsx, csv, epub, zip, tiff, invert.
import { h, btn, download, toast, fmtBytes, toBlob } from '../assets/js/ui.js';
import { call } from '../assets/js/native.js';
import { working, failed, SCAN } from '../assets/js/docsnative.js';
import { controls } from './_controls.js';
import { openJs, renderPage, parseRanges, pdfZone, pdfInfoLine, encNote } from '../assets/js/pdfkit.js';
import { readPage, paragraphs, crop, tableRows } from '../assets/js/pdftext.js';

// pdf.js reads the text positions and draws the pages; the engine builds the files.
const jpg = c => toBlob(c, 'image/jpeg', .85);
const made = async (op, params, inputs, job, ext, more = {}) => ({ blob: (await call(op, params, inputs, { signal: job.signal })).files[0].blob, ext, ...more });
const noText = n => { if (!n) throw new Error(SCAN); };
const range = { key: 'range', label: 'Pages', value: 'all', width: '150px', hint: 'e.g. 1-3, 5' };

const OPS = {
  docx: { label: 'Convert to Word', note: 'Editable mode rebuilds headings, paragraphs, bold and italic text and pictures, so you can edit the words in Word. Exact mode puts a picture of each page in the file: it looks the same but the text is not editable.',
    spec: [{ key: 'mode', type: 'seg', label: 'Mode', options: [['edit', 'Editable text'], ['exact', 'Exact look (pictures)']], value: 'edit' }, { key: 'pics', type: 'check', label: 'Include pictures', value: true }, { key: 'breaks', type: 'check', label: 'Start each PDF page on a new page', value: true }, { key: 'lines', type: 'check', label: 'Keep line breaks', value: false }, range],
    async run(js, s, idx, tick, name, item, job) { const blocks = [], pics = []; let W = 595.28, H = 841.89, words = 0; const pic = async c => pics.push(await jpg(c)) - 1;
      for (const [k, n] of idx.entries()) { tick(k); const pg = await readPage(js, n + 1, { images: s.pics }); if (k === 0) { W = pg.width; H = pg.height; } if (k && (s.breaks || s.mode === 'exact')) blocks.push({ type: 'pagebreak' });
        if (s.mode === 'exact') { const c = await renderPage(js, n + 1, { dpi: 150 }); const pw = c.width * 72 / 150, ph = c.height * 72 / 150; if (k === 0) { W = pw; H = ph; } const scale = Math.min((W - 2 * 28) / pw, (H - 2 * 28 - 4) / ph); blocks.push({ type: 'img', i: await pic(c), w: pw * scale, h: ph * scale, align: 'center' }); continue; } words += pg.items.length;
        const canvas = pg.images.length ? await renderPage(js, n + 1, { dpi: 150, rotation: 0 }) : null; const flow = paragraphs(pg.lines, { keepBreaks: s.lines }).map(p => ({ y: p.y, p })); for (const b of pg.images) flow.push({ y: b.y, img: b }); flow.sort((a, b) => a.y - b.y);
        for (const f of flow) { if (f.img) { const maxW = W - 2 * 56; const k2 = Math.min(1, maxW / f.img.w); blocks.push({ type: 'img', i: await pic(crop(canvas, f.img, 150 / 72)), w: f.img.w * k2, h: f.img.h * k2 }); continue; } const p = f.p;
          blocks.push({ type: 'p', style: p.level ? 'Heading' + p.level : p.list ? 'ListBullet' : null, runs: p.runs.map(r => r.br ? r : { ...r, size: p.level ? null : Math.round(r.size * 2) / 2 }) }); } }
      return made('docs.build_docx', { blocks, width: W, height: H, margin: s.mode === 'exact' ? 28 : 56, title: name }, pics, job, 'docx', { note: s.mode === 'edit' && !words ? SCAN + ' The Word file has the pictures only.' : '' }); } },
  pptx: { label: 'Convert to PowerPoint', note: 'Exact mode puts each page on a slide as a picture. Editable mode places the text in text boxes where it sits on the page, with the pictures, so you can change it in PowerPoint.',
    spec: [{ key: 'mode', type: 'seg', label: 'Mode', options: [['exact', 'Exact look (pictures)'], ['edit', 'Editable text boxes']], value: 'exact' }, { key: 'dpi', type: 'select', label: 'Picture quality', options: [['110', 'Normal'], ['160', 'High'], ['220', 'Very high']], value: '160' }, range],
    async run(js, s, idx, tick, name, item, job) { const slides = [], pics = []; let W = 720, H = 405, words = 0; const pic = async c => pics.push(await jpg(c)) - 1;
      for (const [k, n] of idx.entries()) { tick(k); const pg = await readPage(js, n + 1, { images: s.mode === 'edit' }); if (k === 0) { W = pg.width; H = pg.height; } const sx = W / pg.width, sy = H / pg.height; const sc = Math.min(sx, sy);
        if (s.mode === 'exact') { const c = await renderPage(js, n + 1, { dpi: +s.dpi }); const pw = c.width * 72 / +s.dpi, ph = c.height * 72 / +s.dpi; if (k === 0) { W = pw; H = ph; } const z = Math.min(W / pw, H / ph); slides.push([{ type: 'pic', i: await pic(c), x: (W - pw * z) / 2, y: (H - ph * z) / 2, w: pw * z, h: ph * z }]); continue; } words += pg.items.length;
        const items = []; const canvas = pg.images.length ? await renderPage(js, n + 1, { dpi: +s.dpi, rotation: 0 }) : null;
        for (const b of pg.images) items.push({ type: 'pic', i: await pic(crop(canvas, b, +s.dpi / 72)), x: b.x * sc, y: b.y * sc, w: b.w * sc, h: b.h * sc });
        for (const p of paragraphs(pg.lines, { keepBreaks: true })) { const x0 = Math.min(...p.lines.map(l => l.x0)), x1 = Math.max(...p.lines.map(l => l.x1)); const top = p.lines[0].y - p.lines[0].size * .95; const bot = p.lines[p.lines.length - 1].y + p.lines[p.lines.length - 1].size * .3;
          items.push({ type: 'text', x: x0 * sc, y: top * sc, w: (x1 - x0) * sc + 6, h: (bot - top) * sc + 2, paras: p.lines.map(l => ({ runs: l.items.reduce((rs, it, i) => { const t = (i && it.x - (l.items[i - 1].x + l.items[i - 1].w) > it.size * .18 ? ' ' : '') + it.str; const last = rs[rs.length - 1]; if (last && last.bold === it.bold && last.italic === it.italic && Math.abs(last.size - it.size) < .6) last.text += t; else rs.push({ text: t, bold: it.bold, italic: it.italic, size: it.size * sc }); return rs; }, []) })) }); }
        slides.push(items); }
      return made('docs.build_pptx', { slides, width: W, height: H, title: name }, pics, job, 'pptx', { note: s.mode === 'edit' && !words ? SCAN + ' The slides have the pictures only.' : '' }); } },
  xlsx: { label: 'Convert to Excel', note: 'Text that lines up in columns becomes table cells. Numbers stay numbers, so you can add them up. Scanned pages have no text in them, and this version of the app can\'t read text from pictures.',
    spec: [{ key: 'sheets', type: 'seg', label: 'Sheets', options: [['page', 'One sheet per page'], ['one', 'All pages in one sheet']], value: 'page' }, { key: 'numbers', type: 'check', label: 'Turn numbers into real numbers', value: true }, { key: 'gap', type: 'select', label: 'Column gap', options: [['0.6', 'Narrow'], ['1', 'Normal'], ['2', 'Wide']], value: '1' }, range],
    async run(js, s, idx, tick, name, item, job) { const sheets = []; let all = [], words = 0;
      for (const [k, n] of idx.entries()) { tick(k); const pg = await readPage(js, n + 1, { images: false }); words += pg.items.length; const rows = tableRows(pg.lines, { gapFactor: +s.gap });
        if (s.sheets === 'page') sheets.push({ name: `Page ${n + 1}`, rows: rows.length ? rows : [['(no text on this page)']] }); else { if (all.length) all.push([]); all = all.concat(rows); } }
      noText(words); if (s.sheets === 'one') sheets.push({ name: 'PDF', rows: all });
      return made('docs.build_xlsx', { sheets, numbers: s.numbers, title: name }, [], job, 'xlsx'); } },
  csv: { label: 'Convert to CSV', note: 'Columns are found from how the text lines up. Each row of text becomes a row in the file.',
    spec: [{ key: 'sep', type: 'select', label: 'Separator', options: [[',', 'Comma'], [';', 'Semicolon'], ['\t', 'Tab']], value: ',' }, { key: 'split', type: 'check', label: 'One file per page (ZIP)', value: false }, { key: 'gap', type: 'select', label: 'Column gap', options: [['0.6', 'Narrow'], ['1', 'Normal'], ['2', 'Wide']], value: '1' }, range],
    async run(js, s, idx, tick, name, item, job) { const sheets = []; let words = 0;
      for (const [k, n] of idx.entries()) { tick(k); const pg = await readPage(js, n + 1, { images: false }); words += pg.items.length; sheets.push({ name: `${name}-page${n + 1}`, rows: tableRows(pg.lines, { gapFactor: +s.gap }) }); }
      noText(words); return made('docs.build_csv', { sheets, sep: s.sep, zip: s.split }, [], job, s.split ? 'zip' : 'csv'); } },
  epub: { label: 'Convert to EPUB', note: 'Reflowing mode makes an e-book whose text fits any screen, with chapters at headings. Fixed mode keeps each page as a picture.',
    spec: [{ key: 'mode', type: 'seg', label: 'Mode', options: [['flow', 'Reflowing text'], ['fixed', 'Pages as pictures']], value: 'flow' }, { key: 'chap', type: 'select', label: 'New chapter at', options: [['head', 'Big headings'], ['page', 'Every page']], value: 'head' }, { key: 'title', label: 'Title', value: '', placeholder: 'From the PDF' }, { key: 'author', label: 'Author', value: '' }, { key: 'cover', type: 'check', label: 'Use page 1 as the cover', value: true }, range],
    async run(js, s, idx, tick, name, item, job) { const meta = (await js.getMetadata().catch(() => null))?.info || {}; const title = s.title || meta.Title || name; const pics = []; const chapters = []; let cur = null, words = 0; const pic = async c => pics.push(await jpg(c)) - 1;
      const start = t => { cur = { title: t, blocks: [] }; chapters.push(cur); };
      if (s.cover) { const c = await renderPage(js, idx[0] + 1, { dpi: 110 }); await pic(c); }
      for (const [k, n] of idx.entries()) { tick(k);
        if (s.mode === 'fixed') { const c = await renderPage(js, n + 1, { dpi: 130 }); chapters.push({ title: `Page ${n + 1}`, blocks: [{ type: 'img', i: await pic(c), alt: `Page ${n + 1}`, page: true }] }); continue; }
        const pg = await readPage(js, n + 1); words += pg.items.length; const canvas = pg.images.length ? await renderPage(js, n + 1, { dpi: 130, rotation: 0 }) : null; const flow = paragraphs(pg.lines).map(p => ({ y: p.y, p })); for (const b of pg.images) flow.push({ y: b.y, img: b }); flow.sort((a, b) => a.y - b.y);
        if (s.chap === 'page' || !cur) start(s.chap === 'page' ? `Page ${n + 1}` : title);
        for (const f of flow) { if (f.img) { cur.blocks.push({ type: 'img', i: await pic(crop(canvas, f.img, 130 / 72)) }); continue; } const p = f.p;
          if (p.level === 1 && s.chap === 'head' && cur.blocks.length) start(p.text.slice(0, 80)); else if (p.level === 1 && s.chap === 'head') cur.title = p.text.slice(0, 80);
          cur.blocks.push({ type: 'p', level: p.level, runs: p.runs }); } }
      return made('docs.build_epub', { chapters, title, author: s.author || meta.Author || '', cover: s.cover ? 0 : null }, pics, job, 'epub', { note: s.mode === 'flow' && !words ? SCAN + ' The e-book has the pictures only.' : '' }); } },
  zip: { label: 'Make ZIP', note: 'Each page becomes a picture in the ZIP. You can add the text of each page and each page as its own PDF too.',
    spec: [{ key: 'fmt', type: 'select', label: 'Picture type', options: [['png', 'PNG'], ['jpeg', 'JPG']], value: 'png' }, { key: 'dpi', type: 'select', label: 'Resolution', options: [['72', '72 DPI'], ['150', '150 DPI'], ['300', '300 DPI']], value: '150' }, { key: 'pdfs', type: 'check', label: 'Each page as a PDF', value: false }, { key: 'text', type: 'check', label: 'Text of each page', value: false }, range],
    async run(js, s, idx, tick, name, item, job) { const pics = [], texts = [];
      for (const [k, n] of idx.entries()) { tick(k); pics.push(await toBlob(await renderPage(js, n + 1, { dpi: +s.dpi }), 'image/' + s.fmt, .9)); if (s.text) texts.push((await readPage(js, n + 1, { images: false })).lines.map(l => l.text).join('\n')); }
      return made('docs.pages_zip', { name, pages: idx.map(n => n + 1), ext: s.fmt === 'png' ? 'png' : 'jpg', texts }, s.pdfs ? [...pics, item.file] : pics, job, 'zip'); } },
  tiff: { label: 'Convert to TIFF', note: 'All pages go into one multi-page TIFF file, the kind fax and archive systems take.',
    spec: [{ key: 'mode', type: 'select', label: 'Colour', options: [['rgb', 'Colour'], ['gray', 'Greyscale'], ['bw', 'Black and white'], ['g4', 'Black and white, fax G4 (smallest)']], value: 'rgb' }, { key: 'dpi', type: 'select', label: 'Resolution', options: [['100', '100 DPI'], ['150', '150 DPI'], ['200', '200 DPI (fax)'], ['300', '300 DPI']], value: '150' }, { key: 'compress', type: 'check', label: 'Compress (lossless)', value: true }, { key: 'single', type: 'check', label: 'One TIFF per page (ZIP)', value: false }, range],
    async run(js, s, idx, tick, name, item, job) { const pics = []; for (const [k, n] of idx.entries()) { tick(k); pics.push(await toBlob(await renderPage(js, n + 1, { dpi: +s.dpi, maxPx: 16000 }), 'image/png')); }
      return made('docs.pages_to_tiff', { mode: s.mode, dpi: s.dpi, compress: s.compress, single: s.single, name, pages: idx.map(n => n + 1) }, pics, job, s.single ? 'zip' : 'tif'); } },
  invert: { label: 'Change colours', note: 'Invert keeps the PDF sharp and the text selectable. Dark mode, greyscale and sepia redraw each page as a picture with the original text kept underneath, so you can still search and copy it.',
    spec: [{ key: 'mode', type: 'select', label: 'Style', options: [['invert', 'Invert (white on black)'], ['dark', 'Dark mode (keeps colours)'], ['gray', 'Greyscale'], ['sepia', 'Sepia'], ['contrast', 'High contrast']], value: 'invert' }, { key: 'dpi', type: 'select', label: 'Picture quality', options: [['110', 'Normal'], ['160', 'High'], ['220', 'Very high']], value: '160' }, range],
    async run(js, s, idx, tick, name, item, job) { const pages = [...new Set(idx)].sort((a, b) => a - b), pics = []; if (s.mode !== 'invert') for (const [k, n] of pages.entries()) { tick(k); pics.push(await toBlob(await renderPage(js, n + 1, { dpi: +s.dpi }), 'image/png')); }
      return made('docs.recolour', { mode: s.mode, pages: pages.map(n => n + 1) }, [item.file, ...pics], job, 'pdf', { suffix: { invert: 'inverted', dark: 'dark', gray: 'greyscale', sepia: 'sepia', contrast: 'contrast' }[s.mode] }); } },
};

export default function mount(root, ctx) { const op = OPS[ctx.cfg.mode || ctx.cfg.op]; const s = {}; let item = null; const info = h('div'); const out = h('div');
  const ctl = controls(op.spec, s); const zone = pdfZone({ onLoad: r => { item = r; info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); out.replaceChildren(); } });
  const run = async () => { if (!item) return toast('Add a PDF first.', 'bad'); if (item.encrypted) return toast('Unlock the protected PDF first.', 'bad'); 
    try { const js = await openJs(item.bytes); const idx = parseRanges(s.range || 'all', js.numPages); if (!idx.length) throw new Error('No pages in that range.'); const t0 = performance.now();
      const r = await working(out, 'Converting…', job => op.run(js, s, idx, k => { job.check(); job.step(.9 * k / idx.length, idx.length > 1 ? `Reading page ${k + 1} of ${idx.length}…` : ''); }, item.name, item, job)); const fname = `${item.name}${r.suffix ? '-' + r.suffix : ''}.${r.ext}`; download(r.blob, fname);
      out.replaceChildren(h('div', { class: 'row' }, btn('Download again', () => download(r.blob, fname), 'primary'), h('span', { class: 'note' }, `${fname} · ${fmtBytes(r.blob.size)} · ${idx.length} page${idx.length === 1 ? '' : 's'} in ${((performance.now() - t0) / 1000).toFixed(1)} s`)), r.note ? h('div', { class: 'note' }, r.note) : '');
    } catch (e) { failed(out, e); } };
  root.append(zone, info, ctl, h('div', { class: 'note' }, op.note), h('div', { class: 'row' }, btn(op.label, run, 'primary')), out);
  if (ctx.files?.length) zone.take(ctx.files); }
