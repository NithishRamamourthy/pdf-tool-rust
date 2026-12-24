// QR code generator (cfg.kind: text | wifi | vcard | url | email | sms | geo | event).
import { h, field, input, select, textarea, check, color, btn, lib, download, err, debounce, range } from '../assets/js/ui.js';
import { encode } from '../assets/js/imgio.js';
import { controls } from './_controls.js';

const esc = s => String(s).replace(/([\;,:"])/g, '\\$1');
const KINDS = {
  text: { inputs: [{ key: 'text', type: 'textarea', label: 'Text or link', value: 'https://example.com' }], build: s => s.text },
  url: { inputs: [{ key: 'url', label: 'Web address', value: 'https://example.com', grow: 1 }], build: s => s.url },
  wifi: { inputs: [{ key: 'ssid', label: 'Network name (SSID)', value: 'Home WiFi' }, { key: 'pass', label: 'Password', value: '' }, { key: 'sec', type: 'select', label: 'Security', options: [['WPA', 'WPA / WPA2 / WPA3'], ['WEP', 'WEP'], ['nopass', 'None (open)']], value: 'WPA' }, { key: 'hidden', type: 'check', label: 'Hidden network' }], build: s => `WIFI:T:${s.sec};S:${esc(s.ssid)};${s.sec !== 'nopass' ? `P:${esc(s.pass)};` : ''}${s.hidden ? 'H:true;' : ''};`, note: 'Phones that scan this join the network without typing the password. Anyone who sees the code can join too.' },
  vcard: { inputs: [{ key: 'first', label: 'First name', value: 'Alex' }, { key: 'last', label: 'Last name', value: 'Taylor' }, { key: 'org', label: 'Company', value: '' }, { key: 'title', label: 'Job title', value: '' }, { key: 'tel', label: 'Phone', value: '' }, { key: 'email', label: 'Email', value: '' }, { key: 'url', label: 'Website', value: '' }, { key: 'adr', label: 'Address', value: '' }, { key: 'note', label: 'Note', value: '' }],
    build: s => ['BEGIN:VCARD', 'VERSION:3.0', `N:${esc(s.last)};${esc(s.first)};;;`, `FN:${esc([s.first, s.last].filter(Boolean).join(' '))}`, s.org && `ORG:${esc(s.org)}`, s.title && `TITLE:${esc(s.title)}`, s.tel && `TEL;TYPE=CELL:${s.tel}`, s.email && `EMAIL:${s.email}`, s.url && `URL:${s.url}`, s.adr && `ADR;TYPE=WORK:;;${esc(s.adr)};;;;`, s.note && `NOTE:${esc(s.note)}`, 'END:VCARD'].filter(Boolean).join('\n'), vcf: true },
  email: { inputs: [{ key: 'to', label: 'To', value: 'someone@example.com' }, { key: 'sub', label: 'Subject', value: 'Hello' }, { key: 'body', type: 'textarea', label: 'Message', value: '' }], build: s => `mailto:${s.to}?${new URLSearchParams({ subject: s.sub, body: s.body }).toString().replace(/\+/g, '%20')}` },
  sms: { inputs: [{ key: 'to', label: 'Phone number', value: '+61400000000' }, { key: 'body', type: 'textarea', label: 'Message', value: '' }], build: s => `SMSTO:${s.to}:${s.body}` },
  geo: { inputs: [{ key: 'lat', label: 'Latitude', value: '-33.8568' }, { key: 'lng', label: 'Longitude', value: '151.2153' }], build: s => `geo:${s.lat},${s.lng}` },
  event: { inputs: [{ key: 'title', label: 'Event', value: 'Team lunch' }, { key: 'start', type: 'datetime', label: 'Starts', value: '' }, { key: 'end', type: 'datetime', label: 'Ends', value: '' }, { key: 'loc', label: 'Location', value: '' }], build: s => { const f = v => v ? new Date(v).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '') : ''; return ['BEGIN:VEVENT', `SUMMARY:${esc(s.title)}`, s.start && `DTSTART:${f(s.start)}`, s.end && `DTEND:${f(s.end)}`, s.loc && `LOCATION:${esc(s.loc)}`, 'END:VEVENT'].filter(Boolean).join('\n'); } },
};
export async function qrMatrix(text, ecc = 'M') { const qrcode = await lib.qrcode(); const q = qrcode(0, ecc); q.addData(unescape(encodeURIComponent(text)), 'Byte'); q.make(); const n = q.getModuleCount(); return { n, at: (r, c) => q.isDark(r, c) }; }
export function qrSVG(m, { fg = '#000', bg = '#fff', margin = 4, style = 'square' } = {}) {
  const N = m.n + margin * 2; let d = '';
  const finder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= m.n - 7) || (r >= m.n - 7 && c < 7);
  for (let r = 0; r < m.n; r++) for (let c = 0; c < m.n; c++) if (m.at(r, c)) { const x = c + margin, y = r + margin;
    if (style === 'square' || finder(r, c)) d += `M${x},${y}h1v1h-1z`;
    else if (style === 'dots') d += `M${x},${y + .5}a.5,.5 0 1,0 1,0a.5,.5 0 1,0 -1,0z`;
    else d += `M${x + .3},${y}h.4a.3,.3 0 0 1 .3.3v.4a.3,.3 0 0 1-.3.3h-.4a.3,.3 0 0 1-.3-.3v-.4a.3,.3 0 0 1 .3-.3z`; }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" shape-rendering="${style === 'square' ? 'crispEdges' : 'auto'}"><rect width="100%" height="100%" fill="${bg}"/><path d="${d}" fill="${fg}"/></svg>`;
}
export default function mount(root, ctx) {
  const K = KINDS[ctx.cfg.kind || 'text']; const st = {};
  const out = h('div', { class: 'qr-out' }); const msg = h('div'); const raw = h('pre', { class: 'out-pre', style: { maxHeight: '140px' } });
  const fg = color('#111111'), bg = color('#ffffff'); const ecc = select([['L', 'Low (7%)'], ['M', 'Medium (15%)'], ['Q', 'Quartile (25%)'], ['H', 'High (30%)']], 'M');
  const style = select([['square', 'Square'], ['rounded', 'Rounded']], 'square'); const size = range('PNG size', { min: 128, max: 2048, step: 64, value: 1024, unit: 'px' });
  const logo = h('input', { type: 'file', accept: 'image/*' }); let logoImg = null;
  logo.addEventListener('change', async () => { const f = logo.files[0]; if (!f) { logoImg = null; return run(); } logoImg = new Image(); logoImg.src = URL.createObjectURL(f); await logoImg.decode(); ecc.value = 'H'; run(); });
  let svg = '', text = '';
  async function run() {
    msg.replaceChildren(); text = K.build(st); raw.textContent = text;
    if (!text) { out.replaceChildren(); return; }
    try { const m = await qrMatrix(text, ecc.value); svg = qrSVG(m, { fg: fg.value, bg: bg.value, style: style.value });
      out.innerHTML = svg; if (logoImg) { const s = out.querySelector('svg'); const vb = s.viewBox.baseVal.width; const w = vb * .22; s.insertAdjacentHTML('beforeend', `<rect x="${(vb - w) / 2 - .5}" y="${(vb - w) / 2 - .5}" width="${w + 1}" height="${w + 1}" fill="${bg.value}" rx="1"/><image href="${logoImg.src}" x="${(vb - w) / 2}" y="${(vb - w) / 2}" width="${w}" height="${w}"/>`); svg = s.outerHTML; }
    } catch (e) { out.replaceChildren(); const m = String(e?.message || e); msg.replaceChildren(err(/overflow|too long|length/i.test(m) ? 'That is too much text for one QR code. Try a shorter text or a lower error correction level.' : m)); }
  }
  async function png() { const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/href="blob:[^"]+"/, logoImg ? `href="${await toData(logoImg)}"` : '')); await img.decode(); const c = document.createElement('canvas'); c.width = c.height = size.value; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); download(await encode(c, 'png'), 'qr-code.png'); }
  const toData = async im => { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); return c.toDataURL(); };
  const deb = debounce(run, 150);
  root.append(controls(K.inputs, st, deb), K.note ? h('div', { class: 'note' }, K.note) : null,
    h('div', { class: 'row' }, field('Colour', fg), field('Background', bg), field('Error correction', ecc), field('Style', style), field('Logo in the middle (optional)', logo)), size,
    h('div', { class: 'cols' }, out, h('div', { class: 'stack' }, msg, btn('Download PNG', png, 'primary'), btn('Download SVG', () => download(svg, 'qr-code.svg', 'image/svg+xml'), ''), K.vcf ? btn('Download contact (.vcf)', () => download(text, 'contact.vcf', 'text/vcard'), 'small') : null, field('Encoded content', raw))));
  [ecc, style].forEach(x => x.addEventListener('change', run)); [fg, bg].forEach(x => x.addEventListener('input', deb));
  run();
}
