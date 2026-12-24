// PDF page tools, stamps, passwords, compression and repair: what the original tests did not cover.
// rich.pdf has six pages: turned ones, a cropped one, form fields, links, bookmarks, a hidden layer and an attachment.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const RICH = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../crates/pdf/tests/data/rich.pdf');
const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const text = (f, ...a) => execFileSync('pdftotext', [...a, f, '-']).toString();
const tmp = (name, data) => { const p = path.join(os.tmpdir(), name); fs.writeFileSync(p, data); return p; };
// Bookmarks with their page, form field names and link count, read by pypdf.
const look = f => JSON.parse(execFileSync(PY, ['-c', `
import sys,json
from pypdf import PdfReader
r=PdfReader(sys.argv[1]); m=[]
def w(o):
  for x in o: w(x) if isinstance(x,list) else m.append([x.title,r.get_destination_page_number(x)])
w(r.outline); print(json.dumps(dict(marks=m,fields=sorted((r.get_fields() or {}).keys()),links=sum(a.get_object()['/Subtype']=='/Link' for p in r.pages for a in (p.get('/Annots') or [])),rot=[p.rotation for p in r.pages])))`, f]).toString());
const make = async (t, sets, label) => { for (const [k, v] of Object.entries(sets)) await t.set(k, v); const r = await t.download(t.button(label)); await t.noErrors(); return r; };
const expectError = Object.assign((fn, extra = {}) => Object.assign(fn, { allowErrors: [/console: /], ...extra }));
const preview = t => t.page.waitForFunction(() => document.querySelector('.tool-body .gen-prev canvas'), null, { timeout: 20000 });

