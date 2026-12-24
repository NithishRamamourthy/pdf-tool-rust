// Social tools: image maker with platform presets, resizer, profile pictures, and post text helpers.
import { h, field, btn, select, check, input, num, textarea, range, color, table, statGrid, err, fileZone, download, toast, copy, makeCanvas, baseName, debounce } from '../assets/js/ui.js';
import { encode, fileToCanvas, packZip } from '../assets/js/imgio.js';

export // A picture as a canvas, at most 4000 px. Small drawings (SVG) are made `min` px big first.
const opened = async (f, min = 1600) => { try { return await fileToCanvas(f, { maxPx: 4000, minPx: min }); } catch (e) { toast(e.message, 'bad'); return null; } };
const SIZES = [
  ['ig-post', 'Instagram post', 1080, 1080], ['ig-portrait', 'Instagram portrait', 1080, 1350], ['ig-story', 'Instagram story / Reel', 1080, 1920],
  ['x-post', 'X / Twitter post', 1600, 900], ['x-header', 'X / Twitter header', 1500, 500], ['li-post', 'LinkedIn post', 1200, 627], ['li-banner', 'LinkedIn banner', 1584, 396],
  ['yt-thumb', 'YouTube thumbnail', 1280, 720], ['yt-banner', 'YouTube banner', 2560, 1440], ['og', 'Open Graph / link preview', 1200, 630],
  ['fb-post', 'Facebook post', 1200, 630], ['fb-cover', 'Facebook cover', 1640, 624], ['pin', 'Pinterest pin', 1000, 1500], ['tiktok', 'TikTok cover', 1080, 1920], ['square-sm', 'Profile picture', 400, 400],
];
const sizeOpts = [...SIZES.map(s => [s[0], `${s[1]} (${s[2]}×${s[3]})`]), ['custom', 'Custom size']];
const FONTS = [['OG inter', 'Inter'], ['OG lora', 'Lora'], ['OG playfair-display', 'Playfair Display'], ['OG caveat', 'Caveat'], ['system-ui', 'System sans'], ['Georgia', 'Georgia'], ['Impact', 'Impact']];
const MODES = { maker, resize, pfp, counter, caption, linebreak, hashtag, thread };
export default function mount(root, ctx) { return MODES[ctx.cfg.mode || 'maker'](root, ctx); }

function wrapText(x, text, maxW) { const out = []; for (const para of String(text).split('\n')) { let line = ''; for (const w of para.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; } out.push(line); } return out; }

