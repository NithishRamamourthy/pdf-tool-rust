// Privacy scanner, redaction checker and fingerprinting, checked on real files.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const py = code => execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', code]).toString();
export default {
  'privacy-scanner': async t => { await t.upload('private.pdf'); await t.waitText(/High risk/i); const txt = await t.text();
    t.has(txt, 'JavaScript', 'budget.txt', 'Jane Doe', 'location -33.86', 'Sample Camera Co', 'saved over itself', 'tracker.example.net', 'jane.doe@example.com');
    const r = await t.download(t.button('Remove selected and download')); t.eq(r.ext, 'pdf', 'pdf'); await t.waitText(/0 removable items left/i);
    const out = py(`import pypdf,sys;r=pypdf.PdfReader(sys.argv[1]) if False else pypdf.PdfReader(${JSON.stringify(r.file)});m=r.metadata or {};print('META',dict(m));print('ATT',list(r.attachments));print('ANN',[a.get_object()['/Subtype'] for a in r.pages[0].get('/Annots',[])]);print('JS','/JavaScript' in str(r.trailer['/Root'].get('/Names',{})), '/OpenAction' in r.trailer['/Root'])
x=r.pages[0]['/Resources']['/XObject']
for k,v in x.items(): print('EXIF', b'Exif' in v.get_object()._data[:400])`);
    t.has(out, "META {}", 'ATT []', "ANN ['/Link']", 'JS False False', 'EXIF False'); t.ok(fs.readFileSync(r.file).toString('latin1').split('%%EOF').length === 2, 'one version');
    t.has(execFileSync('pdftotext', [r.file, '-']).toString(), 'Site visit notes'); return out.replace(/\s+/g, ' '); },
  'redaction-checker': async t => { await t.upload('report.pdf'); await t.waitText(/Found \d+ piece/i); const txt = await t.text(); t.has(txt, 'PELICAN', 'Page 3'); t.lacks(txt, 'Account number', 'Quarterly');
    const r = await t.download(t.button('Make these pages into pictures and download')); t.eq(r.pages, 3, 'pages'); t.lacks(r.pageText[2] || '', 'PELICAN'); t.has(r.pageText[0], 'Quarterly Report');
    await t.upload('article.pdf'); await t.waitText(/No text is hiding/i); return txt.slice(0, 160); },
  'fingerprint-pdf': async t => { await t.upload('doc.pdf'); await t.page.locator('.tool-body textarea').fill('Sam Lee'); const r = await t.download(t.button('Make copies')); t.eq(r.ext, 'pdf', 'pdf');
    t.ok(r.pages >= 1, 'pages');
    await t.set('mode', 'Trace a leak'); await t.upload(r.file); await t.waitText(/made for Sam Lee/i); let txt = await t.text(); t.has(txt, 'hidden text');
    // flatten to a picture-only PDF: the dot pattern must still lead back to Sam
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-fp-')); execFileSync('pdftoppm', ['-r', '144', '-f', '1', '-l', '1', '-png', r.file, path.join(dir, 'p')]); const png = fs.readdirSync(dir).find(f => f.endsWith('.png'));
    const flat = path.join(dir, 'flat.pdf'); py(`from PIL import Image;Image.open(${JSON.stringify(path.join(dir, png))}).convert('RGB').save(${JSON.stringify(flat)},resolution=144)`);
    t.eq(execFileSync('pdftotext', [flat, '-']).toString().trim(), '', 'no text in flat copy');
    await t.upload(flat); await t.waitText(/made for Sam Lee[\s\S]*dot pattern/i); txt = await t.text(); return txt.slice(0, 200); },
};
