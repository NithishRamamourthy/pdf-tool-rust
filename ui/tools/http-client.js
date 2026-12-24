// Send HTTP requests and inspect the response. The request goes out from Rust (crates/files/src/http_client.rs), so any server can be called and any header can be set.
import { h, field, btn, outBox, kv, err, statGrid, fmtBytes, copy, check, num, select, download } from '../assets/js/ui.js';
import { requestEditor, GEN } from './_req.js';
import { store } from '../assets/js/store.js';
import { call } from '../assets/js/native.js';
import { working, cancelled } from '../assets/js/filesnative.js';

const EXT = { 'application/json': 'json', 'text/html': 'html', 'text/plain': 'txt', 'text/csv': 'csv', 'application/xml': 'xml', 'text/xml': 'xml', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'application/pdf': 'pdf', 'application/zip': 'zip', 'text/css': 'css', 'text/javascript': 'js', 'application/javascript': 'js' };
export default function mount(root, ctx) {
  const last = store.get('httpclient', null);
  const ed = requestEditor(null, last || {});
  const follow = check('Follow redirects', last?.redirects ?? true); const wait = num(last?.timeout || 30, { min: 1, max: 3600, style: { width: '90px' } });
  const cap = select([['5', '5 MB'], ['50', '50 MB'], ['500', '500 MB']], String(last?.cap || 50));
  const res = h('div', { class: 'stack' });
  const send = btn('Send request', go, 'primary');
  async function go() {
    const r = ed.value(); const opt = { redirects: follow.input.checked, timeout: +wait.value || 30, cap: +cap.value }; store.set('httpclient', { ...r, ...opt, headers: Object.entries(r.headers).map(([k, v]) => `${k}: ${v}`).join('\n') });
    const busy = working('Sending…'); res.replaceChildren(busy.el); send.disabled = true;
    try {
      const { meta: m, files } = await call('files.http', { method: r.method, url: r.url, headers: Object.entries(r.headers), redirects: opt.redirects, timeout: opt.timeout, max: opt.cap * 1048576 }, ['GET', 'HEAD'].includes(r.method) || !r.body ? [] : [{ name: 'body', data: r.body }], busy);
      const body = files[0].blob; const type = m.type.split(';')[0].trim().toLowerCase(); const charset = (m.type.match(/charset="?([\w-]+)/i) || [])[1];
      const bytes = new Uint8Array(await body.slice(0, 4 << 20).arrayBuffer()); let text; try { text = new TextDecoder(charset || 'utf-8').decode(bytes); } catch { text = new TextDecoder().decode(bytes); }
      let pretty = text; if (body.size <= 4 << 20 && (/json/.test(type) || /^[[{]/.test(text.trim()))) { try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { } }
      const binary = bytes.subarray(0, 2000).includes(0);
      res.replaceChildren(statGrid([['Status', `${m.status} ${m.statusText}`.trim()], ['Time', m.ms.toFixed(0) + ' ms'], ['Size', fmtBytes(m.size)], ['Type', type || '—', 1]]),
        m.hops.length > 1 ? h('div', { class: 'note' }, 'Sent on to ', h('code', { class: 'mono wrap' }, m.url), m.hops.length > 2 ? ` after ${m.hops.length - 1} redirects` : '') : '',
        m.cut ? h('div', { class: 'err' }, `The answer was longer than ${opt.cap} MB, so only the first part was read.`) : '',
        type.startsWith('image/') && type !== 'image/svg+xml' ? field('Body', h('img', { src: URL.createObjectURL(body), alt: 'The picture the server sent', style: { maxWidth: '100%', maxHeight: '420px' } })) : binary ? h('div', { class: 'note' }, 'The body is not text. Save it to open it in another program.') : field('Body', outBox(pretty.slice(0, 500000))),
        pretty.length > 500000 && !binary ? h('div', { class: 'note' }, 'Only the first part is shown. Save the body to see all of it.') : '',
        m.size ? h('div', { class: 'row' }, btn('Save body', () => download(body, nameFor(m.url, type)), 'small')) : '',
        h('h3', null, 'Response headers'), kv(m.headers));
    } catch (e) {
      res.replaceChildren(cancelled(e) ? h('div', { class: 'note' }, 'Cancelled.') : err(e), btn('Copy as curl', () => copy(GEN.curl(r)), 'small'));
    }
    send.disabled = false;
  }
  root.append(ed, h('div', { class: 'row' }, follow, field('Give up after (seconds)', wait), field('Read at most', cap)), h('div', { class: 'row' }, send, btn('Copy as curl', () => copy(GEN.curl(ed.value())), 'small'), btn('Copy as fetch()', () => copy(GEN.fetch(ed.value())), 'small')), res);
}
function nameFor(url, type) { let n = ''; try { n = decodeURIComponent(new URL(url).pathname.split('/').pop()); } catch { } if (/\.\w{1,5}$/.test(n)) return n; return (n || 'response') + '.' + (EXT[type] || (type.startsWith('text/') ? 'txt' : 'bin')); }
