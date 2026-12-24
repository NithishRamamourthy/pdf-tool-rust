// What the older tests miss in making and converting documents: tables in Word files, words under slides, pictures only the page
// can decode, dates in CSV files, fax TIFFs, scans without text, damaged files, printing a receipt.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const text = f => execFileSync('pdftotext', ['-layout', f, '-']).toString().replace(/\s+/g, ' ');
const og = (t, n) => t.FX('../../og/fixtures/' + n);
const temp = (name, data) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'og-')), name); fs.writeFileSync(f, data); return f; };
const make = async (t, files, sets = {}, label = 'Make PDF') => { await t.upload(files); for (const [k, v] of Object.entries(sets)) await t.set(k, v); const r = await t.download(t.button(label)); await t.noErrors(); return r; };
const errorFor = async (t, file, label = 'Make PDF') => { await t.upload(file); await t.click(label, 200); await t.page.waitForSelector('.tool-body .err', { timeout: 20000 }); return (await t.errors()).join(' '); };
const quiet = fn => Object.assign(fn, { allowErrors: [/^console: /] }); // the screens log the error they show
export default {
  'word-to-pdf': quiet(async t => { const f = temp('tables.docx', ''); execFileSync(PY, ['-c', `import docx,sys
d=docx.Document();d.add_heading('Plan',1);t=d.add_table(rows=2,cols=2)
for i,x in enumerate(['North','South','11','22']):t.cell(i//2,i%2).text=x
d.add_paragraph('One',style='List Number');d.add_paragraph('Two',style='List Number');d.add_page_break();d.add_paragraph('தமிழ் final');d.save(sys.argv[1])`, f]);
    const r = await make(t, f); const tx = text(r.file); t.has(tx, 'North South 11 22', '1. One', '2. Two'); t.eq(r.pages, 2, 'page break kept'); t.ok(!/\?{3}/.test(tx), 'no question marks for Tamil: ' + tx);
    await t.open('word-to-pdf'); t.has(await errorFor(t, temp('x.docx', 'not a zip')), 'does not look like a Word document'); return tx; }),
  'pptx-to-pdf': async t => { const r = await make(t, 'deck.pptx'); t.has(r.pageText.join(' '), 'Agenda', 'First point'); return r.pageText.join(' | '); },
  'images-to-pdf': async t => { const r = await make(t, [og(t, 'photo.avif'), og(t, 'icon.svg'), og(t, 'photo.webp'), 'pages.tif'], { size: 'fit', margin: 0 }); t.eq(r.pages, 5, 'a page each, two for the TIFF'); const out = execFileSync('pdftoppm', ['-r', '20', '-png', r.file, r.file + '-p']); void out; for (let i = 1; i <= 5; i++) t.ok(t.measure(`${r.file}-p-${i}.png`).colors > 2, 'picture ' + i); return JSON.stringify(r.sizes); },
  'csv-to-pdf': async t => { const r = await make(t, temp('jobs.csv', 'code;when;cost\n00123;2024-01-05;1,50\n00456;2024-02-06;22,00\n')); t.has(text(r.file), 'code when cost', '00123 2024-01-05 1,50', 'jobs');
    await t.open('csv-to-pdf'); await t.upload(temp('big.csv', 'a,b,c\n' + Array.from({ length: 80000 }, (_, i) => `${i},name ${i},x`).join('\n'))); await t.click('Make PDF', 700); await t.click('Cancel', 100); await t.waitText(/Cancelled\./, 20000); return text(r.file); },
  'excel-to-pdf': async t => { const f = temp('fmt.xlsx', ''); execFileSync(PY, ['-c', `import openpyxl,sys
w=openpyxl.Workbook();s=w.active;s.append(['Item','Share','Cost']);s.append(['A',0.125,1234.5]);s['B2'].number_format='0.0%';s['C2'].number_format='$#,##0.00';w.save(sys.argv[1])`, f]); const r = await make(t, f); t.has(text(r.file), '12.5%', '$1,234.50'); return text(r.file); },
  'pdf-to-tiff': async t => { const r = await make(t, 'doc.pdf', { mode: 'g4', dpi: '200' }, 'Convert to TIFF'); const info = execFileSync(PY, ['-c', "import sys;from PIL import Image;i=Image.open(sys.argv[1]);print(i.n_frames,i.mode,i.info['compression'],i.info['dpi'][0])", r.file]).toString().trim(); t.eq(info, '4 1 group4 200.0'); return `${info}, ${r.size} bytes`; },
  'pdf-to-word': quiet(async t => { const r = await make(t, 'scanned.pdf', {}, 'Convert to Word'); t.eq(r.ext, 'docx', 'type'); t.has(await t.text(), 'no text in it', "can't read text from pictures"); t.lacks(await t.text(), 'OCR'); return 'a scan is said to be a scan'; }),
  'pdf-to-excel': quiet(async t => { const e = await errorFor(t, 'scanned.pdf', 'Convert to Excel'); t.has(e, 'no text in it'); t.lacks(await t.text(), 'OCR'); return e; }),
  'chat-with-pdf': async t => { await t.upload('scanned.pdf'); await t.waitText(/no text in it/); t.lacks(await t.text(), 'OCR', 'Foliobench'); },
  'pdf-to-audio': async t => { t.lacks(await t.text(), 'WAV', 'Hugging Face', 'download'); await t.upload('scanned.pdf'); await t.waitText(/no text in it/); },
  'tiff-to-pdf': quiet(async t => { const src = fs.readFileSync(t.FX('fax.tif')); t.ok((await errorFor(t, temp('cut.tif', src.subarray(0, 60)))).length > 10, 'a message'); return (await t.errors()).join(' '); }),
  'invert-pdf': async t => { for (const mode of ['dark', 'gray', 'contrast']) { const r = await make(t, 'report.pdf', { mode, range: '1' }, 'Change colours'); t.eq(r.pages, 3, mode + ' pages'); t.has(r.pageText[0], 'Quarterly Report'); } },
  'txt-to-pdf': async t => { await t.type('if x:\n    indented\n\n\nend'); const r = await t.download('Make PDF'); const w = execFileSync('pdftotext', ['-bbox', r.file, '-']).toString(); const x = s => +w.match(new RegExp(`xMin="([\\d.]+)"[^>]*>${s}<`))[1]; t.ok(x('indented') > x('if') + 8, 'indent kept'); return x('indented') - x('if'); },
  'ebook-to-pdf': async t => { const r = await make(t, 'book.epub', { cover: false }); t.lacks(JSON.stringify(r), 'Foliobench'); const i = execFileSync('pdfinfo', [r.file]).toString(); t.has(i, 'Offgrid', 'The Lighthouse Keeper'); return i.split('\n').slice(0, 4).join(' | '); },
  'pos-billing': async t => { await t.page.evaluate(() => { window.__print = null; new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.tagName === 'IFRAME') n.contentWindow.print = () => { window.__print = n.contentDocument.body.innerText; }; }).observe(document.body, { childList: true }); });
    await t.click(/^Products/); await t.textIn('Name', 'Tea'); await t.textIn('Price', 10); await t.click('Add product'); await t.click(/^Sell$/); await t.page.locator('.tool-body button', { hasText: 'Tea' }).first().click(); await t.download(t.button('Complete sale')); await t.click('Print receipt'); await t.page.waitForFunction(() => window.__print, null, { timeout: 5000 }); const p = await t.page.evaluate(() => window.__print); t.has(p, 'Tea', 'TOTAL', '10.50'); return p.replace(/\s+/g, ' '); },
};
