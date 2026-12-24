// Image editors, layouts, mockups, icons, SVG and generators: each one works on a real picture
// and its saved result is measured with Pillow (tests/imgcheck.py).
import { execFileSync } from 'node:child_process';

const save = async (t, files, sets = {}, dl = /^(Save|Download)/) => {
  if (files) await t.upload(files);
  for (const [k, v] of Object.entries(sets)) await t.set(k, v);
  await t.wait(500); await t.noErrors();
  return t.download(dl);
};
const xml = (t, file) => { try { execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', 'import sys,xml.etree.ElementTree as E; E.parse(sys.argv[1])', file], { stdio: 'pipe' }); } catch (e) { t.fail('SVG does not parse: ' + String(e.stderr).slice(-200)); } };
const mock = (sets = {}) => async t => {
  const f = await save(t, 'photo.png', sets, 'Save image'); const m = t.measure(f.file);
  t.eq(m.format, 'PNG'); t.ok(m.w > 640 && m.h > 480, `frame not added: ${m.w}×${m.h}`);
  // The screenshot must sit inside the frame unchanged in the middle.
  const c = t.region(f.file, [0.45, 0.45, 0.55, 0.55]); t.ok(c.colors > 3, 'middle of the frame is blank');
  return m;
};
const bgRemove = (file, sets, inside) => async t => {
  const f = await save(t, file, sets, 'Save'); const m = t.measure(f.file);
  t.eq(m.format, 'PNG'); t.ok(m.transparentShare > 0.3, 'background not removed: ' + m.transparentShare);
  const r = t.region(f.file, inside); t.ok(r.alpha > 240, 'subject was removed too: alpha ' + r.alpha);
};
const palette = async t => {
  await t.upload('photo.png'); await t.wait(800);
  const hexes = [...(await t.text()).matchAll(/#([0-9A-F]{6})\b/g)].map(m => m[1]).filter((v, i, a) => a.indexOf(v) === i).slice(0, 6);
  t.ok(hexes.length >= 4, 'colours listed: ' + hexes);
  // Each listed colour must really be common in the picture.
  const share = JSON.parse(execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', `
import sys,json,numpy as np
from PIL import Image
a=np.asarray(Image.open(sys.argv[1]).convert('RGB')).reshape(-1,3).astype(float)
print(json.dumps([float((np.abs(a-[int(h[i:i+2],16) for i in (0,2,4)]).max(1)<45).mean()) for h in sys.argv[2:]]))`, t.FX('photo.png'), ...hexes]).toString());
  t.ok(share.every(s => s > 0.004), 'a listed colour is not in the picture: ' + hexes.map((h, i) => h + '=' + share[i].toFixed(3)));
  const g = await t.download('Download .gpl'); t.has(g.text, 'GIMP Palette');
};
const iconZip = async (t, z) => {
  t.ok(z.entries.length >= 5, 'icons in zip: ' + z.entries); t.ok(Object.values(z.entrySizes).every(n => n > 60), 'empty file in zip');
  t.ok(z.entries.some(e => /favicon\.ico$/.test(e)) && z.entries.some(e => /manifest/.test(e)), 'no favicon.ico or manifest: ' + z.entries);
};
const fav = async t => {
  const z = await t.download('Download all (ZIP)'); await iconZip(t, z);
  const ico = await t.download('favicon.ico only'); t.ok(ico.ext === 'ico' && ico.images >= 2, `ico has ${ico.images} images`);
  const p = await t.download('512px PNG'); t.ok(p.w === 512 && p.h === 512, `png ${p.w}×${p.h}`);
};

export default {
  'photo-editor': async t => {
    await t.upload('photo.png'); await t.click('⟳ Right'); await t.set('brightness', 40);
    const f = await t.download('Save photo'); const m = t.measure(f.file, 'photo.png');
    t.ok(m.w === 480 && m.h === 640, `not rotated: ${m.w}×${m.h}`); t.ok(m.lum > m.refLum + 8, `not brighter (${m.lum} vs ${m.refLum})`);
  },
  'screenshot-studio': async t => { const m = await mock({ frame: 'macOS window', scale: '2×' })(t); t.ok(m.w > 1280, 'not exported at 2×: ' + m.w); },
  'browser-mockup': mock({ url: 'offgrid.local' }),
  'macos-window-frame': mock({ title: 'Test window' }),
  'windows-window-frame': mock({ theme: 'Dark' }),
  'phone-mockup': mock(),
  'laptop-mockup': async t => { const m = await mock({ bgType: 'Transparent' })(t); t.ok(m.transparentShare > 0.05, 'background not transparent'); },

  'image-cropper': async t => {
    await t.upload('photo.png'); await t.fill('Aspect ratio', '1:1 Square'); const txt = await t.text(); const s = txt.match(/Crop: (\d+) × (\d+) px/);
    t.ok(s && s[1] === s[2], 'crop box not square: ' + (s && s[0]));
    const f = await t.download('Crop and save'); const m = t.measure(f.file); t.ok(m.w === +s[1] && m.h === +s[2], `saved ${m.w}×${m.h}`);
  },
  'circle-crop': async t => {
    const f = await save(t, 'photo.png', {}, 'Save circle'); const m = t.measure(f.file);
    t.ok(m.w === m.h && m.format === 'PNG', `${m.format} ${m.w}×${m.h}`); t.ok(m.transparentShare > 0.18 && m.transparentShare < 0.25, 'corners not cut to a circle: ' + m.transparentShare);
    t.ok(t.region(f.file, [0.4, 0.4, 0.6, 0.6]).alpha === 255, 'middle not solid');
  },
  'image-metadata': async t => {
    await t.upload('photo.jpg'); await t.wait(600); t.has(await t.text(), 'Offgrid Camera Co', 'Test Model 1', /33\.86|33° 51/, /151\.21|151° 12/);
    const j = await t.download('Download as JSON'); t.has(j.text, 'Offgrid Camera Co'); JSON.parse(j.text);
  },
  'exif-viewer': async t => { await t.upload('photo.jpg'); await t.wait(600); t.has(await t.text(), 'Offgrid Camera Co', 'Test Model 1', '640 × 480'); },
  'image-dimensions': async t => {
    await t.upload(['photo.png', 'photo2.png']); t.has(await t.text(), /photo\.png 640 480 4:3/, /photo2\.png 320 240 4:3/);
    const c = await t.download('Download CSV'); t.has(c.text, /"?photo2\.png"?,320,240/);
  },
  'image-compare': async t => {
    await t.upload('photo.png', 0); await t.upload('photo.png', 1); await t.click('Differences', 800);
    const same = await t.text(); await t.page.reload(); await t.page.waitForSelector('.tool-body'); await t.wait(400);
    await t.upload('photo.png', 0); await t.upload('photo.webp', 1); await t.click('Differences', 800); const diff = await t.text();
    t.has(same, /identical|0(\.0+)?% (of pixels )?differ|no differences/i); t.lacks(diff, /identical/i);
  },
  'image-viewer': async t => {
    await t.upload(['photo.png', 'photo2.png']); t.has(await t.text(), '1 of 2', '640 × 480');
    await t.click('Next ▶'); t.has(await t.text(), '2 of 2', 'photo2.png', '320 × 240'); await t.click('Zoom in'); t.lacks(await t.text(), /· 100%/);
  },
  'image-to-base64': async t => {
    await t.upload('photo.png'); await t.wait(500); const v = (await t.text()).match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/);
    const f = await t.download('Download .txt'); const b64 = f.text.trim().replace(/^data:[^,]+,/, '');
    t.ok(Buffer.from(b64, 'base64').equals(t.read(t.FX('photo.png'))), 'decoded file differs from the original'); t.ok(v, 'no data URL shown');
  },

  'blur-redact': async t => {
    await t.upload('photo.png'); await t.fill('Effect for new areas', 'Black box'); await t.drag(0.05, 0.05, 0.35, 0.35); t.has(await t.text(), /1 area/);
    const f = await t.download('Save image'); const r = t.region(f.file, [0.1, 0.1, 0.3, 0.3]); t.ok(r.lum < 3 && r.std < 2, 'area not blacked out: ' + JSON.stringify(r));
    const o = t.region(f.file, [0.6, 0.6, 0.9, 0.9]), ref = t.region(t.FX('photo.png'), [0.6, 0.6, 0.9, 0.9]); t.near(o.lum, ref.lum, 3, 'rest of the picture changed');
  },
  pixelate: async t => {
    await t.upload('photo.png'); await t.fill('Effect for new areas', 'Pixelate'); await t.drag(0.05, 0.05, 0.45, 0.45);
    const f = await t.download('Save image'); const r = t.region(f.file, [0.1, 0.1, 0.4, 0.4]), ref = t.region(t.FX('photo.png'), [0.1, 0.1, 0.4, 0.4]);
    t.ok(r.colors < ref.colors / 2, `not pixelated (${r.colors} vs ${ref.colors} colours)`); t.near(r.lum, ref.lum, 15, 'brightness');
  },
  'remove-watermark': async t => {
    // Paint over the white OFFGRID text, fill, and the text area should no longer be bright white.
    await t.upload('photo.png'); const before = t.region(t.FX('photo.png'), [0.03, 0.04, 0.3, 0.14]);
    for (const y of [0.06, 0.09, 0.12]) await t.drag(0.02, y, 0.32, y);
    await t.click('Fill painted area', 1500); await t.noErrors();
    const f = await t.download('Save image'); const r = t.region(f.file, [0.03, 0.04, 0.3, 0.14]);
    t.ok(r.std < before.std * 0.6, `mark still there (spread ${r.std} vs ${before.std})`);
  },
  'image-splitter': async t => {
    await t.upload('photo.png'); const z = await t.download('Download pieces (ZIP)'); t.eq(z.entries.length, 4, 'pieces');
    await t.set('preset', 'Instagram grid: 3 × 3'); const z9 = await t.download('Download pieces (ZIP)'); t.eq(z9.entries.length, 9, 'pieces');
    t.ok(Object.values(z9.entrySizes).every(n => n > 1000), 'empty piece');
  },
  'image-combiner': async t => { const f = await save(t, ['photo.png', 'photo2.png'], { dir: 'Side by side' }, 'Save'); const m = t.measure(f.file); t.ok(m.w === 1280 && m.h === 480, `${m.w}×${m.h}`); },
  'stitch-screenshots-vertical': async t => { const f = await save(t, ['photo.png', 'photo2.png'], {}, 'Save'); const m = t.measure(f.file); t.ok(m.w === 640 && m.h === 960, `${m.w}×${m.h}`); const top = t.region(f.file, [0, 0, 1, 0.5]), ref = t.region(t.FX('photo.png'), [0, 0, 1, 1]); t.near(top.lum, ref.lum, 3, 'top half is not the first picture'); },
  'stitch-images-side-by-side': async t => { const f = await save(t, ['photo.png', 'photo2.png'], { gap: 20 }, 'Save'); const m = t.measure(f.file); t.ok(m.w === 1300 && m.h === 480, `${m.w}×${m.h}`); },
  'contact-sheet': async t => {
    const f = await save(t, ['photo.png', 'photo2.png'], { title: 'Holiday' }, 'Save'); const m = t.measure(f.file); t.ok(m.w > 600 && m.h > 200 && m.colors > 100, `${m.w}×${m.h}`);
    await t.set('fmt', 'PDF'); const p = await t.download('Save'); t.ok(p.ext === 'pdf' && p.pages === 1 && p.size > 20000, 'pdf ' + JSON.stringify({ pages: p.pages, size: p.size })); // the sheet is placed in the PDF as one picture
  },

  'gif-maker': async t => {
    await t.upload(['photo.png', 'photo2.png']); await t.click('Make GIF', 3000); await t.noErrors();
    const g = await t.download(/^Download/); const m = t.measure(g.file); t.ok(m.format === 'GIF' && m.frames === 2, `${m.format} with ${m.frames} frames`);
  },
  'images-to-gif': async t => {
    await t.upload(['photo.png', 'photo2.png', 'photo.jpg']); await t.set('boom', 'Play forward then back'); await t.click('Make GIF', 3000);
    const g = await t.download(/^Download/); const m = t.measure(g.file); t.ok(m.format === 'GIF' && m.frames >= 4, `${m.frames} frames`);
  },
  'gif-frame-extractor': async t => {
    await t.upload('anim.gif'); t.has(await t.text(), '3 frames', '120 × 90'); const z = await t.download('Download all frames (ZIP)');
    t.eq(z.entries.length, 3, 'frames'); t.ok(Object.values(z.entrySizes).every(n => n > 100), 'empty frame');
  },
  'image-to-ico': async t => {
    await t.upload('photo.png'); await t.click('Make ICO', 1000); const f = await t.download(/^Download/);
    t.ok(f.ext === 'ico' && f.images === 3, `ico with ${f.images} images`);
  },
  'app-icon-generator': async t => {
    await t.upload('logo-white.png'); const z = await t.download('Download icon set (ZIP)');
    t.ok(z.entries.length > 15, 'icons: ' + z.entries.length); t.ok(Object.values(z.entrySizes).every(n => n > 60), 'empty icon');
    t.ok(z.entries.some(e => /1024/.test(e)) && z.entries.some(e => /Contents\.json|manifest/.test(e)), 'missing iOS 1024 icon or manifest');
  },
  'favicon-generator': async t => { await t.upload('logo-white.png'); await t.wait(600); await fav(t); },
  'letter-emoji-favicon': async t => { await t.set('text', 'Q'); await fav(t); },
  'image-sprite-sheet-generator': async t => {
    await t.upload(['photo.png', 'photo2.png']); await t.set('layout', 'One row'); const f = await t.download('Download sprite.png');
    const m = t.measure(f.file); t.ok(m.w >= 960 && m.h === 480, `sprite ${m.w}×${m.h}`);
    await t.seg('JSON'); const j = JSON.parse(await t.out()); t.ok(JSON.stringify(j).includes('photo2'), 'json lacks photo2');
  },

  'remove-solid-background': bgRemove('green.png', {}, [0.36, 0.3, 0.64, 0.7]),
  'remove-white-background': bgRemove('logo-white.png', {}, [0.2, 0.3, 0.45, 0.7]),
  'green-screen-remover': bgRemove('green.png', {}, [0.36, 0.3, 0.64, 0.7]),
  'image-signature-extractor': async t => {
    await t.upload('signature.png'); await t.wait(800); const f = await t.download('Download PNG'); const m = t.measure(f.file);
    t.ok(m.transparentShare > 0.6, 'paper not removed: ' + m.transparentShare); t.ok(m.w < 400 && m.h < 200, `not cropped ${m.w}×${m.h}`);
  },

  'meme-generator': async t => {
    await t.upload('photo.png'); await t.set('text', 'TEST MEME'); const f = await t.download('Save image'); const m = t.measure(f.file, 'photo.png');
    t.ok(m.w === 640 && m.h === 480 && m.diff > 0.5, 'text not drawn: ' + m.diff);
  },
  'add-text-to-image': async t => {
    await t.upload('photo.png'); await t.set('text', 'Hello there'); const f = await t.download('Save image'); const m = t.measure(f.file, 'photo.png');
    t.ok(m.w === 640 && m.diff > 0.3, 'text not drawn: ' + m.diff);
  },
  'add-caption-to-image': async t => {
    await t.upload('photo.png'); await t.set('caption', 'A caption under the photo'); await t.seg('Below');
    const f = await t.download('Save image'); const m = t.measure(f.file); t.ok(m.w === 640 && m.h > 500, `no caption bar: ${m.w}×${m.h}`);
    const bar = t.region(f.file, [0, 0.93, 1, 1]); t.ok(bar.colors > 2, 'caption bar has no text');
  },
  'image-to-ascii-art': async t => {
    await t.upload('photo.png'); await t.set('cols', 60); const f = await t.download('Download .txt');
    const lines = f.text.replace(/\n$/, '').split('\n'); t.ok(lines.length > 15 && lines.every(l => l.length === 60), `lines ${lines.length}, widths ${[...new Set(lines.map(l => l.length))]}`);
    t.ok(new Set(f.text).size > 4, 'only one character used');
    const p = await t.download('Download PNG'); t.ok(p.w > 100 && p.colors > 1, 'png');
  },
  'webcam-photo': async t => {
    await t.click('Start camera', 2500); await t.click('Take photo', 1500); await t.noErrors();
    const z = await t.download('Download all (ZIP)'); t.ok(z.entries.length === 1 && Object.values(z.entrySizes)[0] > 1000, 'photos: ' + z.entries);
  },
  'color-blindness-check-image': async t => {
    await t.upload('photo.png'); await t.fill('Type', 'Achromatopsia (no colour)'); const f = await t.download('Download simulated PNG'); const m = t.measure(f.file, 'photo.png');
    t.ok(m.graySpread <= 3 && m.corr > 0.9, `not gray (${m.graySpread}, corr ${m.corr})`);
  },
  'image-color-blindness-simulator': async t => {
    await t.upload('photo.png'); await t.fill('Type', 'Protanopia (no red)'); const f = await t.download('Download simulated PNG'); const m = t.measure(f.file, 'photo.png');
    t.ok(m.diff > 3 && m.corr > 0.8 && m.w === 640, `diff ${m.diff} corr ${m.corr}`);
  },
  'image-color-extractor': palette,
  'image-palette-from-image': palette,
  'image-qr-code-scanner': async t => { await t.upload('qr.png'); await t.wait(1200); t.has(await t.text(), 'https://example.com/offgrid', 'Web link'); },

  // In the app the page's own rules stop the onload before the clean-up even sees it, and say so in the console.
  'svg-viewer': Object.assign(async t => {
    await t.upload('icon.svg'); await t.wait(500); t.has(await t.text(), 'Size 200 × 120');
    await t.type('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" onload="window.__x=1"><script>window.__y=1</script><rect width="10" height="10"/></svg>');
    await t.wait(600); const bad = await t.page.evaluate(() => [window.__x, window.__y, document.querySelectorAll('.tool-body svg script, .tool-body svg [onload]').length]);
    t.ok(!bad[0] && !bad[1] && bad[2] === 0, 'script ran or was kept: ' + bad);
  }, { allowErrors: [/inline event handler/] }),
  'svg-optimizer': async t => {
    await t.upload('icon.svg'); await t.wait(800); const f = await t.download('Download SVG'); xml(t, f.file);
    t.ok(f.size < t.read(t.FX('icon.svg')).length, 'not smaller'); t.lacks(f.text, 'test fixture', 'Made for Offgrid'); t.has(f.text, '#1e5ac8', 'viewBox');
  },
  'svg-to-png': async t => {
    await t.upload('icon.svg'); await t.set('scale', '2×'); const f = await t.download(/^Download PNG/); const m = t.measure(f.file);
    t.ok(m.w === 400 && m.h === 240, `${m.w}×${m.h}`); const c = t.region(f.file, [0.25, 0.45, 0.35, 0.55]); t.ok(c.mean[2] > 150 && c.mean[0] < 60, 'circle colour ' + c.mean);
  },
  'svg-inspector': async t => { await t.upload('icon.svg'); await t.wait(500); t.has(await t.text(), 'Width 200', 'Height 120', 'viewBox 0 0 200 120', '#1e5ac8', '#f2b33d', /circle 1/, /rect 1/); },
  'background-generator': async t => {
    await t.set('w', 1200); await t.set('hgt', 600); const p = await t.download('Download PNG'); const m = t.measure(p.file);
    t.ok(m.w === 1200 && m.h === 600 && m.colors > 3, `${m.w}×${m.h} ${m.colors} colours`);
    const s = await t.download('Download SVG'); xml(t, s.file); t.has(s.text, 'viewBox="0 0 1200 600"');
  },
  'pattern-generator': async t => {
    await t.set('p', 'Checker'); const s = await t.download('Download SVG'); xml(t, s.file);
    const p = await t.download('Download PNG'); const m = t.measure(p.file); t.ok(m.colors >= 2 && m.w >= 32, `png ${m.w}×${m.h}`);
    t.has(await t.out(), 'data:image/svg+xml');
  },
  'noise-texture-generator': async t => {
    await t.set('type', 'Clouds'); await t.set('w', 256); await t.set('hgt', 128); const p = await t.download('Download PNG'); const m = t.measure(p.file);
    t.ok(m.w === 256 && m.h === 128 && m.colors > 20 && m.maxV - m.minV > 40, `${m.w}×${m.h}, ${m.colors} colours`);
  },
  'placeholder-image-generator': async t => {
    await t.set('w', 300); await t.set('hgt', 150); await t.wait(300); const p = await t.download('Download'); const m = t.measure(p.file);
    t.ok(m.w === 300 && m.h === 150, `${m.w}×${m.h}`); t.has(await t.text(), '300 × 150');
  },
};
