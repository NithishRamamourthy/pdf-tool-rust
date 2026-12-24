// PDF tools: run each on the sample PDFs in fixtures and check the saved file:
// page count, page order (each sample page says "Page N"), sizes, rotation, text, passwords and form fields.
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
const require_font = () => ['/usr/share/fonts/truetype/fonts-japanese-gothic.ttf', '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc'].find(f => fs.existsSync(f) && /\.ttf$/.test(fs.realpathSync(f))) || null;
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
const render = (t, file, page = 1) => { const out = path.join(os.tmpdir(), 'fb-render-' + path.basename(file) + '-' + page); execFileSync('pdftoppm', ['-r', '50', '-f', String(page), '-l', String(page), '-png', '-singlefile', file, out]); return out + '.png'; };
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
  'rotate-pdf': async t => { const r = await pages({ deg: '90° right', range: '2' }, 'Make PDF', [1, 2, 3, 4])(t); t.eq(JSON.stringify(r.rotations), '[0,90,0,0]', 'rotations'); },
  'organize-pages': async t => { const r = await studio(['Select even', 'Rotate ⟳'], [1, 2, 3, 4])(t); t.eq(JSON.stringify(r.rotations), '[0,90,0,90]', 'rotations'); },

  // ---- Security ----
  'compress-pdf': Object.assign(async t => { const orig = t.read(t.FX('photo-heavy.pdf')).length;
    await t.upload('photo-heavy.pdf'); await t.set('how', 'Medium'); let r = await t.download(t.button('Compress PDF')); t.eq(r.pages, 1); t.has(r.pageText[0], 'Holiday photos'); const med = r.size; t.ok(med < orig * .8, `medium: ${med} vs ${orig}`);
    await t.set('how', 'Heavy'); r = await t.download(t.button('Compress PDF')); t.has(r.pageText[0], 'Holiday photos'); t.ok(r.size < med, `heavy ${r.size} not below medium ${med}`);
    await t.set('how', 'Light'); r = await t.download(t.button('Compress PDF')); t.has(r.pageText[0], 'Holiday photos'); t.ok(r.size <= orig, 'light grew');
    await t.upload('scanned.pdf'); await t.set('how', 'Pages as pictures'); await t.set('dpi', '72'); const s = await t.download(t.button('Compress PDF')); t.eq(s.pages, 2, 'pages'); t.ok(s.size < t.read(t.FX('scanned.pdf')).length, 'pictures smaller');
    await t.noErrors(); return `orig ${orig}, medium ${med}, heavy ${r.size}`;
  }, { timeout: 300 }),
  'remove-password': async t => {
    t.ok(py(t.FX('locked.pdf')).encrypted, 'fixture is locked');
    const r = await run(t, 'locked.pdf', { pw: 'secret' }, 'Unlock PDF'); t.ok(!r.encrypted && r.pages === 4, 'still locked'); t.has(r.pageText[0], 'Page 1', 'quick brown fox');
  },
  'encrypt-pdf': async t => {
    const r = await run(t, 'doc.pdf', { user: 'open-sesame' }, 'Protect PDF'); t.ok(r.encrypted, 'not encrypted');
    t.eq(py(r.file, 'open-sesame').decrypt > 0, true, 'right password'); t.eq(py(r.file, 'wrong').decrypt, 0, 'wrong password opens it'); t.has(py(r.file, 'open-sesame').text, 'Page 1');
  },
  'add-watermark': async t => { const r = await run(t, 'doc.pdf', { text: 'CONFIDENTIAL' }, null, 'Save PDF'); t.ok(r.pageText.every(s => /CONFIDENTIAL/.test(s)), 'watermark missing on a page');
    await t.set('kind', 'Picture'); await t.page.locator('.tool-body input[accept="image/png,image/jpeg"]').setInputFiles(t.FX('signature.png')); await t.waitText(/signature\.png/, 5000); await t.set('tile', true); await t.wait(400);
    const p = await t.download(t.button('Save PDF')); await t.noErrors(); const im = execFileSync('pdfimages', ['-list', p.file]).toString().trim().split('\n').slice(2); t.ok(im.length >= 4, 'picture on each page: ' + im.length); t.eq(new Set(im.map(l => l.trim().split(/\s+/)[0])).size, 4, 'pages with the picture'); return im.length + ' picture placements'; },
  'page-numbers': async t => { const r = await run(t, 'doc.pdf', { format: 'Page 1 of 9' }, null, 'Save PDF'); t.ok(r.pageText.every((s, i) => s.includes(`Page ${i + 1} of 4`)), 'numbers ' + r.pageText.map(s => s.slice(-20))); },
  'headers-footers': async t => { const r = await run(t, 'doc.pdf', { hc: 'Quarterly report', fr: '{n}/{total}' }, null, 'Save PDF'); t.ok(r.pageText.every((s, i) => s.includes('Quarterly report') && s.includes(`${i + 1}/4`)), 'header or footer missing'); },
  'flatten-pdf': async t => { t.eq((await t.inspect(t.FX('form.pdf'))).fields, 2, 'fixture fields'); const r = await run(t, 'form.pdf', {}, 'Flatten and save'); t.eq(r.fields, 0, 'fields left'); t.has(r.pageText[0], 'Jane Doe');
    const q = f => execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', 'import sys,pypdf;w=pypdf.PdfWriter(clone_from=sys.argv[1]);print("\\n".join(repr(o) for o in w._objects))', f]).toString(); t.ok(/\/JavaScript/.test(q(t.FX('private.pdf'))), 'fixture has no script');
    const p = await run(t, 'private.pdf', {}, 'Flatten and save'); t.ok(!/\/JavaScript/.test(q(p.file)), 'script left'); t.has(await t.text(), /Removed \d+ script/); t.has(p.pageText[0], 'jane.doe@example.com'); },
  'redact-pdf': async t => {
    await t.upload('doc.pdf'); await t.wait(800); await t.fill('Look for', 'Email addresses'); await t.click('Mark all matches', 800); t.has(await t.text(), /4 (matches|marks|areas)|marked/i);
    const r = await t.download('Save redacted PDF', { timeout: 120000 }); t.eq(r.pages, 4); t.ok(r.pageText.every(s => !s.includes('jane.doe')), 'email still in text');
  },

  // ---- Editing ----
  'annotate-pdf': async t => {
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
  'txt-to-pdf': async t => { const r = await run(t, 'a.txt', {}, /^Make PDF|^Convert|^Create/); t.has(r.pageText[0], 'hello world', 'second line');
    const jp = require_font(); if (!jp) return 'no CJK font on this machine for the own-font check'; await t.page.locator('.tool-body textarea').first().fill('Meeting notes\n\n会議は月曜日です。'); await t.page.locator('.tool-body input[accept^=".ttf"]').setInputFiles(jp); await t.waitText(/Using .*\.(ttf|otf)/i, 5000);
    const j = await t.download(t.button(/^Make PDF/)); await t.noErrors(); t.has(j.pageText[0], '会議は月曜日です', 'Meeting notes'); return 'own font: ' + j.pageText[0].trim().split('\n').pop(); },
  'markdown-to-pdf': async t => { const r = await run(t, 'notes.md', {}, /^Make PDF|^Convert|^Create/); t.has(r.pageText.join(' '), 'Notes', 'Section two', 'bold'); t.lacks(r.pageText.join(' '), '**', '##'); },
  'word-to-pdf': async t => { const r = await run(t, 'doc.docx', {}, 'Make PDF'); t.has(r.pageText.join(' '), 'Word Report', 'Item one', 'Item two'); },
  // Slides are drawn as pictures (no selectable text), so check the slide count, shape and that each slide has content.
  'pptx-to-pdf': async t => {
    const n = +execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', 'import sys,zipfile,re;print(len(re.findall(r"<p:sldId ", zipfile.ZipFile(sys.argv[1]).read("ppt/presentation.xml").decode())))', t.FX('deck.pptx')]).toString();
    const r = await run(t, 'deck.pptx', {}, /^Make PDF|^Convert/); t.eq(r.pages, n, 'slides'); t.ok(r.sizes[0][0] > r.sizes[0][1], 'slides not landscape');
    for (let p = 1; p <= n; p++) { const m = t.measure(render(t, r.file, p)); t.ok(m.colors > 20 && m.minV < 80, `slide ${p} looks empty (${m.colors} colours)`); }
  },
  'excel-to-pdf': async t => { const src = execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', 'import sys,zipfile,re;z=zipfile.ZipFile(sys.argv[1]);print(" ".join(re.findall(r"<t[^>]*>([^<]+)</t>|<v>([^<]+)</v>", z.read("xl/worksheets/sheet1.xml").decode())[0]))', t.FX('book.xlsx')]).toString().trim(); const r = await run(t, 'book.xlsx', {}, /^Make PDF|^Convert/); t.ok(r.pages >= 1 && r.pageText.join(' ').length > 10, 'no text'); return src; },
  'html-to-pdf': async t => { await t.upload('page.html'); await t.wait(500); const r = await t.download(t.button('Make PDF')); t.has(r.pageText.join(' '), 'Hello page', 'bold', 'One', 'Two'); },

  // ---- View and convert ----
  'pdf-to-png': toImages(null, 'png'),
  'pdf-to-jpg': toImages(null, 'jpe?g'),
  'extract-text': async t => { const r = await run(t, 'doc.pdf', {}, 'Get text', /^Download/); t.ok([1, 2, 3, 4].every(n => r.text.includes(`on page ${n}.`)), 'text ' + r.text.slice(0, 200)); t.has(r.text, 'jane.doe@example.com'); },
  'pdf-to-html': async t => { const r = await run(t, 'doc.pdf', { look: 'Simple reflowing text' }, 'Make HTML'); t.has(r.text, '<html', 'quick brown fox', 'Page 4'); },
  'compare-pdfs': async t => { await t.upload('doc.pdf', 0); await t.upload('doc-b.pdf', 1); await t.wait(1500); t.has(await t.text(), 'Pages 4 vs 2', /Page 3 \(only in A\)/, 'Words added 0');
    await t.set('view', 'Side by side'); await t.waitText(/No page here/, 20000); const pn = t.page.locator('.cmp-pane'); t.eq(await pn.nth(0).locator('canvas').count(), 4, 'A pages'); t.eq(await pn.nth(1).locator('canvas').count(), 2, 'B pages');
    await pn.nth(0).evaluate(e => e.scrollTop = e.scrollHeight); await t.wait(400); const top = await pn.nth(1).evaluate(e => [e.scrollTop, e.scrollHeight - e.clientHeight]); t.ok(top[1] > 0 && top[0] > top[1] * .9, 'B did not scroll with A: ' + top); await t.noErrors(); },

  // ---- Inspect ----
  'pdf-size-analyzer': async t => { await t.upload('doc.pdf'); await t.wait(800); t.has(await t.text(), 'Pages 4', '320×240', /Images 12\.\d KB/); },};
