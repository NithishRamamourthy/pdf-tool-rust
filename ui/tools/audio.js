// Audio tools: inspect, waveform, spectrogram, edit and convert, plus signal generators. Rust reads, changes and saves the sound; the screen draws and plays it.
import { h, field, btn, select, check, num, range, input, statGrid, err, fileZone, fileRow, download, toast, fmtBytes, baseName, makeCanvas, toBlob, debounce } from '../assets/js/ui.js';
import { call } from '../assets/js/native.js';
import { job, CUT_SHORT } from '../assets/js/ffmpeg.js';

let AC; const actx = () => AC ||= new AudioContext();
const fmtT = s => { if (!isFinite(s)) return '—'; const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`; };
const db = v => v > 0 ? (20 * Math.log10(v)).toFixed(1) + ' dB' : '−∞ dB';
const ACCEPT = 'audio/*,video/*,.mp3,.wav,.ogg,.oga,.m4a,.flac,.aac,.opus,.wma,.aiff,.aif,.webm,.mkv';
const chName = n => n === 1 ? 'mono' : n === 2 ? 'stereo' : n + ' channels';

const FORMATS = [['wav', 'WAV (lossless)'], ['mp3', 'MP3'], ['ogg', 'OGG Vorbis'], ['opus', 'Opus'], ['flac', 'FLAC (lossless)'], ['m4a', 'M4A (AAC)']];
const fmtSel = (v = 'wav') => select(FORMATS, v);
// An outline from Rust: the lowest and highest sample of each short stretch, per channel.
const outline = async (meta, blob) => ({ ...meta, from: meta.from || 0, data: new Int16Array(await blob.arrayBuffer()) });
/** Length, levels and outline of a sound file (or of the sound in a video). */
export async function readAudio(f, opts) { const { meta, files } = await call('media.audio_info', {}, [f], opts); return outline(meta, files[0].blob); }
/** Change and save sound: { mode, format, kbps, ... } as listed in crates/media/src/audio.rs. Resolves to { blob, info }. */
export async function editAudio(params, files, opts) { const r = await call('media.audio_edit', params, files, opts); return { blob: r.files[0].blob, info: await outline(r.meta, r.files[1].blob) }; }
/** Make a sound (crates/media/src/gen.rs) and save it as WAV. */
export async function saveSound(params, name) { try { const r = await call('media.audio_make', params); await download(r.files[0].blob, name); } catch (e) { toast(e.message, 'bad'); } }

function drawWave(c, w, { from = 0, to = w.duration, sel, cursor, color = '#f2b33d' } = {}) {
  const x = c.getContext('2d'); const W = c.width, H = c.height; const cs = getComputedStyle(document.documentElement);
  x.fillStyle = cs.getPropertyValue('--bg2') || '#111'; x.fillRect(0, 0, W, H);
  if (sel) { x.fillStyle = 'rgba(242,179,61,.18)'; const a = (sel[0] - from) / (to - from) * W, b = (sel[1] - from) / (to - from) * W; x.fillRect(a, 0, b - a, H); }
  const lane = H / w.channels; const per = w.per / w.rate; const s0 = (from - w.from) / per, step = (to - from) / per / W; x.fillStyle = color;
  for (let k = 0; k < w.channels; k++) { const mid = lane * k + lane / 2, base = k * w.buckets * 2;
    for (let px = 0; px < W; px++) { let mn = 32767, mx = -32768; const a = Math.max(0, Math.floor(s0 + px * step)), b = Math.min(w.buckets, Math.max(a + 1, Math.floor(s0 + (px + 1) * step))); for (let i = a; i < b; i++) { const lo = w.data[base + i * 2], hi = w.data[base + i * 2 + 1]; if (lo < mn) mn = lo; if (hi > mx) mx = hi; } if (mx < mn) continue; x.fillRect(px, mid - mx / 32767 * lane / 2 * .95, 1, Math.max(1, (mx - mn) / 32767 * lane / 2 * .95)); } }
  x.fillStyle = cs.getPropertyValue('--muted') || '#888'; x.font = '11px system-ui'; for (let i = 0; i <= 8; i++) { const t = from + (to - from) * i / 8; x.fillText(fmtT(t), i / 8 * W + 3, H - 4); }
  if (cursor != null) { x.fillStyle = '#fff'; x.fillRect((cursor - from) / (to - from) * W, 0, 1.5, H); }
}
// Play a file. Kinds the window can't play (WMA, AIFF and so on) get a playable copy made by Rust, once.
function playable(f, el = h('audio', { controls: true, style: { width: '100%' } })) {
  let tried = false; el.onerror = async () => { if (tried) return; tried = true; try { const { blob } = await editAudio({ mode: 'convert', format: 'opus' }, [f]); const again = el.wanted; el.src = URL.createObjectURL(blob); if (again) again(); } catch (e) { console.warn(e.message); } };
  el.src = URL.createObjectURL(f); return el;
}
// Plays a file (or part of it) and reports the position.
function player(getFile, onPos) { let el = null, f = null, raf = 0; const stop = () => { if (el) { el.wanted = null; el.pause(); } cancelAnimationFrame(raf); onPos(null); };
  const play = (from = 0, to) => { stop(); const now = getFile(); if (!now) return; if (now !== f) { f = now; el = playable(f, new Audio()); }
    const go = () => { el.currentTime = from; el.play().catch(() => { }); }; el.wanted = go; el.onended = stop; go(); const tick = () => { if (to != null && el.currentTime >= to) return stop(); if (!c0()) return stop(); onPos(Math.max(from, el.currentTime)); raf = requestAnimationFrame(tick); }; tick(); };
  let c0 = () => true; return { play, stop, while: fn => { c0 = fn; } }; }

// Standard layout: choose a file, set options, process, preview and download. params() gives the edit for Rust.
function audioTool(root, ctx, { options = [], params, label = 'Apply', multi = false, note, outName = 'edited', showWave = true, onLoad, done }) {
  let files = [], buf = null, turn = 0; const info = h('div'); const out = h('div'); const fmt = fmtSel(); const kbps = select([['128', '128 kbps'], ['192', '192 kbps'], ['256', '256 kbps'], ['320', '320 kbps']], '192');
  const wave = h('canvas', { width: 1000, height: 120, style: { width: '100%', height: '120px', borderRadius: '9px' } }); wave.hidden = true;
  const go = btn(label, async () => { if (!files.length) return toast('Choose a file first.', 'bad'); if (!buf) return toast('The file has not been read yet.', 'bad'); const work = job(root); go.disabled = true; out.replaceChildren(work.el);
    try { const ext = fmt.value; const name = files[0].name; const { blob, info: res } = await editAudio({ ...params(), format: ext, kbps: +kbps.value }, files, work.opts); const url = URL.createObjectURL(blob);
      const c = h('canvas', { width: 1000, height: 100, style: { width: '100%', height: '100px', borderRadius: '9px' } }); drawWave(c, res);
      out.replaceChildren(c, h('audio', { controls: true, src: url, style: { width: '100%' } }), h('div', { class: 'row center' }, btn(`Download .${ext}`, () => download(blob, `${baseName(name)}-${outName}.${ext}`), 'primary'), h('span', { class: 'note' }, `${fmtT(res.duration)} · ${chName(res.channels)} · ${res.rate} Hz · ${fmtBytes(blob.size)}`)), res.short ? h('div', { class: 'note' }, CUT_SHORT) : ''); done && done(res);
    } catch (e) { out.replaceChildren(e.code === 'cancelled' ? h('div', { class: 'note' }, 'Cancelled.') : err(e)); } work.end(); go.disabled = false; }, 'primary');
  const load = async fs => { const me = ++turn; const work = job(root, 'Reading audio…'); files = fs; buf = null; wave.hidden = true; out.replaceChildren(); info.replaceChildren(work.el);
    try { if (multi) { const bs = []; for (const f of fs) bs.push(await readAudio(f, work.opts)); if (me !== turn) return; buf = bs; info.replaceChildren(...fs.map((f, i) => fileRow(f, [h('span', { class: 'note' }, fmtT(bs[i].duration))]))); }
      else { const b = await readAudio(fs[0], work.opts); if (me !== turn) return; buf = b; info.replaceChildren(h('div', { class: 'note' }, `${fs[0].name} · ${fmtT(b.duration)} · ${chName(b.channels)} · ${b.rate} Hz`), b.short ? h('div', { class: 'note' }, 'This file is shorter than it says it should be, so it is probably damaged or was cut off.') : ''); if (showWave) { wave.hidden = false; drawWave(wave, b); } onLoad && onLoad(b); }
    } catch (e) { if (me === turn) { files = []; info.replaceChildren(e.code === 'cancelled' ? h('div', { class: 'note' }, 'Cancelled.') : err(e)); } } finally { work.end(); } };
  root.append(fileZone({ accept: ACCEPT, multiple: multi, label: multi ? 'Choose audio files' : 'Choose an audio file', onFiles: load }), info, wave,
    h('div', { class: 'row' }, ...options, field('Save as', fmt), field('MP3/AAC quality', kbps), go), out, note ? h('div', { class: 'note' }, note) : '');
  if (ctx.files?.length) load(ctx.files);
  return { get buf() { return buf; }, get file() { return files[0]; }, wave };
}
// Choose a file, read it with a progress row, then show something about it.
function reader(root, ctx, out, show) { let turn = 0; const run = async ([f]) => { const me = ++turn; const work = job(root, 'Reading audio…'); out.replaceChildren(work.el); try { const b = await readAudio(f, work.opts); if (me === turn) { out.replaceChildren(); await show(b, f); } } catch (e) { if (me === turn) out.replaceChildren(e.code === 'cancelled' ? h('div', { class: 'note' }, 'Cancelled.') : err(e)); } work.end(); };
  if (ctx.files?.[0]) queueMicrotask(() => run(ctx.files)); return fileZone({ accept: ACCEPT, label: 'Choose an audio file', onFiles: run }); }

// ---------- Modes ----------
const MODES = {
  inspect(root, ctx) {
    const out = h('div');
    root.append(reader(root, ctx, out, (b, f) => { const c = h('canvas', { width: 1000, height: 140, style: { width: '100%', height: '140px', borderRadius: '9px' } }); drawWave(c, b);
      out.replaceChildren(statGrid([['Duration', fmtT(b.duration)], ['Channels', b.channels === 1 ? 'Mono' : b.channels === 2 ? 'Stereo' : b.channels], ['Sample rate', b.rate + ' Hz'], ['File size', fmtBytes(f.size)], ['Average bitrate', Math.round(f.size * 8 / b.duration / 1000) + ' kbps'], ['Peak level', db(b.peak)], ['Loudness (RMS)', db(b.rms)], ['Clipped samples', b.clipped.toLocaleString()], ['Silence', Math.round(b.silence * 100) + '%'], ['DC offset', b.dc.toFixed(5)]]), c,
        playable(f), b.clipped > 10 ? h('div', { class: 'err' }, 'This audio clips (it hits full scale), which can sound distorted.') : '', b.short ? h('div', { class: 'note' }, 'This file is shorter than it says it should be, so it is probably damaged or was cut off.') : '', h('div', { class: 'note' }, `Measured from the file itself${b.codec ? ` (${b.codec.replace(/^pcm_.*/, 'pcm').toUpperCase()})` : ''}, at its own sample rate.`)); }), out);
  },
  waveform(root, ctx) {
    let b = null, fine = null, file = null, view = [0, 1], pos = null, ask = 0; const c = h('canvas', { width: 1400, height: 260, style: { width: '100%', height: '260px', borderRadius: '9px', cursor: 'crosshair' } }); const col = h('input', { type: 'color', value: '#f2b33d' }); const msg = h('div');
    // Zoomed in far enough, the outline of the whole file is too coarse, so that part is read again in full detail.
    const covers = w => w && view[0] >= w.from && view[1] <= w.from + w.duration + .001; const best = () => covers(fine) ? fine : b;
    const draw = () => b && drawWave(c, best(), { from: view[0], to: view[1], cursor: pos, color: col.value });
    const detail = debounce(async () => { if (!b || b.per === 1 || covers(fine) || (view[1] - view[0]) * b.rate / b.per > 1400 || !root.isConnected) return; const me = ++ask; const pad = view[1] - view[0]; const from = Math.max(0, view[0] - pad), to = Math.min(b.duration, view[1] + pad); try { const r = await call('media.audio_peaks', { from, to }, [file]); if (me === ask) { fine = await outline(r.meta, r.files[0].blob); draw(); } } catch (e) { } }, 250);
    const pl = player(() => file, p => { pos = p; draw(); }); pl.while(() => root.isConnected);
    c.addEventListener('wheel', e => { if (!b) return; e.preventDefault(); const r = c.getBoundingClientRect(); const t = view[0] + (e.clientX - r.left) / r.width * (view[1] - view[0]); const k = e.deltaY > 0 ? 1.25 : .8; let a = t - (t - view[0]) * k, z = t + (view[1] - t) * k; a = Math.max(0, a); z = Math.min(b.duration, z); if (z - a > .01) view = [a, z]; draw(); detail(); }, { passive: false });
    c.addEventListener('click', e => { if (!b) return; const r = c.getBoundingClientRect(); pl.play(view[0] + (e.clientX - r.left) / r.width * (view[1] - view[0])); });
    const bar = h('div', { class: 'row', hidden: true }, btn('Play', () => pl.play(view[0]), 'primary'), btn('Stop', () => pl.stop()), btn('Zoom out', () => { view = [0, b.duration]; draw(); }), field('Colour', col), btn('Save as PNG', async () => { const [cc] = makeCanvas(2400, 400); drawWave(cc, best(), { from: view[0], to: view[1], color: col.value }); download(await toBlob(cc), 'waveform.png'); }));
    col.addEventListener('input', draw);
    root.append(reader(root, ctx, msg, (x, f) => { pl.stop(); b = x; file = f; fine = null; view = [0, b.duration]; bar.hidden = false; draw(); }), msg, bar, c, h('div', { class: 'note' }, 'Scroll on the waveform to zoom, click to play from that point.'));
  },
  spectrogram(root, ctx) {
    const c = h('canvas', { width: 1200, height: 400, style: { width: '100%', borderRadius: '9px', background: '#000' } }); const size = select([['512', '512 (sharper in time)'], ['1024', '1024'], ['2048', '2048 (sharper in pitch)']], '1024'); const scale = select([['log', 'Log frequency'], ['lin', 'Linear frequency']], 'log'); const maxF = num(16000, { min: 1000, max: 24000, style: { width: '100px' } }); const msg = h('div'); let b = null, file = null, turn = 0;
    // Rust measures how loud every pitch is over time; the picture is drawn here, so changing the scale is instant.
    function draw() { if (!b) return; const W = c.width, H = c.height; const x = c.getContext('2d'); const img = x.createImageData(W, H); const sr = b.rate; const top = Math.min(+maxF.value || 16000, sr / 2); const colours = Array.from({ length: 256 }, (_, i) => heat(i / 255));
      for (let row = 0; row < H; row++) { const fr = scale.value === 'log' ? 20 * Math.pow(top / 20, (H - row) / H) : top * (H - row) / H; const bin = Math.min(b.bins - 1, Math.round(fr / sr * b.size)); for (let col = 0; col < W; col++) { const [r, g, bb] = colours[b.data[col * b.bins + bin]]; const o = (row * W + col) * 4; img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = bb; img.data[o + 3] = 255; } }
      x.putImageData(img, 0, 0); x.fillStyle = '#fff'; x.font = '12px system-ui'; for (const f of [100, 500, 1000, 2000, 5000, 10000, 20000].filter(f => f < top)) { const y = scale.value === 'log' ? H - Math.log(f / 20) / Math.log(top / 20) * H : H - f / top * H; x.fillText(f >= 1000 ? f / 1000 + ' kHz' : f + ' Hz', 4, y - 2); x.fillRect(0, y, 8, 1); } }
    const bar = h('div', { class: 'row', hidden: true }, field('Window', size), field('Scale', scale), field('Top frequency (Hz)', maxF), btn('Save as PNG', async () => download(await toBlob(c), 'spectrogram.png')));
    const measure = async () => { const me = ++turn; const work = job(root, 'Reading audio…'); msg.replaceChildren(work.el); try { const r = await call('media.audio_spectrogram', { size: +size.value, cols: c.width }, [file], work.opts); const data = new Uint8Array(await r.files[0].blob.arrayBuffer()); if (me === turn) { b = { ...r.meta, data }; msg.replaceChildren(); bar.hidden = false; draw(); } } catch (e) { if (me === turn) msg.replaceChildren(e.code === 'cancelled' ? h('div', { class: 'note' }, 'Cancelled.') : err(e)); } work.end(); };
    bar.addEventListener('change', e => e.target === size ? measure() : draw());
    const run = ([f]) => { file = f; measure(); };
    root.append(fileZone({ accept: ACCEPT, label: 'Choose an audio file', onFiles: run }), msg, bar, c, h('div', { class: 'note' }, 'Time runs left to right; brighter means louder at that pitch. The first channel is shown.')); if (ctx.files?.[0]) queueMicrotask(() => run(ctx.files));
  },
  trim(root, ctx) {
    let sel = [0, 0], pos = null; const a = num(0, { min: 0, step: .01, style: { width: '100px' } }), z = num(0, { min: 0, step: .01, style: { width: '100px' } });
    const fadeMs = num(10, { min: 0, max: 5000, style: { width: '80px' } }); const keep = select([['keep', 'Keep the selection'], ['cut', 'Cut the selection out']], 'keep');
    const t = audioTool(root, ctx, { options: [field('Start (s)', a), field('End (s)', z), field('Action', keep), field('Edge fade (ms)', fadeMs)], label: 'Trim', outName: 'trimmed', params: () => ({ mode: 'trim', start: +a.value || 0, end: +z.value || 0, keep: keep.value === 'keep', fade_ms: +fadeMs.value || 0 }),
      onLoad: b => { pl.stop(); a.value = 0; z.value = b.duration.toFixed(2); sel = [0, b.duration]; redraw(); } });
    const wave = t.wave; wave.style.cursor = 'crosshair'; let down = null; const tAt = e => { const r = wave.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * t.buf.duration; };
    const redraw = () => t.buf && drawWave(wave, t.buf, { sel, cursor: pos }); const pl = player(() => t.file, p => { pos = p; redraw(); }); pl.while(() => root.isConnected);
    wave.addEventListener('pointerdown', e => { if (!t.buf) return; down = tAt(e); sel = [down, down]; wave.setPointerCapture(e.pointerId); }); wave.addEventListener('pointermove', e => { if (down == null) return; const v = tAt(e); sel = [Math.min(down, v), Math.max(down, v)]; a.value = sel[0].toFixed(2); z.value = sel[1].toFixed(2); redraw(); }); wave.addEventListener('pointerup', () => { down = null; });
    [a, z].forEach(el => el.addEventListener('input', () => { sel = [+a.value || 0, +z.value || 0]; redraw(); }));
    root.insertBefore(h('div', { class: 'row' }, btn('Play selection', () => pl.play(sel[0], sel[1] > sel[0] ? sel[1] : undefined)), btn('Stop', () => pl.stop()), h('span', { class: 'note' }, 'Drag across the waveform to select.')), wave.nextSibling);
  },
  volume(root, ctx) { const g = range('Change', { min: -30, max: 30, value: 6, unit: ' dB' }); const lim = check('Prevent clipping', true); audioTool(root, ctx, { options: [g, lim], label: 'Change volume', outName: 'volume', params: () => ({ mode: 'volume', gain_db: g.value, limit: lim.input.checked }) }); },
  fade(root, ctx) { const fi = num(2, { min: 0, step: .1, style: { width: '80px' } }), fo = num(3, { min: 0, step: .1, style: { width: '80px' } }); const curve = select([['lin', 'Linear'], ['exp', 'Smooth (equal power)'], ['log', 'Fast start']], 'exp');
    audioTool(root, ctx, { options: [field('Fade in (s)', fi), field('Fade out (s)', fo), field('Curve', curve)], label: 'Apply fades', outName: 'faded', params: () => ({ mode: 'fade', fade_in: +fi.value || 0, fade_out: +fo.value || 0, curve: curve.value }) }); },
  speed(root, ctx) { const r = range('Speed', { min: 25, max: 400, value: 150, unit: '%' }); audioTool(root, ctx, { options: [r], label: 'Change speed', outName: 'speed', note: 'This changes speed and pitch together, like a record player. To keep the pitch, use Change Tempo.', params: () => ({ mode: 'speed', percent: r.value }) }); },
  tempo(root, ctx) { const r = range('Tempo', { min: 50, max: 200, value: 120, unit: '%' }); audioTool(root, ctx, { options: [r], label: 'Change tempo', outName: 'tempo', note: 'Speeds up or slows down without changing the pitch.', params: () => ({ mode: 'tempo', percent: r.value }) }); },
  pitch(root, ctx) { const st = range('Shift', { min: -12, max: 12, value: 3, unit: ' semitones' }); const cents = range('Fine tune', { min: -100, max: 100, value: 0, unit: ' cents' }); audioTool(root, ctx, { options: [st, cents], label: 'Shift pitch', outName: 'pitch', note: 'Changes the pitch while keeping the length the same.', params: () => ({ mode: 'pitch', semitones: st.value + cents.value / 100 }) }); },
  reverse(root, ctx) { audioTool(root, ctx, { label: 'Reverse', outName: 'reversed', params: () => ({ mode: 'reverse' }) }); },
  normalize(root, ctx) { const kind = select([['peak', 'Peak level'], ['rms', 'Average loudness (RMS)']], 'peak'); const target = num(-1, { min: -40, max: 0, step: .5, style: { width: '80px' } });
    audioTool(root, ctx, { options: [field('Match', kind), field('Target (dBFS)', target)], label: 'Normalize', outName: 'normalized', params: () => ({ mode: 'normalize', by: kind.value, target: Math.min(0, +target.value || 0) }), done: r => r.clipped && toast('The loudest parts were cut off at full scale. For cleaner sound, choose a lower target.') }); },
  silence(root, ctx) { const thr = range('Threshold', { min: -70, max: -20, value: -45, unit: ' dB' }); const minLen = num(.5, { min: .05, step: .05, style: { width: '80px' } }); const keepS = num(.15, { min: 0, step: .05, style: { width: '80px' } }); const info = h('span', { class: 'note' });
    audioTool(root, ctx, { options: [thr, field('Shortest gap to cut (s)', minLen), field('Pause to leave (s)', keepS), info], label: 'Remove silence', outName: 'nosilence', params: () => { info.textContent = ''; return { mode: 'silence', threshold: thr.value, shortest: +minLen.value || .05, leave: +keepS.value || 0 }; }, done: r => { info.textContent = `Removed ${r.removed.toFixed(1)} s in ${r.places} place${r.places === 1 ? '' : 's'}.`; } }); },
  channels(root, ctx) { const op = select([['mono', 'Stereo to mono (mix)'], ['stereo', 'Mono to stereo'], ['left', 'Keep left channel only'], ['right', 'Keep right channel only'], ['swap', 'Swap left and right']], 'mono');
    audioTool(root, ctx, { options: [field('Change', op)], label: 'Convert', outName: 'channels', params: () => ({ mode: 'channels', change: op.value }) }); },
  convert(root, ctx) { const rate = select([['', 'Keep sample rate'], ['44100', '44,100 Hz'], ['48000', '48,000 Hz'], ['22050', '22,050 Hz'], ['16000', '16,000 Hz (speech)'], ['8000', '8,000 Hz (phone)']], ''); const mono = check('Make mono');
    audioTool(root, ctx, { options: [field('Sample rate', rate), mono], label: 'Convert', outName: 'converted', params: () => ({ mode: 'convert', rate: +rate.value, mono: mono.input.checked }) }); },
  join(root, ctx) { const xf = num(0, { min: 0, max: 10, step: .1, style: { width: '80px' } }); const gap = num(0, { min: 0, max: 10, step: .1, style: { width: '80px' } });
    audioTool(root, ctx, { multi: true, showWave: false, options: [field('Crossfade (s)', xf), field('Silence between (s)', gap)], label: 'Join', outName: 'joined', note: 'Files are joined in the order chosen. All are converted to the first file’s sample rate and to stereo.', params: () => ({ mode: 'join', crossfade: +xf.value || 0, gap: +gap.value || 0 }) }); },
  // Generators
  sweep(root) { const f0 = num(20, { min: 1, max: 22000, style: { width: '90px' } }), f1 = num(20000, { min: 1, max: 22000, style: { width: '90px' } }), dur = num(10, { min: .5, max: 120, step: .5, style: { width: '80px' } }); const kind = select([['log', 'Logarithmic'], ['lin', 'Linear']], 'log'); const wave = select([['sine', 'Sine'], ['square', 'Square'], ['triangle', 'Triangle'], ['sawtooth', 'Sawtooth']], 'sine'); const vol = range('Volume', { min: 1, max: 100, value: 30, unit: '%' });
    const render = async () => { const sr = 44100, T = +dur.value; const oc = new OfflineAudioContext(1, Math.ceil(sr * T), sr); const o = oc.createOscillator(); o.type = wave.value; o.frequency.setValueAtTime(+f0.value, 0); kind.value === 'log' ? o.frequency.exponentialRampToValueAtTime(+f1.value, T) : o.frequency.linearRampToValueAtTime(+f1.value, T); const g = oc.createGain(); g.gain.value = vol.value / 100; o.connect(g).connect(oc.destination); o.start(); return oc.startRendering(); };
    let src; const stop = () => { try { src?.stop(); } catch (e) { } src = null; };
    root.append(h('div', { class: 'row' }, field('From (Hz)', f0), field('To (Hz)', f1), field('Length (s)', dur), field('Sweep', kind), field('Wave', wave), vol), h('div', { class: 'row' }, btn('Play', async () => { stop(); const b = await render(); actx().resume(); src = actx().createBufferSource(); src.buffer = b; src.connect(actx().destination); src.start(); }, 'primary'), btn('Stop', stop), btn('Download WAV', () => saveSound({ kind: 'sweep', freq: +f0.value, to: +f1.value, seconds: +dur.value, curve: kind.value, wave: wave.value, volume: vol.value / 100 }, `sweep-${f0.value}-${f1.value}hz.wav`))), h('div', { class: 'note' }, 'Use a sweep to test speakers, headphones and room resonance. Start quietly: high frequencies can be unpleasant.'));
  },
  binaural(root) { const base = num(200, { min: 40, max: 1000, style: { width: '90px' } }); const beat = num(10, { min: .5, max: 40, step: .5, style: { width: '80px' } }); const preset = select([['', 'Choose a preset'], ['2', 'Delta 2 Hz'], ['6', 'Theta 6 Hz'], ['10', 'Alpha 10 Hz'], ['18', 'Beta 18 Hz'], ['40', 'Gamma 40 Hz']], ''); const noiseMix = range('Pink noise', { min: 0, max: 100, value: 0, unit: '%' }); const vol = range('Volume', { min: 1, max: 100, value: 25, unit: '%' }); const mins = num(10, { min: 1, max: 120, style: { width: '80px' } });
    let nodes = null; const status = h('span', { class: 'note' }); let tmr;
    const stop = () => { if (nodes) nodes.forEach(n => { try { n.stop ? n.stop() : n.disconnect(); } catch (e) { } }); nodes = null; clearTimeout(tmr); status.textContent = ''; };
    const start = () => { stop(); const c = actx(); c.resume(); const m = c.createChannelMerger(2); const g = c.createGain(); g.gain.value = vol.value / 100; const l = c.createOscillator(), r = c.createOscillator(); l.frequency.value = +base.value; r.frequency.value = +base.value + +beat.value; l.connect(m, 0, 0); r.connect(m, 0, 1); m.connect(g).connect(c.destination); l.start(); r.start(); nodes = [l, r, g];
      if (noiseMix.value) { const nb = c.createBuffer(2, c.sampleRate * 4, c.sampleRate); for (let k = 0; k < 2; k++) { const d = nb.getChannelData(k); let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b0 = .99765 * b0 + w * .099046; b1 = .963 * b1 + w * .2965164; b2 = .57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * .1848) * .05; } } const ns = c.createBufferSource(); ns.buffer = nb; ns.loop = true; const ng = c.createGain(); ng.gain.value = noiseMix.value / 100; ns.connect(ng).connect(g); ns.start(); nodes.push(ns); }
      status.textContent = `Left ${base.value} Hz, right ${+base.value + +beat.value} Hz. Stops after ${mins.value} min.`; tmr = setTimeout(stop, +mins.value * 60000); };
    preset.addEventListener('change', () => { if (preset.value) beat.value = preset.value; if (nodes) start(); });
    root.append(h('div', { class: 'row' }, field('Base tone (Hz)', base), field('Beat (Hz)', beat), field('Preset', preset), noiseMix, vol, field('Timer (min)', mins)), h('div', { class: 'row center' }, btn('Play', start, 'primary'), btn('Stop', stop), btn('Download WAV (up to 10 min)', () => saveSound({ kind: 'binaural', freq: +base.value, beat: +beat.value, noise: noiseMix.value / 100, volume: vol.value / 100, seconds: Math.min(600, +mins.value * 60) }, `binaural-${beat.value}hz.wav`)), status),
      h('div', { class: 'note' }, 'Binaural beats need headphones: each ear gets a slightly different tone. Evidence for effects on focus or sleep is limited, so treat it as background sound.'));
  },
  dtmf(root) { const KEYS = { '1': [697, 1209], '2': [697, 1336], '3': [697, 1477], A: [697, 1633], '4': [770, 1209], '5': [770, 1336], '6': [770, 1477], B: [770, 1633], '7': [852, 1209], '8': [852, 1336], '9': [852, 1477], C: [852, 1633], '*': [941, 1209], '0': [941, 1336], '#': [941, 1477], D: [941, 1633] };
    const seq = input({ value: '0298765432', placeholder: 'Digits to dial' }); const tone = num(120, { min: 40, max: 1000, style: { width: '80px' } }), gap = num(80, { min: 20, max: 1000, style: { width: '80px' } });
    const render = async (keys) => { const sr = 44100, td = +tone.value / 1000, tg = +gap.value / 1000; const T = Math.max(.1, keys.length * (td + tg)); const oc = new OfflineAudioContext(1, Math.ceil(sr * T), sr); keys.forEach((k, i) => { const t0 = i * (td + tg); const g = oc.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.25, t0 + .004); g.gain.setValueAtTime(.25, t0 + td - .004); g.gain.linearRampToValueAtTime(0, t0 + td); g.connect(oc.destination); for (const f of KEYS[k]) { const o = oc.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t0); o.stop(t0 + td); } }); return oc.startRendering(); };
    const play = async keys => { const b = await render(keys); actx().resume(); const s = actx().createBufferSource(); s.buffer = b; s.connect(actx().destination); s.start(); };
    const pad = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, 64px)', gap: '8px' } }, ...Object.keys(KEYS).map(k => btn(k, () => { seq.value += k; play([k]); })));
    const keysOf = () => [...seq.value.toUpperCase()].filter(k => KEYS[k]);
    root.append(pad, h('div', { class: 'row' }, field('Sequence', seq), field('Tone (ms)', tone), field('Gap (ms)', gap), btn('Play sequence', () => play(keysOf()), 'primary'), btn('Clear', () => seq.value = ''), btn('Download WAV', () => { const k = keysOf(); if (!k.length) return toast('Type some digits first.', 'bad'); saveSound({ kind: 'dtmf', keys: k.join(''), tone_ms: +tone.value, gap_ms: +gap.value }, 'dtmf-' + k.join('').replace(/[*#]/g, 'x') + '.wav'); })),
      h('div', { class: 'note' }, 'Touch-tone (DTMF) sounds: each key is two tones played together.'));
  },
};
export default function mount(root, ctx) { return MODES[ctx.cfg.mode || 'inspect'](root, ctx); }

function heat(v) { const stops = [[0, 0, 0], [40, 10, 90], [160, 30, 120], [240, 100, 40], [255, 220, 120], [255, 255, 255]]; const p = v * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(p)), f = p - i; return stops[i].map((c, k) => Math.round(c + (stops[i + 1][k] - c) * f)); }