// ---------- Social image maker ----------
function maker(root, ctx) {
  const preset = select(sizeOpts, ctx.cfg.preset || 'og'); const cw = num(1200, { min: 50, max: 5000, style: { width: '90px' } }); const chh = num(630, { min: 50, max: 5000, style: { width: '90px' } });
  const title = textarea({ value: ctx.cfg.title || 'Your headline goes here' }); title.style.minHeight = '60px'; const sub = input({ value: ctx.cfg.sub || 'A short line that adds detail' }); const tag = input({ value: '@yourname', placeholder: 'Handle or site' });
  const bgKind = select([['grad', 'Gradient'], ['solid', 'Solid colour'], ['image', 'Picture']], 'grad'); const c1 = color('#1d2b53'); const c2 = color('#ff7a59'); const angle = range('Gradient angle', { min: 0, max: 360, value: 135, unit: '°' });
  const ink = color('#ffffff'); const font = select(FONTS, 'OG inter'); const align = select([['left', 'Left'], ['center', 'Centre']], 'left'); const valign = select([['middle', 'Middle'], ['top', 'Top'], ['bottom', 'Bottom']], 'middle');
  const scale = range('Text size', { min: 50, max: 200, value: 100, unit: '%' }); const shade = range('Darken picture', { min: 0, max: 90, value: 40, unit: '%' }); const pad = range('Margin', { min: 2, max: 20, value: 8, unit: '%' });
  const fmt = select([['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']], 'png'); let bgImg = null, logo = null;
  const cv = h('canvas', { class: 'preview', style: { maxWidth: '100%', border: '1px solid var(--line)', borderRadius: '10px' } });
  const dims = () => { const s = SIZES.find(x => x[0] === preset.value); return s ? [s[2], s[3]] : [+cw.value || 1200, +chh.value || 630]; };
  async function draw() {
    const [W, H] = dims(); cv.width = W; cv.height = H; const x = cv.getContext('2d'); x.imageSmoothingQuality = 'high'; const fam = `"${font.value}", system-ui, sans-serif`; await document.fonts.load(`700 40px ${fam}`).catch(() => { });
    if (bgKind.value === 'image' && bgImg) { const k = Math.max(W / bgImg.width, H / bgImg.height); x.drawImage(bgImg, (W - bgImg.width * k) / 2, (H - bgImg.height * k) / 2, bgImg.width * k, bgImg.height * k); x.fillStyle = `rgba(0,0,0,${shade.value / 100})`; x.fillRect(0, 0, W, H); }
    else if (bgKind.value === 'solid') { x.fillStyle = c1.value; x.fillRect(0, 0, W, H); }
    else { const a = angle.value * Math.PI / 180, r = Math.hypot(W, H) / 2; const g = x.createLinearGradient(W / 2 - Math.sin(a) * r, H / 2 + Math.cos(a) * r, W / 2 + Math.sin(a) * r, H / 2 - Math.cos(a) * r); g.addColorStop(0, c1.value); g.addColorStop(1, c2.value); x.fillStyle = g; x.fillRect(0, 0, W, H); }
    const m = Math.min(W, H) * pad.value / 100; const base = Math.min(W, H) * scale.value / 100; const ts = Math.max(12, Math.min(base * .13, W * .08)); const ss = ts * .45;
    x.fillStyle = ink.value; x.textAlign = align.value; x.textBaseline = 'top'; const tx = align.value === 'center' ? W / 2 : m; const maxW = W - m * 2;
    x.font = `700 ${ts}px ${fam}`; const tl = wrapText(x, title.value, maxW); x.font = `400 ${ss}px ${fam}`; const sl = sub.value ? wrapText(x, sub.value, maxW) : [];
    const block = tl.length * ts * 1.15 + (sl.length ? ss * .8 + sl.length * ss * 1.3 : 0); let y = valign.value === 'top' ? m : valign.value === 'bottom' ? H - m - block - ss * 1.5 : (H - block) / 2;
    x.font = `700 ${ts}px ${fam}`; for (const l of tl) { x.fillText(l, tx, y); y += ts * 1.15; } y += ss * .8; x.font = `400 ${ss}px ${fam}`; x.globalAlpha = .85; for (const l of sl) { x.fillText(l, tx, y); y += ss * 1.3; } x.globalAlpha = 1;
    const fs = ss * .8; x.font = `600 ${fs}px ${fam}`; x.textBaseline = 'bottom';
    if (logo) { const lh = fs * 2.2, lw = logo.width * lh / logo.height; x.drawImage(logo, align.value === 'center' ? W / 2 - lw / 2 : m, H - m * .6 - lh - (tag.value ? fs * 1.5 : 0), lw, lh); }
    if (tag.value) { x.globalAlpha = .9; x.fillText(tag.value, tx, H - m * .6); x.globalAlpha = 1; }
  }
  const run = debounce(draw, 60); const ctrl = h('div', { class: 'stack' },
    h('div', { class: 'row' }, field('Size', preset), field('Width', cw), field('Height', chh)), field('Headline', title), h('div', { class: 'row' }, field('Second line', sub), field('Footer', tag)),
    h('div', { class: 'row' }, field('Background', bgKind), field('Colour 1', c1), field('Colour 2', c2), angle, shade),
    h('div', { class: 'row' }, field('Font', font), field('Text colour', ink), field('Align', align), field('Position', valign), scale, pad),
    h('div', { class: 'row' }, fileZone({ accept: 'image/*', label: 'Background picture', onFiles: async ([f]) => { const c = await opened(f); if (!c) return; bgImg = c; bgKind.value = 'image'; draw(); } }), fileZone({ accept: 'image/*', label: 'Logo (optional)', onFiles: async ([f]) => { const c = await opened(f, 512); if (!c) return; logo = c; draw(); } })),
    h('div', { class: 'row' }, field('Format', fmt), btn('Download image', async () => { await draw(); const [W, H] = dims(); download(await encode(cv, fmt.value, .92), `social-${W}x${H}.${fmt.value === 'jpeg' ? 'jpg' : fmt.value}`); }, 'primary')));
  ctrl.addEventListener('input', run); ctrl.addEventListener('change', run); preset.addEventListener('change', () => { const custom = preset.value === 'custom'; cw.disabled = chh.disabled = !custom; });
  cw.disabled = chh.disabled = preset.value !== 'custom';
  root.append(ctrl, cv); draw();
}

