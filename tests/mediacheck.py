"""Measure an audio or video file for the functional tests: python3 scripts/mediacheck.py FILE. Prints JSON.
Needs ffmpeg and ffprobe on the PATH, and numpy. Used only by the test scripts, never by the site.

Audio is described in 0.25 s steps: loudness (dBFS) and the strongest frequency in each step,
plus the same for the left and right channels when there are two."""
import json, subprocess, sys
import numpy as np


def probe(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', path], capture_output=True, text=True)
    return json.loads(out.stdout or '{}')


def decode(path, channels):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vn', '-ac', str(channels), '-ar', '44100', '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(raw, dtype='<f4').reshape(-1, channels) if raw else np.zeros((0, channels), 'f4')


def db(x):
    return round(float(20 * np.log10(max(x, 1e-9))), 1)


def freq(x, rate=44100):
    if len(x) < 256 or np.abs(x).max() < 1e-4:
        return 0
    w = np.abs(np.fft.rfft(x * np.hanning(len(x))))
    return round(float(np.argmax(w) * rate / len(x)))


def peaks2(x, rate=44100):
    """The two strongest separate frequencies (for touch tones)."""
    w = np.abs(np.fft.rfft(x * np.hanning(len(x)))); f = np.fft.rfftfreq(len(x), 1 / rate)
    a = int(np.argmax(w)); w2 = w.copy(); w2[max(0, a - 20):a + 20] = 0; b = int(np.argmax(w2))
    return sorted([round(float(f[a])), round(float(f[b]))])


def describe(path):
    p = probe(path); fmt = p.get('format', {}); r = {'container': fmt.get('format_name'), 'duration': round(float(fmt.get('duration', 0) or 0), 3)}
    streams = p.get('streams', [])
    v = next((s for s in streams if s.get('codec_type') == 'video' and not s.get('disposition', {}).get('attached_pic')), None)
    a = next((s for s in streams if s.get('codec_type') == 'audio'), None)
    if v:
        rot = 0
        for sd in v.get('side_data_list', []) or []:
            if 'rotation' in sd: rot = int(sd['rotation'])
        num, den = (v.get('avg_frame_rate') or '0/1').split('/')
        r.update(vcodec=v.get('codec_name'), w=v.get('width'), h=v.get('height'), rotation=rot, fps=round(float(num) / float(den), 2) if float(den) else 0,
                 frames=int(v['nb_frames']) if v.get('nb_frames', '').isdigit() else None)
    if a:
        ch = int(a.get('channels', 1)); r.update(acodec=a.get('codec_name'), channels=ch, rate=int(a.get('sample_rate', 0)))
        x = decode(path, ch); mono = x.mean(1) if len(x) else np.zeros(0)
        r['audioSeconds'] = round(len(x) / 44100, 3)
        if len(x):
            r['peakDb'] = db(np.abs(x).max()); r['rmsDb'] = db(np.sqrt((mono ** 2).mean()))
            step = 11025; segs = []
            for i in range(0, len(mono) - step + 1, step):
                s = mono[i:i + step]; seg = {'t': round(i / 44100, 2), 'db': db(np.sqrt((s ** 2).mean())), 'hz': freq(s)}
                if ch == 2: seg['hzL'] = freq(x[i:i + step, 0]); seg['hzR'] = freq(x[i:i + step, 1])
                segs.append(seg)
            r['segments'] = segs
            first = mono[:min(len(mono), 4410)]
            if len(first) > 1000: r['firstPeaks'] = peaks2(first)
    return r


print(json.dumps(describe(sys.argv[1])))