export default {
  'merge-pdf': expectError(async t => {
    await t.upload([RICH, 'doc-b.pdf']); const box = t.page.locator('.tool-body input[placeholder="All pages"]'); await box.nth(0).fill('1-3'); await t.set('blank', true); let r = await make(t, { outName: 'joined' }, 'Merge PDFs');
    t.eq(r.name, 'joined.pdf'); t.eq(r.pages, 6, 'three, a blank, two'); t.ok(/^\s*$/.test(r.pageText[3]), 'no blank page after an odd count'); const l = look(r.file); t.eq(JSON.stringify(l.marks), '[["Chapter 1",0],["Chapter 2",1],["Chapter 3",2]]', 'bookmarks'); t.eq(l.links, 2, 'links between kept pages'); t.eq(l.fields.join(), 'chk2,chk3,only1,only3', 'fields');
    await box.nth(0).fill('one'); await t.click('Merge PDFs', 800); t.has((await t.errors()).join(), 'rich.pdf', 'is not a page or range'); await box.nth(0).fill('77'); await t.click('Merge PDFs', 800); t.has((await t.errors()).join(), 'No pages match');
  }),
  'split-pdf': async t => {
    await t.upload(RICH); await t.set('how', 'By ranges'); await t.set('ranges', '1-2; 6; odd'); let z = await t.click('Split PDF', 1500).then(() => t.download(/^Download all/)); t.eq(z.entries.join(), 'rich-1-2.pdf,rich-6.pdf,rich-1_3_5.pdf', 'names');
    await t.set('how', 'Every N pages'); await t.set('every', 4); await t.click('Split PDF', 1500); z = await t.download(/^Download all/); t.eq(z.entries.length, 2);
  },
  'delete-pdf-pages': expectError(async t => {
    const blank = tmp('offgrid-blank.pdf', execFileSync(PY, ['-c', `
import sys,io
from pypdf import PdfReader,PdfWriter
w=PdfWriter()
for i,p in enumerate(PdfReader(sys.argv[1]).pages):
  w.add_page(p)
  if i in (0,2): w.add_blank_page(595,842)
b=io.BytesIO(); w.write(b); sys.stdout.buffer.write(b.getvalue())`, t.FX('doc.pdf')])); // six pages: 2 and 5 are empty
    await t.upload(blank); await t.click('Find blank pages'); await t.waitText(/Blank pages: 2, 5/, 30000); const r = await t.download(t.button('Delete pages')); t.eq(r.pages, 4); t.ok(r.pageText.every((s, i) => s.includes(`Page ${i + 1}`)), 'pages left');
    await t.set('range', 'all'); await t.click('Delete pages', 800); t.has((await t.errors()).join(), 'every page');
  }),
  'extract-pdf-pages': async t => { await t.upload('photo-heavy.pdf'); await t.upload('locked.pdf'); t.has(await t.text(), 'password protected', 'Remove Password'); await t.upload(RICH); const r = await make(t, { range: '4' }, 'Extract pages'); t.eq(r.pages, 1); t.ok(r.size < 6000, 'one plain page takes ' + r.size); t.eq(look(r.file).rot.join(), '180'); },
  'duplicate-pdf-pages': async t => { await t.upload(RICH); const r = await make(t, { range: '3', times: 2, where: 'At the end' }, 'Make PDF'); t.eq(r.pages, 7); const l = look(r.file); t.eq(l.fields.filter(f => /_2$/.test(f)).length, 2, 'the copy has its own fields'); t.eq(l.rot.join(), '0,90,270,180,0,0,270'); },
  'n-up-pdf': async t => { await t.upload(RICH); const r = await make(t, { per: '6', border: true }, 'Make PDF'); t.eq(r.pages, 1); const x = text(r.file); for (let i = 1; i <= 6; i++) t.has(x, `Page ${i}`); t.has(x, 'field on 3'); t.lacks(execFileSync('pdftotext', ['-layout', r.file, '-']).toString().replace(/SECRET LAYER/, ''), 'undefined'); },
  'crop-pdf': async t => { await t.upload(RICH); const r = await make(t, { top: 30, right: 0, bottom: 0, left: 0, range: '2' }, 'Make PDF'); // page 2 is turned: 30 mm off the top as seen is 30 mm off its left side
    const b = execFileSync('pdfinfo', ['-f', '2', '-l', '2', '-box', r.file]).toString().match(/CropBox:\s+(.*)/)[1].trim().split(/\s+/).map(Number); t.near(b[0], 85.04, .1, 'cropped side'); t.near(b[3], 841.89, .1, 'other side'); },
  'resize-pdf-pages': async t => { await t.upload(RICH); const r = await make(t, { size: 'A6', keepOrient: true }, 'Make PDF'); t.eq(JSON.stringify(r.sizes[4]), '[298,420]'); t.eq(look(r.file).links, 6); t.has(text(r.file, '-f', '5', '-l', '5'), 'Page 5'); },
  'add-watermark': async t => {
    await t.upload(RICH); await preview(t); await t.set('text', 'Entwurf Ελληνικά'); await t.set('opacity', 100); await t.set('angle', 0); await t.set('color', '#ff0000'); await t.set('range', '2'); await t.wait(1500);
    // The preview shows the stamped page as it will be saved: sideways page, upright words across the middle.
    const red = await t.page.evaluate(() => { const c = document.querySelector('.tool-body .gen-prev canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0; for (let y = 12; y < c.height - 12; y++) for (let x = 12; x < c.width - 12; x++) { const i = (y * c.width + x) * 4; if (d[i] > 230 && d[i + 1] < 40 && d[i + 2] < 40) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } } return { w: c.width, h: c.height, x0, x1, y0, y1 }; });
    t.ok(red.w > red.h, 'preview shows page 2'); t.ok(red.x1 - red.x0 > 5 * (red.y1 - red.y0), 'words run across ' + JSON.stringify(red)); t.near((red.x0 + red.x1) / 2, red.w / 2, red.w * .03, 'centred');
    let r = await t.download(t.button('Save PDF')); t.has(text(r.file, '-f', '2', '-l', '2'), 'Entwurf Ελληνικά'); t.lacks(text(r.file, '-f', '1', '-l', '1'), 'Entwurf'); await t.set('text', '漢字'); await t.click('Save PDF', 1500); t.has(await t.text(), /no shape for 字 漢|no shape for 漢 字/);
  },
  'page-numbers': async t => { await t.upload(RICH); await preview(t); const r = await make(t, { format: '1 / 9', start: 5, skip: true }, 'Save PDF'); t.lacks(text(r.file, '-f', '1', '-l', '1'), /\d\s*\/\s*9/); t.has(text(r.file, '-f', '2', '-l', '2'), /5\s*\/\s*9/); t.has(text(r.file, '-f', '6', '-l', '6'), /9\s*\/\s*9/); t.has(r.pageText[1], '5 / 9'); },
  'headers-footers': async t => { await t.upload(RICH); const r = await make(t, { dateFmt: 'YYYY-MM-DD', line: true }, 'Save PDF'); const d = new Date(); const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; t.has(text(r.file, '-f', '3', '-l', '3'), 'rich.pdf', iso, 'Page 3 of 6'); },
  'remove-password': expectError(async t => { await t.upload('locked.pdf'); await t.click('Remove Password', 800); t.has((await t.errors()).join(), 'needs its password'); await t.set('pw', 'nope'); await t.click('Unlock PDF', 800); t.has((await t.errors()).join(), 'not right'); }),
  'encrypt-pdf': expectError(async t => { await t.upload(RICH); await t.click('Protect PDF', 600); t.has((await t.errors()).join(), 'Type a password'); const r = await make(t, { user: 'Schlüssel', owner: 'boss', print: 'Not allowed' }, 'Protect PDF'); const o = execFileSync('qpdf', ['--show-encryption', '--password=Schlüssel', r.file]).toString(); t.has(o, 'R = 6', 'AESv3', 'print low resolution: not allowed', 'extract for any purpose: allowed'); }),
  'change-pdf-password': async t => { await t.upload('locked.pdf'); const r = await make(t, { pw: 'secret', remove: true }, 'Change password'); t.ok(!r.encrypted); t.eq(r.pages, 4); },
  'compress-pdf': async t => {
    await t.upload('photo-heavy.pdf'); const r = await make(t, { how: 'Medium', gray: true, linear: true }, 'Compress PDF'); t.has(await t.text(), /1 of 1/); execFileSync('qpdf', ['--check-linearization', r.file]); const im = execFileSync('pdfimages', ['-list', r.file]).toString(); t.lacks(im, ' rgb ');
    await t.upload('scanned.pdf'); const p = await make(t, { how: 'Pages as pictures', dpi: '110' }, 'Compress PDF'); t.eq(p.pages, 2); t.ok(execFileSync('pdfimages', ['-list', p.file]).toString().split('\n').filter(l => /jpeg/.test(l)).length === 2, 'one picture a page'); t.lacks(p.pageText.join(''), /\w{4}/);
  },
  'repair-pdf': expectError(async t => {
    const b = fs.readFileSync(RICH); await t.upload(tmp('offgrid-tail.pdf', b.subarray(0, b.lastIndexOf('startxref') - 400))); await t.waitText(/Pages recovered/i, 60000); t.has(await t.text(), '6 of 6', 'Rebuilt the file structure'); const r = await t.download(t.button('Download repaired PDF')); t.eq(r.pages, 6); t.has(r.pageText[5], 'Body text of page 6');
    await t.upload(tmp('offgrid-not.pdf', 'just some words')); await t.waitText(/does not look like a PDF/, 20000); await t.upload(tmp('offgrid-empty.pdf', '%PDF-1.4\n%%EOF')); await t.waitText(/too damaged/, 20000);
  }, { timeout: 180 }),
};
