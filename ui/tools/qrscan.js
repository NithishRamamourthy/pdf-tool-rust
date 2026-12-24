// Read QR codes from images, pasted screenshots or the camera (jsQR).
import { h, fileZone, lib, loadImg, makeCanvas, btn, err, copy, toast, escapeHTML } from '../assets/js/ui.js';

function decodeCanvas(jsQR, c, x) { const d = x.getImageData(0, 0, c.width, c.height); return jsQR(d.data, d.width, d.height, { inversionAttempts: 'attemptBoth' }); }
export async function scanImage(img) {
  const jsQR = await lib.jsqr();
  for (const max of [1600, 1000, 600, 2400]) { const s = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height)); const [c, x] = makeCanvas((img.naturalWidth || img.width) * s, (img.naturalHeight || img.height) * s); x.drawImage(img, 0, 0, c.width, c.height); const r = decodeCanvas(jsQR, c, x); if (r) return r; }
  return null;
}
function describe(t) {
  if (/^WIFI:/i.test(t)) { const g = k => (t.match(new RegExp(`[;:]${k}:((?:\\\\.|[^;])*)`)) || [])[1]?.replace(/\\(.)/g, '$1'); return [['Kind', 'Wi-Fi network'], ['Network', g('S')], ['Security', g('T')], ['Password', g('P')]]; }
  if (/^BEGIN:VCARD/i.test(t)) return [['Kind', 'Contact card'], ...t.split(/\r?\n/).filter(l => /^(FN|TEL|EMAIL|ORG|URL)/i.test(l)).map(l => [l.split(':')[0].split(';')[0], l.slice(l.indexOf(':') + 1)])];
  if (/^https?:\/\//i.test(t)) return [['Kind', 'Web link'], ['Address', t]];
  if (/^mailto:/i.test(t)) return [['Kind', 'Email']];
  if (/^(SMSTO|sms):/i.test(t)) return [['Kind', 'Text message']];
  if (/^geo:/i.test(t)) return [['Kind', 'Location']];
  return [['Kind', 'Text']];
}
export default function mount(root, ctx) {
  const out = h('div', { class: 'stack' }); const prev = h('div');
  const show = (r, src) => {
    if (!r) return out.replaceChildren(err('No QR code found. Try a sharper or closer picture, or crop to the code.'));
    const isUrl = /^https?:\/\//i.test(r.data);
    out.replaceChildren(h('div', { class: 'kv' }, describe(r.data).flatMap(([k, v]) => [h('div', null, k), h('div', null, v || '—')])),
      h('pre', { class: 'out-pre' }, r.data), h('div', { class: 'row' }, btn('Copy text', () => copy(r.data), 'primary'),
        isUrl ? h('span', { class: 'note' }, 'Links are shown, not opened. Check the address before you visit it.') : null));
  };
  const run = async f => { try { const img = await loadImg(URL.createObjectURL(f)); prev.replaceChildren(h('img', { class: 'preview', src: img.src, style: { maxHeight: '260px' } })); show(await scanImage(img)); } catch (e) { out.replaceChildren(err(e)); } };
  let stream, raf;
  const video = h('video', { playsinline: true, muted: true, class: 'preview', style: { maxHeight: '320px' }, hidden: true });
  const stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; cancelAnimationFrame(raf); video.hidden = true; camBtn.textContent = 'Use camera'; };
  const camBtn = btn('Use camera', async () => {
    if (stream) return stop();
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch (e) { return out.replaceChildren(err('The camera could not be opened: ' + e.message)); }
    video.srcObject = stream; video.hidden = false; await video.play(); camBtn.textContent = 'Stop camera'; const jsQR = await lib.jsqr();
    const loop = () => { if (!stream || !root.isConnected) return stop(); const [c, x] = makeCanvas(video.videoWidth, video.videoHeight); x.drawImage(video, 0, 0); const r = c.width ? decodeCanvas(jsQR, c, x) : null; if (r) { show(r); toast('QR code found'); stop(); return; } raf = requestAnimationFrame(loop); };
    loop();
  });
  root.append(fileZone({ accept: 'image/*', label: 'Choose a picture with a QR code', sub: 'Or paste a screenshot', onFiles: fs => run(fs[0]) }), h('div', { class: 'row' }, camBtn), video, h('div', { class: 'cols' }, prev, out));
  if (ctx.files?.[0]) run(ctx.files[0]);
}
