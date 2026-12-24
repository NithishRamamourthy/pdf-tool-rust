// Recorders: screen, webcam and voice. MediaRecorder records on the screen, then Rust tidies and converts the file. Nothing leaves the computer.
import { h, btn, field, select, check, err, toast, download, fmtBytes } from '../assets/js/ui.js';
import { editAudio } from './audio.js';
import { ffrun, job } from '../assets/js/ffmpeg.js';

const pickType = (kinds) => kinds.find(t => window.MediaRecorder?.isTypeSupported?.(t)) || '';
const VIDEO_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4;codecs=avc1,mp4a', 'video/mp4'];
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
const denied = (e, what) => e.name === 'NotAllowedError' ? `Offgrid was not allowed to use the ${what}. Allow it and try again. On Windows, also look in Settings, Privacy & security.` : e.name === 'NotFoundError' ? `No ${what} was found.` : `The ${what} could not be started: ${e.message}`;

function meter() { const bar = h('i', { style: { width: '0%', transition: 'width .08s' } }); const el = h('div', { class: 'bar', style: { height: '10px', maxWidth: '320px' } }, bar); let ac, raf;
  el.attach = stream => { el.detach(); if (!stream.getAudioTracks().length) return; ac = new AudioContext(); const an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an); const d = new Float32Array(an.fftSize);
    const tick = () => { an.getFloatTimeDomainData(d); let p = 0; for (const v of d) p = Math.max(p, Math.abs(v)); bar.style.width = Math.min(100, p * 100) + '%'; bar.style.background = p > .95 ? 'var(--bad)' : ''; raf = requestAnimationFrame(tick); }; tick(); };
  el.detach = () => { cancelAnimationFrame(raf); ac?.close(); ac = null; bar.style.width = '0%'; }; return el; }

// Generic recorder UI around a function that returns a MediaStream.
function recorderUI(root, { getStream, types, kind, label, options = [], note, after }) {
  let fps = 30, stream = null, rec = null, chunks = [], t0 = 0, timer = 0, paused = 0, pausedAt = 0; const time = h('span', { class: 'mono big-out', style: { fontSize: '28px' } }, '0:00');
  const live = kind === 'audio' ? null : h('video', { autoplay: true, muted: true, playsinline: true, style: { width: '100%', maxHeight: '50vh', background: '#000', borderRadius: '12px' } });
  const lv = meter(); const msg = h('div'); const out = h('div', { class: 'stack' });
  const startB = btn('Start recording', async () => {
    msg.replaceChildren(); try { stream = await getStream(); } catch (e) { return msg.replaceChildren(err(e.message?.startsWith('The ') || e.message?.startsWith('No ') ? e.message : denied(e, kind === 'screen' ? 'screen' : kind === 'audio' ? 'microphone' : 'camera'))); }
    if (live) live.srcObject = stream; lv.attach(stream); chunks = []; fps = Math.max(5, Math.min(60, Math.round(stream.getVideoTracks()[0]?.getSettings().frameRate || 30))); const type = pickType(types);
    try { rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 5e6 } : {}); } catch (e) { return msg.replaceChildren(err('Recording could not start: ' + e.message)); }
    rec.ondataavailable = e => e.data.size && chunks.push(e.data); rec.onstop = finish;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => rec?.state !== 'inactive' && rec.stop());
    rec.start(1000); t0 = performance.now(); paused = 0; timer = setInterval(() => time.textContent = clock((performance.now() - t0 - paused - (rec.state === 'paused' ? performance.now() - pausedAt : 0)) / 1000), 250); set(true);
  }, 'primary');
  const pauseB = btn('Pause', () => { if (rec.state === 'recording') { rec.pause(); pausedAt = performance.now(); pauseB.textContent = 'Resume'; } else { rec.resume(); paused += performance.now() - pausedAt; pauseB.textContent = 'Pause'; } });
  const stopB = btn('Stop', () => rec?.state !== 'inactive' && rec.stop(), 'danger');
  const set = on => { startB.disabled = on; pauseB.disabled = !on; stopB.disabled = !on; pauseB.textContent = 'Pause'; }; set(false);
  async function finish() { clearInterval(timer); lv.detach(); stream?.getTracks().forEach(t => t.stop()); if (live) live.srcObject = null; set(false);
    const raw = new Blob(chunks, { type: rec.mimeType || chunks[0]?.type || (kind === 'audio' ? 'audio/webm' : 'video/webm') }); chunks = []; if (!raw.size) return msg.replaceChildren(err('Nothing was recorded.')); const ext = /mp4/.test(raw.type) ? (kind === 'audio' ? 'm4a' : 'mp4') : /ogg/.test(raw.type) ? 'ogg' : 'webm'; const name = `${label}-${stamp()}.${ext}`; const length = time.textContent;
    // The recorder leaves out the length, so players can't jump around in the file. Rewriting it (no quality is lost) puts that right.
    const work = job(root, 'Getting the recording ready…'); msg.replaceChildren(work.el); let blob = raw; try { const b = await ffrun(['-i', 'in.' + ext, '-c', 'copy', ...(/mp4|m4a/.test(ext) ? ['-movflags', '+faststart'] : []), 'out.' + ext], { ['in.' + ext]: raw }, 'out.' + ext, { signal: work.opts.signal }); if (b?.size) blob = new Blob([b], { type: raw.type }); } catch (e) { console.warn(e.message); } work.end(); msg.replaceChildren(); const url = URL.createObjectURL(blob);
    const media = kind === 'audio' ? h('audio', { controls: true, src: url, style: { width: '100%' } }) : h('video', { controls: true, src: url, style: { maxWidth: '100%', maxHeight: '50vh' } });
    const row = h('div', { class: 'row center' }, btn(`Download .${ext}`, () => download(blob, name), 'primary'), h('span', { class: 'note' }, `${length} · ${fmtBytes(blob.size)}`));
    const item = h('div', { class: 'panel stack' }, media, row); out.prepend(item); after && after(blob, row, name, fps); }
  const watch = setInterval(() => { if (!root.isConnected) { clearInterval(watch); if (rec?.state !== 'inactive') try { rec.stop(); } catch (e) { } stream?.getTracks().forEach(t => t.stop()); } }, 1000);
  if (!window.MediaRecorder) return root.append(err('Recording is not available on this computer. Update Microsoft Edge WebView2 and try again.'));
  root.append(h('div', { class: 'row' }, ...options), h('div', { class: 'row center' }, startB, pauseB, stopB, time, lv), msg, live || '', h('div', { class: 'note' }, note + ' Recordings stay on this screen until you save them.'), out);
}

