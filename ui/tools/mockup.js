// Screenshot studio and device mockups: put a screenshot in a browser, window, phone or laptop frame on a background.
import { h, btn, fileZone, makeCanvas, debounce, download, copy, toast } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { fileToCanvas, encode, EXT } from '../assets/js/imgio.js';

const BGS = { sunset: ['#ff7e5f', '#feb47b'], ocean: ['#2193b0', '#6dd5ed'], grape: ['#7f00ff', '#e100ff'], mint: ['#43e97b', '#38f9d7'], slate: ['#334155', '#0f172a'], peach: ['#ffecd2', '#fcb69f'], sky: ['#a1c4fd', '#c2e9fb'], candy: ['#f093fb', '#f5576c'], night: ['#141e30', '#243b55'] };
function rr(x, X, Y, w, hh, r) { x.beginPath(); x.roundRect(X, Y, w, hh, r); }

// Draw the framed screenshot; returns a canvas of just the device/window (transparent around it).
export function frame(img, s) {
  const W = img.width, H = img.height, u = Math.max(W, H) / 100; const R = s.radius * u / 10;
  if (s.frame === 'none') { const [o, x] = makeCanvas(W, H); rr(x, 0, 0, W, H, R); x.clip(); x.drawImage(img, 0, 0); return o; }
  if (s.frame === 'mac' || s.frame === 'browser' || s.frame === 'windows') {
    const bar = Math.round(Math.max(28, W * .045)); const [o, x] = makeCanvas(W, H + bar); const dark = s.theme === 'dark'; const r = Math.max(R, bar * .35);
    rr(x, 0, 0, W, H + bar, r); x.clip(); x.fillStyle = dark ? '#2b2d31' : '#ececec'; x.fillRect(0, 0, W, bar); x.drawImage(img, 0, bar);
    if (s.frame === 'windows') { x.fillStyle = dark ? '#e6e6e6' : '#222'; x.font = `${bar * .38}px 'Segoe UI', system-ui, sans-serif`; x.textBaseline = 'middle'; x.fillText(s.title || '', bar * .5, bar / 2); const bw = bar * 1.4; ['—', '☐', '✕'].forEach((g, i) => { x.textAlign = 'center'; x.fillText(g, W - bw * (2.5 - i), bar / 2); }); x.textAlign = 'left'; }
    else { const cr = bar * .17; ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { x.fillStyle = c; x.beginPath(); x.arc(bar * .55 + i * cr * 3.2, bar / 2, cr, 0, Math.PI * 2); x.fill(); });
      if (s.frame === 'browser') { const L = bar * 2.6, bw = Math.min(W * .6, W - L * 2); x.fillStyle = dark ? '#1e1f22' : '#fff'; rr(x, (W - bw) / 2, bar * .2, bw, bar * .6, bar * .3); x.fill(); x.fillStyle = dark ? '#bbb' : '#555'; x.font = `${bar * .3}px system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('🔒 ' + (s.url || ''), W / 2, bar / 2); x.textAlign = 'left'; }
      else if (s.title) { x.fillStyle = dark ? '#ddd' : '#333'; x.font = `600 ${bar * .36}px system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s.title, W / 2, bar / 2); x.textAlign = 'left'; } }
    return o;
  }
  if (s.frame === 'phone') { const b = Math.round(W * .045); const r = W * .14; const [o, x] = makeCanvas(W + b * 2, H + b * 2); x.fillStyle = s.device; rr(x, 0, 0, o.width, o.height, r); x.fill(); x.strokeStyle = 'rgba(255,255,255,.18)'; x.lineWidth = Math.max(1, b * .12); rr(x, b * .2, b * .2, o.width - b * .4, o.height - b * .4, r * .95); x.stroke(); x.save(); rr(x, b, b, W, H, r - b); x.clip(); x.drawImage(img, b, b); x.restore(); x.fillStyle = '#000'; rr(x, o.width / 2 - W * .14, b + W * .025, W * .28, W * .075, W * .04); x.fill(); return o; }
  if (s.frame === 'laptop') { const b = Math.round(W * .03); const lidW = W + b * 2, lidH = H + b * 2.4; const baseH = Math.round(lidW * .045), baseW = Math.round(lidW * 1.16); const [o, x] = makeCanvas(baseW, lidH + baseH); const ox = (baseW - lidW) / 2;
    x.fillStyle = '#111'; rr(x, ox, 0, lidW, lidH, b * 1.2); x.fill(); x.drawImage(img, ox + b, b * 1.2); const g = x.createLinearGradient(0, lidH, 0, lidH + baseH); g.addColorStop(0, s.device === '#111111' ? '#d1d5db' : s.device); g.addColorStop(1, '#6b7280'); x.fillStyle = g; rr(x, 0, lidH, baseW, baseH, [0, 0, baseH, baseH]); x.fill(); x.fillStyle = 'rgba(0,0,0,.25)'; rr(x, baseW / 2 - baseW * .08, lidH, baseW * .16, baseH * .35, [0, 0, baseH * .3, baseH * .3]); x.fill(); return o; }
}
export function compose(img, s) {
  const f = frame(img, s); const pad = Math.round(Math.max(f.width, f.height) * s.pad / 100); let W = f.width + pad * 2, H = f.height + pad * 2;
  if (s.aspect !== 'auto') { const [a, b] = s.aspect.split(':').map(Number); const r = a / b; if (W / H > r) H = Math.round(W / r); else W = Math.round(H * r); }
  const [o, x] = makeCanvas(W, H);
  if (s.bgType !== 'none') { if (s.bgType === 'solid') x.fillStyle = s.bg1; else { const [c1, c2] = s.bgType === 'custom' ? [s.bg1, s.bg2] : BGS[s.bgType]; const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, c1); g.addColorStop(1, c2); x.fillStyle = g; } rr(x, 0, 0, W, H, s.outer); x.fill(); }
  const fx = (W - f.width) / 2, fy = (H - f.height) / 2; const d = s.shadow;
  if (d) { x.save(); x.shadowColor = `rgba(0,0,0,${.15 + d / 200})`; x.shadowBlur = Math.max(f.width, f.height) * d / 600; x.shadowOffsetY = Math.max(f.width, f.height) * d / 2000; x.drawImage(f, fx, fy); x.restore(); } else x.drawImage(f, fx, fy);
  if (s.tilt) { const [t, tx] = makeCanvas(W, H); tx.drawImage(o, 0, 0); x.clearRect(0, 0, W, H); x.save(); x.translate(W / 2, H / 2); x.rotate(s.tilt * Math.PI / 180); x.drawImage(t, -W / 2, -H / 2); x.restore(); }
  return o;
}

