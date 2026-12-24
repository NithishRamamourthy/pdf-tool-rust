// PDF viewer, editor, redaction and privacy screens: awkward pages (turned, cropped, settings kept on the page tree), and what the older tests leave out.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';

const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'); const root = path.resolve(import.meta.dirname, '../../..');
const py = (code, ...args) => execFileSync(PY, ['-c', code, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'offgrid-pdfx-')); const words = (f, n) => execFileSync('pdftotext', ['-f', String(n), '-l', String(n), f, '-']).toString().replace(/\s+/g, ' ').trim();
// Everything in the file, unpacked, as someone looking for hidden words would see it.
const dug = f => { const o = path.join(dir, 'dug.pdf'); execFileSync('qpdf', ['--qdf', '--object-streams=disable', f, o]); return fs.readFileSync(o).toString('latin1'); };
/** doc.pdf with pages turned 0, 90, 180 and 270, a crop box away from the corner, and MediaBox, CropBox and Resources kept on the page tree. */
const awkward = t => { const f = path.join(dir, 'awkward.pdf'); if (!fs.existsSync(f)) py(`import sys,pypdf
from pypdf.generic import *
w=pypdf.PdfWriter(clone_from=sys.argv[1]); root=w._root_object['/Pages'].get_object(); res=DictionaryObject()
for i,p in enumerate(w.pages):
  p.add_transformation((1,0,0,1,100,-50)); p[NameObject('/Rotate')]=NumberObject(i*90)
  for k,v in p['/Resources'].items():
    v=v.get_object()
    if isinstance(v,DictionaryObject): res.setdefault(NameObject(k),DictionaryObject()).update(v)
  for k in ('/Resources','/MediaBox','/CropBox'):
    if k in p: del p[k]
root[NameObject('/Resources')]=res; root[NameObject('/MediaBox')]=ArrayObject([NumberObject(v) for v in (100,-50,695,792)]); root[NameObject('/CropBox')]=ArrayObject([NumberObject(v) for v in (120,200,620,760)])
w.write(sys.argv[2])`, t.FX('doc.pdf'), f); return f; };
const page = async (t, pi) => { const el = t.page.locator(`.tool-body [data-pi="${pi}"]`); await el.waitFor(); await el.evaluate(e => e.scrollIntoView({ block: 'center' })); await t.wait(300); return el; };
const click = async (t, pi, fx, fy) => { const bb = await (await page(t, pi)).boundingBox(); await t.page.mouse.click(bb.x + bb.width * fx, bb.y + Math.min(bb.height * fy, 500)); };
const drag = async (t, pi, a, b, c, d) => { const el = await page(t, pi);
  // The app's window can be too small to show the whole page: bring the part to drag over to the middle of it.
  await el.evaluate((e, mid) => { const r = e.getBoundingClientRect(); let p = e.parentElement; const dy = () => e.getBoundingClientRect().top + r.height * mid - innerHeight / 2; for (; p; p = p.parentElement) p.scrollTop += dy(); }, (b + d) / 2); await t.wait(150);
  const bb = await el.boundingBox(); await t.page.mouse.move(bb.x + bb.width * a, bb.y + bb.height * b); await t.page.mouse.down(); await t.page.mouse.move(bb.x + bb.width * c, bb.y + bb.height * d, { steps: 5 }); await t.page.mouse.up(); await t.wait(100); };
// Share of dark pixels in a box (fractions) of a page, drawn by poppler as it is shown.
const dark = (f, n, box) => +py(`import sys,subprocess
from PIL import Image
subprocess.run(['pdftoppm','-cropbox','-r','72','-f',sys.argv[2],'-l',sys.argv[2],'-singlefile','-png',sys.argv[1],sys.argv[3]],check=True)
i=Image.open(sys.argv[3]+'.png').convert('L'); b=[float(v) for v in sys.argv[4].split(',')]; c=i.crop((int(b[0]*i.width),int(b[1]*i.height),int(b[2]*i.width),int(b[3]*i.height))); h=c.histogram(); print(sum(h[:60])/sum(h))`, f, String(n), path.join(dir, 'shot'), box.join(','));

