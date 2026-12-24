// Hashing helpers: MD5 and CRC32 in plain JS, SHA family and HMAC via Web Crypto.
import { hex, utf8 } from './ui.js';

export function md5(bytes) {
  if (typeof bytes === 'string') bytes = utf8.enc(bytes);
  const K = new Uint32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
  const len = bytes.length, nBlocks = ((len + 8) >> 6) + 1, words = new Uint32Array(nBlocks * 16);
  for (let i = 0; i < len; i++) words[i >> 2] |= bytes[i] << ((i % 4) * 8);
  words[len >> 2] |= 0x80 << ((len % 4) * 8);
  words[nBlocks * 16 - 2] = (len * 8) >>> 0; words[nBlocks * 16 - 1] = Math.floor(len / 0x20000000);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let blk = 0; blk < nBlocks; blk++) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g; const r = i >> 4;
      if (r === 0) { F = (B & C) | (~B & D); g = i; } else if (r === 1) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (r === 2) { F = B ^ C ^ D; g = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + words[blk * 16 + g]) >>> 0; A = D; D = C; C = B;
      const sh = S[r * 4 + (i % 4)]; B = (B + ((F << sh) | (F >>> (32 - sh)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16); const dv = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((v, i) => dv.setUint32(i * 4, v, true));
  return out;
}
let CRC;
export function crc32(bytes) {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}
export const ALGOS = ['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'];
export async function digest(algo, bytes) {
  if (typeof bytes === 'string') bytes = utf8.enc(bytes);
  if (algo === 'MD5') return md5(bytes);
  if (algo === 'CRC32') return crc32(bytes);
  return new Uint8Array(await crypto.subtle.digest(algo, bytes));
}
export async function digestHex(algo, bytes) { const d = await digest(algo, bytes); return typeof d === 'string' ? d : hex(d); }
export async function hmac(algo, key, msg) {
  if (typeof key === 'string') key = utf8.enc(key); if (typeof msg === 'string') msg = utf8.enc(msg);
  if (algo === 'MD5') {
    let k = key.length > 64 ? md5(key) : key; const kp = new Uint8Array(64); kp.set(k);
    const ip = kp.map(b => b ^ 0x36), op = kp.map(b => b ^ 0x5c);
    const inner = md5(new Uint8Array([...ip, ...msg])); return md5(new Uint8Array([...op, ...inner]));
  }
  if (!key.length) key = new Uint8Array(/384|512/.test(algo) ? 128 : 64); // an empty HMAC key equals a zero-filled block
  const ck = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: algo }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', ck, msg));
}
