// Send HTTP requests from the browser and inspect the response.
import { h, field, btn, outBox, kv, err, spinner, statGrid, fmtBytes, copy, select } from '../assets/js/ui.js';
import { requestEditor, GEN } from './_req.js';
import { store } from '../assets/js/store.js';

export default function mount(root, ctx) {
  const last = store.get('httpclient', null);
  const ed = requestEditor(null, last || {});
  const res = h('div', { class: 'stack' });
  const send = btn('Send request', go, 'primary');
  async function go() {
    const r = ed.value(); store.set('httpclient', { ...r, headers: Object.entries(r.headers).map(([k, v]) => `${k}: ${v}`).join('\n') });
    res.replaceChildren(spinner('Sending…')); send.disabled = true;
    const t0 = performance.now();
    try {
      const resp = await fetch(r.url, { method: r.method, headers: r.headers, body: ['GET', 'HEAD'].includes(r.method) ? undefined : r.body || undefined });
      const ms = performance.now() - t0; const buf = await resp.arrayBuffer(); const text = new TextDecoder().decode(buf);
      let pretty = text; const ct = resp.headers.get('content-type') || '';
      if (/json/.test(ct) || /^[[{]/.test(text.trim())) { try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { } }
      res.replaceChildren(statGrid([['Status', `${resp.status} ${resp.statusText}`], ['Time', ms.toFixed(0) + ' ms'], ['Size', fmtBytes(buf.byteLength)], ['Type', ct.split(';')[0] || '—', 1]]),
        field('Body', outBox(pretty.slice(0, 500000))), h('h3', null, 'Response headers (those the server lets the page see)'), kv([...resp.headers]));
    } catch (e) {
      res.replaceChildren(err(`The request failed: ${e.message}. The usual cause is that the server does not allow requests from other websites (CORS), the URL is wrong, or you are offline. You can copy it as curl and run it in a terminal instead.`), btn('Copy as curl', () => copy(GEN.curl(r)), 'small'));
    }
    send.disabled = false;
  }
  root.append(ed, h('div', { class: 'row' }, send, btn('Copy as curl', () => copy(GEN.curl(ed.value())), 'small'), btn('Copy as fetch()', () => copy(GEN.fetch(ed.value())), 'small')), res);
}
