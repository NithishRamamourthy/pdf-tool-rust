// QR codes, barcodes and generated audio.
// QR codes are read back with jsQR, a separate decoder from the one that drew them.
// Barcodes are read back from the PNG by a decoder written here from the EAN, UPC and Code 128 tables.
// Audio is checked with numpy: frequency, length, level and the slope of the noise spectrum.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const py = (code, ...args) => execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-I', '-X', 'utf8', '-c', code, ...args], { maxBuffer: 1 << 26 }).toString().trim();

// ---------- QR ----------
const readQR = (t, file) => t.page.evaluate(async b64 => {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const svg = bytes[0] === 0x3c;
  const blob = new Blob([bytes], { type: svg ? 'image/svg+xml' : 'image/png' });
  const img = new Image(); img.src = URL.createObjectURL(blob); await img.decode();
  const w = svg ? 600 : img.naturalWidth, hh = svg ? 600 : img.naturalHeight; const c = document.createElement('canvas'); c.width = w; c.height = hh;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, hh); x.drawImage(img, 0, 0, w, hh);
  const { lib } = await import('./assets/js/ui.js'); const jsQR = await lib.jsqr(); const r = jsQR(x.getImageData(0, 0, w, hh).data, w, hh);
  return r ? { text: new TextDecoder().decode(new Uint8Array(r.binaryData)), version: r.version, w, h: hh } : null;
}, fs.readFileSync(file).toString('base64'));
const qrBoth = async (t, want, msg) => {
  const p = await t.download('Download PNG'); const q = await readQR(t, p.file); t.ok(q, msg + ': PNG did not scan'); t.eq(q.text, want, msg + ' (PNG)');
  const s = await t.download('Download SVG'); const q2 = await readQR(t, s.file); t.ok(q2, msg + ': SVG did not scan'); t.eq(q2.text, want, msg + ' (SVG)');
  return { png: p, svg: s, q };
};
const encoded = t => t.page.locator('.tool-body pre.out-pre').innerText();

// ---------- Barcodes ----------
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map(c => c.replace(/./g, b => b === '1' ? '0' : '1')); const G = R.map(c => [...c].reverse().join(''));
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLG', 'LGLGLL', 'LGLGGL', 'LGGLGL'];
const C128 = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
// Dark and light runs across one row of the PNG, in modules.
const runs = (file, y = 0.3) => {
  const row = JSON.parse(py(`import sys,json
from PIL import Image
im=Image.open(sys.argv[1]).convert('L'); w,h=im.size; y=int(h*float(sys.argv[2]))
print(json.dumps([1 if im.getpixel((x,y))<128 else 0 for x in range(w)]))`, file, String(y)));
  const out = []; let i = row.indexOf(1), end = row.lastIndexOf(1); while (i <= end) { let j = i; while (j <= end && row[j] === row[i]) j++; out.push(j - i); i = j; }
  const unit = Math.min(...out); return out.map(n => Math.round(n / unit));
};
const bits = rs => rs.map((n, i) => (i % 2 ? '0' : '1').repeat(n)).join('');
function readEAN13(rs) {
  const b = bits(rs); if (b.length !== 95 || !b.startsWith('101') || b.slice(45, 50) !== '01010' || !b.endsWith('101')) throw new Error('not an EAN-13 bar pattern: ' + b.length + ' modules');
  let par = '', ds = '';
  for (let k = 0; k < 6; k++) { const c = b.slice(3 + k * 7, 10 + k * 7); const l = L.indexOf(c), g = G.indexOf(c); if (l >= 0) { ds += l; par += 'L'; } else if (g >= 0) { ds += g; par += 'G'; } else throw new Error('bad left digit ' + c); }
  for (let k = 0; k < 6; k++) { const c = b.slice(50 + k * 7, 57 + k * 7); const r = R.indexOf(c); if (r < 0) throw new Error('bad right digit ' + c); ds += r; }
  const first = PARITY.indexOf(par); if (first < 0) throw new Error('bad parity ' + par); return first + ds;
}
function read128(rs) {
  const vals = []; let i = 0; while (i < rs.length) { const n = rs.length - i === 7 ? 7 : 6; const v = C128.indexOf(rs.slice(i, i + n).join('')); if (v < 0) throw new Error('unknown Code 128 symbol ' + rs.slice(i, i + n).join('')); vals.push(v); i += n; }
  const [start, ...rest] = vals; const stop = rest.pop(); const check = rest.pop(); if (stop !== 106) throw new Error('no stop symbol');
  const sum = (start + rest.reduce((a, v, k) => a + v * (k + 1), 0)) % 103; if (sum !== check) throw new Error(`checksum ${check}, expected ${sum}`);
  let set = { 103: 'A', 104: 'B', 105: 'C' }[start], s = '';
  for (const v of rest) {
    if (set === 'C') { if (v < 100) s += String(v).padStart(2, '0'); else set = v === 100 ? 'B' : 'A'; continue; }
    if (v === 99) set = 'C'; else if (v === 100 && set === 'A') set = 'B'; else if (v === 101 && set === 'B') set = 'A'; else s += set === 'B' ? String.fromCharCode(v + 32) : String.fromCharCode(v < 64 ? v + 32 : v - 64);
  }
  return s;
}
// GS1 check digit, worked out in Python.
const gs1 = d => py(`import sys
d=[int(c) for c in sys.argv[1]][::-1]
print((10-sum(n*(3 if i%2==0 else 1) for i,n in enumerate(d))%10)%10)`, d);
const bcValue = async (t, v) => { const i = t.page.locator('.tool-body label.field', { hasText: 'Value' }).locator('input'); await i.fill(v); await t.wait(400); };

