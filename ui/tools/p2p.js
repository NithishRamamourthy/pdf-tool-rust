// Share files device to device: a direct WebRTC link between two computers, set up with two codes.
// Files go straight from one to the other, in pieces, with progress and a short chat.
import { h, btn, download, toast, fmtBytes, fileZone, progressBar } from '../assets/js/ui.js';
import { pairing } from '../assets/js/rtc.js';

const CHUNK = 64 * 1024, HOLD = 8 << 20;
// Pieces that have arrived move into a Blob every few megabytes. Blobs are kept outside the page's memory, and on disk when they get big, so a large file is never held twice.
const settle = r => { if (r.parts.length) r.done.push(new Blob(r.parts)); r.parts = []; r.held = 0; };
export default function mount(root, ctx) { let ch = null; const queue = []; let sending = false; const recv = new Map(); const log = h('div', { class: 'chat', style: { maxHeight: '260px', overflow: 'auto' } });
  const say = (who, text, extra) => { log.append(h('div', { class: 'msg ' + (who === 'me' ? 'me' : 'bot') }, text, extra || '')); log.scrollTop = 1e9; };
  const share = h('div', { class: 'stack', style: { display: 'none' } });
  const zone = fileZone({ multiple: true, label: 'Choose files to send', sub: 'Any kind of file, any size your device can hold', onFiles: fs => { if (!ch) return toast('Connect first.', 'bad'); for (const f of fs) queue.push(f); pump(); } });
  const msg = h('input', { type: 'text', placeholder: 'Type a message', style: { flex: 1 }, onkeydown: e => { if (e.key === 'Enter') sendMsg(); } }); const sendMsg = () => { const t = msg.value.trim(); if (!t || !ch) return; ch.send(JSON.stringify({ k: 'msg', t })); say('me', t); msg.value = ''; };
  share.append(zone, h('div', { class: 'row' }, msg, btn('Send', sendMsg)), log);
  async function pump() { if (sending) return; sending = true; while (queue.length && ch?.readyState === 'open') { const f = queue.shift(); const id = Math.random().toString(36).slice(2, 10); const bar = progressBar(); const row = h('div', { class: 'stack' }, h('span', {}, `Sending ${f.name} (${fmtBytes(f.size)})`), bar); say('me', '', row);
      ch.send(JSON.stringify({ k: 'file', id, name: f.name, size: f.size, type: f.type })); let off = 0; ch.bufferedAmountLowThreshold = CHUNK * 8;
      while (off < f.size) { if (ch.bufferedAmount > CHUNK * 32) await new Promise(r => { ch.onbufferedamountlow = () => { ch.onbufferedamountlow = null; r(); }; }); const buf = await f.slice(off, off + CHUNK).arrayBuffer(); const hd = new TextEncoder().encode(id.padEnd(8)); const out = new Uint8Array(8 + buf.byteLength); out.set(hd); out.set(new Uint8Array(buf), 8); ch.send(out); off += buf.byteLength; bar.set(off / f.size); }
      ch.send(JSON.stringify({ k: 'end', id })); row.firstChild.textContent = `Sent ${f.name} (${fmtBytes(f.size)})`; }
    sending = false; }
  function onData(e) { if (typeof e.data === 'string') { const m = JSON.parse(e.data); if (m.k === 'msg') say('them', m.t);
      else if (m.k === 'file') { const bar = progressBar(); const row = h('div', { class: 'stack' }, h('span', {}, `Receiving ${m.name} (${fmtBytes(m.size)})`), bar); recv.set(m.id, { ...m, parts: [], done: [], held: 0, got: 0, bar, row }); say('them', '', row); }
      else if (m.k === 'end') { const r = recv.get(m.id); if (!r) return; recv.delete(m.id); settle(r); const blob = new Blob(r.done, { type: r.type || 'application/octet-stream' }); const ok = blob.size === r.size; r.row.firstChild.textContent = ok ? `Received ${r.name} (${fmtBytes(r.size)})` : `${r.name} arrived incomplete (${fmtBytes(blob.size)} of ${fmtBytes(r.size)})`;
        r.row.append(btn('Save ' + r.name, () => download(blob, r.name), 'primary')); if (ok) download(blob, r.name); } return; }
    const b = new Uint8Array(e.data); const id = new TextDecoder().decode(b.subarray(0, 8)).trim(); const r = recv.get(id); if (!r) return; r.parts.push(b.slice(8)); r.held += b.length - 8; if (r.held >= HOLD) settle(r); r.got += b.length - 8; r.bar.set(r.got / r.size); }
  const pair = pairing({ onOpen: c => { ch = c; c.onmessage = onData; share.style.display = ''; say('them', 'Connected. Files you choose go straight to the other device.'); pump(); }, onClose: () => { ch = null; share.style.display = 'none'; } });
  root.append(h('div', { class: 'note' }, 'Open this tool on both computers. One starts a connection and sends its code to the other (by message or QR code); the other sends a reply code back. Then files go directly between the two.'), pair.el, share,
    h('div', { class: 'note' }, 'Files are not uploaded anywhere. Two computers on the same network connect without the internet. Across the internet, a public STUN server only helps them find each other, and some strict office or mobile networks block direct links.'));
  if (ctx.files?.length) toast('Connect first, then choose the files again.'); }
