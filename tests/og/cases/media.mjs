// Audio, video and recorder tools. The result is decoded with ffmpeg (tests/mediacheck.py) and checked
// for length, codec, size, loudness and pitch. tone_gap.wav is 1 s of 440 Hz, 1 s of silence, 1 s of 660 Hz.
const hzAt = (m, t) => (m.segments.find(s => Math.abs(s.t - t) < 0.13) || {}).hz;
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// Load a file, set fields by their label, press the button, then save the result.
const audio = async (t, sets, label, file = 'tone_gap.wav') => {
  await t.upload(file); await t.wait(500);
  for (const [k, v] of Object.entries(sets)) await t.put(k, v);
  await t.click(label, 1000); await t.noErrors();
  const f = await t.download(/^Download \./, { timeout: 120000 }); return { f, m: t.media(f.file) };
};
const video = async (t, sets, label, opts = {}) => {
  await t.upload(opts.file || 'clip.mp4'); await t.wait(800);
  for (const [k, v] of Object.entries(sets)) await t.put(k, v);
  for (const c of opts.check || []) await t.checkbox(c);
  await t.click(label, 1500);
  const f = await t.download(/^Download \./, { timeout: 240000 }); await t.noErrors(); return { f, m: t.media(f.file) };
};
const slow = fn => Object.assign(fn, { timeout: 300 });