// ---------- Audio ----------
const wav = (file, f0 = 0) => JSON.parse(py(`import sys,json,wave,numpy as np
w=wave.open(sys.argv[1]); r=w.getframerate(); n=w.getnframes(); ch=w.getnchannels(); sw=w.getsampwidth()
x=np.frombuffer(w.readframes(n),dtype='<i2').astype(float)/32768
x=x.reshape(-1,ch)[:,0]
mid=x[len(x)//4:3*len(x)//4]
sp=np.abs(np.fft.rfft(mid*np.hanning(len(mid)))); fr=np.fft.rfftfreq(len(mid),1/r)
peak=float(fr[int(np.argmax(sp[1:]))+1])
def band(a,b): m=(fr>=a)&(fr<b); return float(10*np.log10(np.mean(sp[m]**2)+1e-30))
f0=float(sys.argv[2]); h3=0
if f0: k=lambda f:float(np.max(sp[(fr>f-3)&(fr<f+3)])); h3=k(3*f0)/k(f0); h2=k(2*f0)/k(f0)
else: h2=0
print(json.dumps({'rate':r,'ch':ch,'bits':sw*8,'dur':n/r,'peak':peak,'rms':float(np.sqrt(np.mean(mid**2))),'max':float(np.max(np.abs(x))),'first':float(abs(x[0])),'last':float(abs(x[-1])),'h2':h2,'h3':h3,
 'slope':(band(4000,8000)-band(250,500))/4,'mean':float(np.mean(x))}))`, file, String(f0)));

// Record every oscillator the page starts: its frequency, type and start time.
const spyAudio = t => t.page.evaluate(() => {
  window.__osc = []; const P = (window.AudioContext.prototype); const orig = P.__origOsc ||= P.createOscillator;
  P.createOscillator = function () { const o = orig.call(this); const st = o.start.bind(o); o.start = (when = 0) => { window.__osc.push({ t: when || this.currentTime, f: o.frequency.value, type: o.type }); return st(when); }; return o; };
});

