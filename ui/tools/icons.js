// Image to ICO (cfg.mode 'ico') and app icon sets for iOS, Android, Windows, macOS and web apps (cfg.mode 'app').
import { h, btn, makeCanvas, download, zipBlob, toast, fileTool, toBlob, fileZone } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { fileToCanvas } from '../assets/js/imgio.js';
import { makeIco } from './favicon.js';

export function square(src, size, { pad = 0, bg = null, radius = 0, fit = 'contain' } = {}) {
  const [c, x] = makeCanvas(size, size); if (radius) { x.beginPath(); x.roundRect(0, 0, size, size, size * radius / 100); x.clip(); } if (bg) { x.fillStyle = bg; x.fillRect(0, 0, size, size); }
  const inner = size * (1 - pad / 50); const k = fit === 'cover' ? Math.max(inner / src.width, inner / src.height) : Math.min(inner / src.width, inner / src.height); const w = src.width * k, hh = src.height * k; x.imageSmoothingQuality = 'high';
  // step down in halves for crisp small icons
  let cur = src; while (cur.width / 2 > w * 1.2) { const [t, tx] = makeCanvas(Math.round(cur.width / 2), Math.round(cur.height / 2)); tx.imageSmoothingQuality = 'high'; tx.drawImage(cur, 0, 0, t.width, t.height); cur = t; }
  x.drawImage(cur, (size - w) / 2, (size - hh) / 2, w, hh); return c;
}

export const SETS = {
  ios: { label: 'iPhone and iPad', items: [[1024, 'ios/AppIcon-1024.png'], [180, 'ios/AppIcon-60@3x.png'], [120, 'ios/AppIcon-60@2x.png'], [167, 'ios/AppIcon-83.5@2x.png'], [152, 'ios/AppIcon-76@2x.png'], [76, 'ios/AppIcon-76.png'], [87, 'ios/AppIcon-29@3x.png'], [58, 'ios/AppIcon-29@2x.png'], [80, 'ios/AppIcon-40@2x.png'], [120, 'ios/AppIcon-40@3x.png'], [40, 'ios/AppIcon-20@2x.png'], [60, 'ios/AppIcon-20@3x.png']], opaque: true },
  android: { label: 'Android', items: [[48, 'android/mipmap-mdpi/ic_launcher.png'], [72, 'android/mipmap-hdpi/ic_launcher.png'], [96, 'android/mipmap-xhdpi/ic_launcher.png'], [144, 'android/mipmap-xxhdpi/ic_launcher.png'], [192, 'android/mipmap-xxxhdpi/ic_launcher.png'], [512, 'android/play-store-512.png']], round: true },
  pwa: { label: 'Web app (PWA)', items: [[192, 'web/icon-192.png'], [512, 'web/icon-512.png'], [180, 'web/apple-touch-icon.png'], [32, 'web/favicon-32.png'], [16, 'web/favicon-16.png']] },
  windows: { label: 'Windows', items: [[44, 'windows/Square44x44Logo.png'], [71, 'windows/SmallTile.png'], [150, 'windows/Square150x150Logo.png'], [310, 'windows/LargeTile.png'], [50, 'windows/StoreLogo.png']], ico: [16, 24, 32, 48, 64, 128, 256] },
  macos: { label: 'macOS', items: [[16, 'macos/icon_16x16.png'], [32, 'macos/icon_16x16@2x.png'], [32, 'macos/icon_32x32.png'], [64, 'macos/icon_32x32@2x.png'], [128, 'macos/icon_128x128.png'], [256, 'macos/icon_128x128@2x.png'], [256, 'macos/icon_256x256.png'], [512, 'macos/icon_256x256@2x.png'], [512, 'macos/icon_512x512.png'], [1024, 'macos/icon_512x512@2x.png']], mac: true },
};
const iosContents = () => JSON.stringify({ images: SETS.ios.items.slice(1).map(([s, n]) => { const m = n.match(/AppIcon-([\d.]+)(?:@(\d)x)?/); return { size: `${m[1]}x${m[1]}`, scale: (m[2] || 1) + 'x', filename: n.split('/')[1], idiom: /76|83\.5/.test(m[1]) ? 'ipad' : 'iphone' }; }).concat([{ size: '1024x1024', idiom: 'ios-marketing', scale: '1x', filename: 'AppIcon-1024.png' }]), info: { version: 1, author: 'offgrid' } }, null, 2);

function icoMode(root, ctx) {
  const s = {}; const ctl = controls([{ key: 'sizes', type: 'select', label: 'Sizes inside', options: [['16,32,48', '16, 32, 48 (favicon)'], ['16,24,32,48,64,128,256', 'All, up to 256 (Windows app)'], ['256', '256 only'], ['32', '32 only']], value: '16,32,48' }, { key: 'fit', type: 'select', label: 'Non-square images', options: [['contain', 'Fit inside (transparent edges)'], ['cover', 'Crop to fill']], value: 'contain' }], s);
  fileTool(root, ctx, { accept: 'image/*', multiple: true, label: 'Choose images', controls: ctl, runLabel: 'Make ICO', zipName: 'icons.zip', async process(f) { const c = await fileToCanvas(f); const blob = await makeIco(s.sizes.split(',').map(n => square(c, +n, { fit: s.fit }))); return { name: f.name.replace(/\.[^.]+$/, '') + '.ico', blob }; } });
}