// ---------- Social image resizer ----------
function resize(root, ctx) {
  let imgs = []; const out = h('div');
  const boxes = SIZES.map(s => check(`${s[1]} ${s[2]}×${s[3]}`, ['ig-post', 'ig-story', 'x-post', 'li-post', 'og', 'yt-thumb'].includes(s[0])));
  const mode = select([['cover', 'Fill and crop'], ['contain', 'Fit with background'], ['blur', 'Fit on blurred copy']], 'cover'); const pos = select([['c', 'Centre'], ['t', 'Top'], ['b', 'Bottom'], ['l', 'Left'], ['r', 'Right']], 'c'); const bg = color('#ffffff');
  const fmt = select([['jpeg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']], 'jpeg');
  function render(img, W, H) { const [c, x] = makeCanvas(W, H); x.imageSmoothingQuality = 'high'; const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const place = k => { const w = iw * k, hh = ih * k; let dx = (W - w) / 2, dy = (H - hh) / 2; if (hh > H) { if (pos.value === 't') dy = 0; if (pos.value === 'b') dy = H - hh; } if (w > W) { if (pos.value === 'l') dx = 0; if (pos.value === 'r') dx = W - w; } x.drawImage(img, dx, dy, w, hh); };
    if (mode.value === 'cover') place(Math.max(W / iw, H / ih));
    else { if (mode.value === 'blur') { x.filter = `blur(${Math.round(Math.min(W, H) / 25)}px) brightness(.8)`; const k = Math.max(W / iw, H / ih) * 1.1; x.drawImage(img, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k); x.filter = 'none'; } else { x.fillStyle = bg.value; x.fillRect(0, 0, W, H); } const k = Math.min(W / iw, H / ih); x.drawImage(img, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k); }
    return c; }
  async function preview() { if (!imgs.length) return; const sel = SIZES.filter((s, i) => boxes[i].input.checked); out.replaceChildren(h('div', { class: 'fx-gal' }, ...sel.map(s => { const c = render(imgs[0].img, s[2], s[3]); c.style.maxWidth = '100%'; c.style.maxHeight = '200px'; return h('div', { class: 'stack small' }, c, `${s[1]} · ${s[2]}×${s[3]}`); })),
    h('div', { class: 'row' }, btn(`Download ${sel.length * imgs.length} images (ZIP)`, async () => { const files = []; for (const { img, name } of imgs) for (const s of sel) files.push({ fmt: fmt.value, q: .9, name: `${baseName(name)}-${s[0]}-${s[2]}x${s[3]}.${fmt.value === 'jpeg' ? 'jpg' : fmt.value}`, canvas: render(img, s[2], s[3]) }); download(await packZip(files, [], 'social-sizes.zip'), 'social-sizes.zip'); }, 'primary'))); }
  const ctrl = h('div', { class: 'stack' }, h('div', { class: 'row' }, ...boxes), h('div', { class: 'row' }, field('How to fit', mode), field('Keep in view', pos), field('Background', bg), field('Format', fmt)));
  ctrl.addEventListener('change', preview); ctrl.addEventListener('input', debounce(preview, 100));
  const take = async fs => { imgs = []; for (const f of fs) { const c = await opened(f); if (c) imgs.push({ img: c, name: f.name }); } preview(); };
  root.append(fileZone({ accept: 'image/*', multiple: true, label: 'Choose images', onFiles: take }), ctrl, out);
  if (ctx.files?.length) take(ctx.files);
}

