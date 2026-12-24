// Web Audio: tone generator, noise generator, metronome. cfg.mode: tone | noise | metronome
import { h, btn, field, select, range, num, download, check } from '../assets/js/ui.js';

let ac; const ctx = () => (ac ||= new AudioContext());
export function wavBlob(chans, rate) { const n = chans[0].length, c = chans.length, buf = new ArrayBuffer(44 + n * c * 2), v = new DataView(buf); const w = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * c * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true); v.setUint32(24, rate, true); v.setUint32(28, rate * c * 2, true); v.setUint16(32, c * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * c * 2, true);
  let o = 44; for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) { const s = Math.max(-1, Math.min(1, chans[k][i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; } return new Blob([buf], { type: 'audio/wav' }); }
export function noiseData(kind, n) { const d = new Float32Array(n); let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1;
    if (kind === 'white') d[i] = w * .5;
    else if (kind === 'pink') { b0 = .99886 * b0 + w * .0555179; b1 = .99332 * b1 + w * .0750759; b2 = .969 * b2 + w * .153852; b3 = .8665 * b3 + w * .3104856; b4 = .55 * b4 + w * .5329522; b5 = -.7616 * b5 - w * .016898; d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * .5362) * .11; b6 = w * .115926; }
    else { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; } }
  return d; }
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteOf = f => { const m = Math.round(12 * Math.log2(f / 440)) + 69; const cents = Math.round(1200 * Math.log2(f / (440 * 2 ** ((m - 69) / 12)))); return `${NOTES[m % 12]}${Math.floor(m / 12) - 1}${cents ? ` (${cents > 0 ? '+' : ''}${cents} cents)` : ''}`; };

function tone(root) {
  let osc, gain; const freq = num(440, { min: 1, max: 22000 }); const wave = select([['sine', 'Sine'], ['square', 'Square'], ['sawtooth', 'Sawtooth'], ['triangle', 'Triangle']], 'sine');
  const vol = range('Volume', { min: 0, max: 100, value: 25, unit: '%' }); const slide = range('Frequency', { min: 20, max: 20000, value: 440, unit: ' Hz' }); const note = h('div', { class: 'note' });
  const dur = num(2, { min: .1, max: 60 });
  const upd = () => { const f = +freq.value || 440; note.textContent = 'Nearest note: ' + noteOf(f); if (osc) { osc.frequency.setTargetAtTime(f, ctx().currentTime, .01); osc.type = wave.value; gain.gain.setTargetAtTime(vol.value / 100 * .5, ctx().currentTime, .02); } };
  freq.addEventListener('input', () => { slide.value = +freq.value; upd(); }); slide.input.addEventListener('input', () => { freq.value = slide.value; upd(); }); wave.addEventListener('change', upd); vol.input.addEventListener('input', upd);
  const play = btn('Play', () => { if (osc) { gain.gain.setTargetAtTime(0, ctx().currentTime, .02); osc.stop(ctx().currentTime + .1); osc = null; play.textContent = 'Play'; return; } const a = ctx(); a.resume(); osc = a.createOscillator(); gain = a.createGain(); gain.gain.value = 0; osc.connect(gain).connect(a.destination); osc.start(); play.textContent = 'Stop'; upd(); const stopIfGone = () => { if (!root.isConnected && osc) { osc.stop(); osc = null; } else if (osc) setTimeout(stopIfGone, 500); }; stopIfGone(); }, 'primary');
  const presets = h('div', { class: 'row' }, [['A4 440', 440], ['Middle C', 261.63], ['50 Hz hum', 50], ['1 kHz test', 1000], ['10 kHz', 10000], ['15 kHz', 15000], ['Low 30 Hz', 30]].map(([l, f]) => btn(l, () => { freq.value = f; slide.value = f; upd(); }, 'small')));
  const save = btn('Download WAV', () => { const r = 44100, n = Math.round(r * (+dur.value || 2)), d = new Float32Array(n), f = +freq.value, a = vol.value / 100 * .8; for (let i = 0; i < n; i++) { const p = (i * f / r) % 1; const s = wave.value === 'sine' ? Math.sin(2 * Math.PI * p) : wave.value === 'square' ? (p < .5 ? 1 : -1) : wave.value === 'sawtooth' ? 2 * p - 1 : 1 - 4 * Math.abs(p - .5); const env = Math.min(1, i / 441, (n - i) / 441); d[i] = s * a * env; } download(wavBlob([d], r), `tone-${f}Hz.wav`); });
  root.append(h('div', { class: 'row' }, field('Frequency (Hz)', freq), field('Wave', wave)), slide, vol, presets, note, h('div', { class: 'row' }, play, field('WAV length (s)', dur), save), h('div', { class: 'note' }, 'Start with a low volume. High frequencies and square waves can be loud and harsh.'));
  upd();
}

