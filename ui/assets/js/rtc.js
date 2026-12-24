// Direct connections between two computers (WebRTC data channels) set up by swapping two short codes,
// by copy and paste or QR code. No server carries the data; a public STUN server only helps the two
// devices find each other's network address. On the same network they connect without it, by their local addresses.
import { h, btn, lib, toast, copy } from './ui.js';
import { callMeta } from './native.js';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
const b64u = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
async function pack(desc) { const f = await lib.fflate(); return 'FB1.' + b64u(f.deflateSync(new TextEncoder().encode(JSON.stringify({ t: desc.type, s: desc.sdp })), { level: 9 })); }
async function unpack(code) { const f = await lib.fflate(); const m = String(code).trim().replace(/\s+/g, '').match(/FB1\.([\w-]+)/); if (!m) throw new Error('That does not look like a connection code.'); const o = JSON.parse(new TextDecoder().decode(f.inflateSync(unb64u(m[1])))); return { type: o.t, sdp: o.s }; }
const gathered = pc => new Promise(res => { if (pc.iceGatheringState === 'complete') return res(); const t = setTimeout(res, 4000); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } }); });

// The web view hides this computer's local addresses behind made-up names ending in .local, which many networks and firewalls cannot look up.
// The person hands the code over themselves, so the real addresses go in next to those names, and two computers on one network find each other with no server at all.
async function withLocal(desc) {
  const hidden = /^a=candidate:(\S+) (\d+) (\S+) (\d+) (\S+\.local) (\d+) typ host(.*)$/gm; if (!hidden.test(desc.sdp)) return desc; hidden.lastIndex = 0;
  let ips = []; try { ips = (await callMeta('files.addresses')).slice(0, 4); } catch { } if (!ips.length) return desc;
  let k = 0; const sdp = desc.sdp.replace(hidden, (line, id, comp, proto, prio, name, port, rest) => [line, ...(proto.toLowerCase() === 'udp' ? ips.map(ip => `a=candidate:${90 + k++} ${comp} ${proto} ${prio} ${ip} ${port} typ host${rest}`) : [])].join('\r\n'));
  return { type: desc.type, sdp };
}

// A connection: call host() or join(code); onOpen(channel) fires when the link is up.
export function peer({ label = 'fb', onOpen, onClose, onState } = {}) { const pc = new RTCPeerConnection({ iceServers: ICE }); let ch = null;
  const wire = c => { ch = c; c.binaryType = 'arraybuffer'; c.onopen = () => onOpen?.(c); c.onclose = () => onClose?.(); };
  pc.ondatachannel = e => wire(e.channel); pc.onconnectionstatechange = () => { onState?.(pc.connectionState); if (['failed', 'closed'].includes(pc.connectionState)) onClose?.(); };
  return { pc, get channel() { return ch; },
    async host() { wire(pc.createDataChannel(label, { ordered: true })); await pc.setLocalDescription(await pc.createOffer()); await gathered(pc); return pack(await withLocal(pc.localDescription)); },
    async join(code) { const d = await unpack(code); if (d.type !== 'offer') throw new Error('This is a reply code. Paste it on the device that started the connection.'); await pc.setRemoteDescription(d); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc); return pack(await withLocal(pc.localDescription)); },
    async finish(code) { const d = await unpack(code); if (d.type !== 'answer') throw new Error('This is a starting code. Paste the reply code from the other device.'); await pc.setRemoteDescription(d); },
    close() { try { pc.close(); } catch { } } }; }

async function qrImg(text) { try { const q = (await lib.qrcode())(0, 'L'); q.addData(text); q.make(); return h('img', { src: q.createDataURL(4, 8), alt: 'QR code', style: { width: '220px', imageRendering: 'pixelated', background: '#fff', borderRadius: '6px' } }); } catch { return h('div', { class: 'note' }, 'This code is too long for a QR code; copy it instead.'); } }

