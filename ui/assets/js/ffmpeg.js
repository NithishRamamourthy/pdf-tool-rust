// ffmpeg.wasm helper: one shared instance, loaded on first use from the vendored files.
import { BASE } from './ui.js';
let ffP = null, busy = Promise.resolve(); const logs = [];
export function loadFF() {
  return ffP ||= (async () => {
    const { FFmpeg } = await import(BASE + 'vendor/ffmpeg/ffmpeg/classes.js');
    const ff = new FFmpeg(); ff.on('log', ({ message }) => { logs.push(message); if (logs.length > 400) logs.shift(); });
    await ff.load({ coreURL: BASE + 'vendor/ffmpeg/ffmpeg-core.js', wasmURL: BASE + 'vendor/ffmpeg/ffmpeg-core.wasm' });
    return ff;
  })().catch(e => { ffP = null; throw e; });
}
const toBytes = async d => d instanceof Uint8Array ? d.slice() : new Uint8Array(await (d instanceof Blob ? d.arrayBuffer() : d));
// Run one ffmpeg command. inputs: { name: File|Blob|Uint8Array }. outputs: list of names to read back (or a single name).
export function ffrun(args, inputs, outputs, onProgress) {
  const job = busy.then(async () => {
    const ff = await loadFF(); logs.length = 0;
    const prog = ({ progress }) => onProgress && onProgress(Math.max(0, Math.min(1, progress)));
    ff.on('progress', prog);
    try {
      for (const [n, d] of Object.entries(inputs)) await ff.writeFile(n, await toBytes(d));
      const rc = await ff.exec(args);
      const names = Array.isArray(outputs) ? outputs : [outputs]; const res = {};
      for (const n of names) { try { res[n] = await ff.readFile(n); } catch (e) { } }
      if (rc !== 0 && !Object.values(res).some(x => x?.length)) throw new Error('ffmpeg could not process this file.\n' + logs.slice(-6).join('\n'));
      for (const n of [...Object.keys(inputs), ...names]) { try { await ff.deleteFile(n); } catch (e) { } }
      return Array.isArray(outputs) ? res : res[outputs];
    } finally { ff.off('progress', prog); }
  });
  busy = job.catch(() => { }); return job;
}
// List files ffmpeg wrote matching a prefix (for frame sequences), read and delete them.
export async function ffcollect(prefix) { const ff = await loadFF(); const list = (await ff.listDir('/')).filter(e => !e.isDir && e.name.startsWith(prefix)).map(e => e.name).sort(); const out = []; for (const n of list) { out.push({ name: n, data: await ff.readFile(n) }); await ff.deleteFile(n); } return out; }
export const ffLog = () => logs.join('\n');