export default function mount(root, ctx) {
  const def = ctx.cfg.frame || 'none'; const studio = !ctx.cfg.frame; let img = null; const s = {};
  const spec = [studio ? { key: 'frame', type: 'select', label: 'Frame', options: [['none', 'No frame'], ['mac', 'macOS window'], ['windows', 'Windows window'], ['browser', 'Browser'], ['phone', 'Phone'], ['laptop', 'Laptop']], value: 'mac' } : null,
    ['mac', 'browser', 'windows'].includes(def) || studio ? { key: 'theme', type: 'seg', options: [['light', 'Light'], ['dark', 'Dark']], value: 'light' } : null,
    def === 'browser' || studio ? { key: 'url', label: 'Address bar text', value: 'example.com' } : null, ['mac', 'windows'].includes(def) || studio ? { key: 'title', label: 'Window title', value: '' } : null,
    ['phone', 'laptop'].includes(def) || studio ? { key: 'device', type: 'color', label: 'Device colour', value: '#111111' } : null,
    { key: 'bgType', type: 'select', label: 'Background', options: [['sunset', 'Sunset'], ['ocean', 'Ocean'], ['grape', 'Grape'], ['mint', 'Mint'], ['sky', 'Sky'], ['peach', 'Peach'], ['candy', 'Candy'], ['night', 'Night'], ['slate', 'Slate'], ['solid', 'Solid colour'], ['custom', 'Custom gradient'], ['none', 'Transparent']], value: studio ? 'grape' : 'sky' },
    { key: 'bg1', type: 'color', label: 'Colour 1', value: '#6366f1' }, { key: 'bg2', type: 'color', label: 'Colour 2', value: '#ec4899' },
    { key: 'pad', type: 'range', label: 'Padding', min: 0, max: 40, value: 10, unit: '%' }, { key: 'radius', type: 'range', label: 'Screenshot corners', min: 0, max: 40, value: 8 }, { key: 'shadow', type: 'range', label: 'Shadow', min: 0, max: 100, value: 50 }, { key: 'outer', type: 'range', label: 'Outer corners', min: 0, max: 80, value: 0, unit: 'px' }, { key: 'tilt', type: 'range', label: 'Tilt', min: -15, max: 15, value: 0, unit: '°' },
    { key: 'aspect', type: 'select', label: 'Canvas shape', options: [['auto', 'Fit the screenshot'], ['16:9', '16:9'], ['4:3', '4:3'], ['1:1', '1:1 Square'], ['4:5', '4:5 Portrait'], ['9:16', '9:16 Story'], ['1.91:1', 'Link preview']], value: 'auto' }, { key: 'scale', type: 'select', label: 'Export', options: [['1', '1×'], ['2', '2×']], value: '1' }, { key: 'fmt', type: 'select', label: 'Format', options: [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']], value: 'png' }].filter(Boolean);
  const prev = h('div', { class: 'gen-prev checker', style: { minHeight: '260px', padding: '12px' } }, h('div', { class: 'note' }, 'Add a screenshot, or paste one with Ctrl+V.')); let out = null;
  const draw = debounce(() => { if (!img) return; s.frame = s.frame || def; out = compose(img, s); out.style.cssText = 'max-width:100%;max-height:580px'; prev.replaceChildren(out); ctl.querySelectorAll('[data-key="bg1"],[data-key="bg2"]').forEach(n => n.style.display = (s.bgType === 'custom' || (s.bgType === 'solid' && n.dataset.key === 'bg1')) ? '' : 'none'); }, 60);
  const ctl = controls(spec, s, draw);
  const getOut = () => { if (+s.scale === 2 && img) { const [b, bx] = makeCanvas(img.width * 2, img.height * 2); bx.imageSmoothingQuality = 'high'; bx.drawImage(img, 0, 0, b.width, b.height); return compose(b, s); } return out; };
  const save = async () => { if (!img) return; download(await encode(getOut(), s.fmt, .92), `mockup.${EXT[s.fmt]}`); };
  const toClip = async () => { if (!img) return; try { const b = await encode(getOut(), 'png'); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); toast('Copied the image'); } catch { toast('The picture could not be copied here', 'bad'); } };
  const zone = fileZone({ accept: 'image/*', label: 'Choose a screenshot', onFiles: async ([f]) => { try { img = await fileToCanvas(f, { minPx: 1200 }); } catch (e) { return toast(e.message, 'bad'); } draw(); } });
  root.append(zone, ctl, prev, h('div', { class: 'row' }, btn('Save image', save, 'primary'), btn('Copy image', toClip))); draw();
  if (ctx.files?.length) zone.take(ctx.files);
}