export default {
  // ---- Audio ----
  'audio-inspector': async t => { await t.upload('tone_gap.wav'); await t.wait(800); t.has(await t.text(), 'Duration 0:03.00', 'Mono', '44100 Hz', 'Peak level -24.1 dB', 'Silence 33%', 'Clipped samples 0'); },
  'audio-waveform-viewer': async t => { await t.upload('tone_gap.wav'); await t.wait(800); const f = await t.download('Save as PNG'); const m = t.measure(f.file); t.ok(m.w >= 600 && m.colors >= 2, `waveform ${m.w}×${m.h}`); const gap = t.region(f.file, [0.4, 0, 0.6, 1]), tone = t.region(f.file, [0.1, 0, 0.3, 1]); t.ok(tone.std > gap.std, 'silent middle not shown as flat'); },
  'audio-spectrogram': async t => { await t.upload('tone_gap.wav'); await t.wait(1200); const f = await t.download('Save as PNG'); const m = t.measure(f.file); t.ok(m.w >= 300 && m.colors > 20, `spectrogram ${m.w}×${m.h}`); const gap = t.region(f.file, [0.42, 0, 0.58, 1]), tone = t.region(f.file, [0.1, 0, 0.25, 1]); t.ok(tone.lum > gap.lum, 'silence is as bright as the tone'); },
  'audio-trimmer': async t => { const { m } = await audio(t, { 'Start (s)': 0.25, 'End (s)': 2.5 }, 'Trim'); t.near(m.duration, 2.25, 0.05, 'length'); t.eq(hzAt(m, 0), 440); t.eq(hzAt(m, 2), 660); },
  'change-audio-volume': async t => { const { m } = await audio(t, { Change: 6, 'Save as': 'FLAC (lossless)' }, 'Change volume'); t.eq(m.acodec, 'flac'); t.near(m.peakDb, -18.1, 0.6, 'peak after +6 dB'); },
  'audio-fade-in-out': async t => { const { m } = await audio(t, { 'Fade in (s)': 0.75, 'Fade out (s)': 0 }, 'Apply fades'); t.ok(m.segments[0].db < m.segments[3].db - 6, `no fade in (${m.segments[0].db} vs ${m.segments[3].db})`); t.near(m.segments[9].db, -27.1, 0.5, 'end changed'); },
  'change-audio-speed': async t => { const { m } = await audio(t, { Speed: 150 }, 'Change speed'); t.near(m.duration, 2, 0.05, 'length'); t.near(hzAt(m, 0), 660, 8, 'pitch should rise with speed'); },
  'change-tempo-keep-pitch': async t => { const { m } = await audio(t, { Tempo: 120 }, 'Change tempo'); t.near(m.duration, 2.5, 0.08, 'length'); t.near(hzAt(m, 0.25), 440, 8, 'pitch changed'); t.near(hzAt(m, 2), 660, 8, 'pitch changed'); },
  'pitch-shifter': async t => { const { m } = await audio(t, { Shift: 3 }, 'Shift pitch'); t.near(m.duration, 3, 0.05, 'length'); t.near(hzAt(m, 0.25), 523, 10, 'pitch +3 semitones'); t.near(hzAt(m, 2.25), 785, 12, 'pitch +3 semitones'); },
  'reverse-audio': async t => { const { m } = await audio(t, { 'Save as': 'MP3' }, 'Reverse'); t.eq(m.acodec, 'mp3'); t.near(m.duration, 3, 0.1, 'length'); t.near(hzAt(m, 0.25), 660, 8, 'start'); t.near(hzAt(m, 2.5), 440, 8, 'end'); },
  'normalize-audio': async t => { const { m } = await audio(t, { 'Target (dBFS)': -1 }, 'Normalize'); t.near(m.peakDb, -1, 0.4, 'peak'); },
  'remove-silence': async t => { const { m } = await audio(t, {}, 'Remove silence'); t.ok(m.duration > 1.9 && m.duration < 2.7, 'length ' + m.duration); t.ok(m.segments.filter(s => s.db < -60).length <= 2, 'silence left'); },
  'stereo-mono': async t => { const { m } = await audio(t, { Change: 'Mono to stereo' }, 'Convert'); t.eq(m.channels, 2, 'channels'); t.near(m.duration, 3, 0.05); },
  'audio-to-wav-converter': async t => { const { m } = await audio(t, { 'Sample rate': '16,000 Hz (speech)', 'Save as': 'WAV (lossless)' }, 'Convert', 'tone.mp3'); t.ok(/pcm/.test(m.acodec) && m.rate === 16000, `${m.acodec} ${m.rate}`); t.near(m.duration, 3, 0.1); t.near(hzAt(m, 1), 440, 8); },
  'audio-joiner': async t => { await t.upload(['tone_gap.wav', 'tone.mp3']); await t.wait(800); await t.click('Join', 1000); const f = await t.download(/^Download \./); const m = t.media(f.file); t.near(m.duration, 6, 0.15, 'length'); t.eq(m.channels, 2); t.near(hzAt(m, 4), 440, 8, 'second file'); },
  'frequency-sweep': async t => {
    await t.put('From (Hz)', 200); await t.put('To (Hz)', 2000); await t.put('Length (s)', 2); await t.put('Sweep', 'Linear'); const f = await t.download('Download WAV'); const m = t.media(f.file);
    t.near(m.duration, 2, 0.05, 'length'); t.ok(hzAt(m, 0) < 500 && hzAt(m, 1.75) > 1600, `sweep ${m.segments.map(s => s.hz)}`);
  },
  'binaural-beats': async t => {
    await t.put('Base tone (Hz)', 200); await t.put('Beat (Hz)', 10); await t.put('Timer (min)', 0.05); const f = await t.download(/^Download WAV/); const m = t.media(f.file);
    t.eq(m.channels, 2); t.ok(m.duration > 2, 'length ' + m.duration); const s = m.segments[2]; t.ok(Math.abs(Math.abs(s.hzR - s.hzL) - 10) <= 5 && near(Math.min(s.hzL, s.hzR), 200, 6), `left ${s.hzL} Hz, right ${s.hzR} Hz`);
  },
  'dtmf-tone-generator': async t => {
    await t.click('Clear', 200); await t.click('1', 300); await t.put('Tone (ms)', 300); t.eq(await t.field('Sequence').inputValue(), '1', 'pressing a key adds it to the sequence'); const f = await t.download('Download WAV'); const m = t.media(f.file);
    t.eq(JSON.stringify(m.firstPeaks.map(x => Math.round(x / 10) * 10)), '[700,1210]', 'key 1 tones ' + m.firstPeaks);
  },

  // ---- Video (ffmpeg.wasm) ----
  'video-metadata': async t => { await t.upload('clip.mp4'); await t.wait(2500); t.has(await t.text(), 'Duration 0:03.00', 'Resolution 320×240', 'Frame rate 25 fps', /h264/, /aac/); },
  'video-frame-extractor': slow(async t => {
    await t.upload('clip.mp4'); await t.wait(800); await t.put('Pick', 'A set number of frames'); await t.put('Seconds or count', 3); await t.click('Extract frames', 3000);
    const z = await t.download(/^Download 3 frames/, { timeout: 120000 }); t.eq(z.entries.length, 3, 'frames'); t.eq(new Set(Object.values(z.entrySizes)).size, 3, 'frames are identical'); t.ok(Object.values(z.entrySizes).every(n => n > 3000), 'empty frame');
  }),
  'video-thumbnails': slow(async t => { await t.upload('clip.mp4'); await t.wait(800); await t.click('Make contact sheet', 4000); const f = await t.download(/^Download/, { timeout: 120000 }); const m = t.measure(f.file); t.ok(m.w > 320 && m.colors > 100, `sheet ${m.w}×${m.h}`); }),
  'video-to-gif': slow(async t => { const { m } = await video(t, { 'Length (s)': 2, 'Frame rate': '8 fps', Width: '240 px' }, 'Make GIF', { fill: ['Frame rate', 'Width'] }); t.ok(m.w === 240 && m.h === 180, `${m.w}×${m.h}`); t.ok(m.frames >= 14 && m.frames <= 18, 'frames ' + m.frames); }),
  'extract-audio-from-video': slow(async t => { const { m } = await video(t, {}, 'Extract audio'); t.ok(!m.vcodec && m.acodec === 'mp3', `${m.vcodec} ${m.acodec}`); t.near(m.duration, 3, 0.15); t.near(hzAt(m, 1), 440, 8); }),
  'trim-video': slow(async t => { const { m } = await video(t, { 'Start (s)': 1, 'End (s)': 2 }, 'Trim video', { check: ['Frame-accurate'] }); t.near(m.duration, 1, 0.12, 'length'); t.eq(m.w, 320); }),
  'crop-video': slow(async t => { await t.upload('clip.mp4'); await t.wait(800); await t.put('Shape', '1:1'); await t.click('Crop video', 1500); const f = await t.download(/^Download \./, { timeout: 240000 }); const m = t.media(f.file); t.ok(m.w === m.h && m.w > 100, `${m.w}×${m.h}`); t.near(m.duration, 3, 0.15); }),
  'compress-video': slow(async t => {
    const { m, f } = await video(t, { Quality: 'Smaller file', Resolution: 'Keep size' }, 'Compress video', { file: 'clip-hq.mp4' }); const src = t.read(t.FX('clip-hq.mp4')).length;
    t.ok(m.vcodec === 'h264' && m.w === 480 && m.h === 360, `${m.vcodec} ${m.w}×${m.h}`); t.near(m.duration, 2, 0.15); t.ok(f.size < src * 0.6, `not much smaller: ${f.size} of ${src}`);
  }),
  'resize-video': slow(async t => { const { m } = await video(t, { Size: 'Custom', Width: 160 }, 'Resize video', { fill: ['Size'] }); t.ok(m.w === 160 && m.h === 120, `${m.w}×${m.h}`); }),
  'remove-audio-from-video': slow(async t => { const { m } = await video(t, {}, 'Remove audio'); t.ok(m.vcodec === 'h264' && !m.acodec, `streams ${m.vcodec} ${m.acodec}`); t.near(m.duration, 3, 0.15); }),
  'rotate-flip-video': slow(async t => { const { m } = await video(t, { Change: 'Rotate 90° clockwise' }, 'Rotate video', { fill: ['Change'] }); t.ok((m.w === 240 && m.h === 320) || Math.abs(m.rotation) === 90, `${m.w}×${m.h} rot ${m.rotation}`); }),
  'change-video-speed': slow(async t => { const { m } = await video(t, { Speed: '2×' }, 'Change speed', { fill: ['Speed'] }); t.near(m.duration, 1.5, 0.15, 'length'); }),
  'video-converter': slow(async t => { const { m } = await video(t, { 'Convert to': 'WebM (VP8, faster)' }, 'Convert video', { fill: ['Convert to'] }); t.ok(m.vcodec === 'vp8' && /webm|matroska/.test(m.container), `${m.container} ${m.vcodec}`); t.near(m.duration, 3, 0.2); }),

  // ---- Recorders (the test browser has a fake camera and microphone) ----
  'voice-recorder': async t => {
    await t.put('Save as', 'WAV'); await t.click('Start recording', 2500); await t.click('Stop', 1200); await t.noErrors();
    const raw = t.media((await t.download(/^Download \./)).file); t.ok(raw.acodec && raw.audioSeconds > 1.5, `raw ${raw.acodec} ${raw.audioSeconds}s`);
    const f = await t.download('Save as WAV'); const m = t.media(f.file); t.ok(/pcm/.test(m.acodec) && m.duration > 1.5 && m.duration < 4.5, `${m.acodec} ${m.duration}s`); t.ok(m.peakDb > -60, 'recording is silent');
  },
  'webcam-recorder': async t => {
    await t.click('Start recording', 3000); await t.click('Stop', 1500); await t.noErrors(); const f = await t.download(/^Download/); const m = t.media(f.file);
    t.ok(m.vcodec && m.w > 100, `${m.vcodec} ${m.w}×${m.h}`);
  },
  'screen-recorder': async t => {
    await t.click('Start recording', 3000); await t.click('Stop', 1500); await t.noErrors(); const f = await t.download(/^Download/); const m = t.media(f.file);
    t.ok(m.vcodec && m.w > 100, `${m.vcodec} ${m.w}×${m.h}`);
  },
};