export default {
  'pdf-editor': async t => { await t.upload(awkward(t)); await t.wait(1200);
    for (const pi of [0, 1, 2, 3]) { await t.click('TText'); await click(t, pi, .5, .5); await t.page.keyboard.type(`Note ${pi} Žluť Жук`); await t.click('▭Box'); await drag(t, pi, .6, .1, .8, .2); }
    const chooser = t.page.waitForEvent('filechooser'); await t.click('🖼Picture'); await (await chooser).setFiles(t.FX('photo.jpg')); await t.wait(500); await click(t, 2, .3, .3);
    const r = await t.download('Save PDF'); await t.noErrors(); t.eq(JSON.stringify(r.rotations), '[0,90,180,270]', 'rotations'); for (const n of [1, 2, 3, 4]) t.has(words(r.file, n), `Note ${n - 1} Žluť Жук`);
    const box = n => execFileSync('pdftotext', ['-cropbox', '-bbox', '-f', String(n), '-l', String(n), r.file, '-']).toString().match(/page width="([\d.]+)" height="([\d.]+)"[\s\S]*?xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>Note</)?.slice(1).map(Number);
    for (const n of [1, 2, 3, 4]) { const b = box(n); t.ok(b, 'no box on page ' + n); if (n % 2 === 0) b.unshift(...b.splice(0, 2).reverse()); /* the size is given unturned */ t.near(b[2] / b[0], .5, .03, `page ${n}: across`); t.near(b[3] / b[1], .5, .05, `page ${n}: down`); }
    t.has(execFileSync('pdfimages', ['-list', '-f', '3', '-l', '3', r.file]).toString(), 'jpeg'); t.has(execFileSync('pdffonts', [r.file]).toString(), /\+DejaVuSans\s+CID TrueType\s+Identity-H\s+yes yes yes/); },
  'sign-pdf': async t => { await t.upload(awkward(t)); await t.wait(1200); await t.click('✍Signature'); const pad = t.page.locator('dialog canvas').first(); const c = await pad.boundingBox(); await t.page.mouse.move(c.x + 60, c.y + 120); await t.page.mouse.down(); for (let i = 0; i < 20; i++) await t.page.mouse.move(c.x + 60 + i * 20, c.y + 90 - Math.sin(i) * 50); await t.page.mouse.up(); await t.page.locator('dialog').getByRole('button', { name: 'Use signature' }).click(); await click(t, 3, .6, .6);
    const r = await t.download('Save PDF'); await t.noErrors(); t.has(r.name, '-signed'); const ink = dark(r.file, 4, [.4, .45, .8, .75]); t.ok(ink > .0003, 'no signature: ' + ink); t.has(execFileSync('pdfimages', ['-list', '-f', '4', '-l', '4', r.file]).toString(), 'smask'); },
  'redact-pdf': async t => { await t.upload(awkward(t)); await t.wait(1000); await t.fill('Look for', 'Email addresses'); await t.click('Mark all matches', 800); t.has(await t.text(), /4 changes/); let r = await t.download('Save redacted PDF'); t.eq(r.pages, 4); for (const n of [1, 2, 3, 4]) { t.eq(words(r.file, n), '', 'text left'); t.ok(dark(r.file, n, [0, 0, 1, 1]) > .005, 'no black box on page ' + n); } let all = dug(r.file); t.lacks(all, 'jane.doe', 'quick brown', 'Offgrid test document');
    // one page only: its words go, the others stay
    await t.upload(awkward(t)); await t.wait(1000); await drag(t, 1, .05, .05, .95, .5); r = await t.download('Save redacted PDF'); t.eq(words(r.file, 2), ''); t.has(words(r.file, 1), 'on page 1.'); t.has(words(r.file, 4), 'on page 4.'); t.lacks(dug(r.file), 'on page 2'); t.ok(dark(r.file, 2, [.1, .1, .9, .45]) > .99, 'box not black'); },
  'organize-pages': async t => { await t.upload([awkward(t), 'doc-b.pdf']); await t.wait(1200); await t.click('Insert blank page'); await t.click('Reverse order'); let r = await t.download('Save PDF'); t.eq(r.pages, 7); t.eq(JSON.stringify(r.rotations), '[0,0,0,270,180,90,0]'); t.eq(words(r.file, 1), ''); t.has(words(r.file, 4), 'page 4'); t.has(words(r.file, 7), 'page 1');
    await t.click('Select none'); await t.page.locator('.tool-body [draggable=true]').nth(3).click(); await t.click('Duplicate selected'); r = await t.download('Save selected pages only'); t.eq(r.pages, 1); t.lacks(dug(r.file), 'on page 1.', 'on page 2.'); },
  'flatten-pdf': async t => { const f = path.join(dir, 'notes.pdf'); py(`import sys,pypdf
from pypdf.annotations import *
w=pypdf.PdfWriter(clone_from=sys.argv[1]); w.add_annotation(0,Text(text='private remark',rect=(50,650,70,670))); w.add_annotation(0,FreeText(text='Typed here',rect=(50,500,200,530),font='Helvetica',font_size='14pt',font_color='cc0000')); w.add_annotation(0,Rectangle(rect=(300,500,400,560),interior_color='000000')); w.write(sys.argv[2])`, t.FX('form.pdf'), f);
    await t.upload(f); await t.wait(500); t.has(await t.text(), '2 form fields'); await t.checkbox('Also flatten comments'); const r = await t.download('Flatten and save'); t.has(await t.text(), /3 comments on 1 page were drawn/); t.has(words(r.file, 1), 'Jane Doe', 'Typed here'); t.lacks(dug(r.file), '/Annots', 'private remark'); t.ok(dark(r.file, 1, [300 / 595, 285 / 842, 400 / 595, 340 / 842]) > .9, 'rectangle missing'); },
  // The first font is Japanese and not in the file, so the page has to be drawn by the screen; the second page is drawn by Rust.
  'pdf-to-png': async t => { const f = path.join(dir, 'cjk.pdf'); py(`import sys
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
pdfmetrics.registerFont(UnicodeCIDFont('HeiseiMin-W3')); c=canvas.Canvas(sys.argv[1],pagesize=(300,200)); c.setFont('HeiseiMin-W3',40); c.drawString(20,100,'\\u65e5\\u672c\\u8a9e'); c.showPage(); c.setFont('Helvetica',40); c.drawString(20,100,'Plain'); c.save()`, f);
    await t.upload(f); await t.set('dpi', '300 DPI (print)'); const z = await t.download(t.button('Convert')); await t.noErrors(); t.eq(z.entries.length, 2);
    const o = JSON.parse(py(`import sys,zipfile,io,json
from PIL import Image
z=zipfile.ZipFile(sys.argv[1]); o=[]
for n in sorted(z.namelist()):
  i=Image.open(io.BytesIO(z.read(n))); h=i.convert('L').histogram(); o.append([n,i.size,round(i.info.get('dpi',(0,0))[0]),sum(h[:100])/sum(h)])
print(json.dumps(o))`, z.file)); for (const [n, size, dpi, ink] of o) { t.eq(size.join('x'), '1250x834', n); t.eq(dpi, 300, n + ' dpi'); t.ok(ink > .01, n + ' looks empty'); } },
  'pdf-to-webp': async t => { globalThis.PROMPT_ANSWER = 'secret'; try { await t.upload('locked.pdf'); await t.wait(800); await t.set('range', '1'); const r = await t.download(t.button('Convert')); await t.noErrors(); t.eq(r.ext, 'webp'); t.ok(r.colors > 3, 'blank picture'); } finally { delete globalThis.PROMPT_ANSWER; } },
  'pdf-to-jpg': async t => { await t.upload('doc.pdf'); await t.set('dpi', '600 DPI (archive)'); await t.button('Convert').click(); await t.button('Cancel').click(); await t.waitText(/Stopped\. Nothing was saved|images ready/); },
  'pdf-screenshot': async t => { await t.upload(awkward(t)); await t.wait(1200); await t.set('page', 2); await t.set('fmt', 'JPG'); await t.wait(800); const cv = t.page.locator('.crop-stage canvas'); await cv.evaluate(e => { e.scrollIntoView({ block: 'start' }); scrollBy(0, -200); }); await t.wait(200); const c = await cv.boundingBox(); // pull the top left handle to the middle
    const hd = await t.page.locator('.crop-box [data-h="nw"]').boundingBox(); await t.page.mouse.move(hd.x + hd.width / 2, hd.y + hd.height / 2); await t.page.mouse.down(); await t.page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 6 }); await t.page.mouse.up(); const r = await t.download('Save screenshot'); t.near(r.w, 560 * 150 / 72 / 2, 12); t.near(r.h, 500 * 150 / 72 / 2, 12); t.eq(r.ext, 'jpg'); },
  'pdf-viewer': async t => { await t.upload(awkward(t)); await t.wait(1500); await t.page.evaluate(() => { window.__opened = 0; window.open = () => { window.__opened++; return null; }; }); await t.click('Print', 200); await t.page.waitForFunction(() => { const f = document.querySelector('iframe.print-pdf'); const im = [...(f?.contentDocument?.images || [])]; return im.length === 4 && im.every(i => i.complete && i.naturalWidth > 1000); }, null, { timeout: 60000 }); t.eq(await t.page.evaluate(() => window.__opened), 0, 'windows opened'); t.has(await t.page.evaluate(() => document.querySelector('iframe.print-pdf').contentDocument.querySelector('style').textContent), 'size:500.0pt 560.0pt', 'size:560.0pt 500.0pt'); await t.noErrors(); },
  'privacy-scanner': async t => { await t.upload('form.pdf'); await t.waitText(/Filled-in form/); await t.download(t.button('Remove selected and download')).then(r => { t.lacks(dug(r.file), 'Jane Doe'); t.eq(r.fields, 2, 'the form itself stays'); }); await t.waitText(/0 removable items left/); },
  'redaction-checker': async t => { // cover words with the editor's white-out, then a blue box over part of a line, on turned pages
    const f = path.join(dir, 'covered.pdf'); py(`import sys,pypdf
from pypdf.generic import *
w=pypdf.PdfWriter(clone_from=sys.argv[1])
for p,(col,x,y,ww,h) in zip(w.pages,[('0.1 0.2 0.8',355,626,98,18),('1 1 1',165,626,300,18)]):
  s=StreamObject(); s._data=f'\\nq {col} rg {x} {y} {ww} {h} re f Q'.encode(); c=p['/Contents']; o=w._add_object(s); a=ArrayObject(list(c) if isinstance(c,ArrayObject) else [p.raw_get('/Contents')]); a.append(o); p[NameObject('/Contents')]=a
w.write(sys.argv[2])`, awkward(t), f);
    await t.upload(f); await t.waitText(/Found \d+ piece|No text is hiding/); const txt = await t.text(); t.has(txt, 'Page 1', 'Covered by a coloured box', 'Page 2', 'Invisible on the page'); t.lacks(txt, 'Page 3'); const r = await t.download(t.button('Make these pages into pictures and download')); t.eq(words(r.file, 1) + words(r.file, 2), ''); t.has(words(r.file, 3), 'on page 3.'); },
  // Marked by the original Foliobench: it must still be traceable here.
  'fingerprint-pdf': async t => { await t.set('mode', 'Trace a leak'); await t.upload(path.join(root, 'crates/pdfx/testdata/marked-by-foliobench.pdf')); await t.waitText(/carries the code/); t.has(await t.text(), 'hidden text, file details', fs.readFileSync(path.join(root, 'crates/pdfx/testdata/marked-by-foliobench.txt'), 'utf8').trim()); },
  'edit-pdf-text': async t => { await t.upload(awkward(t)); await t.waitText(/Page 1 of 4/); await t.click('Next ›', 800); const p = t.page; const line = p.locator('.tbox', { hasText: 'quick brown fox' }).first(); await line.click(); await p.keyboard.press('Control+A'); await p.keyboard.type('Rewritten 漢'); await p.keyboard.press('Enter'); const r = await t.download(t.button(/^Save PDF/)); t.has(await t.text(), 'do not have 漢'); t.has(words(r.file, 2), 'Rewritten');
    const bb = execFileSync('pdftotext', ['-bbox', '-f', '2', '-l', '2', r.file, '-']).toString(); const at = w => bb.match(new RegExp(`xMin="([\\d.]+)" yMin="([\\d.]+)"[^>]*>${w}<`)).slice(1).map(Number); const a = at('Rewritten'), q = at('The'); t.near(a[0], q[0], 5, 'across'); t.near(a[1], q[1], 5, 'down'); },
};
