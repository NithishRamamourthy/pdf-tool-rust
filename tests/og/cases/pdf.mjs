// PDF tools: run each on the sample PDFs in fixtures and check the saved file:
// page count, page order (each sample page says "Page N"), sizes, rotation, text, passwords and form fields.
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const A4 = [595, 842], LETTER = [612, 792];
const order = info => (info.pageText || []).map(s => +((s.match(/Page (\d+)/) || [])[1] || 0));
const sides = info => (info.pageText || []).map(s => +((s.match(/Sheet side (\d+)/) || [])[1] || 0));
// Upload, set options, press the button that makes the file and download the result.
// Most PDF tools save the file as soon as the button is pressed, so the download is caught from that press.
const run = async (t, file, sets, label, dl) => {
  await t.upload(file);
  for (const [k, v] of Object.entries(sets || {})) await t.set(k, v);
  await t.wait(300);
  if (dl) { if (label) await t.click(label, 800); await t.noErrors(); return t.download(dl); }
  const r = await t.download(t.button(label)); await t.noErrors(); return r;
};
const pages = (sets, label, want, file = 'doc.pdf') => async t => {
  const r = await run(t, file, sets, label); t.eq(r.ext, 'pdf', 'file type');
  t.eq(JSON.stringify(order(r)), JSON.stringify(want), 'page order');
  return r;
};
// pypdf: open with a password and report what it sees.
const py = (file, pw = '') => JSON.parse(execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', `
import sys,json
from pypdf import PdfReader
r=PdfReader(sys.argv[1]); o={'encrypted':r.is_encrypted}
if r.is_encrypted:
  o['decrypt']=int(r.decrypt(sys.argv[2]))
try:
  o['pages']=len(r.pages); o['text']=r.pages[0].extract_text()[:200]
  o['annots']=[str(a.get_object().get('/Subtype'))+':'+str(a.get_object().get('/Contents',''))for p in r.pages for a in (p.get('/Annots') or [])]
except Exception as e: o['error']=str(e)[:200]
if r.is_encrypted: o['P']=int(r._encryption.P) if hasattr(r,'_encryption') and r._encryption else None
print(json.dumps(o))`, file, pw]).toString());
// Render one page with poppler and measure it, to see drawn changes that are not text.
const render = (t, file, page = 1) => { const out = path.join(os.tmpdir(), 'offgrid-render-' + path.basename(file) + '-' + page); execFileSync('pdftoppm', ['-r', '50', '-f', String(page), '-l', String(page), '-png', '-singlefile', file, out]); return out + '.png'; };
const clickPage = async (t, fx = 0.5, fy = 0.5, pi = 0) => { const el = t.page.locator(`.tool-body [data-pi="${pi}"]`); await el.waitFor(); await el.evaluate(e => e.scrollIntoView({ block: 'start' })); await t.wait(300); const bb = await el.boundingBox(); await t.page.mouse.click(bb.x + bb.width * fx, bb.y + bb.height * fy); await t.wait(300); };
const studio = (actions, want) => async t => {
  await t.upload('doc.pdf'); await t.wait(800);
  for (const a of actions) await t.click(a, 400);
  const r = await t.download('Save PDF'); t.eq(JSON.stringify(order(r)), JSON.stringify(want), 'page order'); return r;
};
const toImages = (fmt, ext) => async t => {
  // Several pages download as one ZIP straight away; a single page downloads as one picture.
  await t.upload('doc.pdf'); if (fmt) await t.set('fmt', fmt); await t.set('dpi', '72 DPI (screen)');
  const z = await t.download(t.button('Convert')); await t.noErrors(); t.eq(z.entries?.length, 4, 'images'); t.ok(z.entries.every(e => new RegExp('\\.' + ext + '$').test(e)), 'names ' + z.entries);
  t.ok(Object.values(z.entrySizes).every(n => n > 2000), 'empty image in zip');
  await t.set('range', '2'); const one = await t.download(t.button('Convert')); t.ok(Math.abs(one.w - 595) <= 1 && one.h === 842, `page image ${one.w}×${one.h}`); t.ok(one.colors > 50, 'page 2 picture missing');
};

export default {
  // ---- Pages ----
  'merge-pdf': async t => {
    await t.upload(['doc.pdf', 'doc-b.pdf']); const r = await t.download(t.button('Merge PDFs'));
    t.eq(r.pages, 6, 'pages'); t.eq(JSON.stringify(order(r)), '[1,2,3,4,1,2]', 'order'); t.eq(JSON.stringify(r.sizes[0]), JSON.stringify(A4)); t.eq(JSON.stringify(r.sizes[5]), JSON.stringify(LETTER));
  },
  'split-pdf': async t => {
    const z = await run(t, 'doc.pdf', {}, 'Split PDF', /^Download all/); t.eq(z.entries.length, 4, 'files'); t.ok(z.entries.every(e => /\.pdf$/.test(e)) && Object.values(z.entrySizes).every(n => n > 800), 'files ' + JSON.stringify(z.entrySizes));
    await t.set('how', 'Into two halves'); await t.click('Split PDF', 1200); const z2 = await t.download(/^Download all/); t.eq(z2.entries.length, 2, 'halves');
  },
  'extract-pdf-pages': pages({ range: '2-3' }, 'Extract pages', [2, 3]),
  'delete-pdf-pages': pages({ range: '1, 3' }, 'Delete pages', [2, 4]),
  'remove-pdf-pages-by-range': pages({ range: 'even' }, 'Delete pages', [1, 3]),
  'reverse-pdf-pages': pages({}, 'Make PDF', [4, 3, 2, 1]),
  'extract-odd-even-pages': pages({ which: 'Even pages' }, 'Make PDF', [2, 4]),
  'duplicate-pdf-pages': pages({ range: '2', times: 3 }, 'Make PDF', [1, 2, 2, 2, 3, 4]),
  'rotate-pdf-pages': async t => { const r = await pages({ deg: '90° right', range: '2' }, 'Make PDF', [1, 2, 3, 4])(t); t.eq(JSON.stringify(r.rotations), '[0,90,0,0]', 'rotations'); },
  'n-up-pdf': async t => {
    const r = await run(t, 'doc.pdf', { per: '4' }, 'Make PDF'); t.eq(r.pages, 1, 'sheets');
    t.has(r.pageText[0], 'Page 1', 'Page 2', 'Page 3', 'Page 4'); t.eq(JSON.stringify(r.sizes[0]), JSON.stringify(A4), 'sheet size');
  },
  'pdf-booklet-maker': async t => {
    const r = await run(t, 'doc.pdf', {}, 'Make PDF'); t.eq(r.pages, 2, 'sides'); t.ok(r.sizes.every(([w, h]) => w > h), 'not landscape');
    // A 4-page booklet prints 4 and 1 on the outside, 2 and 3 inside.
    t.ok(/Page 4[\s\S]*Page 1|Page 1[\s\S]*Page 4/.test(r.pageText[0]) && /Page 2[\s\S]*Page 3/.test(r.pageText[1]), 'imposition ' + JSON.stringify(r.pageText.map(s => s.match(/Page \d/g))));
  },
  'crop-pdf': async t => { const r = await run(t, 'doc.pdf', { top: 20, right: 0, bottom: 20, left: 0, hard: true }, 'Make PDF'); t.eq(r.pages, 4); t.ok(r.sizes.every(([w, h]) => w === 595 && Math.abs(h - (842 - 113)) <= 2), 'sizes ' + JSON.stringify(r.sizes[0])); },
  'resize-pdf-pages': async t => { const r = await run(t, 'doc.pdf', { size: 'Letter' }, 'Make PDF'); t.ok(r.sizes.every(s => s[0] === 612 && s[1] === 792), 'sizes ' + JSON.stringify(r.sizes)); t.has(r.pageText[3], 'Page 4'); },
  'add-margins-to-pdf': async t => { const r = await run(t, 'doc.pdf', { top: 10, right: 10, bottom: 10, left: 10 }, 'Make PDF'); t.ok(r.sizes.every(([w, h]) => Math.abs(w - 652) <= 2 && Math.abs(h - 899) <= 2), 'sizes ' + JSON.stringify(r.sizes[0])); t.has(r.pageText[0], 'quick brown fox'); },
  'merge-front-back-scans': async t => {
    await t.upload(['scan-front.pdf', 'scan-back.pdf']); const r = await t.download(t.button('Collate scans'));
    t.eq(JSON.stringify(sides(r)), '[1,2,3,4,5,6]', 'sheet order');
  },
  'pdf-studio': studio(['Reverse order'], [4, 3, 2, 1]),
  'reorder-pdf-pages': studio(['Select odd', 'Delete selected'], [2, 4]),
  'pdf-page-organizer': async t => { const r = await studio(['Select even', 'Rotate ⟳'], [1, 2, 3, 4])(t); t.eq(JSON.stringify(r.rotations), '[0,90,0,90]', 'rotations'); },

  // ---- Security ----
  'compress-pdf': async t => {
    const r = await run(t, 'doc.pdf', {}, 'Compress PDF'); t.eq(r.pages, 4); t.has(r.pageText.join(' '), 'INV-0042'); t.ok(r.size <= t.read(t.FX('doc.pdf')).length * 1.05, 'lossless grew: ' + r.size);
    await t.set('how', 'Smallest: pages as images, 72 DPI'); const s = await t.download(t.button('Compress PDF')); t.eq(s.pages, 4, 'pages after image compression');
  },
  'unlock-pdf': async t => {
    t.ok(py(t.FX('locked.pdf')).encrypted, 'fixture is locked');
    const r = await run(t, 'locked.pdf', { pw: 'secret' }, 'Unlock PDF'); t.ok(!r.encrypted && r.pages === 4, 'still locked'); t.has(r.pageText[0], 'Page 1', 'quick brown fox');
  },
  'protect-pdf': async t => {
    const r = await run(t, 'doc.pdf', { user: 'open-sesame' }, 'Protect PDF'); t.ok(r.encrypted, 'not encrypted');
    t.eq(py(r.file, 'open-sesame').decrypt > 0, true, 'right password'); t.eq(py(r.file, 'wrong').decrypt, 0, 'wrong password opens it'); t.has(py(r.file, 'open-sesame').text, 'Page 1');
  },
  'change-pdf-password': async t => {
    const r = await run(t, 'locked.pdf', { pw: 'secret', user: 'new-pass' }, 'Change password');
    t.ok(py(r.file, 'new-pass').decrypt > 0, 'new password fails'); t.eq(py(r.file, 'secret').decrypt, 0, 'old password still works');
  },
  'restrict-pdf-permissions': async t => {
    const r = await run(t, 'doc.pdf', { owner: 'boss', print: 'Not allowed', extract: 'Not allowed' }, 'Apply restrictions'); const o = py(r.file, '');
    t.ok(o.encrypted && o.decrypt > 0, 'cannot be opened freely'); t.ok(o.P != null && !(o.P & 4) && !(o.P & 16), 'printing or copying still allowed, P=' + o.P);
  },

  // ---- Stamps ----
  'add-watermark-pdf': async t => { const r = await run(t, 'doc.pdf', { text: 'CONFIDENTIAL' }, null, 'Save PDF'); t.ok(r.pageText.every(s => /CONFIDENTIAL/.test(s)), 'watermark missing on a page'); },
  'add-page-numbers-pdf': async t => { const r = await run(t, 'doc.pdf', { format: 'Page 1 of 9' }, null, 'Save PDF'); t.ok(r.pageText.every((s, i) => s.includes(`Page ${i + 1} of 4`)), 'numbers ' + r.pageText.map(s => s.slice(-20))); },
  'pdf-header-footer': async t => { const r = await run(t, 'doc.pdf', { hc: 'Quarterly report', fr: '{n}/{total}' }, null, 'Save PDF'); t.ok(r.pageText.every((s, i) => s.includes('Quarterly report') && s.includes(`${i + 1}/4`)), 'header or footer missing'); },
  'add-date-to-pdf': async t => { const r = await run(t, 'doc.pdf', { dateText: '2026-01-02', dateFmt: 'YYYY-MM-DD' }, null, 'Save PDF'); t.ok(r.pageText.every(s => s.includes('2026-01-02')), 'date ' + r.pageText[0].slice(-40)); },
  'bates-numbering': async t => { const r = await run(t, 'doc.pdf', { prefix: 'ABC', start: 7, digits: 6 }, null, 'Save PDF'); t.has(r.pageText[0], 'ABC000007'); t.has(r.pageText[3], 'ABC000010'); },
  'remove-pdf-watermark': async t => {
    const src = await t.inspect(t.FX('watermarked.pdf')); t.has(src.pageText[0], 'DRAFT');
    await t.upload('watermarked.pdf'); await t.textIn('Watermark text', 'DRAFT'); const r = await t.download(t.button('Remove watermark'));
    t.ok(r.pageText.every(s => !/DRAFT/.test(s) && /quick brown fox/.test(s)), 'text ' + JSON.stringify(r.pageText));
  },
  'flatten-pdf-form': async t => { t.eq((await t.inspect(t.FX('form.pdf'))).fields, 2, 'fixture fields'); const r = await run(t, 'form.pdf', {}, 'Flatten and save'); t.eq(r.fields, 0, 'fields left'); t.has(r.pageText[0], 'Jane Doe'); },
  'redact-pdf': async t => {
    await t.upload('doc.pdf'); await t.wait(800); await t.fill('Look for', 'Email addresses'); await t.click('Mark all matches', 800); t.has(await t.text(), /4 (matches|marks|areas)|marked/i);
    const r = await t.download('Save redacted PDF', { timeout: 120000 }); t.eq(r.pages, 4); t.ok(r.pageText.every(s => !s.includes('jane.doe')), 'email still in text');
  },

  // ---- Editing ----
  'pdf-editor': async t => {
    await t.upload('doc.pdf'); await t.wait(1200); await t.click('TText'); await clickPage(t, 0.3, 0.3); await t.page.keyboard.type('Added by test'); await t.click('✓Tick'); await clickPage(t, 0.6, 0.4);
    const r = await t.download('Save PDF'); t.eq(r.pages, 4); t.has(r.pageText[0], 'Added by test'); t.lacks(r.pageText[1], 'Added by test');
  },
  'pdf-annotator': async t => {
    await t.upload('doc.pdf'); await t.wait(1200); await t.click('🗨Note'); await clickPage(t, 0.5, 0.35); await t.page.keyboard.type('Check this'); await t.click('▬Highlight');
    const el = t.page.locator('.tool-body [data-pi="0"]'); await el.evaluate(e => e.scrollIntoView({ block: 'start' })); await t.wait(300); const bb = await el.boundingBox(); await t.page.mouse.move(bb.x + bb.width * .12, bb.y + bb.height * .165); await t.page.mouse.down(); await t.page.mouse.move(bb.x + bb.width * .5, bb.y + bb.height * .175, { steps: 6 }); await t.page.mouse.up();
    const r = await t.download('Save PDF'); const o = py(r.file); t.ok(o.annots.some(a => /Text/.test(a) && /Check this/.test(a)), 'note not saved as a PDF comment: ' + o.annots);
    const m = t.measure(render(t, r.file), render(t, t.FX('doc.pdf'))); t.ok(m.diff > 0.05 || o.annots.length >= 2, 'highlight missing');
  },
  'sign-pdf': async t => {
    await t.upload('doc.pdf'); await t.wait(1200); await t.click('📅Date'); await clickPage(t, 0.5, 0.4); await t.click('✓Tick'); await clickPage(t, 0.3, 0.45);
    const r = await t.download('Save PDF'); const today = await t.page.evaluate(() => new Date().toLocaleDateString()); t.has(r.pageText[0], today);
    const m = t.measure(render(t, r.file), render(t, t.FX('doc.pdf'))); t.ok(m.diff > 0.05, 'nothing drawn on the page');
  },

  // ---- Make PDFs ----
  'images-to-pdf': async t => { const r = await run(t, ['photo.png', 'photo2.png'], { size: 'Same as each image', margin: 0 }, 'Make PDF'); t.eq(r.pages, 2); t.eq(JSON.stringify(r.sizes), '[[480,360],[240,180]]', 'page sizes (96 DPI)'); const m = t.measure(render(t, r.file)); t.ok(m.colors > 100, 'picture missing'); },
  'text-to-pdf': async t => { const r = await run(t, 'a.txt', {}, /^Make PDF|^Convert|^Create/); t.has(r.pageText[0], 'hello world', 'second line'); },
  'markdown-to-pdf': async t => { const r = await run(t, 'notes.md', {}, /^Make PDF|^Convert|^Create/); t.has(r.pageText.join(' '), 'Notes', 'Section two', 'bold'); t.lacks(r.pageText.join(' '), '**', '##'); },
  'word-to-pdf': async t => { const r = await run(t, 'doc.docx', {}, 'Make PDF'); t.has(r.pageText.join(' '), 'Word Report', 'Item one', 'Item two'); },
  // Slides are drawn as pictures (no selectable text), so check the slide count, shape and that each slide has content.
  'powerpoint-to-pdf': async t => {
    const n = +execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', 'import sys,zipfile,re;print(len(re.findall(r"<p:sldId ", zipfile.ZipFile(sys.argv[1]).read("ppt/presentation.xml").decode())))', t.FX('deck.pptx')]).toString();
    const r = await run(t, 'deck.pptx', {}, /^Make PDF|^Convert/); t.eq(r.pages, n, 'slides'); t.ok(r.sizes[0][0] > r.sizes[0][1], 'slides not landscape');
    for (let p = 1; p <= n; p++) { const m = t.measure(render(t, r.file, p)); t.ok(m.colors > 20 && m.minV < 80, `slide ${p} looks empty (${m.colors} colours)`); }
  },
  'excel-to-pdf': async t => { const src = execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', 'import sys,zipfile,re;z=zipfile.ZipFile(sys.argv[1]);print(" ".join(re.findall(r"<t[^>]*>([^<]+)</t>|<v>([^<]+)</v>", z.read("xl/worksheets/sheet1.xml").decode())[0]))', t.FX('book.xlsx')]).toString().trim(); const r = await run(t, 'book.xlsx', {}, /^Make PDF|^Convert/); t.ok(r.pages >= 1 && r.pageText.join(' ').length > 10, 'no text'); return src; },
  'html-to-pdf': async t => { await t.upload('page.html'); await t.wait(500); const r = await t.download(t.button('Make PDF')); t.has(r.pageText.join(' '), 'Hello page', 'bold', 'One', 'Two'); },

  // ---- View and convert ----
  'pdf-viewer': async t => { await t.upload('doc.pdf'); await t.wait(1500); t.has(await t.text(), '4 pages'); const c = await t.canvas(); t.ok(c && c.colors > 3, 'page not drawn'); },
  'pdf-presentation-mode': async t => { await t.upload('doc.pdf'); await t.wait(1200); t.has(await t.text(), '1 / 4'); await t.click('▶'); t.has(await t.text(), '2 / 4'); const c = await t.canvas(); t.ok(c && c.colors > 3, 'slide not drawn'); },
  'pdf-to-images': toImages('PNG', 'png'),
  'pdf-to-png': toImages(null, 'png'),
  'pdf-to-jpg': toImages(null, 'jpe?g'),
  'pdf-to-webp': toImages(null, 'webp'),
  'pdf-to-text': async t => { const r = await run(t, 'doc.pdf', {}, 'Get text', /^Download/); t.ok([1, 2, 3, 4].every(n => r.text.includes(`on page ${n}.`)), 'text ' + r.text.slice(0, 200)); t.has(r.text, 'jane.doe@example.com'); },
  'extract-pdf-images': async t => { await t.upload('doc.pdf'); await t.click('Find images', 2000); t.has(await t.text(), '1 image found', 'p.2 · 320×240'); const f = await t.download(t.page.locator('.tool-body .fx-tile').first()); t.ok(f.w === 320 && f.h === 240 && f.colors > 100, `image ${f.w}×${f.h}`); const z = await t.download('Download all (ZIP)'); t.eq(z.entries.length, 1, 'zip'); },
  'pdf-screenshot': async t => { await t.upload('doc.pdf'); await t.wait(1200); await t.set('page', 2); await t.set('dpi', '96 DPI'); await t.wait(800); const f = await t.download('Save screenshot'); t.ok(f.w === 794 && f.h === 1123, `size ${f.w}×${f.h}`); t.ok(f.colors > 50, 'page 2 picture missing'); },
  'pdf-to-html': async t => { const r = await run(t, 'doc.pdf', { look: 'Simple reflowing text' }, 'Make HTML'); t.has(r.text, '<html', 'quick brown fox', 'Page 4'); },
  'compare-pdfs': async t => { await t.upload('doc.pdf', 0); await t.upload('doc-b.pdf', 1); await t.wait(1500); t.has(await t.text(), 'Pages 4 vs 2', /Page 3 \(only in A\)/, 'Words added 0'); },

  // ---- Inspect ----
  'pdf-metadata': async t => {
    await t.upload('doc.pdf'); await t.wait(600); t.eq(await t.ctl('title').locator('input').first().inputValue().catch(() => t.ctl('title').inputValue()), 'Offgrid test document', 'title shown');
    await t.set('title', 'Renamed by test'); await t.set('author', 'Tester'); const r = await t.download('Save PDF with these details'); t.eq(r.title, 'Renamed by test'); t.eq(r.author, 'Tester');
  },
  'remove-pdf-metadata': async t => { const r = await run(t, 'doc.pdf', {}, null, 'Remove metadata and save'); t.ok(!r.title && !r.author, `left: ${r.title} / ${r.author}`); t.eq(r.pages, 4); },
  'pdf-size-analyzer': async t => { await t.upload('doc.pdf'); await t.wait(800); t.has(await t.text(), 'Pages 4', '320×240', /Images 12\.\d KB/); },
  'pdf-structure-inspector': async t => { await t.upload('doc.pdf'); await t.wait(800); t.has(await t.text(), 'Version 1.3', 'Pages 4', '/Type /Catalog'); },
  'pdf-page-counter': async t => { await t.upload(['doc.pdf', 'doc-b.pdf', 'locked.pdf']); await t.wait(1000); t.has(await t.text(), 'Files 3', 'Total pages 10', /locked\.pdf 4 [\d.]+ KB Yes/); },
  'pdf-page-size': async t => { await t.upload('doc-b.pdf'); await t.wait(800); t.has(await t.text(), /Letter, portrait/, '215.9 × 279.4 mm', '612 × 792 pt'); },
  'pdf-version-checker': async t => { await t.upload(['doc.pdf', 'locked.pdf']); await t.wait(800); t.has(await t.text(), /doc\.pdf PDF 1\.3/, /locked\.pdf PDF 1\.\d .* Yes/); },
  'pdf-font-inspector': async t => { await t.upload('doc.pdf'); await t.wait(800); t.has(await t.text(), 'Fonts 2', /Helvetica-Bold Type1 No No WinAnsiEncoding 1, 2, 3, 4/); },
  'pdf-attachment-extractor': async t => {
    await t.upload('attach.pdf'); await t.wait(800); t.has(await t.text(), 'notes.txt');
    const f = await t.download('Save'); t.eq(t.read(f.file).toString(), 'Attached notes for the test.\n', 'attachment content');
  },
  'pdf-color-space-inspector': async t => { await t.upload('doc.pdf'); await t.wait(800); t.has(await t.text(), /DeviceRGB \(image\) page 2/); },
  'pdf-word-counter': async t => { await t.upload('doc.pdf'); await t.wait(800); t.has(await t.text(), 'Words 72', 'Pages 4', /1 18 93/); },
};