// Read a QR code with the camera; resolves with its text.
export function scanQR() { return new Promise(async (res, rej) => { let stream; try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } }); } catch { return rej(new Error('The camera could not be opened.')); }
  const jsQR = await lib.jsqr(); const v = h('video', { autoplay: true, playsInline: true, muted: true, style: { width: '100%', maxWidth: '360px', borderRadius: '8px' } }); v.srcObject = stream; const c = document.createElement('canvas'); const x = c.getContext('2d', { willReadFrequently: true });
  const box = h('div', { class: 'stack', style: { position: 'fixed', inset: '10% 5% auto', margin: 'auto', maxWidth: '400px', zIndex: 50, background: 'var(--panel)', padding: '14px', borderRadius: 'var(--r)', boxShadow: '0 8px 40px rgba(0,0,0,.35)' } }, h('b', {}, 'Point the camera at the code'), v, btn('Cancel', () => stop(new Error('cancelled'))));
  const stop = (e, val) => { stream.getTracks().forEach(t => t.stop()); box.remove(); e ? rej(e) : res(val); }; document.body.append(box);
  const tick = () => { if (!box.isConnected) return; if (v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; x.drawImage(v, 0, 0); const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height); if (r?.data?.includes('FB1.')) return stop(null, r.data); } requestAnimationFrame(tick); }; tick(); }); }

// The pairing panel: two buttons, code boxes, QR codes. Calls onOpen(channel, peer) when connected.
export function pairing({ onOpen, onClose, what = 'connect' } = {}) { let p = null; const state = h('div', { class: 'note' }); const body = h('div', { class: 'stack' });
  const codeOut = async code => h('div', { class: 'stack' }, h('textarea', { readOnly: true, rows: 3, class: 'code-box', value: code }), h('div', { class: 'row', style: { alignItems: 'flex-start', flexWrap: 'wrap' } }, btn('Copy code', async () => { await copy(code); toast('Code copied.'); }, 'primary'), await qrImg(code)));
  const codeIn = (label, go) => { const ta = h('textarea', { rows: 3, class: 'code-box', placeholder: 'Paste the code here' }); return h('div', { class: 'stack' }, h('b', {}, label), ta, h('div', { class: 'row' }, btn('Connect', async () => { try { await go(ta.value); } catch (e) { toast(e.message || String(e), 'bad'); } }, 'primary'), navigator.mediaDevices ? btn('Scan QR code', async () => { try { ta.value = await scanQR(); } catch (e) { if (e.message !== 'cancelled') toast(e.message, 'bad'); } }) : '')); };
  const fresh = () => { p?.close(); p = peer({ onOpen: c => { state.textContent = 'Connected directly.'; body.replaceChildren(h('div', { class: 'ok-box' }, 'Connected. Nothing goes through a server.'), btn('Disconnect', () => { p.close(); reset(); })); onOpen?.(c, p); }, onClose: () => { onClose?.(); reset('The connection closed.'); }, onState: s => { if (s === 'connecting') state.textContent = 'Connecting…'; } }); return p; };
  const reset = (msg = '') => { state.textContent = msg; body.replaceChildren(h('div', { class: 'row' }, btn('Start a connection', async () => { const pp = fresh(); state.textContent = 'Making a code…'; const code = await pp.host(); state.textContent = '';
      body.replaceChildren(h('b', {}, '1. Send this code to the other device'), await codeOut(code), codeIn('2. Paste the reply code from the other device', async v => { await pp.finish(v); state.textContent = 'Connecting…'; })); }, 'primary'),
    btn('Join with a code', () => { body.replaceChildren(codeIn('Paste the code from the other device', async v => { const pp = fresh(); state.textContent = 'Making a reply code…'; const reply = await pp.join(v); state.textContent = 'Waiting for the other device…'; body.replaceChildren(h('b', {}, 'Send this reply code back'), await codeOut(reply)); })); }))); };
  reset(); return { el: h('div', { class: 'stack' }, body, state), get peer() { return p; }, close: () => p?.close() }; }
