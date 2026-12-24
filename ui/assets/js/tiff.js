// Multi-page TIFF writer. pages: [{ width, height, rgba: Uint8ClampedArray }]
// mode: 'rgb' (24-bit, Deflate), 'gray' (8-bit, Deflate), 'bw' (1-bit, PackBits), compress: true/false, dpi
import { lib } from './ui.js';

function packBits(src) { const out = []; let i = 0; const n = src.length;
  while (i < n) { let run = 1; while (i + run < n && run < 128 && src[i + run] === src[i]) run++;
    if (run > 1) { out.push(257 - run, src[i]); i += run; continue; }
    let j = i + 1; while (j < n && j - i < 128 && !(j + 1 < n && src[j] === src[j + 1])) j++; out.push(j - i - 1); for (let k = i; k < j; k++) out.push(src[k]); i = j; }
  return Uint8Array.from(out); }

export async function encodeTiff(pages, { mode = 'rgb', compress = true, dpi = 150, threshold = 160 } = {}) { const { zlibSync } = compress ? await lib.fflate() : {};
  const strips = pages.map(p => { const { width: w, height: h, rgba } = p; let raw, spp = 1, bps = 8;
    if (mode === 'rgb') { spp = 3; raw = new Uint8Array(w * h * 3); for (let i = 0, j = 0; i < rgba.length; i += 4) { const a = rgba[i + 3] / 255; raw[j++] = rgba[i] * a + 255 * (1 - a); raw[j++] = rgba[i + 1] * a + 255 * (1 - a); raw[j++] = rgba[i + 2] * a + 255 * (1 - a); } }
    else if (mode === 'gray') { raw = new Uint8Array(w * h); for (let i = 0, j = 0; i < rgba.length; i += 4) { const a = rgba[i + 3] / 255; raw[j++] = (rgba[i] * .299 + rgba[i + 1] * .587 + rgba[i + 2] * .114) * a + 255 * (1 - a); } }
    else { bps = 1; const rb = Math.ceil(w / 8); raw = new Uint8Array(rb * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; const a = rgba[i + 3] / 255; const l = (rgba[i] * .299 + rgba[i + 1] * .587 + rgba[i + 2] * .114) * a + 255 * (1 - a); if (l < threshold) raw[y * rb + (x >> 3)] |= 0x80 >> (x & 7); } }
    let data = raw, comp = 1; if (compress) { if (mode === 'bw') { const rb = Math.ceil(w / 8); const parts = []; let len = 0; for (let y = 0; y < h; y++) { const pk = packBits(raw.subarray(y * rb, (y + 1) * rb)); parts.push(pk); len += pk.length; } data = new Uint8Array(len); let o = 0; for (const pk of parts) { data.set(pk, o); o += pk.length; } comp = 32773; } else { data = zlibSync(raw, { level: 6 }); comp = 8; } }
    return { w, h, spp, bps, comp, data }; });
  // layout: header, then for each page: data, extra values, IFD
  const chunks = []; let off = 8; const push = b => { const at = off; chunks.push(b); off += b.length; if (off & 1) { chunks.push(new Uint8Array(1)); off++; } return at; };
  const ifdOffsets = []; const pending = [];
  strips.forEach((s, pi) => { const dataAt = push(s.data); const bpsAt = s.spp === 3 ? push(u16([8, 8, 8])) : 0; const resAt = push(u32([dpi, 1, dpi, 1]));
    const tags = [[256, 4, 1, s.w], [257, 4, 1, s.h], [258, 3, s.spp, s.spp === 3 ? bpsAt : s.bps], [259, 3, 1, s.comp], [262, 3, 1, s.spp === 3 ? 2 : s.bps === 1 ? 0 : 1], [273, 4, 1, dataAt], [277, 3, 1, s.spp], [278, 4, 1, s.h], [279, 4, 1, s.data.length], [282, 5, 1, resAt], [283, 5, 1, resAt + 8], [284, 3, 1, 1], [296, 3, 1, 2], [297, 3, 2, [pi, strips.length]]];
    const ifd = new Uint8Array(2 + tags.length * 12 + 4); const dv = new DataView(ifd.buffer); dv.setUint16(0, tags.length, true);
    tags.forEach(([tag, type, count, val], i) => { const o = 2 + i * 12; dv.setUint16(o, tag, true); dv.setUint16(o + 2, type, true); dv.setUint32(o + 4, count, true); if (Array.isArray(val)) { dv.setUint16(o + 8, val[0], true); dv.setUint16(o + 10, val[1], true); } else if (type === 3 && count === 1) dv.setUint16(o + 8, val, true); else dv.setUint32(o + 8, val, true); });
    const at = push(ifd); ifdOffsets.push(at); pending.push({ ifd, dv, next: 2 + tags.length * 12 }); });
  pending.forEach((p, i) => p.dv.setUint32(p.next, ifdOffsets[i + 1] || 0, true));
  const out = new Uint8Array(off); out.set([0x49, 0x49, 42, 0]); new DataView(out.buffer).setUint32(4, ifdOffsets[0], true); let o = 8; for (const c of chunks) { out.set(c, o); o += c.length; } return out; }
const u16 = a => { const b = new Uint8Array(a.length * 2); const d = new DataView(b.buffer); a.forEach((v, i) => d.setUint16(i * 2, v, true)); return b; };
const u32 = a => { const b = new Uint8Array(a.length * 4); const d = new DataView(b.buffer); a.forEach((v, i) => d.setUint32(i * 4, v, true)); return b; };
