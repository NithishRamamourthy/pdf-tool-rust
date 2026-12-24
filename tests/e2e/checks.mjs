// Checks of the window itself, not of single tools. Each `page` function runs inside the real app; what it returns is judged by `judge` out here.
// Used by linux.mjs (WebDriver) and windows.mjs (the installed app). Keep every function self-contained: it is sent over as text.
import fs from 'node:fs';
import crypto from 'node:crypto';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const need = (ok, msg) => { if (!ok) throw new Error(msg); };

export const CHECKS = [
  { name: 'the home page shows the tools', page: async () => {
    for (let i = 0; i < 100 && !document.querySelector('.card'); i++) await new Promise(r => setTimeout(r, 100));
    return { cards: document.querySelectorAll('.card').length, secure: isSecureContext, at: location.origin, app: !!window.__TAURI_INTERNALS__, subtle: !!crypto.subtle, media: !!navigator.mediaDevices?.getUserMedia };
  }, judge: r => { need(r.app, 'this is not the app'); need(r.cards > 20, 'only ' + r.cards + ' cards'); need(r.secure && r.subtle, 'the page is not a secure context'); return `${r.cards} cards at ${r.at}`; } },

  { name: 'the engine answers and the page has only native_call', page: async () => {
    const n = await import('/assets/js/native.js'); const ops = await n.callMeta('core.ops'); const set = await n.settings.get();
    const others = {}; for (const c of ['plugin:dialog|open', 'plugin:dialog|save', 'plugin:opener|open_url', 'plugin:opener|open_path', 'plugin:window-state|save_window_state', 'plugin:window|close', 'plugin:webview|create_webview_window', 'plugin:path|resolve_directory', 'plugin:event|listen', 'plugin:fs|read_file'])
      others[c] = await window.__TAURI_INTERNALS__.invoke(c, {}).then(() => 'ALLOWED', e => 'refused: ' + String(e?.message || e).slice(0, 60));
    return { ops: ops.length, set, others };
  }, judge: r => { const open = Object.entries(r.others).filter(([, v]) => v === 'ALLOWED'); need(!open.length, 'the page may use ' + open.map(o => o[0])); need(r.set.version, 'no version'); return `${r.ops} operations, version ${r.set.version}, ffmpeg ${r.set.ffmpeg}, saves in ${r.set.defaultDir}`; } },

  { name: "the page's own yes/no boxes are the web view's", page: async () => ['alert', 'confirm', 'prompt'].map(k => [k, /\[native code\]/.test(Function.prototype.toString.call(window[k]))]),
    judge: r => { const bad = r.filter(([, ok]) => !ok); need(!bad.length, 'replaced: ' + bad.map(b => b[0])); return 'alert, confirm and prompt'; } },

  { name: 'a small file is saved', page: async () => {
    const n = await import('/assets/js/native.js'); const b = crypto.getRandomValues(new Uint8Array(50000)); const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
    const s = await n.saveFile(new Blob([b]), 'offgrid shell test é.bin'); return { path: s.path, h };
  }, judge: r => { need(sha(fs.readFileSync(r.path)) === r.h, 'the file on disk is different'); fs.unlinkSync(r.path); return r.path; } },

  { name: 'a 60 MB file is saved in pieces', page: async () => {
    const n = await import('/assets/js/native.js'); const b = new Uint8Array(60 * 1024 * 1024 + 123); for (let i = 0; i < b.length; i += 65536) crypto.getRandomValues(b.subarray(i, Math.min(b.length, i + 65536)));
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join(''); const t = performance.now();
    const s = await n.saveFile(new Blob([b]), 'offgrid-shell-big.bin'); return { path: s.path, h, ms: Math.round(performance.now() - t) };
  }, judge: r => { need(sha(fs.readFileSync(r.path)) === r.h, 'the file on disk is different'); fs.unlinkSync(r.path); return `${r.ms} ms`; } },

  { name: 'a big result comes back in pieces', ops: ['files.zip'], page: async () => {
    const n = await import('/assets/js/native.js'); const b = new Uint8Array(40 * 1024 * 1024); for (let i = 0; i < b.length; i += 65536) crypto.getRandomValues(b.subarray(i, i + 65536));
    const t = performance.now(); const blob = await n.callBlob('files.zip', {}, [{ name: 'big.bin', data: b }]); const z = new Uint8Array(await blob.arrayBuffer());
    const { lib } = await import('/assets/js/ui.js'); const f = (await lib.fflate()).unzipSync(z); const got = Object.values(f)[0]; let same = got?.length === b.length; for (let i = 0; same && i < b.length; i++) same = got[i] === b[i];
    return { size: z.length, same, ms: Math.round(performance.now() - t) };
  }, judge: r => { need(r.size > 24 * 1024 * 1024 && r.same, 'the ZIP is wrong: ' + JSON.stringify(r)); return `${r.size} bytes, ${r.ms} ms`; } },

  { name: 'progress, cancel and other calls get through while a job runs', ops: ['files.hash'], page: async () => {
    const n = await import('/assets/js/native.js'); const b = new Uint8Array(64 * 1024 * 1024).fill(7); const algos = Array(40).fill('SHA-512'); // slow on purpose
    const seen = [];
    let slowest = 0, on = true; const poll = (async () => { while (on) { const t = performance.now(); await n.settings.get(); slowest = Math.max(slowest, performance.now() - t); await new Promise(r => setTimeout(r, 60)); } })();
    const t = performance.now(); const { meta } = await n.call('files.hash', { algos }, [b], { onProgress: p => seen.push(p) }); const full = performance.now() - t;
    const stop = new AbortController(); let code, asked; const t2 = performance.now(); try { await n.call('files.hash', { algos }, [b], { signal: stop.signal, onProgress: p => { if (p > 0 && !asked) { asked = performance.now(); stop.abort(); } } }); code = 'it finished'; } catch (e) { code = e.code; } const end = performance.now();
    on = false; await poll; return { full: Math.round(full), steps: seen.length, max: Math.max(0, ...seen), meta: JSON.stringify(meta).slice(0, 80), code, stopped: Math.round(end - asked), cancelled: Math.round(end - t2), slowest: Math.round(slowest) };
  }, judge: r => { need(r.steps > 0 && r.max > 0, 'no progress came: ' + JSON.stringify(r)); need(r.code === 'cancelled', 'cancel did not work: ' + JSON.stringify(r)); need(r.slowest < 2000, 'other calls waited ' + r.slowest + ' ms'); return JSON.stringify(r); } },

  { name: 'the internet is out of reach', page: async () => {
    const seen = []; addEventListener('securitypolicyviolation', e => seen.push(e.effectiveDirective + ' ' + e.blockedURI)); const r = {};
    r.fetch = await fetch('https://example.com/').then(() => 'WENT THROUGH', () => 'refused'); r.local = await fetch('http://127.0.0.1:9/').then(() => 'WENT THROUGH', () => 'refused');
    r.image = await new Promise(res => { const i = new Image(); i.onload = () => res('WENT THROUGH'); i.onerror = () => res('refused'); i.src = 'https://example.com/x.png'; });
    r.script = await new Promise(res => { const s = document.createElement('script'); s.onload = () => res('WENT THROUGH'); s.onerror = () => res('refused'); s.src = 'https://example.com/x.js'; document.head.append(s); });
    const d = document.createElement('div'); d.innerHTML = '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" onload="window.__hit=1" onerror="window.__hit=1"><iframe srcdoc="<script>parent.__hit=2</script>"></iframe>'; document.body.append(d); await new Promise(r => setTimeout(r, 600)); r.inline = window.__hit ? 'RAN' : 'refused'; d.remove();
    try { r.eval = String(new Function('return 1')()); } catch { r.eval = 'refused'; }
    return { r, seen };
  }, judge: ({ r, seen }) => { const bad = Object.entries(r).filter(([, v]) => v !== 'refused'); need(!bad.length, JSON.stringify(bad)); for (const d of ['connect-src', 'img-src', 'script-src']) need(seen.some(s => s.startsWith(d)), `the page's rules did not stop ${d}: ${seen.join(', ')}`); return seen.length + ' tries stopped by the policy'; } },

  { name: "playground code can't reach the app", page: async () => {
    const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts allow-modals'); f.src = window.__TAURI_INTERNALS__.convertFileSrc('', 'sandbox');
    const code = `<p id=a>hi</p><script>(async () => { const say = m => parent.postMessage({ __t: m }, '*'); const o = { ran: true, origin: String(self.origin), css: getComputedStyle(document.getElementById('a')).display };
      try { o.parent = String(parent.document.title); } catch { o.parent = 'refused'; }
      try { o.net = await fetch('https://example.com/').then(() => 'WENT THROUGH', () => 'refused'); } catch { o.net = 'refused'; }
      const T = window.__TAURI_INTERNALS__; o.bridge = typeof T?.invoke; const h = new TextEncoder().encode('{"op":"core.ops"}'), b = new Uint8Array(4 + h.length); b[0] = h.length; b.set(h, 4);
      const wait = p => Promise.race([Promise.resolve(p).then(() => 'ANSWERED', () => 'refused'), new Promise(r => setTimeout(r, 2500, 'no answer'))]);
      try { o.call = T?.invoke ? await wait(T.invoke('native_call', b)) : 'refused'; } catch { o.call = 'refused'; }
      try { o.message = window.ipc ? (window.ipc.postMessage(JSON.stringify({ cmd: 'native_call', callback: 1, error: 2, payload: [...b], options: {}, __TAURI_INVOKE_KEY__: 'x' })), 'sent') : 'refused'; } catch { o.message = 'refused'; }
      say(o); })()</script>`;
    const got = new Promise((res, rej) => { addEventListener('message', function on(e) { if (e.source !== f.contentWindow) return; if (e.data?.__ogReady) f.contentWindow.postMessage({ html: code }, '*'); else if (e.data?.__t) { removeEventListener('message', on); res(e.data.__t); } }); setTimeout(() => rej(new Error('the sandbox page never answered')), 9000); });
    document.body.append(f); try { return await got; } finally { f.remove(); }
  }, judge: r => { need(r.ran && r.css === 'block', 'the code did not run'); need(r.origin === 'null', 'origin is ' + r.origin); need(r.parent === 'refused' && r.net === 'refused', JSON.stringify(r)); need(r.call !== 'ANSWERED', 'PLAYGROUND CODE CAN CALL THE ENGINE'); return JSON.stringify(r); } },

  { name: 'links and scripts can not take the window elsewhere', page: async () => {
    const a = document.createElement('a'); a.href = 'https://offgrid-test.invalid/'; document.body.append(a); a.click(); a.remove(); const w = window.open('https://offgrid-test.invalid/new'); const blob = window.open(URL.createObjectURL(new Blob(['hi'], { type: 'text/plain' })));
    await new Promise(r => setTimeout(r, 1200)); return { at: location.href, popup: !!w && !w.closed, blob: !!blob && !blob.closed };
  }, judge: r => { need(/^(https:\/\/tauri\.localhost|tauri:\/\/localhost)\//.test(r.at), 'now at ' + r.at); need(!r.popup && !r.blob, 'a window opened'); return r.at; } },
];
