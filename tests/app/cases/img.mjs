// Pictures: things the older tests don't look at. Results are read back with Pillow, qpdf and pdfimages.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs'; import os from 'node:os';
import { fileURLToPath } from 'node:url';
const DATA = fileURLToPath(new URL('../../../crates/img/testdata/', import.meta.url)); const own = f => path.join(DATA, f);
const og = f => fileURLToPath(new URL('../../og/fixtures/' + f, import.meta.url)), DESK = fileURLToPath(new URL('../../fb/fixtures/desk-photo.jpg', import.meta.url));
const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const py = (code, ...args) => JSON.parse(execFileSync(PY, ['-c', 'import sys,json,io,zipfile\nimport numpy as np\nfrom PIL import Image\n' + code, ...args], { stdio: ['ignore', 'pipe', 'inherit'] }).toString());
const sh = (cmd, ...args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const go = async (t, files, sets, label, dl = 'Download') => { await t.upload(files); for (const [k, v] of Object.entries(sets)) await t.set(k, v); await t.click(label, 600); await t.noErrors(); return t.download(dl); };
function tmp(s) { const p = path.join(os.tmpdir(), 'og-img-shot.txt'); fs.writeFileSync(p, s); return p; }

export default {
  'image-splitter': async t => { // the pieces, put back together, are the picture, pixel for pixel
    await t.upload(og('photo.png')); await t.set('rows', 3); await t.set('cols', 4); const z = await t.download('Download pieces (ZIP)'); t.eq(z.entries.length, 12);
    const same = py(`z=zipfile.ZipFile(sys.argv[1]); g=lambda n: np.asarray(Image.open(io.BytesIO(z.read(n))).convert('RGB'))
a=np.vstack([np.hstack([g(f'photo-r{r}-c{c}.png') for c in range(1,5)]) for r in range(1,4)]); b=np.asarray(Image.open(sys.argv[2]).convert('RGB')); print(json.dumps(a.shape==b.shape and bool((a==b).all())))`, z.file, og('photo.png')); t.ok(same, 'pieces do not add up to the picture');
  },
  'remove-metadata': async t => {
    const f = await go(t, og('photo.jpg'), {}, 'Remove metadata'); const r = py(`a=Image.open(sys.argv[1]); b=Image.open(sys.argv[2]); print(json.dumps({'same':bool((np.asarray(a)==np.asarray(b)).all()),'info':sorted(a.info.keys()),'raw':b'Offgrid Camera' in open(sys.argv[1],'rb').read()}))`, f.file, og('photo.jpg'));
    t.ok(r.same, 'the picture was saved again'); t.ok(!r.raw && !r.info.includes('exif'), 'hidden data left: ' + r.info); t.has(await t.text(), 'stays exactly the same');
    await t.open('remove-metadata'); const g = await go(t, own('turned.jpg'), {}, 'Remove metadata'); const m = t.measure(g.file); t.ok(m.w === 60 && m.h === 80 && !m.exif, `turned photo came out ${m.w}×${m.h}, exif ${m.exif}`);
    await t.open('remove-metadata'); const a = await go(t, own('clear.gif'), {}, 'Remove metadata'); t.eq(a.ext, 'gif'); t.eq(t.measure(a.file).frames, 3, 'still moves');
  },
  'image-compressor': async t => {
    const f = await go(t, DESK, { to: 'jpeg', how: 'To a target size', kb: 60 }, 'Compress'); t.ok(f.size <= 60 * 1024 && f.size > 30 * 1024, 'size ' + f.size);
    await t.set('kb', 5); await t.click('Compress', 1500); t.has(await t.text(), 'Even the lowest quality is bigger than 5 KB');
  },
  'image-optimizer': async t => { const f = await go(t, og('photo.png'), { to: 'png' }, 'Compress'); const same = py(`print(json.dumps(bool((np.asarray(Image.open(sys.argv[1]).convert('RGBA'))==np.asarray(Image.open(sys.argv[2]).convert('RGBA'))).all())))`, f.file, og('photo.png')); t.ok(same, 'PNG pixels changed'); t.ok(f.size < t.read(og('photo.png')).length, 'not smaller'); },
  'image-converter': async t => {
    const f = await go(t, og('photo.png'), { to: 'avif' }, 'Convert'); t.eq(f.ext, 'avif'); t.ok(f.w === 640 && f.h === 480 && f.colors > 50, `avif ${f.w}×${f.h}`);
    await t.set('to', 'tiff'); await t.click('Convert', 800); const g = await t.download('Download'); const m = t.measure(g.file, og('photo.png')); t.ok(m.format === 'TIFF' && m.diff === 0, 'tiff ' + m.diff);
    await t.open('image-converter'); for (const s of ['palette.tif', 'cmyk.jpg', 'gray16.png']) { await t.open('image-converter'); const r = await go(t, own(s), { to: 'png' }, 'Convert'); t.ok(r.colors > 8, s + ' is blank'); }
  },
  'batch-converter': async t => { // one bad file doesn't stop the rest
    await t.upload(['photo.png', 'photo2.png', 'photo.webp'].map(og)); await t.page.locator('.tool-body .fz input[type=file]').first().setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: t.read(og('photo.png')).subarray(0, 900) }); await t.set('to', 'jpeg'); await t.click('Convert', 1500);
    t.has(await t.text(), 'broken.png is damaged or cut short'); const z = await t.download(/^Download all \(3\)/); t.eq(z.entries.length, 3);
  },
  'image-cropper': async t => { await t.upload(own('palette.tif')); await t.fill('Width', 40); await t.fill('Height', 30); const f = await t.download('Crop and save'); const m = t.measure(f.file); t.ok(m.format === 'TIFF' && m.w === 40 && m.h === 30 && m.colors > 3, JSON.stringify([m.format, m.w, m.h, m.colors])); },
  'sepia-filter': async t => { // several files, one of them broken
    await t.page.locator('.tool-body .fz input[type=file]').first().setInputFiles([{ name: 'a.png', mimeType: 'image/png', buffer: t.read(og('photo.png')) }, { name: 'bad.jpg', mimeType: 'image/jpeg', buffer: t.read(og('photo.jpg')).subarray(0, 5000) }, { name: 'c.webp', mimeType: 'image/webp', buffer: t.read(og('photo.webp')) }, { name: 'd.avif', mimeType: 'image/avif', buffer: t.read(og('photo.avif')) }]); await t.wait(900);
    const z = await t.download('Apply and save'); t.eq(z.entries.sort().join(), 'a-sepia.png,c-sepia.webp,d-sepia.avif'); t.has(await t.text(), 'bad.jpg is damaged'); },
  'image-watermark': async t => { const f = await go(t, og('photo2.png'), { text: 'MARK', pos: 'tl', opacity: 100, shadow: false, color: '#ff00ff', size: 40 }, 'Add watermark'); const pink = py(`a=np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int); m=(a[...,0]>240)&(a[...,1]<20)&(a[...,2]>240); y,x=np.where(m); print(json.dumps([int(m.sum()),int(x.min()),int(x.max()),int(y.min()),int(y.max()),a.shape[1],a.shape[0]]))`, f.file); t.ok(pink[0] > 200 && pink[2] < pink[5] / 2 && pink[4] < pink[6] / 3, 'mark is not at the top left: ' + pink); },
  'blur-image': async t => { // what the preview shows is what is saved
    await t.upload(og('photo.png')); await t.set('radius', 12); await t.wait(900); const shot = await t.page.evaluate(() => { const c = document.querySelector('.cmp-clip canvas'); return c.toDataURL().split(',')[1]; }); const f = await t.download('Apply and save');
    const d = py(`import base64
a=np.asarray(Image.open(io.BytesIO(base64.b64decode(open(sys.argv[2]).read()))).convert('RGB')).astype(int); b=np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int); print(json.dumps(int(abs(a-b).max())))`, f.file, tmp(shot)); t.eq(d, 0, 'preview and file differ');
  },
  'photo-editor': async t => {
    await t.upload(og('photo.png')); await t.click('⟳ Right', 600); await t.click('⟳ Right', 600); await t.click('Undo', 600); await t.click('Flip ↔', 600); await t.click('Crop', 500); await t.fill('Ratio', '1'); await t.click('Apply crop', 700); await t.noErrors();
    const n = (await t.text()).match(/(\d+) × (\d+) px/); const f = await t.download('Save photo'); const m = t.measure(f.file); t.ok(m.w === +n[1] && m.h === +n[2] && m.w === m.h && m.w > 300 && m.w < 480, `${m.w}×${m.h}, shown ${n[0]}`);
  },
  'contact-sheet': async t => { await t.upload(['photo.png', 'photo2.png', 'photo.jpg'].map(og)); await t.set('fmt', 'PDF'); const f = await t.download('Save'); sh('qpdf', '--check', f.file); t.has(sh('pdfimages', '-list', f.file), 'image'); const m = await (async () => { await t.set('fmt', 'PNG'); return t.download('Save'); })(); const top = t.region(m.file, [0, 0, .35, .2]); t.ok(top.std > 5, 'no title on the sheet'); },
  'scan-to-pdf': async t => { await t.upload(DESK); await t.wait(1500); await t.seg('Black & white'); await t.wait(800); await t.click('Turn ↻', 800); const f = await t.download(/^Save 1 page/); sh('qpdf', '--check', f.file); t.eq(f.pages, 1); t.ok(f.sizes[0][0] > f.sizes[0][1], 'the turned page should be wide: ' + f.sizes[0]); t.has(sh('pdfimages', '-list', f.file), 'gray', 'jpeg'); },
  'gif-frame-extractor': async t => { await t.upload(own('clear.gif')); t.has(await t.text(), '3 frames', '40 × 30', '0.40 s'); const z = await t.download('Download all frames (ZIP)'); const a = py(`z=zipfile.ZipFile(sys.argv[1]); print(json.dumps([[int(v) for v in Image.open(io.BytesIO(z.read(n))).convert('RGBA').getpixel((4,13))] for n in sorted(z.namelist())]))`, z.file); t.ok(a[0][3] === 255 && a[2][3] === 0, 'earlier frames were left behind: ' + JSON.stringify(a)); },
  'gif-maker': async t => { await t.upload(['photo.png', 'photo2.png', 'dot-clear.png'].map(og)); await t.set('bg', 'transparent'); await t.set('loop', '3 times'); await t.set('delay', 250); await t.click('Make GIF', 2000); await t.noErrors(); const g = await t.download(/^Download/); // read back with the browser's own GIF reader
    const r = await t.page.evaluate(async b64 => { const d = new ImageDecoder({ type: 'image/gif', data: Uint8Array.from(atob(b64), c => c.charCodeAt(0)) }); await d.tracks.ready; await d.completed; const out = { loops: d.tracks.selectedTrack.repetitionCount, f: [] }; for (let i = 0; i < d.tracks.selectedTrack.frameCount; i++) { const { image } = await d.decode({ frameIndex: i }); const c = new OffscreenCanvas(480, 360), x = c.getContext('2d'); x.drawImage(image, 0, 0); out.f.push([image.duration / 1000, x.getImageData(2, 2, 1, 1).data[3], x.getImageData(240, 180, 1, 1).data[3]]); } return out; }, t.read(g.file).toString('base64'));
    t.eq(JSON.stringify(r.f), '[[250,255,255],[250,255,255],[250,0,255]]'); t.eq(r.loops, 3); },
  'image-to-ico': async t => { await t.upload(og('photo.png')); await t.set('sizes', '16,24,32,48,64,128,256'); await t.click('Make ICO', 900); const f = await t.download(/^Download/); const s = py(`print(json.dumps(sorted(Image.open(sys.argv[1]).info['sizes'])))`, f.file); t.eq(JSON.stringify(s), '[[16,16],[24,24],[32,32],[48,48],[64,64],[128,128],[256,256]]'); },
  'image-dimensions': async t => { await t.upload([own('turned.jpg'), own('palette.tif'), og('photo.avif')]); t.has(await t.text(), /turned\.jpg 60 80/, /palette\.tif 80 60/, /photo\.avif 320 240/); },
  'remove-watermark': async t => { // two fills in a row: the saved picture is the one on the screen
    await t.upload(og('photo.png')); const shot = () => t.page.evaluate(() => document.querySelector('.crop-stage canvas').toDataURL().split(',')[1]); await t.drag(.05, .09, .2, .09); await t.click('Fill painted area', 900); const one = await shot(); await t.drag(.6, .3, .8, .3); await t.click('Fill painted area', 900); const two = await shot(); t.ok(one !== two, 'the second fill did nothing');
    const f = await t.download('Save image'); const d = py(`import base64
a=np.asarray(Image.open(io.BytesIO(base64.b64decode(open(sys.argv[2]).read()))).convert('RGB')).astype(int); b=np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int); c=np.asarray(Image.open(sys.argv[3]).convert('RGB')).astype(int); print(json.dumps([int(abs(a-b).max()),int((abs(b-c).max(2)>8).sum())]))`, f.file, tmp(two), og('photo.png')); t.eq(d[0], 0, 'screen and file differ'); t.ok(d[1] > 1500, 'too little changed: ' + d[1]); },
};
