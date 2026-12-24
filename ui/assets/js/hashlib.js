// Hashing helpers: MD5, CRC32, the SHA family and HMAC, all worked out in Rust.
// For files, use hashFile and hashFiles from filesnative.js: they stream and show progress.
import { hex, utf8 } from './ui.js';
import { callMeta } from './native.js';

export const ALGOS = ['MD5', 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'];
const bytesOf = d => typeof d === 'string' ? utf8.enc(d) : d;
const unhex = s => Uint8Array.from(s.match(/../g) || [], x => parseInt(x, 16));
/** Several algorithms at once: { MD5: 'hex…' }. With a key, HMACs. */
export async function digestAll(algos, data, key) { return (await callMeta('files.hash', { algos, ...(key == null ? {} : { key: hex(bytesOf(key)) }) }, [{ name: '', data: bytesOf(data) }]))[0]; }
export async function digestHex(algo, data) { return (await digestAll([algo], data))[algo]; }
/** The digest as bytes (CRC32 as hex text). */
export async function digest(algo, data) { const h = await digestHex(algo, data); return algo === 'CRC32' ? h : unhex(h); }
export async function hmac(algo, key, msg) { return unhex((await digestAll([algo], msg, key))[algo]); }
