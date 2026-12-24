// Text helpers shared by text, developer and social tools.
export function words(s) {
  return s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}
const cap = w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w;
const SMALL = new Set('a an and as at but by for from in into nor of on or over per the to up via vs with'.split(' '));
export const cases = {
  lower: s => s.toLowerCase(),
  upper: s => s.toUpperCase(),
  title: s => s.toLowerCase().replace(/[\p{L}\p{N}'’]+/gu, (w, i) => (i > 0 && SMALL.has(w)) ? w : cap(w)),
  sentence: s => s.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\bi\b/g, 'I'),
  camel: s => words(s).map((w, i) => i ? cap(w) : w.toLowerCase()).join(''),
  pascal: s => words(s).map(cap).join(''),
  snake: s => words(s).map(w => w.toLowerCase()).join('_'),
  kebab: s => words(s).map(w => w.toLowerCase()).join('-'),
  constant: s => words(s).map(w => w.toUpperCase()).join('_'),
  dot: s => words(s).map(w => w.toLowerCase()).join('.'),
  path: s => words(s).map(w => w.toLowerCase()).join('/'),
  train: s => words(s).map(cap).join('-'),
  alternating: s => [...s].map((ch, i) => i % 2 ? ch.toUpperCase() : ch.toLowerCase()).join(''),
  inverse: s => [...s].map(ch => ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()).join(''),
};
export const perLine = (fn) => s => s.split('\n').map(fn).join('\n');

export function slugify(s, sep = '-', lower = true) {
  let t = s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '');
  t = t.replace(/[^A-Za-z0-9]+/g, sep).replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '');
  return lower ? t.toLowerCase() : t;
}