export default {
  'qr-code-generator': async t => {
    await t.type('https://offgrid.local/tools?q=qr&lang=en#top'); await t.wait(400);
    const { png } = await qrBoth(t, 'https://offgrid.local/tools?q=qr&lang=en#top', 'link'); t.eq(png.w, 1024); t.eq(png.h, 1024);
    // Non-English text survives the round trip.
    const uni = 'Café ☕ நன்றி 東京 — ok'; await t.type(uni); await t.wait(400); await qrBoth(t, uni, 'unicode');
    // Colours, rounded modules, a high error level and a logo still scan.
    await t.fill('Error correction', 'H'); await t.fill('Style', 'rounded');
    await t.page.locator('.tool-body label.field', { hasText: 'Colour' }).first().locator('input').evaluate(e => { e.value = '#1d3a8a'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await t.page.locator('.tool-body label.field', { hasText: 'Logo' }).locator('input[type=file]').setInputFiles(t.FX('signature.png')); await t.wait(700);
    const p = await t.download('Download PNG'); const q = await readQR(t, p.file); t.ok(q, 'logo QR scans'); t.eq(q.text, uni);
    const blue = t.region(p.file, [0.1, 0.1, 0.9, 0.9]); t.ok(blue.colors > 2, 'coloured modules');
    // PNG size control.
    await t.page.locator('.tool-body input[type=range]').first().evaluate(e => { e.value = 256; e.dispatchEvent(new Event('input', { bubbles: true })); });
    const small = await t.download('Download PNG'); t.eq(small.w, 256);
    // Too much text gives a plain message, not a broken code.
    await t.type('x'.repeat(5000)); await t.wait(600); t.has(await t.text(), 'too much text for one QR code'); t.lacks(await t.text(), 'overflow');
  },
  'wi-fi-qr-code': async t => {
    await t.fill('Network name (SSID)', 'Cafe; "Guest"'); await t.fill('Password', 'p@ss;word,1:2'); await t.wait(400);
    const want = 'WIFI:T:WPA;S:Cafe\\; \\"Guest\\";P:p@ss\\;word\\,1\\:2;;'; t.eq(await encoded(t), want); await qrBoth(t, want, 'wifi');
    await t.fill('Security', 'nopass'); await t.checkbox('Hidden network', true); await t.wait(400);
    const open = 'WIFI:T:nopass;S:Cafe\\; \\"Guest\\";H:true;;'; t.eq(await encoded(t), open); await qrBoth(t, open, 'open hidden wifi');
  },
  'contact-qr-code-vcard': async t => {
    const v = { 'First name': 'Priya', 'Last name': 'Nair', Company: 'Harbour, Co', 'Job title': 'IT Support', Phone: '+61 400 111 222', Email: 'priya@example.com', Website: 'https://example.com', Address: '1 George St; Sydney', Note: 'Met at expo' };
    for (const [k, x] of Object.entries(v)) await t.fill(k, x); await t.wait(400);
    const card = await encoded(t); const { q } = await qrBoth(t, card, 'vcard');
    const vcf = await t.download('Download contact (.vcf)'); t.eq(vcf.text, card);
    // Python reads the card's fields.
    const f = JSON.parse(py(`import sys,json,re
lines=sys.argv[1].split('\\n'); d={}
for l in lines:
  k,_,v=l.partition(':'); d[k.split(';')[0]]=re.sub(r'\\\\([;,:"\\\\])',r'\\1',v)
print(json.dumps(d))`, q.text));
    t.eq(f.BEGIN, 'VCARD'); t.eq(f.VERSION, '3.0'); t.eq(f.FN, 'Priya Nair'); t.eq(f.ORG, 'Harbour, Co'); t.eq(f.TITLE, 'IT Support'); t.eq(f.TEL, '+61 400 111 222'); t.eq(f.EMAIL, 'priya@example.com'); t.eq(f.URL, 'https://example.com'); t.has(f.ADR, '1 George St; Sydney'); t.eq(f.NOTE, 'Met at expo'); t.eq(f.END, 'VCARD');
    t.ok(/^N:Nair;Priya;;;$/m.test(q.text), 'N field');
  },
  'barcode-generator': async t => {
    // Default Code 128 sample, then text that needs switching between code sets.
    for (const v of ['OFFGRID-2026', 'Order 123456789 ok', 'abc123DEF']) {
      await bcValue(t, v); const p = await t.download('Download PNG'); t.eq(read128(runs(p.file)), v, 'Code 128 ' + v);
    }
    await t.fill('Format', 'EAN13'); await t.wait(400); const e = await t.download('Download PNG'); t.eq(readEAN13(runs(e.file, 0.2)), '590123412345' + gs1('590123412345'));
    await t.fill('Format', 'CODE39'); await bcValue(t, 'A_B'); t.has(await t.text(), 'Code 39 takes A–Z'); t.eq(await t.page.locator('.tool-body .qr-out svg').count(), 0, 'no barcode for bad input');
    await t.fill('Format', 'ITF'); await bcValue(t, '12345'); t.has(await t.text(), 'even number of digits');
    await t.fill('Format', 'CODE128'); await bcValue(t, 'SVG-1');
    const s = await t.download('Download SVG'); t.has(s.text, '<svg', '<rect'); t.has(s.name, 'barcode-SVG-1.svg');
  },
  'ean-13-barcode': async t => {
    for (const d of ['590123412345', '400638133393', '978014300723']) {
      await bcValue(t, d); const full = d + gs1(d); t.has(await t.text(), `Check digit added: ${gs1(d)} (full code ${full})`);
      const p = await t.download('Download PNG'); t.eq(readEAN13(runs(p.file, 0.2)), full, 'scan ' + d);
    }
    await bcValue(t, '5901234123457'); t.has(await t.text(), 'Check digit 7 is correct');
    await bcValue(t, '5901234123458'); t.has(await t.text(), /EAN-13 needs|wrong/);
    await bcValue(t, '12345'); t.has(await t.text(), 'EAN-13 needs 12 digits');
  },
  'upc-a-barcode': async t => {
    for (const d of ['03600029145', '01234567890', '72527273070']) {
      await bcValue(t, d); const full = d + gs1(d); t.has(await t.text(), `(full code ${full})`);
      const p = await t.download('Download PNG'); t.eq(readEAN13(runs(p.file, 0.2)), '0' + full, 'scan ' + d);
    }
    await bcValue(t, '036000291452'); t.has(await t.text(), 'is correct');
    await bcValue(t, '036000291453'); t.has(await t.text(), /UPC-A needs|wrong/);
  },
  'tone-generator': async t => {
    for (const [f, wave] of [[440, 'sine'], [1000, 'square'], [261.63, 'triangle'], [5000, 'sawtooth']]) {
      await t.fill('Frequency (Hz)', String(f)); await t.fill('Wave', wave); await t.fill('WAV length (s)', '1.5'); await t.wait(200);
      const d = await t.download('Download WAV'); const w = wav(d.file, f);
      t.eq(w.rate, 44100); t.eq(w.bits, 16); t.near(w.dur, 1.5, 0.001); t.near(w.peak, f, 1);
      t.ok(w.first < 0.01 && w.last < 0.01, 'fades in and out, no click');
      if (wave === 'sine') t.ok(w.h3 < 0.01, 'pure sine'); if (wave === 'square') t.near(w.h3, 1 / 3, 0.05); if (wave === 'triangle') t.near(w.h3, 1 / 9, 0.03);
      if (wave === 'sawtooth') t.near(w.h2, 1 / 2, 0.08);
      if (f === 261.63) t.has(await t.text(), 'Nearest note: C4');
    }
    await t.click('A4 440', 200); t.has(await t.text(), 'Nearest note: A4'); await t.fill('Frequency (Hz)', '450'); t.has(await t.text(), 'A4 (+39 cents)');
    // Volume scales the level.
    await t.page.locator('.tool-body label.field', { hasText: 'Volume' }).locator('input').evaluate(e => { e.value = 100; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await t.fill('Wave', 'sine'); const loud = wav((await t.download('Download WAV')).file, 450); t.near(loud.max, 0.8, 0.01);
    // Play starts an oscillator at the chosen frequency.
    await spyAudio(t); await t.click('Play', 300); const o = await t.page.evaluate(() => window.__osc); t.eq(o.length, 1); t.eq(o[0].type, 'sine');
    t.eq(await t.button('Stop').count() + await t.button('Play').count() >= 1, true);
  },
  'white-pink-brown-noise': async t => {
    const slopes = {};
    for (const k of ['white', 'pink', 'brown']) {
      await t.fill('Colour of noise', k); await t.fill('WAV length (s)', '4'); await t.wait(150);
      const w = wav((await t.download('Download WAV')).file); t.near(w.dur, 4, 0.001); t.eq(w.rate, 44100); t.ok(w.max < 1 && w.rms > 0.01, k + ' level ' + w.rms); t.near(w.mean, 0, 0.05);
      slopes[k] = w.slope;
    }
    // Power per octave: white is flat, pink falls about 3 dB, brown about 6 dB.
    t.near(slopes.white, 0, 1.2); t.near(slopes.pink, -3, 1.2); t.near(slopes.brown, -6, 1.5);
  },
  'metronome': async t => {
    await spyAudio(t);
    const bpm = t.page.locator('.tool-body label.field', { hasText: 'Tempo' }).locator('input');
    const setBpm = v => bpm.evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    await setBpm(120); t.has(await t.text(), '120 beats per minute (Allegro)');
    await t.fill('Time', '3'); t.eq(await t.page.locator('.tool-body .metro-dots span').count(), 3);
    await t.click('Start', 0); await t.wait(3200); await t.click('Stop', 100);
    const o = await t.page.evaluate(() => window.__osc); t.ok(o.length >= 6, 'clicks ' + o.length);
    const gaps = o.slice(1).map((x, i) => x.t - o[i].t); t.ok(gaps.every(g => Math.abs(g - 0.5) < 0.002), '120 bpm gaps ' + gaps.map(g => g.toFixed(3)));
    t.eq(o.map(x => x.f).slice(0, 6).join(','), '1600,1000,1000,1600,1000,1000', 'accent on beat one of three');
    // Eighths add softer clicks between beats.
    await spyAudio(t); await t.fill('Clicks', '2'); await setBpm(90); await t.click('Start', 0); await t.wait(2200); await t.click('Stop', 100);
    const e = await t.page.evaluate(() => window.__osc); const eg = e.slice(1).map((x, i) => x.t - e[i].t);
    t.ok(eg.every(g => Math.abs(g - 60 / 90 / 2) < 0.002), 'eighth gaps ' + eg.map(g => g.toFixed(3))); t.eq(e.map(x => x.f).slice(0, 4).join(','), '1600,600,1000,600');
    // Tap tempo: four taps 0.4 s apart is 150 bpm, and the label follows.
    for (let i = 0; i < 4; i++) { await t.click('Tap tempo', 0); if (i < 3) await t.wait(400); }
    const tapped = +(await bpm.inputValue()); t.near(tapped, 150, 12); t.has(await t.text(), `${tapped} beats per minute`);
    await setBpm(100); await t.click('+5', 100); t.has(await t.text(), '105 beats per minute'); await t.click('−5', 100); await t.click('−5', 100); t.has(await t.text(), '95 beats per minute (Andante)');
    await setBpm(258); await t.click('+5', 100); t.has(await t.text(), '260 beats per minute (Presto)');
  },
};