// ---------- Profile picture ----------
function pfp(root, ctx) {
  let img = null; let ox = 0, oy = 0; const S = 400;
  const zoom = range('Zoom', { min: 100, max: 400, value: 100, unit: '%' }); const shape = select([['circle', 'Circle'], ['rounded', 'Rounded square'], ['square', 'Square']], 'circle');
  const bg = color('#f2b33d'); const useBg = check('Background colour behind', false); const ring = range('Ring width', { min: 0, max: 40, value: 0, unit: 'px' }); const ringC = color('#ffffff'); const ringC2 = color('#ff7a59'); const grad = check('Gradient ring', true);
  const outSize = select([['400', '400 px'], ['800', '800 px'], ['1080', '1080 px']], '800'); const filt = select([['none', 'No filter'], ['grayscale(1)', 'Black and white'], ['sepia(.6)', 'Warm'], ['saturate(1.5) contrast(1.1)', 'Vivid']], 'none');
  const cv = h('canvas', { width: S, height: S, style: { width: '320px', height: '320px', cursor: 'grab', borderRadius: '12px', background: 'repeating-conic-gradient(#8883 0 25%, transparent 0 50%) 0 0/20px 20px' } });
  function paint(c, size) { const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.clearRect(0, 0, size, size); const k = size / S; const rw = ring.value * k * 2.5; x.save(); x.beginPath(); const r = size / 2 - rw;
    if (shape.value === 'circle') x.arc(size / 2, size / 2, r, 0, Math.PI * 2); else if (shape.value === 'rounded') x.roundRect(rw, rw, size - rw * 2, size - rw * 2, size * .18); else x.rect(rw, rw, size - rw * 2, size - rw * 2); x.clip();
    if (useBg.input.checked) { x.fillStyle = bg.value; x.fillRect(0, 0, size, size); }
    if (img) { const base = Math.max(size / img.width, size / img.height) * zoom.value / 100; x.filter = filt.value; x.drawImage(img, size / 2 - img.width * base / 2 + ox * k, size / 2 - img.height * base / 2 + oy * k, img.width * base, img.height * base); x.filter = 'none'; }
    x.restore(); if (rw > 0) { x.lineWidth = rw; const g = x.createLinearGradient(0, 0, size, size); g.addColorStop(0, ringC.value); g.addColorStop(1, grad.input.checked ? ringC2.value : ringC.value); x.strokeStyle = g; x.beginPath(); if (shape.value === 'circle') x.arc(size / 2, size / 2, size / 2 - rw / 2, 0, Math.PI * 2); else if (shape.value === 'rounded') x.roundRect(rw / 2, rw / 2, size - rw, size - rw, size * .18); else x.rect(rw / 2, rw / 2, size - rw, size - rw); x.stroke(); } }
  const draw = () => paint(cv, S);
  let drag = null; cv.addEventListener('pointerdown', e => { drag = [e.clientX - ox * 320 / S, e.clientY - oy * 320 / S]; cv.setPointerCapture(e.pointerId); }); cv.addEventListener('pointermove', e => { if (!drag) return; ox = (e.clientX - drag[0]) * S / 320; oy = (e.clientY - drag[1]) * S / 320; draw(); }); cv.addEventListener('pointerup', () => drag = null);
  cv.addEventListener('wheel', e => { e.preventDefault(); zoom.value = Math.max(100, Math.min(400, zoom.value - Math.sign(e.deltaY) * 10)); draw(); }, { passive: false });
  const ctrl = h('div', { class: 'stack' }, h('div', { class: 'row' }, zoom, field('Shape', shape), field('Filter', filt)), h('div', { class: 'row' }, useBg, field('Background', bg), ring, field('Ring', ringC), grad, field('Ring end', ringC2)),
    h('div', { class: 'row' }, field('Size', outSize), btn('Download PNG', async () => { const n = +outSize.value; const [c] = makeCanvas(n, n); paint(c, n); download(await encode(c, 'png'), 'profile-picture.png'); }, 'primary'), btn('Reset position', () => { ox = oy = 0; zoom.value = 100; draw(); })));
  ctrl.addEventListener('input', draw); ctrl.addEventListener('change', draw);
  const take = async ([f]) => { const c = await opened(f); if (!c) return; img = c; ox = oy = 0; draw(); };
  root.append(fileZone({ accept: 'image/*', label: 'Choose a photo', onFiles: take }), h('div', { class: 'cols' }, h('div', { class: 'stack' }, cv, h('div', { class: 'note' }, 'Drag to move the photo, scroll to zoom.')), ctrl));
  if (ctx.files?.[0]) take(ctx.files); else draw();
}