// A button that converts the recording and saves the result, with progress and Cancel.
function saveAs(label, row, name, ext, make) { const at = h('div'); const b = btn(label, async () => { const work = job(row, 'Converting…'); b.disabled = true; at.replaceChildren(work.el); try { await download(await make(work.opts), name.replace(/\.\w+$/, '.' + ext())); } catch (e) { if (e.code !== 'cancelled') toast(e.message, 'bad'); } work.end(); at.replaceChildren(); b.disabled = false; }); row.append(b, at); }
function mp4Button(blob, row, name, fps) { if (/mp4/.test(blob.type)) return;
  saveAs('Save as MP4', row, name, () => 'mp4', opts => ffrun(['-i', 'in.webm', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-r', String(fps), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', 'out.mp4'], { 'in.webm': blob }, 'out.mp4', opts)); }

const MODES = {
  screen(root) {
    const sys = check('Include system sound', true), mic = check('Include my microphone', false), fps = select([['30', '30 fps'], ['60', '60 fps'], ['15', '15 fps']], '30');
    if (!navigator.mediaDevices?.getDisplayMedia) return root.append(err('Screen recording is not available on this computer. Update Microsoft Edge WebView2 and try again.'));
    recorderUI(root, { kind: 'screen', label: 'screen-recording', types: VIDEO_TYPES, options: [field('Frame rate', fps), sys, mic], note: 'Choose a window or the whole screen when asked. Stop sharing or press Stop to finish.', after: mp4Button,
      getStream: async () => { const d = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: +fps.value }, audio: sys.input.checked }); if (!mic.input.checked) return d;
        let m; try { m = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } }); } catch (e) { toast('The microphone could not be used, so only the screen is recorded.', 'bad'); return d; }
        const ac = new AudioContext(); const dest = ac.createMediaStreamDestination(); if (d.getAudioTracks().length) ac.createMediaStreamSource(d).connect(dest); ac.createMediaStreamSource(m).connect(dest);
        const s = new MediaStream([...d.getVideoTracks(), ...dest.stream.getAudioTracks()]); const stopAll = () => { d.getTracks().concat(m.getTracks()).forEach(t => t.stop()); ac.close(); }; s.getTracks().forEach(t => { const o = t.stop.bind(t); t.stop = () => { o(); stopAll(); }; }); d.getVideoTracks()[0].addEventListener('ended', () => s.getVideoTracks()[0].dispatchEvent(new Event('ended'))); return s; } });
  },
  webcam(root) {
    const res = select([['1280x720', '720p'], ['1920x1080', '1080p'], ['640x480', '480p']], '1280x720'); const mic = check('Record sound', true); const mirror = check('Mirror preview', true);
    recorderUI(root, { kind: 'webcam', label: 'webcam-video', types: VIDEO_TYPES, options: [field('Resolution', res), mic, mirror], note: 'You may be asked to allow the camera.', after: mp4Button,
      getStream: async () => { const [w, hh] = res.value.split('x').map(Number); const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: w }, height: { ideal: hh } }, audio: mic.input.checked }); const v = root.querySelector('video'); if (v) v.style.transform = mirror.input.checked ? 'scaleX(-1)' : ''; return s; } });
  },
  voice(root) {
    const ec = check('Reduce echo and noise', true); const fmt = select([['wav', 'WAV'], ['mp3', 'MP3'], ['ogg', 'OGG'], ['m4a', 'M4A']], 'mp3');
    recorderUI(root, { kind: 'audio', label: 'voice-recording', types: AUDIO_TYPES, options: [ec, field('Save as', fmt)], note: 'You may be asked to allow the microphone. The bar shows your level; red means too loud.',
      getStream: () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: ec.input.checked, noiseSuppression: ec.input.checked, autoGainControl: ec.input.checked } }),
      after: (blob, row, name) => { const to = fmt.value; saveAs('Save as ' + to.toUpperCase(), row, name, () => to, async opts => (await editAudio({ mode: 'convert', format: to, kbps: 192 }, [new File([blob], name, { type: blob.type })], opts)).blob); } });
  },
};
export default function mount(root, ctx) { return MODES[ctx.cfg.mode || 'voice'](root, ctx); }
