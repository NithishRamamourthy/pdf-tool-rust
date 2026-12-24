// Image tools: process a real picture, download the result and measure its pixels with Pillow
// (tests/imgcheck.py) against the original.
const go = async (t, files, sets, label, dl = 'Download') => {
  await t.upload(files);
  for (const [k, v] of Object.entries(sets || {})) await t.set(k, v);
  await t.click(label, 600);
  await t.noErrors();
  const f = await t.download(dl);
  return { ...f, m: /\.zip$/i.test(f.name) ? null : t.measure(f.file, [].concat(files)[0]) };
};
const conv = (src, fmt, w = 640, h = 480) => async t => {
  const { name, m } = await go(t, src, {}, 'Convert');
  t.eq(m.format, fmt, 'format'); t.ok(m.w === w && m.h === h, `size ${m.w}×${m.h}`); t.ok(m.diff < 6, `picture changed too much (${m.diff})`);
  t.ok(new RegExp('\\.' + { PNG: 'png', JPEG: 'jpe?g', WEBP: 'webp' }[fmt] + '$').test(name), 'file name ' + name);
};
const fx = (check, sets = {}, file = 'photo.png') => async t => {
  await t.upload(file); for (const [k, v] of Object.entries(sets)) await t.set(k, v); await t.wait(400); await t.noErrors();
  const f = await t.download('Apply and save'); const m = t.measure(f.file, file); t.ok(m.w === 640 && m.h === 480, `size ${m.w}×${m.h}`); await check(m, t);
};

