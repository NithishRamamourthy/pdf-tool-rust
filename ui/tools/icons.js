// Image to ICO (cfg.mode 'ico') and app icon sets for iOS, Android, Windows, macOS and web apps (cfg.mode 'app').
import { h, btn, download, toast, fileTool, fileZone, err, spinner } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { fileToCanvas } from '../assets/js/imgio.js';
import { Pic, input, latest, ncall } from '../assets/js/imgnative.js';

// A drawing (SVG) is made big enough for the largest icon first.
const source = async f => { if (!/svg/.test(f.type) && !/\.svg$/i.test(f.name)) return input(f); return input(await fileToCanvas(f, { minPx: 1024 })); };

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
  fileTool(root, ctx, { accept: 'image/*', multiple: true, label: 'Choose images', controls: ctl, runLabel: 'Make ICO', zipName: 'icons.zip', async process(f) { const name = f.name.replace(/\.[^.]+$/, '') + '.ico'; const r = await ncall('img.icons', { files: [{ name, icons: s.sizes.split(',').map(n => ({ size: +n, fit: s.fit })) }] }, [await source(f)]); return { name, blob: r.files[0].blob }; } });
}

function appMode(root, ctx) {
  let img = null; const s = {}; const prev = h('div', { class: 'row', style: { alignItems: 'flex-end', gap: '18px', flexWrap: 'wrap' } });
  const ctl = controls([{ key: 'ios', type: 'check', label: 'iPhone and iPad', value: true }, { key: 'android', type: 'check', label: 'Android', value: true }, { key: 'pwa', type: 'check', label: 'Web app', value: true }, { key: 'windows', type: 'check', label: 'Windows', value: false }, { key: 'macos', type: 'check', label: 'macOS', value: false }, { type: 'break' }, { key: 'pad', type: 'range', label: 'Padding', min: 0, max: 25, value: 8, unit: '%' }, { key: 'bg', type: 'color', label: 'Background', value: '#ffffff' }, { key: 'transparent', type: 'check', label: 'Transparent background where allowed', value: false }], s, () => draw());
  const status = h('div'); const blobImg = b => { const u = URL.createObjectURL(b); return h('img', { src: u, onload: () => URL.revokeObjectURL(u) }); };
  const render = latest(async () => { const pic = img; const bg = s.transparent ? null : s.bg; const looks = [['iOS', { size: 120, pad: s.pad, bg: s.bg, radius: 22.5 }], ['Android', { size: 120, pad: s.pad + 4, bg: s.bg, circle: true }], ['macOS', { size: 100, pad: s.pad, bg: s.bg, radius: 22, outer: 120 }], ['Web', { size: 64, pad: s.pad, bg }], ['Tab', { size: 32, pad: 0, bg }]];
    const { files } = await ncall('img.icons', { id: pic.id, files: looks.map(([n, i]) => ({ name: n + '.png', icons: [i] })) }); if (pic === img) prev.replaceChildren(...looks.map(([l], i) => h('div', { style: { textAlign: 'center' } }, blobImg(files[i].blob), h('div', { class: 'note' }, l)))); });
  const draw = () => img ? render() : prev.replaceChildren(h('div', { class: 'note' }, 'Add a square image, ideally 1024 × 1024 or larger.'));
  const zone = fileZone({ accept: 'image/*', label: 'Choose your icon image', sub: 'A square image of 1024 × 1024 or more works best.', onFiles: async ([f]) => { try { const p = await Pic.open(await source(f)); img?.close(); img = p; status.replaceChildren(); } catch (e) { return status.replaceChildren(err(e)); } if (img.w < 512) toast('This image is small, so the large icons will look soft.', 'bad'); draw(); } });
  const make = async () => { if (!img) return toast('Add an image first.', 'bad'); const files = [], texts = []; for (const k of Object.keys(SETS)) { if (!s[k]) continue; const set = SETS[k];
      for (const [size, name] of set.items) files.push({ name, icons: [{ size, pad: s.pad, bg: set.opaque || !s.transparent ? s.bg : null }] });
      if (k === 'ios') texts.push({ name: 'ios/Contents.json', text: iosContents() }); if (set.ico) files.push({ name: 'windows/app.ico', icons: set.ico.map(size => ({ size, pad: s.pad, bg: s.transparent ? null : s.bg })) });
      if (k === 'android') for (const [size, n] of set.items.slice(0, 5)) files.push({ name: n.replace('ic_launcher', 'ic_launcher_round'), icons: [{ size, pad: s.pad + 4, bg: s.bg, circle: true }] });
      if (k === 'pwa') texts.push({ name: 'web/manifest-icons.json', text: JSON.stringify({ icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] }, null, 2) }); }
    if (!files.length) return toast('Tick at least one platform.', 'bad'); texts.push({ name: 'README.txt', text: 'iOS: drag the ios folder contents into Assets.xcassets/AppIcon.appiconset.\nAndroid: copy the mipmap folders into app/src/main/res.\nmacOS: run  iconutil -c icns macos  after renaming the folder to icon.iconset.\nWeb: add the icons listed in manifest-icons.json to your web manifest.\n' });
    status.replaceChildren(spinner('Making the icons…')); try { const r = await ncall('img.icons', { id: img.id, files, texts, zip: 'app-icons.zip' }); status.replaceChildren(); download(r.files[0].blob, 'app-icons.zip'); } catch (e) { status.replaceChildren(err(e)); } };
  root.append(zone, ctl, prev, h('div', { class: 'row' }, btn('Download icon set (ZIP)', make, 'primary')), status); draw();
  if (ctx.files?.length) zone.take(ctx.files);
}
export default function mount(root, ctx) { return (ctx.cfg.mode === 'app' ? appMode : icoMode)(root, ctx); }