// Unicode styled alphabets (Mathematical Alphanumeric Symbols and friends).
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', a = 'abcdefghijklmnopqrstuvwxyz', D = '0123456789';
function mathMap(upperStart, lowerStart, digitStart, exceptions = {}) {
  const m = {};
  [...A].forEach((c, i) => m[c] = exceptions[c] || String.fromCodePoint(upperStart + i));
  [...a].forEach((c, i) => m[c] = exceptions[c] || String.fromCodePoint(lowerStart + i));
  if (digitStart) [...D].forEach((c, i) => m[c] = String.fromCodePoint(digitStart + i));
  return m;
}
export const STYLES = {
  bold: mathMap(0x1D400, 0x1D41A, 0x1D7CE),
  italic: mathMap(0x1D434, 0x1D44E, 0, { h: 'ℎ' }),
  boldItalic: mathMap(0x1D468, 0x1D482),
  script: mathMap(0x1D49C, 0x1D4B6, 0, { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' }),
  boldScript: mathMap(0x1D4D0, 0x1D4EA),
  fraktur: mathMap(0x1D504, 0x1D51E, 0, { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' }),
  boldFraktur: mathMap(0x1D56C, 0x1D586),
  doubleStruck: mathMap(0x1D538, 0x1D552, 0x1D7D8, { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' }),
  sans: mathMap(0x1D5A0, 0x1D5BA, 0x1D7E2),
  sansBold: mathMap(0x1D5D4, 0x1D5EE, 0x1D7EC),
  sansItalic: mathMap(0x1D608, 0x1D622),
  sansBoldItalic: mathMap(0x1D63C, 0x1D656),
  mono: mathMap(0x1D670, 0x1D68A, 0x1D7F6),
  fullwidth: Object.fromEntries([...A, ...a, ...D].map(c => [c, String.fromCodePoint(c.charCodeAt(0) + 0xFEE0)])),
  bubble: Object.fromEntries([...[...A].map((c, i) => [c, String.fromCodePoint(0x24B6 + i)]), ...[...a].map((c, i) => [c, String.fromCodePoint(0x24D0 + i)]), ['0', '⓪'], ...[...'123456789'].map((c, i) => [c, String.fromCodePoint(0x2460 + i)])]),
  blackBubble: Object.fromEntries([...[...A].map((c, i) => [c, String.fromCodePoint(0x1F150 + i)]), ...[...a].map((c, i) => [c, String.fromCodePoint(0x1F150 + i)])]),
  squared: Object.fromEntries([...[...A].map((c, i) => [c, String.fromCodePoint(0x1F130 + i)]), ...[...a].map((c, i) => [c, String.fromCodePoint(0x1F130 + i)])]),
  smallCaps: Object.fromEntries([...a].map((c, i) => [c, 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ'[i]])),
};
export const STYLE_NAMES = {
  bold: 'Bold', italic: 'Italic', boldItalic: 'Bold italic', script: 'Script (cursive)', boldScript: 'Bold script', fraktur: 'Gothic',
  boldFraktur: 'Bold gothic', doubleStruck: 'Double-struck', sans: 'Sans', sansBold: 'Sans bold', sansItalic: 'Sans italic',
  sansBoldItalic: 'Sans bold italic', mono: 'Monospace', fullwidth: 'Wide', bubble: 'Bubble', blackBubble: 'Dark bubble', squared: 'Squared', smallCaps: 'Small caps',
};
export const styleText = (s, style) => [...s].map(c => STYLES[style][c] ?? c).join('');
export const combine = (s, mark) => [...s].map(c => /\s/.test(c) ? c : c + mark).join('');
export const decorations = {
  strike: s => combine(s, '̶'), slash: s => combine(s, '̸'), underline: s => combine(s, '̲'), doubleUnderline: s => combine(s, '̳'),
};
const FLIP = { a: 'ɐ', b: 'q', c: 'ɔ', d: 'p', e: 'ǝ', f: 'ɟ', g: 'ƃ', h: 'ɥ', i: 'ᴉ', j: 'ɾ', k: 'ʞ', l: 'l', m: 'ɯ', n: 'u', o: 'o', p: 'd', q: 'b', r: 'ɹ', s: 's', t: 'ʇ', u: 'n', v: 'ʌ', w: 'ʍ', x: 'x', y: 'ʎ', z: 'z',
  A: '∀', B: 'ᗺ', C: 'Ɔ', D: 'ᗡ', E: 'Ǝ', F: 'Ⅎ', G: '⅁', H: 'H', I: 'I', J: 'ſ', K: 'ꓘ', L: '˥', M: 'W', N: 'N', O: 'O', P: 'Ԁ', Q: 'Ό', R: 'ᴚ', S: 'S', T: '⊥', U: '∩', V: 'Λ', W: 'M', X: 'X', Y: '⅄', Z: 'Z',
  '1': 'Ɩ', '2': 'ᄅ', '3': 'Ɛ', '4': 'ㄣ', '5': 'ϛ', '6': '9', '7': 'ㄥ', '8': '8', '9': '6', '0': '0', '.': '˙', ',': "'", "'": ',', '"': '„', '?': '¿', '!': '¡', '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '&': '⅋', '_': '‾' };
export const upsideDown = s => [...s].reverse().map(c => FLIP[c] ?? c).join('');
// Reverse map: any styled char back to plain ASCII.
let plainMap;
export function toPlain(s) {
  if (!plainMap) {
    plainMap = {};
    for (const m of Object.values(STYLES)) for (const [k, v] of Object.entries(m)) plainMap[v] = plainMap[v] || k;
    for (const [k, v] of Object.entries(FLIP)) if (!plainMap[v] && !/[A-Za-z0-9]/.test(v)) plainMap[v] = k;
  }
  return [...s.normalize('NFC')].map(c => plainMap[c] ?? c).join('').replace(/[̀-̶̸̲̳ͯ]/g, '');
}

export const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-', '"': '.-..-.', '$': '...-..-', '@': '.--.-.' };
export const toMorse = s => s.toUpperCase().split(/\s+/).filter(Boolean).map(w => [...w].map(c => MORSE[c] ?? '').filter(Boolean).join(' ')).join(' / ');
export const fromMorse = s => { const r = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k])); return s.trim().split(/\s*\/\s*|\s{3,}/).map(w => w.split(/\s+/).map(c => r[c] ?? (c ? '?' : '')).join('')).join(' '); };

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(bytes, pad = true) {
  let bits = 0, val = 0, out = '';
  for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  if (pad) while (out.length % 8) out += '=';
  return out;
}
export function base32Decode(str) {
  const s = str.toUpperCase().replace(/[=\s]/g, '');
  let bits = 0, val = 0; const out = [];
  for (const c of s) { const i = B32.indexOf(c); if (i < 0) throw new Error(`"${c}" is not a Base32 character.`); val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
export const rot = (s, n = 13) => s.replace(/[a-z]/gi, c => { const b = c <= 'Z' ? 65 : 97; return String.fromCharCode((c.charCodeAt(0) - b + n) % 26 + b); });

export const LOREM = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(' ');

export function countSyllables(word) {
  word = word.toLowerCase().replace(/[^a-z]/g, '');
  if (word.length <= 3) return word ? 1 : 0;
  word = word.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const m = word.match(/[aeiouy]{1,2}/g); return m ? m.length : 1;
}
export function textStats(t) {
  const w = t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
  const sentences = (t.match(/[^.!?\n]+[.!?]+(?=\s|$)|[^.!?\n]+$/gm) || []).filter(x => x.trim().length > 0);
  const paragraphs = t.split(/\n\s*\n/).filter(p => p.trim());
  const lines = t ? t.split('\n').length : 0;
  const syl = w.reduce((s, x) => s + countSyllables(x), 0);
  const wc = w.length, sc = Math.max(sentences.length, wc ? 1 : 0);
  const flesch = wc ? 206.835 - 1.015 * (wc / sc) - 84.6 * (syl / wc) : 0;
  const grade = wc ? 0.39 * (wc / sc) + 11.8 * (syl / wc) - 15.59 : 0;
  const freq = new Map(); for (const x of w) { const k = x.toLowerCase(); freq.set(k, (freq.get(k) || 0) + 1); }
  return {
    words: wc, chars: [...t].length, charsNoSpaces: [...t.replace(/\s/g, '')].length, letters: (t.match(/\p{L}/gu) || []).length,
    sentences: sentences.length, paragraphs: paragraphs.length, lines, syllables: syl, unique: freq.size,
    avgWord: wc ? w.reduce((s, x) => s + x.length, 0) / wc : 0, avgSentence: sc ? wc / sc : 0,
    readMin: wc / 238, speakMin: wc / 140, flesch, grade, freq, bytes: new TextEncoder().encode(t).length,
  };
}
export const fmtMin = m => { const s = Math.round(m * 60); return s < 60 ? `${s} sec` : `${Math.floor(s / 60)} min ${s % 60 ? (s % 60) + ' sec' : ''}`.trim(); };