export default {
  'image-compressor': async t => { const { m, size } = await go(t, 'photo.jpg', { to: 'jpeg', q: 50 }, 'Compress'); t.eq(m.format, 'JPEG'); t.ok(size < t.read(t.FX('photo.jpg')).length * 0.8, `not smaller (${size} bytes)`); t.ok(m.diff < 6, 'quality lost: ' + m.diff); },
  'batch-compressor': async t => { const z = await go(t, ['photo.png', 'photo2.png'], { to: 'webp', q: 70 }, 'Compress', /^Download all \(2\)/); t.eq(z.entries?.length, 2, 'files in zip'); t.ok(z.entries.every(e => /\.webp$/.test(e)), 'names ' + z.entries); },
  'image-optimizer': async t => { const { m, size } = await go(t, 'photo.png', {}, 'Compress'); t.ok(size < t.read(t.FX('photo.png')).length, 'not smaller'); t.ok(m.diff < 8, 'quality lost: ' + m.diff); },
  'image-converter': async t => { const { m } = await go(t, 'photo.png', { to: 'webp' }, 'Convert'); t.eq(m.format, 'WEBP'); t.ok(m.w === 640 && m.diff < 6, 'picture changed ' + m.diff); },
  'batch-converter': async t => { const z = await go(t, ['photo.png', 'photo2.png'], { to: 'jpeg' }, 'Convert', /^Download all \(2\)/); t.ok(z.entries.length === 2 && z.entries.every(e => /\.jpe?g$/.test(e)), 'zip entries ' + z.entries); },
  'image-resizer': async t => { const { m } = await go(t, 'photo.png', { mode: 'width', w: 320 }, 'Resize'); t.ok(m.w === 320 && m.h === 240, `size ${m.w}×${m.h}`); t.ok(m.diff < 6, 'picture changed ' + m.diff); },
  'batch-resize': async t => { const z = await go(t, ['photo.png', 'photo2.png'], { mode: 'percent', pct: 50 }, 'Resize', /^Download all \(2\)/); t.eq(z.entries.length, 2); t.ok(Object.values(z.entrySizes).every(n => n > 1000), 'empty files in zip'); },
  'image-rotator': async t => { const { m } = await go(t, 'photo.png', { deg: '90°' }, 'Rotate'); t.ok(m.w === 480 && m.h === 640, `size ${m.w}×${m.h}`); },
  'batch-rotate': async t => { const { m } = await go(t, 'photo.png', { deg: '180°' }, 'Rotate'); t.ok(m.w === 640 && m.h === 480 && m.diff > 10, 'not rotated'); },
  'image-flipper': async t => { const { m } = await go(t, 'photo.png', { fh: true }, 'Flip'); t.ok(m.flipDiff < 3 && m.diff > 10, `not mirrored (flip ${m.flipDiff}, plain ${m.diff})`); },
  'rotate-flip-crop-batch': async t => { const { m } = await go(t, 'photo.png', { ratio: '1:1' }, /^(Process|Apply|Rotate|Save)/); t.ok(m.w === 480 && m.h === 480, `size ${m.w}×${m.h}`); },
  'batch-crop-to-ratio': async t => { const { m } = await go(t, 'photo.png', { ratio: '16:9' }, 'Crop'); t.ok(m.w === 640 && m.h === 360, `size ${m.w}×${m.h}`); },
  'add-border-frame': async t => { const { m } = await go(t, 'photo.png', { size: 4, color: '#ff0000' }, 'Add border'); t.ok(m.w === 678 && m.h === 518, `size ${m.w}×${m.h}`); },
  'rounded-corners': async t => { const { m } = await go(t, 'photo.png', { pct: 30 }, 'Round corners'); t.eq(m.format, 'PNG'); t.ok(m.alphaMin === 0 && m.transparentShare > 0.005, 'corners are not transparent'); },
  'image-watermark': async t => { const { m } = await go(t, 'photo.png', { text: 'OFFGRID TEST' }, 'Add watermark'); t.ok(m.w === 640 && m.diff > 0.2 && m.diff < 40, 'watermark not drawn (' + m.diff + ')'); },
  'remove-metadata': async t => { t.ok(t.measure(t.FX('photo.jpg')).exif, 'fixture has EXIF'); const { m } = await go(t, 'photo.jpg', {}, 'Remove metadata'); t.ok(!m.exif, 'EXIF still present'); t.ok(m.w === 640 && m.diff < 6, 'picture changed'); },
  'exif-remover': async t => { const { m } = await go(t, 'photo.jpg', {}, 'Remove metadata'); t.ok(!m.exif && m.format === 'JPEG', 'EXIF still present'); },
  'batch-image-processor': async t => { const { m } = await go(t, 'photo.png', { rs: 'width', w: 400 }, 'Process all'); t.ok(m.w === 400 && m.h === 300, `size ${m.w}×${m.h}`); },
  'jpg-to-png': conv('photo.jpg', 'PNG'),
  'png-to-jpeg': conv('photo.png', 'JPEG'),
  'jpg-to-webp': conv('photo.jpg', 'WEBP'),
  'png-to-webp': conv('photo.png', 'WEBP'),
  'webp-to-jpeg': conv('photo.webp', 'JPEG'),
  'webp-to-png': conv('photo.webp', 'PNG'),
  'avif-to-jpeg': conv('photo.avif', 'JPEG', 320, 240),
  'avif-to-png': conv('photo.avif', 'PNG', 320, 240),
  'bmp-to-png': conv('photo.bmp', 'PNG', 320, 240),
  'gif-to-png': conv('anim.gif', 'PNG', 120, 90),

  'grayscale-image': fx(m => { if (m.graySpread > 2) throw new Error('not gray: spread ' + m.graySpread); }),
  'sepia-filter': fx((m, t) => t.ok(m.sepiaShare > 0.97 && m.graySpread > 5, `not sepia (${m.sepiaShare})`)),
  'invert-colors': fx((m, t) => t.ok(m.invDiff < 2, 'not inverted: ' + m.invDiff)),
  'duotone-effect': fx((m, t) => t.ok(Math.abs(m.corr) > 0.8 && m.diff > 20, `not a duotone (corr ${m.corr}, diff ${m.diff})`)),
  'posterize-image': fx((m, t) => t.ok(m.chanLevels.every(n => n <= 4), 'levels ' + m.chanLevels)),
  'black-white-threshold': fx((m, t) => t.ok(m.colors <= 2 && m.graySpread === 0, 'colours ' + m.colors)),
  'emboss-effect': fx((m, t) => t.ok(m.graySpread <= 2 && Math.abs(m.lum - 128) < 25, `emboss lum ${m.lum}`)),
  'edge-detection': fx((m, t) => t.ok(m.lum > 200 && m.lum < 254 && m.graySpread <= 2 && m.minV < 100, `edges lum ${m.lum}, darkest ${m.minV}`)),
  'photo-to-pencil-sketch': fx((m, t) => t.ok(m.lum > 170 && m.graySpread <= 2, `sketch lum ${m.lum}`)),
  'halftone-generator': fx((m, t) => t.ok(m.diff > 15 && m.corr > 0.2, `halftone diff ${m.diff} corr ${m.corr}`)),
  'pixelate-image': fx((m, t) => t.ok(m.sharp < m.refSharp && m.colors < 4000, `not pixelated (${m.colors} colours)`)),
  'colorize-image': fx((m, t) => t.ok(m.mean[2] > m.mean[0] + 20 && m.corr > 0.8, 'not tinted blue: ' + m.mean)),
  'vignette': fx((m, t) => t.ok(m.corner < m.refCorner - 10 && m.diff < 40, `corners ${m.corner} vs ${m.refCorner}`)),
  'film-grain': fx((m, t) => t.ok(m.diff > 1 && m.diff < 30 && m.sharp > m.refSharp, `grain diff ${m.diff}`)),
  'blur-image': fx((m, t) => t.ok(m.sharp < m.refSharp / 3, `blur sharpness ${m.sharp} vs ${m.refSharp}`)),
  'sharpen-image': fx((m, t) => t.ok(m.sharp > m.refSharp * 1.3, `sharpness ${m.sharp} vs ${m.refSharp}`)),
  'gamma-correction': fx((m, t) => t.ok(Math.abs(m.lum - m.refLum) > 10, `gamma lum ${m.lum} vs ${m.refLum}`), { gamma: 200 }),
  'hue-shift': fx((m, t) => t.ok(m.diff > 15 && Math.abs(m.lum - m.refLum) < 30, `hue diff ${m.diff}`)),
  'solarize': fx((m, t) => t.ok(m.maxV <= 130 && m.diff > 5, 'max value ' + m.maxV)),
  'image-filters': async t => { await t.upload('photo.png'); await t.page.locator('.fx-tile', { hasText: 'Invert' }).first().click(); await t.wait(400); const f = await t.download('Save'); const m = t.measure(f.file, 'photo.png'); t.ok(m.invDiff < 2, 'invert from the gallery did not apply'); },
  'image-effects': async t => { await t.upload('photo.png'); await t.page.locator('.fx-tile').first().click(); await t.wait(400); const f = await t.download('Save'); const m = t.measure(f.file, 'photo.png'); t.ok(m.w === 640 && m.diff > 3, 'look did not change the picture'); },
};