function appMode(root, ctx) {
  let img = null; const s = {}; const prev = h('div', { class: 'row', style: { alignItems: 'flex-end', gap: '18px', flexWrap: 'wrap' } });
  const ctl = controls([{ key: 'ios', type: 'check', label: 'iPhone and iPad', value: true }, { key: 'android', type: 'check', label: 'Android', value: true }, { key: 'pwa', type: 'check', label: 'Web app', value: true }, { key: 'windows', type: 'check', label: 'Windows', value: false }, { key: 'macos', type: 'check', label: 'macOS', value: false }, { type: 'break' }, { key: 'pad', type: 'range', label: 'Padding', min: 0, max: 25, value: 8, unit: '%' }, { key: 'bg', type: 'color', label: 'Background', value: '#ffffff' }, { key: 'transparent', type: 'check', label: 'Transparent background where allowed', value: false }], s, () => draw());
  const draw = () => { if (!img) return prev.replaceChildren(h('div', { class: 'note' }, 'Add a square image, ideally 1024 × 1024 or larger.')); const bg = s.transparent ? null : s.bg;
    prev.replaceChildren(...[['iOS', square(img, 120, { pad: s.pad, bg: s.bg, radius: 22.5 })], ['Android', (() => { const c = square(img, 120, { pad: s.pad + 4, bg: s.bg }); const [o, x] = makeCanvas(120, 120); x.beginPath(); x.arc(60, 60, 60, 0, Math.PI * 2); x.clip(); x.drawImage(c, 0, 0); return o; })()], ['macOS', (() => { const [o, x] = makeCanvas(120, 120); x.drawImage(square(img, 100, { pad: s.pad, bg: s.bg, radius: 22 }), 10, 10); return o; })()], ['Web', square(img, 64, { pad: s.pad, bg })], ['Tab', square(img, 32, { pad: 0, bg })]].map(([l, c]) => h('div', { style: { textAlign: 'center' } }, c, h('div', { class: 'note' }, l)))); };
  const zone = fileZone({ accept: 'image/*', label: 'Choose your icon image', sub: 'A square image of 1024 × 1024 or more works best.', onFiles: async ([f]) => { img = await fileToCanvas(f); if (img.width < 512) toast('This image is small, so the large icons will look soft.', 'bad'); draw(); } });
  const make = async () => { if (!img) return toast('Add an image first.', 'bad'); const ent = []; for (const k of Object.keys(SETS)) { if (!s[k]) continue; const set = SETS[k];
      for (const [sz, n] of set.items) ent.push({ name: n, data: await toBlob(square(img, sz, { pad: s.pad, bg: set.opaque || !s.transparent ? s.bg : null, radius: 0 })) });
      if (k === 'ios') ent.push({ name: 'ios/Contents.json', data: iosContents() }); if (set.ico) ent.push({ name: 'windows/app.ico', data: await makeIco(set.ico.map(z => square(img, z, { pad: s.pad, bg: s.transparent ? null : s.bg }))) });
      if (k === 'android') { for (const [sz, n] of set.items.slice(0, 5)) { const c = square(img, sz, { pad: s.pad + 4, bg: s.bg }); const [o, x] = makeCanvas(sz, sz); x.beginPath(); x.arc(sz / 2, sz / 2, sz / 2, 0, Math.PI * 2); x.clip(); x.drawImage(c, 0, 0); ent.push({ name: n.replace('ic_launcher', 'ic_launcher_round'), data: await toBlob(o) }); } }
      if (k === 'pwa') ent.push({ name: 'web/manifest-icons.json', data: JSON.stringify({ icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] }, null, 2) }); }
    if (!ent.length) return toast('Tick at least one platform.', 'bad'); ent.push({ name: 'README.txt', data: 'iOS: drag the ios folder contents into Assets.xcassets/AppIcon.appiconset.\nAndroid: copy the mipmap folders into app/src/main/res.\nmacOS: run  iconutil -c icns macos  after renaming the folder to icon.iconset.\nWeb: add the icons listed in manifest-icons.json to your web manifest.\n' }); download(await zipBlob(ent), 'app-icons.zip'); };
  root.append(zone, ctl, prev, h('div', { class: 'row' }, btn('Download icon set (ZIP)', make, 'primary'))); draw();
  if (ctx.files?.length) fileToCanvas(ctx.files[0]).then(c => { img = c; draw(); });
}
export default function mount(root, ctx) { return (ctx.cfg.mode === 'app' ? appMode : icoMode)(root, ctx); }
