// Webcam photo booth: live preview, mirror, filters, timer, burst; photos stay on this computer.
import { h, btn, field, makeCanvas, download, zipBlob, toast, err } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { encode } from '../assets/js/imgio.js';

const FILTERS = [['none', 'None'], ['grayscale(1)', 'Black and white'], ['sepia(.9)', 'Sepia'], ['saturate(1.8) contrast(1.1)', 'Vivid'], ['contrast(1.3) brightness(.9)', 'Dramatic'], ['hue-rotate(180deg)', 'Hue flip'], ['invert(1)', 'Invert'], ['blur(3px)', 'Soft'], ['sepia(.4) saturate(1.4) hue-rotate(-15deg)', 'Warm'], ['saturate(.6) hue-rotate(15deg) brightness(1.05)', 'Cool fade']];

export default function mount(root, ctx) {
  const s = {}; let stream = null; const shots = []; const video = h('video', { autoplay: true, playsinline: true, muted: true, style: { width: '100%', maxHeight: '60vh', borderRadius: '14px', background: '#000' } });
  const count = h('div', { style: { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: '96px', fontWeight: 800, color: '#fff', textShadow: '0 4px 20px rgba(0,0,0,.6)', pointerEvents: 'none' } }); const flash = h('div', { style: { position: 'absolute', inset: 0, background: '#fff', opacity: 0, transition: 'opacity .3s', pointerEvents: 'none', borderRadius: '14px' } });
  const stage = h('div', { style: { position: 'relative' } }, video, count, flash); const gal = h('div', { class: 'fx-gal' }); const msg = h('div');
  const camSel = h('select'); const ctl = controls([{ key: 'filter', type: 'select', label: 'Filter', options: FILTERS, value: 'none' }, { key: 'mirror', type: 'check', label: 'Mirror', value: true }, { key: 'timer', type: 'select', label: 'Timer', options: [['0', 'None'], ['3', '3 seconds'], ['5', '5 seconds'], ['10', '10 seconds']], value: '0' }, { key: 'burst', type: 'select', label: 'Photos per press', options: [['1', '1'], ['3', '3'], ['4', '4 (strip)']], value: '1' }, { key: 'fmt', type: 'select', label: 'Format', options: [['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']], value: 'jpeg' }], s, () => style());
  const style = () => { video.style.filter = s.filter === 'none' ? '' : s.filter; video.style.transform = s.mirror ? 'scaleX(-1)' : ''; };
  async function start(id) { stop(); try { stream = await navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id } } : { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); video.srcObject = stream; msg.replaceChildren();
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); camSel.replaceChildren(...devs.map((d, i) => h('option', { value: d.deviceId }, d.label || `Camera ${i + 1}`))); const cur = stream.getVideoTracks()[0]?.getSettings().deviceId; if (cur) camSel.value = cur; }
    catch (e) { msg.replaceChildren(err(e.name === 'NotAllowedError' ? 'The app was not allowed to use the camera. Allow camera access for desktop apps in Windows Settings, then press Start camera again.' : e.name === 'NotFoundError' ? 'No camera was found.' : 'The camera could not be started: ' + e.message)); } }
  function stop() { stream?.getTracks().forEach(t => t.stop()); stream = null; }
  camSel.onchange = () => start(camSel.value);
  const grab = () => { const W = video.videoWidth, H = video.videoHeight; const [c, x] = makeCanvas(W, H); if (s.filter !== 'none') x.filter = s.filter; if (s.mirror) { x.translate(W, 0); x.scale(-1, 1); } x.drawImage(video, 0, 0, W, H); return c; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function shoot() { if (!stream) return toast('Start the camera first.', 'bad'); for (let n = +s.timer; n > 0; n--) { count.textContent = n; await wait(1000); } count.textContent = ''; const set = [];
    for (let i = 0; i < +s.burst; i++) { if (i) await wait(700); flash.style.opacity = .8; setTimeout(() => flash.style.opacity = 0, 120); set.push(grab()); }
    if (+s.burst === 4) { const w = 600, hh = Math.round(w * set[0].height / set[0].width), p = 24; const [c, x] = makeCanvas(w + p * 2, (hh + p) * 4 + p + 60); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); set.forEach((f, i) => x.drawImage(f, p, p + i * (hh + p), w, hh)); x.fillStyle = '#333'; x.font = '600 22px system-ui'; x.textAlign = 'center'; x.fillText(new Date().toLocaleDateString(), c.width / 2, c.height - 30); set.push(c); }
    for (const c of set) add(c); }
  function add(c) { const i = shots.length + 1; shots.push(c); const k = 130 / c.width; const [t, tx] = makeCanvas(130, c.height * k); tx.drawImage(c, 0, 0, t.width, t.height); gal.prepend(h('div', { class: 'fx-tile' }, t, h('div', { class: 'row', style: { justifyContent: 'center', gap: '4px' } }, btn('Save', async () => download(await encode(c, s.fmt, .92), `photo-${i}.${s.fmt === 'jpeg' ? 'jpg' : s.fmt}`), 'small')))); }
  const all = async () => { if (!shots.length) return toast('Take a photo first.', 'bad'); const ent = []; for (let i = 0; i < shots.length; i++) ent.push({ name: `photo-${i + 1}.${s.fmt === 'jpeg' ? 'jpg' : s.fmt}`, data: await encode(shots[i], s.fmt, .92) }); download(await zipBlob(ent), 'webcam-photos.zip'); };
  const keys = e => { if (!stage.isConnected) { stop(); return document.removeEventListener('keydown', keys); } if (e.code === 'Space' && !/input|textarea|select|button/i.test(document.activeElement?.tagName)) { e.preventDefault(); shoot(); } }; document.addEventListener('keydown', keys);
  const watch = setInterval(() => { if (!stage.isConnected) { stop(); clearInterval(watch); } }, 1000);
  root.append(h('div', { class: 'row' }, btn('Start camera', () => start(), 'primary'), btn('Stop', stop, 'ghost'), field('Camera', camSel)), msg, ctl, stage, h('div', { class: 'row' }, btn('Take photo', shoot, 'primary'), btn('Download all (ZIP)', all)), h('div', { class: 'note' }, 'Press the space bar to take a photo. Nothing is uploaded: photos stay on this computer.'), gal); style();
}
