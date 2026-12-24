// PDF to other formats: each result is opened with Python libraries (python-docx, python-pptx, openpyxl, Pillow)
// to check that Office and other apps can read it and that the text, tables and pages came through.
import { execFileSync } from 'node:child_process';
const py = (code, file) => JSON.parse(execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', code, file]).toString());
const DOCX = `import sys,json,docx
d=docx.Document(sys.argv[1]);print(json.dumps({'paras':[[p.style.name,p.text,any(r.bold for r in p.runs)] for p in d.paragraphs if p.text.strip()],'pics':len(d.inline_shapes),'w':d.sections[0].page_width.pt}))`;
const PPTX = `import sys,json,pptx
p=pptx.Presentation(sys.argv[1]);print(json.dumps({'n':len(p.slides),'w':p.slide_width.pt,'h':p.slide_height.pt,'slides':[{'pics':sum(1 for s in sl.shapes if s.shape_type==13),'text':' '.join(s.text_frame.text for s in sl.shapes if s.has_text_frame)} for sl in p.slides]}))`;
const XLSX = `import sys,json,openpyxl
wb=openpyxl.load_workbook(sys.argv[1]);print(json.dumps({ws.title:[[c for c in r] for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}))`;
const TIFF = `import sys,json
from PIL import Image
im=Image.open(sys.argv[1]);out=[]
for i in range(getattr(im,'n_frames',1)):
  im.seek(i);out.append([im.mode,im.size,im.info.get('compression'),round(sum(im.convert('L').resize((40,40)).getdata())/1600)])
print(json.dumps(out))`;
const go = async (t, sets, label, file = 'report.pdf') => { await t.upload(file); for (const [k, v] of Object.entries(sets || {})) await t.set(k, v); await t.wait(250); const r = await t.download(t.button(label)); await t.noErrors(); return r; };

export default {
  'pdf-to-word': async t => { const r = await go(t, {}, 'Convert to Word'); t.eq(r.ext, 'docx', 'type'); const d = py(DOCX, r.file);
    const h = d.paras.find(p => p[1] === 'Quarterly Report'); t.ok(h && /Heading 1/.test(h[0]), 'title is Heading 1: ' + JSON.stringify(d.paras.slice(0, 3)));
    t.ok(d.paras.some(p => /Sales grew in every region/.test(p[1])), 'body text'); t.ok(d.paras.some(p => /Important/.test(p[1]) && p[2]), 'bold run'); t.ok(d.pics >= 1, 'photo kept'); t.ok(d.paras.some(p => /code word is PELICAN/.test(p[1])), 'page 3 text');
    await t.set('mode', 'Exact'); const r2 = await t.download(t.button('Convert to Word')); const d2 = py(DOCX, r2.file); t.eq(d2.pics, 3, 'one picture per page'); return `${d.paras.length} paragraphs, ${d.pics} picture(s)`; },
  'pdf-to-pptx': async t => { const r = await go(t, {}, 'Convert to PowerPoint'); t.eq(r.ext, 'pptx', 'type'); const p = py(PPTX, r.file); t.eq(p.n, 3, 'slides'); t.near(p.w, 595, 2, 'slide width'); t.ok(p.slides.every(s => s.pics === 1), 'a picture per slide');
    await t.set('mode', 'Editable'); const r2 = await t.download(t.button('Convert to PowerPoint')); const p2 = py(PPTX, r2.file); t.has(p2.slides[0].text, 'Quarterly Report', 'North', '2,550'); t.ok(p2.slides[0].pics >= 1, 'photo on slide 1'); return JSON.stringify(p2.slides.map(s => s.text.slice(0, 40))); },
  'pdf-to-excel': async t => { const r = await go(t, {}, 'Convert to Excel'); t.eq(r.ext, 'xlsx', 'type'); const x = py(XLSX, r.file); const rows = x['Page 1']; t.ok(rows, 'sheet Page 1: ' + Object.keys(x));
    const north = rows.find(r => r.includes('North')); t.ok(north, 'North row'); t.ok(north.includes(2550) && north.includes(1200), 'numbers as numbers: ' + JSON.stringify(north)); const hdr = rows.find(r => r.includes('Region')); t.eq(hdr.indexOf('Total'), north.indexOf(2550), 'columns line up'); return JSON.stringify(north); },
  'pdf-to-csv': async t => { const r = await go(t, { range: '1' }, 'Convert to CSV'); t.ok(/\.csv$/.test(r.name), 'csv name: ' + r.name); t.has(r.text, 'Region,Q1,Q2,Total', 'North,"1,200","1,350","2,550"'); return r.text.split('\n').slice(4, 8).join(' | '); },
  'pdf-to-epub': async t => { const r = await go(t, {}, 'Convert to EPUB'); t.eq(r.ext, 'epub', 'type'); t.ok(r.entries[0] === 'mimetype', 'mimetype first: ' + r.entries[0]); t.ok(r.entries.includes('OEBPS/content.opf') && r.entries.includes('OEBPS/cover.jpeg'), 'opf and cover: ' + r.entries.join(','));
    const ok = execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', `import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);i=z.infolist()[0];print(i.filename,i.compress_type);import re;s=''.join(z.read(n).decode() for n in z.namelist() if n.endswith('.xhtml'));print('PELICAN' in s and 'Quarterly Report' in s and '<h1>' in s)`, r.file]).toString(); t.has(ok, 'mimetype 0', 'True'); return ok.replace(/\n/g, ' '); },
  'pdf-to-zip': async t => { const r = await go(t, { pdfs: true, text: true }, 'Make ZIP', 'doc.pdf'); t.eq(r.ext, 'zip', 'type'); t.eq(r.entries.filter(e => /\.png$/.test(e)).length, 4, 'pngs'); t.eq(r.entries.filter(e => /^pdf\//.test(e)).length, 4, 'pdfs'); t.eq(r.entries.filter(e => /^text\//.test(e)).length, 4, 'texts'); return r.entries.join(', '); },
  'pdf-to-tiff': async t => { const r = await go(t, { dpi: '100' }, 'Convert to TIFF', 'doc.pdf'); t.eq(r.ext, 'tif', 'type'); const f = py(TIFF, r.file); t.eq(f.length, 4, 'frames'); t.eq(f[0][0], 'RGB', 'mode'); t.near(f[0][1][0], 827, 3, 'width at 100 dpi');
    await t.set('mode', 'bw'); const r2 = await t.download(t.button('Convert to TIFF')); const f2 = py(TIFF, r2.file); t.eq(f2[0][0], '1', 'bilevel'); t.eq(f2[0][2], 'packbits', 'packbits'); t.ok(f2[0][3] > 150 && f2[0][3] < 255, 'mostly white page: ' + f2[0][3]); return JSON.stringify([f[0], f2[0]]); },
  'invert-pdf': async t => { const r = await go(t, {}, 'Change colours', 'doc.pdf'); t.eq(r.pages, 4, 'pages'); t.has(r.pageText[0], 'Page 1'); const png = execFileSync('pdftoppm', ['-r', '30', '-f', '1', '-l', '1', '-png', r.file]); const m = execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', 'import sys,io\nfrom PIL import Image\nim=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("L");print(sum(im.getdata())/len(im.getdata()))'], { input: png }).toString(); t.ok(+m < 90, 'page mostly dark: ' + m);
    await t.open('invert-pdf'); const r2 = await go(t, { mode: 'sepia' }, 'Change colours', 'report.pdf'); t.eq(r2.pages, 3, 'pages'); t.has(r2.pageText[0], 'Quarterly Report'); t.eq(JSON.stringify(r2.rotations), '[0,90,0]', 'rotation kept'); return 'mean ' + (+m).toFixed(0); },
};
