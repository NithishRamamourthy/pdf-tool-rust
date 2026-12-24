// Shared request editor used by the HTTP client and code generators.
import { h, field, input, select, textarea, btn } from '../assets/js/ui.js';

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export function requestEditor(onchange, init = {}) {
  const method = select(METHODS, init.method || 'GET');
  const url = input({ value: init.url || 'https://jsonplaceholder.typicode.com/todos/1', class: 'mono', style: { flex: 1, minWidth: '280px' } });
  const hdrs = textarea({ value: init.headers ?? 'Accept: application/json', placeholder: 'One header per line, e.g.\nAuthorization: Bearer TOKEN', class: 'mono' }); hdrs.style.minHeight = '80px';
  const body = textarea({ value: init.body || '', placeholder: 'Request body (JSON, form data or text)', class: 'mono' }); body.style.minHeight = '100px';
  [method, url, hdrs, body].forEach(x => { x.addEventListener('input', () => onchange && onchange()); x.addEventListener('change', () => onchange && onchange()); });
  const el = h('div', { class: 'stack' }, h('div', { class: 'row' }, field('Method', method), field('URL', url)), h('div', { class: 'cols' }, field('Headers', hdrs), field('Body', body)));
  el.value = () => ({ method: method.value, url: url.value.trim(), headers: parseHeaders(hdrs.value), body: body.value });
  el.set = r => { method.value = r.method; url.value = r.url; hdrs.value = Object.entries(r.headers).map(([k, v]) => `${k}: ${v}`).join('\n'); body.value = r.body || ''; onchange && onchange(); };
  return el;
}
export function parseHeaders(s) { const o = {}; for (const l of s.split('\n')) { const i = l.indexOf(':'); if (i > 0) o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); } return o; }
const sq = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
const isJSON = s => { try { JSON.parse(s); return true; } catch { return false; } };
export const GEN = {
  curl(r) { const p = [`curl${r.method === 'GET' ? '' : ' -X ' + r.method} ${sq(r.url)}`]; for (const [k, v] of Object.entries(r.headers)) p.push(`-H ${sq(k + ': ' + v)}`); if (r.body) p.push(`--data-raw ${sq(r.body)}`); return p.join(' \\\n  '); },
  fetch(r) { const o = { method: r.method }; if (Object.keys(r.headers).length) o.headers = r.headers; let s = JSON.stringify(o, null, 2); if (r.body) s = s.replace(/\n}$/, `,\n  "body": ${isJSON(r.body) ? `JSON.stringify(${JSON.stringify(JSON.parse(r.body), null, 2).replace(/\n/g, '\n  ')})` : JSON.stringify(r.body)}\n}`); return `const res = await fetch(${JSON.stringify(r.url)}, ${s});\nconst data = await res.${/json/i.test(r.headers.Accept || '') || isJSON(r.body) ? 'json' : 'text'}();\nconsole.log(res.status, data);`; },
  axios(r) { const o = { method: r.method.toLowerCase(), url: r.url }; if (Object.keys(r.headers).length) o.headers = r.headers; if (r.body) o.data = isJSON(r.body) ? JSON.parse(r.body) : r.body; return `import axios from 'axios';\n\nconst { status, data } = await axios(${JSON.stringify(o, null, 2)});\nconsole.log(status, data);`; },
  python(r) { const l = ['import requests', '']; const args = [JSON.stringify(r.url)]; if (Object.keys(r.headers).length) { l.push(`headers = ${JSON.stringify(r.headers, null, 4)}`); args.push('headers=headers'); } if (r.body) { if (isJSON(r.body)) { l.push(`payload = ${JSON.stringify(JSON.parse(r.body), null, 4).replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None')}`); args.push('json=payload'); } else { l.push(`payload = ${JSON.stringify(r.body)}`); args.push('data=payload'); } } l.push('', `r = requests.${r.method.toLowerCase()}(${args.join(', ')})`, 'print(r.status_code)', 'print(r.text)'); return l.join('\n'); },
  httpie(r) { const p = [`http ${r.method} ${sq(r.url)}`]; for (const [k, v] of Object.entries(r.headers)) p.push(sq(`${k}:${v}`)); let s = p.join(' '); if (r.body) s = `echo ${sq(r.body)} | ${s}`; return s; },
  powershell(r) { const l = []; if (Object.keys(r.headers).length) l.push('$headers = @{', ...Object.entries(r.headers).map(([k, v]) => `  "${k}" = "${v.replace(/"/g, '`"')}"`), '}'); l.push(`$r = Invoke-RestMethod -Method ${r.method} -Uri "${r.url}"${Object.keys(r.headers).length ? ' -Headers $headers' : ''}${r.body ? ` -Body '${r.body.replace(/'/g, "''")}'` : ''}`, '$r'); return l.join('\n'); },
};
// Minimal curl parser: handles -X, -H, -d/--data*, -u, --url, -G, --json, -A, -b, -I.
export function parseCurl(cmd) {
  const toks = []; let cur = '', q = null, any = false;
  const s = cmd.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ');
  for (let i = 0; i < s.length; i++) { const c = s[i];
    if (q) { if (c === q) q = null; else if (c === '\\' && q === '"' && i + 1 < s.length) cur += s[++i]; else cur += c; continue; }
    if (c === "'" || c === '"') { q = c; any = true; continue; } if (c === '\\' && i + 1 < s.length) { cur += s[++i]; any = true; continue; }
    if (/\s/.test(c)) { if (cur || any) toks.push(cur); cur = ''; any = false; continue; } cur += c; any = true; }
  if (cur || any) toks.push(cur);
  if (toks[0] !== 'curl') throw new Error('Paste a command that starts with curl.');
  const r = { method: '', url: '', headers: {}, body: '' }; let get = false;
  for (let i = 1; i < toks.length; i++) { const t = toks[i], nx = () => toks[++i];
    if (t === '-X' || t === '--request') r.method = nx().toUpperCase();
    else if (t === '-H' || t === '--header') { const v = nx(); const k = v.indexOf(':'); if (k > 0) r.headers[v.slice(0, k).trim()] = v.slice(k + 1).trim(); }
    else if (/^(-d|--data|--data-raw|--data-binary|--data-ascii|--data-urlencode)$/.test(t)) { const v = nx(); r.body = r.body ? r.body + '&' + v : v; if (!r.headers['Content-Type'] && !/^[[{]/.test(v.trim())) r.headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
    else if (t === '--json') { r.body = nx(); r.headers['Content-Type'] = 'application/json'; r.headers.Accept = 'application/json'; }
    else if (t === '-u' || t === '--user') r.headers.Authorization = 'Basic ' + btoa(nx());
    else if (t === '-A' || t === '--user-agent') r.headers['User-Agent'] = nx();
    else if (t === '-b' || t === '--cookie') r.headers.Cookie = nx();
    else if (t === '-e' || t === '--referer') r.headers.Referer = nx();
    else if (t === '--url') r.url = nx();
    else if (t === '-G' || t === '--get') get = true;
    else if (t === '-I' || t === '--head') r.method = 'HEAD';
    else if (/^-(o|w|m|x|-output|-max-time|-proxy|-connect-timeout|-retry)$/.test(t)) nx();
    else if (!t.startsWith('-') && !r.url) r.url = t; }
  if (get && r.body) { r.url += (r.url.includes('?') ? '&' : '?') + r.body; r.body = ''; }
  r.method ||= r.body ? 'POST' : 'GET';
  return r;
}