function noise(root) {
  let src, gain; const kind = select([['white', 'White noise'], ['pink', 'Pink noise'], ['brown', 'Brown noise']], 'pink'); const vol = range('Volume', { min: 0, max: 100, value: 30, unit: '%' });
  const timer = select([['0', 'No timer'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', '1 hour'], ['120', '2 hours']], '0'); let tid;
  const stop = () => { if (src) { gain.gain.setTargetAtTime(0, ctx().currentTime, .3); src.stop(ctx().currentTime + 1.2); src = null; } clearTimeout(tid); play.textContent = 'Play'; };
  const start = () => { const a = ctx(); a.resume(); const b = a.createBuffer(1, a.sampleRate * 8, a.sampleRate); b.copyToChannel(noiseData(kind.value, b.length), 0); src = a.createBufferSource(); src.buffer = b; src.loop = true; gain = a.createGain(); gain.gain.value = 0; src.connect(gain).connect(a.destination); src.start(); gain.gain.setTargetAtTime(vol.value / 100, a.currentTime, .3); play.textContent = 'Stop'; if (+timer.value) tid = setTimeout(stop, +timer.value * 60000); const g = () => { if (!root.isConnected) stop(); else if (src) setTimeout(g, 800); }; g(); };
  const play = btn('Play', () => src ? stop() : start(), 'primary');
  kind.addEventListener('change', () => { if (src) { stop(); setTimeout(start, 250); } }); vol.input.addEventListener('input', () => gain && gain.gain.setTargetAtTime(vol.value / 100, ctx().currentTime, .05));
  const dur = num(30, { min: 1, max: 600 });
  root.append(h('div', { class: 'row' }, field('Colour of noise', kind), field('Stop after', timer)), vol, h('div', { class: 'row' }, play, field('WAV length (s)', dur), btn('Download WAV', () => { const r = 44100; download(wavBlob([noiseData(kind.value, r * (+dur.value || 30)).map(x => x * vol.value / 100)], r), `${kind.value}-noise.wav`); })),
    h('div', { class: 'note' }, 'White noise is even across all frequencies. Pink is softer at the top and often used for sleep or focus. Brown is deeper, like a waterfall.'));
}

function metronome(root) {
  const bpm = range('Tempo', { min: 30, max: 260, value: 100, unit: ' bpm' }); const beats = select(['1', '2', '3', '4', '5', '6', '7', '8', '9', '12'].map(x => [x, x + ' beats per bar']), '4');
  const sub = select([['1', 'No subdivision'], ['2', 'Eighths'], ['3', 'Triplets'], ['4', 'Sixteenths']], '1'); const accent = check('Accent the first beat', true); const vol = range('Volume', { min: 0, max: 100, value: 60, unit: '%' });
  const dots = h('div', { class: 'metro-dots' }); let on = false, next = 0, n = 0, tid; const queue = [];
  const drawDots = () => dots.replaceChildren(...Array.from({ length: +beats.value }, (_, i) => h('span', { class: i === 0 && accent.input.checked ? 'acc' : '' })));
  const click = (t, strong, weak) => { const a = ctx(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = strong ? 1600 : weak ? 600 : 1000; o.connect(g).connect(a.destination); const v = vol.value / 100 * (weak ? .35 : .8); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + .05); o.start(t); o.stop(t + .06); };
  const sched = () => { const a = ctx(); const step = 60 / bpm.value / +sub.value; while (next < a.currentTime + .12) { const per = +beats.value * +sub.value; const pos = n % per; const isBeat = pos % +sub.value === 0; click(next, isBeat && pos === 0 && accent.input.checked, !isBeat); if (isBeat) queue.push([next, pos / +sub.value]); next += step; n++; } if (on && root.isConnected) tid = setTimeout(sched, 25); else stop(); };
  const vis = () => { if (!on) return; const t = ctx().currentTime; while (queue.length && queue[0][0] <= t) { const [, b] = queue.shift(); [...dots.children].forEach((d, i) => d.classList.toggle('on', i === b)); } requestAnimationFrame(vis); };
  const stop = () => { on = false; clearTimeout(tid); go.textContent = 'Start'; [...dots.children].forEach(d => d.classList.remove('on')); };
  const go = btn('Start', () => { if (on) return stop(); const a = ctx(); a.resume(); on = true; n = 0; next = a.currentTime + .05; go.textContent = 'Stop'; sched(); vis(); }, 'primary');
  let taps = []; const tap = btn('Tap tempo', () => { const t = performance.now(); taps = taps.filter(x => t - x < 2500); taps.push(t); if (taps.length > 1) { const avg = (taps.at(-1) - taps[0]) / (taps.length - 1); bpm.value = Math.max(30, Math.min(260, Math.round(60000 / avg))); upd(); } });
  const tempoName = h('div', { class: 'note' }); const name = v => v < 60 ? 'Largo' : v < 76 ? 'Adagio' : v < 108 ? 'Andante' : v < 120 ? 'Moderato' : v < 156 ? 'Allegro' : v < 176 ? 'Vivace' : 'Presto';
  const upd = () => tempoName.textContent = `${bpm.value} beats per minute (${name(bpm.value)})`; bpm.input.addEventListener('input', upd);
  [beats, sub].forEach(x => x.addEventListener('change', () => { drawDots(); n = 0; })); accent.input.addEventListener('change', drawDots);
  drawDots(); upd();
  root.append(bpm, tempoName, h('div', { class: 'row' }, field('Time', beats), field('Clicks', sub), accent), vol, dots, h('div', { class: 'row center timer-btns' }, go, tap, btn('−5', () => { bpm.value = Math.max(30, bpm.value - 5); upd(); }), btn('+5', () => { bpm.value = Math.min(260, bpm.value + 5); upd(); })));
}
export default function mount(root, c) { ({ tone, noise, metronome })[c.cfg.mode || 'tone'](root); }