// ---------- Text helpers ----------
const graphemes = s => { try { return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].length; } catch (e) { return [...s].length; } };
const URL_RE = /https?:\/\/[^\s]+/g;
// X counts every link as 23 and most CJK and emoji as 2.
export function xLength(s) { let n = 0; const noUrls = s.replace(URL_RE, () => { n += 23; return ''; }); for (const ch of noUrls) { const c = ch.codePointAt(0); n += (c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037)) ? 1 : 2; } return n; }
const LIMITS = [['X / Twitter', 280, 'x'], ['X Premium', 25000, 'x'], ['Threads', 500], ['Bluesky', 300], ['Mastodon', 500], ['Instagram caption', 2200], ['Facebook post', 63206], ['LinkedIn post', 3000], ['LinkedIn headline', 220], ['TikTok caption', 4000], ['YouTube title', 100], ['YouTube description', 5000], ['Pinterest description', 500], ['SMS (one message)', 160]];
function counter(root) {
  const src = textarea({ placeholder: 'Write or paste your post' }); src.style.minHeight = '160px'; const out = h('div');
  const run = () => { const s = src.value; const g = graphemes(s); const tags = (s.match(/#[\p{L}\p{N}_]+/gu) || []).length; const ments = (s.match(/@\w+/g) || []).length; const words = (s.trim().match(/\S+/g) || []).length; const links = (s.match(URL_RE) || []).length;
    out.replaceChildren(statGrid([['Characters', g], ['Words', words], ['Hashtags', tags], ['Mentions', ments], ['Links', links], ['Lines', s ? s.split('\n').length : 0]]),
      table(['Platform', 'Limit', 'Used', 'Left'], LIMITS.map(([n, lim, how]) => { const used = how === 'x' ? xLength(s) : g; const left = lim - used; return [n, lim.toLocaleString(), used.toLocaleString(), h('b', { class: left < 0 ? 'loss' : 'gain' }, left.toLocaleString())]; })),
      tags > 30 ? h('div', { class: 'err' }, 'Instagram allows at most 30 hashtags.') : '', h('div', { class: 'note' }, 'X counts each link as 23 characters and most emoji and CJK characters as 2. Emoji count as one character elsewhere.')); };
  src.addEventListener('input', debounce(run, 80)); root.append(field('Post', src), out); run();
}
const BLANK = '⠀';
function caption(root) {
  const src = textarea({ value: 'New post!\n\n\nHere is what we made this week   \n- fresh bread\n- new website\n\nThanks for reading #bakery #smallbusiness' }); src.style.minHeight = '160px';
  const keepBlank = check('Keep blank lines (Instagram)', true); const bullets = select([['', 'Leave list markers'], ['•', '• dots'], ['→', '→ arrows'], ['✅', '✅ ticks'], ['▪️', '▪️ squares']], '•');
  const tagsEnd = check('Move hashtags to the end', true); const sep = select([['dots', 'Dots between text and hashtags'], ['blank', 'One blank line'], ['none', 'Nothing']], 'dots'); const trimSp = check('Tidy spaces', true); const collapse = check('At most one blank line in a row', true);
  const out = textarea({ readonly: true }); out.style.minHeight = '160px';
  const run = () => { let s = src.value.replace(/\r/g, ''); let tags = [];
    if (tagsEnd.input.checked) { s = s.replace(/(^|\s)(#[\p{L}\p{N}_]+)/gu, (m, a, t) => { tags.push(t); return a; }); }
    let ls = s.split('\n'); if (trimSp.input.checked) ls = ls.map(l => l.replace(/[ \t]+/g, ' ').trim());
    if (bullets.value) ls = ls.map(l => l.replace(/^([-*•]|\d+[.)])\s+/, bullets.value + ' '));
    if (collapse.input.checked) ls = ls.filter((l, i) => !(l === '' && ls[i - 1] === ''));
    while (ls.length && ls.at(-1) === '') ls.pop(); while (ls.length && ls[0] === '') ls.shift();
    if (tags.length) { tags = [...new Set(tags)]; if (sep.value === 'dots') ls.push('', '.', '.', '.'); else if (sep.value === 'blank') ls.push(''); ls.push(tags.join(' ')); }
    if (keepBlank.input.checked) ls = ls.map(l => l === '' || l === '.' && sep.value === 'dots' ? (l === '' ? BLANK : l) : l);
    out.value = ls.join('\n'); };
  const ctrl = h('div', { class: 'row' }, keepBlank, field('List markers', bullets), tagsEnd, field('Before hashtags', sep), trimSp, collapse); ctrl.addEventListener('change', run); src.addEventListener('input', debounce(run, 80));
  root.append(field('Caption', src), ctrl, field('Formatted', out), h('div', { class: 'row' }, btn('Copy', () => copy(out.value), 'primary')), h('div', { class: 'note' }, 'Blank lines are filled with an invisible character (U+2800) so Instagram keeps your spacing.')); run();
}
function linebreak(root) {
  const src = textarea({ placeholder: 'Paste text with the line breaks you want to keep' }); src.style.minHeight = '160px'; const out = textarea({ readonly: true }); out.style.minHeight = '160px';
  const how = select([['braille', 'Invisible character on blank lines (U+2800)'], ['dot', 'A dot on blank lines'], ['nbsp', 'Non-breaking space on blank lines'], ['end', 'Invisible character at every line end']], 'braille'); const trimEnd = check('Remove spaces at line ends', true);
  const run = () => { let ls = src.value.replace(/\r/g, '').split('\n'); if (trimEnd.input.checked) ls = ls.map(l => l.replace(/[ \t]+$/, '')); const fill = { braille: BLANK, dot: '.', nbsp: ' ' }[how.value];
    out.value = how.value === 'end' ? ls.map(l => l + '⁣').join('\n') : ls.map(l => l.trim() === '' ? fill : l).join('\n'); };
  src.addEventListener('input', debounce(run, 80)); [how, trimEnd.input].forEach(x => x.addEventListener('change', run));
  root.append(field('Text', src), h('div', { class: 'row' }, field('Method', how), trimEnd), field('Ready to paste', out), h('div', { class: 'row' }, btn('Copy', () => copy(out.value), 'primary')), h('div', { class: 'note' }, 'Instagram, TikTok and some other apps drop empty lines. These invisible characters keep them.'));
}
function hashtag(root) {
  const src = textarea({ value: 'small business, handmade jewelry, gift ideas\nSydney markets\n#weekend' }); src.style.minHeight = '120px';
  const kase = select([['camel', '#CamelCase'], ['lower', '#lowercase'], ['keep', 'Keep as typed']], 'camel'); const sepS = select([[' ', 'Spaces'], ['\n', 'One per line'], [', ', 'Commas']], ' ');
  const max = num(30, { min: 1, max: 100, style: { width: '80px' } }); const dedupe = check('Remove duplicates', true); const sort = check('Sort A–Z', false); const out = textarea({ readonly: true }); const info = h('div', { class: 'note' });
  const run = () => { let items = src.value.split(/[,\n;]+|(?=#)/).map(s => s.trim().replace(/^#+/, '')).filter(Boolean);
    let tags = items.map(s => { const parts = s.normalize('NFC').split(/[^\p{L}\p{N}_]+/u).filter(Boolean); if (!parts.length) return null; const body = kase.value === 'camel' ? parts.map(p => p[0].toUpperCase() + p.slice(1)).join('') : kase.value === 'lower' ? parts.join('').toLowerCase() : parts.join(''); return /^\d+$/.test(body) ? null : '#' + body; }).filter(Boolean);
    if (dedupe.input.checked) { const seen = new Set(); tags = tags.filter(t => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); } if (sort.input.checked) tags.sort((a, b) => a.localeCompare(b));
    const n = tags.length; tags = tags.slice(0, +max.value || 30); out.value = tags.join(sepS.value); info.textContent = `${tags.length} hashtags${n > tags.length ? ` (${n - tags.length} over your limit left out)` : ''}. Tags made only of numbers are skipped, since they do not work as hashtags.`; };
  src.addEventListener('input', debounce(run, 80)); [kase, sepS, max, dedupe.input, sort.input].forEach(x => x.addEventListener('change', run));
  root.append(field('Words or phrases', src, 'Separate with commas or new lines'), h('div', { class: 'row' }, field('Style', kase), field('Separate with', sepS), field('Most to keep', max), dedupe, sort), field('Hashtags', out), info, h('div', { class: 'row' }, btn('Copy', () => copy(out.value), 'primary'))); run();
}
export function splitThread(text, limit, { numbering = 'end', measure = graphemes } = {}) {
  const tag = (p, i, n) => numbering === 'none' || n === 1 ? p : numbering === 'start' ? `${i + 1}/${n} ${p}` : numbering === 'emoji' ? `${p} 🧵${i + 1}/${n}` : `${p} ${i + 1}/${n}`;
  const split = room => { const posts = []; let cur = ''; const push = () => { if (cur.trim()) posts.push(cur.trim()); cur = ''; };
    // A word too long for one post is cut into pieces that fit.
    const pieces = w => { if (measure(w) <= room) return [w]; const out = []; let part = ''; for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(w)) { if (part && measure(part + segment) > room) { out.push(part); part = ''; } part += segment; } if (part) out.push(part); return out; };
    // Prefer to break at paragraph, then sentence, then word.
    for (const para of text.replace(/\r/g, '').split(/\n{2,}/)) {
      // A sentence ends at . ! ? or … followed by a space, so dots inside links and numbers stay put.
      for (const s of para.split(/(?<=[.!?…]["')\]]*)\s+/).map(x => x.trim()).filter(Boolean)) {
        if (measure((cur ? cur + ' ' : '') + s) <= room) { cur = cur ? (cur.endsWith('\n') ? cur : cur + ' ') + s : s; continue; } push();
        if (measure(s) <= room) { cur = s; continue; }
        for (const w of s.split(/\s+/).flatMap(pieces)) { if (cur && measure(cur + ' ' + w) > room) push(); cur = cur ? cur + ' ' + w : w; } }
      if (cur && measure(cur + '\n\n') <= room) cur += '\n\n'; else push();
    }
    push(); return posts; };
  // Leave room for the numbering, and allow more if the thread runs to more posts than first guessed.
  let posts = split(limit); if (numbering === 'none' || posts.length === 1) return posts;
  for (let n = posts.length, k = 0; k < 4; k++) { const reserve = measure(tag('', n - 1, n)); posts = split(Math.max(1, limit - reserve)); if (posts.length <= n) break; n = posts.length; }
  const n = posts.length; return posts.map((p, i) => tag(p, i, n));
}
function thread(root) {
  const src = textarea({ placeholder: 'Paste your long text. It is split at paragraphs and sentences where possible.' }); src.style.minHeight = '180px';
  const plat = select([['280x', 'X / Twitter (280)'], ['500', 'Threads (500)'], ['300', 'Bluesky (300)'], ['500m', 'Mastodon (500)'], ['3000', 'LinkedIn comments (3000)'], ['custom', 'Custom']], '280x'); const lim = num(280, { min: 20, max: 10000, style: { width: '90px' } });
  const numb = select([['end', 'Number at the end (1/5)'], ['start', 'Number at the start'], ['emoji', 'With a thread emoji'], ['none', 'No numbers']], 'end'); const out = h('div');
  let last = '';
  const run = () => { const limit = plat.value === 'custom' ? +lim.value || 280 : parseInt(plat.value); const measure = plat.value === '280x' ? xLength : graphemes;
    // Leaving the limit box also fires change: redrawing then would swallow the click that moved the focus, so redraw only when something changed.
    const key = JSON.stringify([src.value, limit, plat.value, numb.value]); if (key === last) return; last = key; if (!src.value.trim()) return out.replaceChildren(); const posts = splitThread(src.value, limit, { numbering: numb.value, measure });
    out.replaceChildren(h('div', { class: 'note' }, `${posts.length} posts`), ...posts.map((p, i) => h('div', { class: 'panel stack' }, h('div', { class: 'row center' }, h('b', null, `Post ${i + 1}`), h('span', { class: measure(p) > limit ? 'loss' : 'note' }, `${measure(p)} / ${limit}`), btn('Copy', () => copy(p), 'small')), h('div', { style: { whiteSpace: 'pre-wrap' } }, p))),
      h('div', { class: 'row' }, btn('Copy all', () => copy(posts.join('\n\n---\n\n'))))); };
  src.addEventListener('input', debounce(run, 150)); [plat, lim, numb].forEach(x => x.addEventListener('change', run)); lim.addEventListener('input', debounce(run, 150));
  root.append(field('Text', src), h('div', { class: 'row' }, field('Platform', plat), field('Custom limit', lim), field('Numbering', numb)), out);
}
