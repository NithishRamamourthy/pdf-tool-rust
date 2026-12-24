// Turn a request into code, or convert a curl command into other languages.
import { h, field, textarea, outBox, seg, err, debounce } from '../assets/js/ui.js';
import { requestEditor, GEN, parseCurl } from './_req.js';

const NAMES = { curl: 'cURL', fetch: 'fetch()', axios: 'Axios', python: 'Python requests', httpie: 'HTTPie', powershell: 'PowerShell' };
export default function mount(root, ctx) {
  const out = outBox(''); const msg = h('div');
  const tgt = seg(Object.entries(NAMES), ctx.cfg.target || (ctx.cfg.mode === 'convert' ? 'fetch' : 'curl'), () => run());
  let ed, src;
  const sample = { method: 'POST', url: 'https://api.example.com/v1/items', headers: 'Content-Type: application/json\nAuthorization: Bearer YOUR_TOKEN', body: '{\n  "name": "Desk lamp",\n  "price": 49.5,\n  "inStock": true\n}' };
  function run() {
    msg.replaceChildren();
    try { const r = src ? parseCurl(src.value) : ed.value(); if (!r.url) throw new Error('Add a URL.'); out.set(GEN[tgt.value](r)); }
    catch (e) { out.set(''); msg.replaceChildren(err(e)); }
  }
  if (ctx.cfg.mode === 'convert') {
    src = textarea({ class: 'mono', value: `curl -X POST 'https://api.example.com/v1/items' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer YOUR_TOKEN' \\\n  -d '{"name":"Desk lamp","price":49.5}'` }); src.style.minHeight = '130px';
    src.addEventListener('input', debounce(run, 150));
    root.append(field('curl command', src));
  } else { ed = requestEditor(debounce(run, 150), sample); root.append(ed); }
  root.append(field('Output language', tgt), msg, out); run();
}
