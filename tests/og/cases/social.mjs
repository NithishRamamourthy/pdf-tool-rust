// Social image makers, the resizer, profile pictures and the post text helpers.
// Image sizes and pixels are read with Pillow; text counts are worked out again here.
import { execFileSync } from 'node:child_process';

const py = (code, ...args) => execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-I', '-X', 'utf8', '-c', code, ...args], { maxBuffer: 1 << 26 }).toString().trim();
const clip = t => t.page.evaluate(() => navigator.clipboard.readText());
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const byLabel = (t, label, exact) => t.page.locator('.tool-body label.field').filter({ has: t.page.locator('.lbl', { hasText: new RegExp('^' + esc(label) + (exact ? '$' : '')) }) }).first();
const fire = (v) => (e, v2) => { e.value = v2; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
const setColor = async (t, label, v) => { await byLabel(t, label, true).locator('input[type=color]').evaluate(fire(), v); await t.wait(150); };
const setRange = async (t, label, v) => { await byLabel(t, label, false).locator('input[type=range]').evaluate(fire(), String(v)); await t.wait(150); };
// Number of near-white pixels in a box of an image (fractions of width and height).
const whites = (file, box) => +py(`import sys
from PIL import Image
import numpy as np
a=np.asarray(Image.open(sys.argv[1]).convert('L')).astype(int); H,W=a.shape; x0,y0,x1,y1=[float(v) for v in sys.argv[2:6]]
print(int((a[int(y0*H):int(y1*H), int(x0*W):int(x1*W)]>235).sum()))`, file, ...box.map(String));
const near3 = (t, got, want, tol, msg) => got.forEach((v, i) => t.near(v, want[i], tol, msg));
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
// Pixel at a point (fractions of width and height), as RGBA.
const px = (file, fx, fy) => JSON.parse(py(`import sys,json
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGBA'); print(json.dumps(list(im.getpixel((min(im.width-1,int(im.width*float(sys.argv[2]))),min(im.height-1,int(im.height*float(sys.argv[3]))))))))`, file, String(fx), String(fy)));
const outVal = t => t.page.locator('.tool-body textarea[readonly]').inputValue();

// One test for every image-maker preset: right size, the gradient runs between the two colours, text is drawn.
const maker = (W, H, extra) => async t => {
  await t.put('Headline', 'Launch week: 20% off everything');
  await setColor(t, 'Colour 1', '#102030'); await setColor(t, 'Colour 2', '#f08040'); await t.wait(300);
  const d = await t.download('Download image'); t.eq(d.w, W); t.eq(d.h, H); t.eq(d.name, `social-${W}x${H}.png`);
  // The 135° gradient runs like CSS: colour 1 at the top left, colour 2 at the bottom right.
  near3(t, px(d.file, 0.003, 0.003).slice(0, 3), hex('#102030'), 40, 'colour 1 corner'); near3(t, px(d.file, 0.997, 0.997).slice(0, 3), hex('#f08040'), 40, 'colour 2 corner');
  // The headline is white text on the left; no colour of the gradient is that bright.
  t.ok(whites(d.file, [0, 0.1, 0.6, 0.9]) > W * H / 400, 'headline drawn'); t.eq(whites(d.file, [0.92, 0, 1, 1]), 0, 'right edge is plain gradient');
  if (extra) await extra(t, d);
};

const makerExtras = async (t, d) => {
  // Solid background is one flat colour away from the text.
  await t.fill('Background', 'solid'); await setColor(t, 'Colour 1', '#336699'); await t.wait(300);
  const s = await t.download('Download image'); const r = t.region(s.file, [0.9, 0.02, 0.99, 0.12]); near3(t, r.mean, [0x33, 0x66, 0x99], 2, 'solid colour'); t.ok(r.std < 1, 'flat');
  // A background picture fills the frame, darkened by the chosen amount.
  await t.upload('photo.jpg', 0); await setRange(t, 'Darken picture', 0); await t.put('Headline', ''); await t.put('Second line', ''); await t.put('Footer', ''); await t.wait(400);
  const p = await t.download('Download image'); const ref = JSON.parse(py(`import sys,json
from PIL import Image
import numpy as np
src=Image.open(sys.argv[1]).convert('RGB'); W,H=int(sys.argv[3]),int(sys.argv[4]); k=max(W/src.width,H/src.height)
im=src.resize((round(src.width*k),round(src.height*k))); l=(im.width-W)//2; t=(im.height-H)//2; im=im.crop((l,t,l+W,t+H))
out=np.asarray(Image.open(sys.argv[2]).convert('RGB').resize((W,H))).astype(float)
print(json.dumps(float(np.abs(out-np.asarray(im).astype(float)).mean())))`, t.FX('photo.jpg'), p.file, String(p.w), String(p.h)));
  t.ok(ref < 12, 'picture fills the frame, mean difference ' + ref);
  // JPG and WebP downloads.
  await t.fill('Format', 'jpeg'); const j = await t.download('Download image'); t.eq(j.ext, 'jpg'); t.eq(j.w, d.w);
  await t.fill('Format', 'webp'); const w = await t.download('Download image'); t.eq(w.ext, 'webp'); t.eq(w.h, d.h);
};

// Characters and X length for a sample post, worked out by hand: the link counts 23 on X, the emoji and the Japanese count 2 each.
const POST = 'Big news 🎉 from the café! Read more https://example.com/launch?id=42 #launch #café @offgrid\n東京 too';

export default {
  'social-image-maker': maker(1200, 630, async (t, d) => {
    await makerExtras(t, d);
    await t.fill('Size', 'custom'); await t.fill('Width', '800'); await t.fill('Height', '450'); await t.wait(300); await t.fill('Format', 'png');
    const c = await t.download('Download image'); t.eq(c.w, 800); t.eq(c.h, 450);
    await t.fill('Size', 'pin'); await t.wait(200); const pin = await t.download('Download image'); t.eq(pin.w, 1000); t.eq(pin.h, 1500);
  }),
  'instagram-post': maker(1080, 1080),
  'instagram-story': maker(1080, 1920, async (t) => {
    // Centred text sits in the middle column.
    await t.fill('Align', 'center'); await t.wait(300); const c = await t.download('Download image');
    const l = whites(c.file, [0, 0.2, 0.33, 0.8]), m = whites(c.file, [0.33, 0.2, 0.67, 0.8]), r = whites(c.file, [0.67, 0.2, 1, 0.8]); t.ok(m > l && m > r && Math.abs(l - r) < (l + r) * 0.6 + 200, `centred text, left ${l} middle ${m} right ${r}`);
  }),
  'x-post-image': maker(1600, 900),
  'x-header': maker(1500, 500),
  'linkedin-post': maker(1200, 627),
  'linkedin-banner': maker(1584, 396),
  'youtube-thumbnail': maker(1280, 720),
  'youtube-banner': maker(2560, 1440),
  'open-graph-image': maker(1200, 630, makerExtras),
  'social-image-resizer': async t => {
    await t.upload(['photo.jpg', 'photo2.png']); await t.wait(800);
    const z = await t.download(/^Download 12 images/); t.eq(z.entries.length, 12);
    const sizes = JSON.parse(py(`import sys,json,zipfile,io
from PIL import Image
z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n:Image.open(io.BytesIO(z.read(n))).size for n in z.namelist()}))`, z.file));
    const want = { 'ig-post': [1080, 1080], 'ig-story': [1080, 1920], 'x-post': [1600, 900], 'li-post': [1200, 627], og: [1200, 630], 'yt-thumb': [1280, 720] };
    for (const base of ['photo', 'photo2']) for (const [k, wh] of Object.entries(want)) { const n = `${base}-${k}-${wh[0]}x${wh[1]}.jpg`; t.ok(sizes[n], 'has ' + n); t.eq(sizes[n].join('x'), wh.join('x'), n); }
    // Fit with a red background leaves red bands above and below a wide photo on a tall story.
    await t.fill('How to fit', 'contain'); await setColor(t, 'Background', '#ff0000'); await t.fill('Format', 'png'); await t.wait(400);
    const z2 = await t.download(/^Download 12 images/);
    const bands = JSON.parse(py(`import sys,json,zipfile,io
from PIL import Image
im=Image.open(io.BytesIO(zipfile.ZipFile(sys.argv[1]).read('photo-ig-story-1080x1920.png'))).convert('RGB')
print(json.dumps([im.getpixel((540,20)), im.getpixel((540,1900)), im.getpixel((540,960))]))`, z2.file));
    near3(t, bands[0], [255, 0, 0], 2, 'top band'); near3(t, bands[1], [255, 0, 0], 2, 'bottom band'); t.ok(!(bands[2][0] > 250 && bands[2][1] < 5), 'photo in the middle');
    // Fill and crop keeping the left side matches a crop made by Pillow.
    await t.fill('How to fit', 'cover'); await t.fill('Keep in view', 'l'); await t.wait(300); const z3 = await t.download(/^Download 12 images/);
    const diff = JSON.parse(py(`import sys,json,zipfile,io
from PIL import Image
import numpy as np
out=Image.open(io.BytesIO(zipfile.ZipFile(sys.argv[1]).read('photo-ig-story-1080x1920.png'))).convert('RGB')
src=Image.open(sys.argv[2]).convert('RGB'); k=1920/src.height; im=src.resize((round(src.width*k),1920)).crop((0,0,1080,1920))
print(json.dumps(float(np.abs(np.asarray(out).astype(float)-np.asarray(im).astype(float)).mean())))`, z3.file, t.FX('photo.jpg')));
    t.ok(diff < 6, 'left crop matches, mean difference ' + diff);
    // Only the ticked sizes are made.
    await t.checkbox('Instagram post', false); await t.wait(300); t.ok(await t.button(/^Download 10 images/).count() === 1, '10 after unticking one');
  },
  'profile-picture-maker': async t => {
    await t.upload('photo.jpg'); await t.wait(500);
    const c = await t.download('Download PNG'); t.eq(c.w, 800); t.eq(c.h, 800);
    t.eq(px(c.file, 0.01, 0.01)[3], 0, 'corner outside the circle is clear'); t.eq(px(c.file, 0.5, 0.5)[3], 255, 'centre is solid'); t.eq(px(c.file, 0.5, 0.005)[3], 255, 'circle reaches the edge');
    // Black and white filter, a 20 px solid ring and a square shape.
    await t.fill('Filter', 'grayscale(1)'); await t.fill('Shape', 'square'); await setRange(t, 'Ring width', 20); await t.checkbox('Gradient ring', false); await setColor(t, 'Ring', '#00ff00'); await t.fill('Size', '1080'); await t.wait(300);
    const s = await t.download('Download PNG'); t.eq(s.w, 1080); t.eq(px(s.file, 0.01, 0.01)[3], 255, 'square corner filled');
    const ringPx = px(s.file, 0.5, 0.02); near3(t, ringPx.slice(0, 3), [0, 255, 0], 3, 'ring colour');
    const g = px(s.file, 0.5, 0.5); t.ok(Math.abs(g[0] - g[1]) <= 2 && Math.abs(g[1] - g[2]) <= 2, 'grey centre ' + g);
    // Zoom by scroll, drag, and reset back to the start.
    await t.page.locator('.tool-body canvas').first().hover(); await t.page.mouse.wheel(0, -300); await t.wait(200); await t.drag(0.5, 0.5, 0.7, 0.6);
    t.ok(+(await t.page.locator('.tool-body label.field', { hasText: 'Zoom' }).locator('input').inputValue()) > 100, 'zoomed in');
    await t.click('Reset position', 200); t.eq(await t.page.locator('.tool-body label.field', { hasText: 'Zoom' }).locator('input').inputValue(), '100');
    // A background colour shows through the clear parts of a picture.
    await t.upload('dot-clear.png'); await setRange(t, 'Ring width', 0); await t.fill('Filter', 'none'); await t.wait(300);
    const b0 = await t.download('Download PNG'); t.eq(px(b0.file, 0.05, 0.05)[3], 0, 'clear without a background'); near3(t, px(b0.file, 0.5, 0.5).slice(0, 3), [220, 30, 30], 3, 'dot');
    await t.checkbox('Background colour behind', true); await setColor(t, 'Background', '#2244aa');
    const b = await t.download('Download PNG'); const bp = px(b.file, 0.05, 0.05); near3(t, bp.slice(0, 3), [0x22, 0x44, 0xaa], 2, 'background colour'); t.eq(bp[3], 255);
  },
  'social-character-counter': async t => {
    await t.type(POST); await t.wait(300);
    const s = await t.stats(); const g = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(POST)].length;
    t.eq(s.Characters, String(g)); t.eq(s.Hashtags, '2'); t.eq(s.Mentions, '1'); t.eq(s.Links, '1'); t.eq(s.Lines, '2'); t.eq(s.Words, String(POST.trim().split(/\s+/).length));
    // X length: everything but the link, emoji and Japanese counts 1.
    const link = 'https://example.com/launch?id=42'; const rest = [...POST.replace(link, '')]; const xl = 23 + rest.reduce((a, ch) => a + (/[🎉東京]/u.test(ch) ? 2 : 1), 0);
    const xr = (await t.page.locator('.tool-body table tbody tr', { hasText: 'X / Twitter' }).first().innerText()).split('\t');
    t.eq(xr[2], String(xl), 'X count'); t.eq(xr[3], String(280 - xl));
    const yt = (await t.page.locator('.tool-body table tbody tr', { hasText: 'YouTube title' }).innerText()).split('\t'); t.eq(yt[2], String(g)); t.eq(yt[3], String(100 - g));
    // Going over a limit shows a negative number left.
    await t.type('a'.repeat(300)); await t.wait(300); const x2 = (await t.page.locator('.tool-body table tbody tr', { hasText: 'X / Twitter' }).first().innerText()).split('\t'); t.eq(x2[3], '-20');
    await t.type(Array.from({ length: 31 }, (_, i) => '#tag' + i).join(' ')); await t.wait(300); t.has(await t.text(), 'at most 30 hashtags');
  },
  'caption-formatter': async t => {
    await t.wait(200); const B = '⠀';
    t.eq(await outVal(t), ['New post!', B, 'Here is what we made this week', '• fresh bread', '• new website', B, 'Thanks for reading', B, '.', '.', '.', '#bakery #smallbusiness'].join('\n'));
    await t.checkbox('Keep blank lines (Instagram)', false); await t.fill('List markers', '→'); await t.fill('Before hashtags', 'blank'); await t.wait(200);
    t.eq(await outVal(t), ['New post!', '', 'Here is what we made this week', '→ fresh bread', '→ new website', '', 'Thanks for reading', '', '#bakery #smallbusiness'].join('\n'));
    await t.checkbox('Move hashtags to the end', false); await t.wait(200); t.has(await outVal(t), 'Thanks for reading #bakery #smallbusiness');
    await t.type('1. one\n2) two\n\n\n\nend #a #b #a'); await t.checkbox('Move hashtags to the end', true); await t.fill('List markers', '✅'); await t.wait(300);
    t.eq(await outVal(t), ['✅ one', '✅ two', '', 'end', '', '#a #b'].join('\n'), 'numbered lists and repeated tags');
    await t.click('Copy', 200); t.eq(await clip(t), await outVal(t));
  },
  'line-break-formatter': async t => {
    const src = 'Line one   \n\nLine two\n  \nLast'; await t.type(src); await t.wait(300);
    t.eq(await outVal(t), 'Line one\n⠀\nLine two\n⠀\nLast');
    await t.fill('Method', 'dot'); await t.wait(150); t.eq(await outVal(t), 'Line one\n.\nLine two\n.\nLast');
    await t.fill('Method', 'nbsp'); await t.wait(150); t.eq(await outVal(t), 'Line one\n \nLine two\n \nLast');
    await t.fill('Method', 'end'); await t.wait(150); t.eq(await outVal(t), ['Line one', '', 'Line two', '', 'Last'].map(l => l + '⁣').join('\n'));
    await t.checkbox('Remove spaces at line ends', false); await t.fill('Method', 'braille'); await t.wait(150); t.has(await outVal(t), 'Line one   ');
    await t.click('Copy', 200); t.eq(await clip(t), await outVal(t));
  },
  'hashtag-formatter': async t => {
    t.eq(await outVal(t), '#SmallBusiness #HandmadeJewelry #GiftIdeas #SydneyMarkets #Weekend');
    await t.fill('Style', 'lower'); await t.fill('Separate with', '\n'); await t.wait(150); t.eq(await outVal(t), '#smallbusiness\n#handmadejewelry\n#giftideas\n#sydneymarkets\n#weekend');
    await t.type('café crème, 2026, #Weekend, weekend, it\'s-done, zebra, apple'); await t.fill('Style', 'camel'); await t.fill('Separate with', ', '); await t.checkbox('Sort A–Z', true); await t.wait(300);
    t.eq(await outVal(t), '#Apple, #CaféCrème, #ItSDone, #Weekend, #Zebra'); t.has(await t.text(), '5 hashtags', 'only of numbers are skipped');
    await t.fill('Most to keep', '3'); await t.wait(200); t.eq(await outVal(t), '#Apple, #CaféCrème, #ItSDone'); t.has(await t.text(), '2 over your limit left out');
    await t.checkbox('Remove duplicates', false); await t.fill('Most to keep', '30'); await t.wait(200); t.eq((await outVal(t)).split(', ').length, 6);
  },
  'thread-splitter': async t => {
    const para = i => `Point ${i}: offline tools keep your files on your own computer, which is faster and private. Nothing is uploaded, and it works on a plane.`;
    const text = [1, 2, 3, 4, 5].map(para).join('\n\n') + '\n\nMore at https://example.com/a/very/long/link/that/x/counts/as/twenty/three/characters/only 東京.';
    await t.type(text); await t.wait(500);
    const posts = async () => t.page.locator('.tool-body .panel > div[style*="pre-wrap"]').allInnerTexts();
    const xLen = s => { let n = 0; const r = s.replace(/https?:\/\/\S+/g, () => { n += 23; return ''; }); for (const ch of r) n += /[東京🧵]/u.test(ch) ? 2 : 1; return n; };
    let ps = await posts(); t.ok(ps.length >= 3, 'posts ' + ps.length);
    ps.forEach((p, i) => { t.ok(xLen(p) <= 280, `post ${i + 1} is ${xLen(p)} on X`); t.ok(p.endsWith(` ${i + 1}/${ps.length}`), 'numbered ' + p.slice(-8)); });
    // Joined back together, no word is lost or changed.
    const words = s => s.replace(/\s+\d+\/\d+$/gm, '').split(/\s+/).filter(Boolean);
    t.eq(ps.map(p => words(p).join(' ')).join(' '), text.split(/\s+/).join(' '));
    // Paragraph breaks are used: no post starts in the middle of a sentence.
    ps.forEach(p => t.ok(/^(Point \d|Nothing|More|[A-Z])/.test(p), 'starts cleanly: ' + p.slice(0, 20)));
    await t.fill('Numbering', 'start'); await t.wait(300); ps = await posts(); t.ok(ps.every((p, i) => p.startsWith(`${i + 1}/${ps.length} `)), 'numbers at the start');
    await t.fill('Numbering', 'emoji'); await t.wait(300); ps = await posts(); t.ok(ps.every((p, i) => p.endsWith(`🧵${i + 1}/${ps.length}`) && xLen(p) <= 280), 'thread emoji');
    await t.fill('Platform', '500'); await t.fill('Numbering', 'none'); await t.wait(300); ps = await posts(); t.ok(ps.every(p => [...p].length <= 500), 'Threads limit'); t.ok(ps.length < 5, 'fewer posts at 500');
    await t.fill('Platform', 'custom'); await t.fill('Custom limit', '120'); await t.wait(400); ps = await posts(); t.ok(ps.every(p => [...p].length <= 120), 'custom 120: ' + ps.map(p => [...p].length));
    await t.page.evaluate(() => { const w = navigator.clipboard.writeText.bind(navigator.clipboard); navigator.clipboard.writeText = s => { window.__copied = s; return w(s); }; });
    await t.click('Copy all', 300); t.eq(await t.page.evaluate(() => window.__copied), ps.join('\n\n---\n\n'));
    // Over a hundred posts with the thread emoji still fit, and a word longer than a post is cut to fit.
    await t.fill('Platform', '280x'); await t.fill('Numbering', 'emoji'); await t.type(Array.from({ length: 2000 }, (_, i) => `Fact ${i} is noted.`).join(' ')); await t.wait(600);
    ps = await posts(); t.ok(ps.length >= 100, 'posts ' + ps.length); t.ok(ps.every(p => xLen(p) <= 280), 'longest ' + Math.max(...ps.map(xLen))); t.ok(ps.at(-1).endsWith(`🧵${ps.length}/${ps.length}`), 'last numbered');
    await t.fill('Numbering', 'end'); await t.type('x'.repeat(700) + ' end'); await t.wait(500); ps = await posts();
    t.eq(ps.map(p => p.replace(/\s+\d+\/\d+$/, '')).join(''), 'x'.repeat(700) + ' end'); t.ok(ps.every(p => xLen(p) <= 280), 'long word fits ' + ps.map(xLen));
    t.lacks(await t.page.locator('.tool-body').innerHTML(), 'class="loss"', 'no post over the limit');
  },
};
