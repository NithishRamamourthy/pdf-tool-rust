// System info, user-agent inspector and keyboard event inspector.
import { h, field, textarea, kv, statGrid, table, debounce, fmtBytes, copy, btn } from '../assets/js/ui.js';
import { callMeta } from '../assets/js/native.js';

export function parseUA(ua) {
  const t = (re) => (ua.match(re) || [])[1];
  let browser = 'Unknown', bv = '';
  const B = [[/Edg(?:e|A|iOS)?\/([\d.]+)/, 'Microsoft Edge'], [/OPR\/([\d.]+)/, 'Opera'], [/SamsungBrowser\/([\d.]+)/, 'Samsung Internet'], [/Vivaldi\/([\d.]+)/, 'Vivaldi'], [/YaBrowser\/([\d.]+)/, 'Yandex'], [/(?:Firefox|FxiOS)\/([\d.]+)/, 'Firefox'], [/(?:Chrome|CriOS)\/([\d.]+)/, 'Chrome'], [/Version\/([\d.]+).*Safari/, 'Safari'], [/MSIE ([\d.]+)|Trident.*rv:([\d.]+)/, 'Internet Explorer']];
  for (const [re, n] of B) { const m = ua.match(re); if (m) { browser = n; bv = m[1] || m[2]; break; } }
  const engine = /Gecko\/\d/.test(ua) && /Firefox/.test(ua) ? 'Gecko' : /AppleWebKit/.test(ua) ? (/Chrome|CriOS|Edg/.test(ua) && !/iPhone|iPad/.test(ua) ? 'Blink' : 'WebKit') : /Trident/.test(ua) ? 'Trident' : 'Unknown';
  let os = 'Unknown', ov = '';
  if (/Windows NT/.test(ua)) { os = 'Windows'; const v = t(/Windows NT ([\d.]+)/); ov = { '10.0': '10 or 11', '6.3': '8.1', '6.2': '8', '6.1': '7' }[v] || v; }
  else if (/iPhone|iPad|iPod/.test(ua)) { os = /iPad/.test(ua) ? 'iPadOS' : 'iOS'; ov = (t(/OS ([\d_]+)/) || '').replace(/_/g, '.'); }
  else if (/Mac OS X/.test(ua)) { os = 'macOS'; ov = (t(/Mac OS X ([\d_.]+)/) || '').replace(/_/g, '.'); }
  else if (/Android/.test(ua)) { os = 'Android'; ov = t(/Android ([\d.]+)/); }
  else if (/CrOS/.test(ua)) os = 'ChromeOS'; else if (/Linux/.test(ua)) os = 'Linux';
  const device = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'Tablet' : /Mobi|iPhone|Android/.test(ua) ? 'Mobile' : /bot|crawl|spider|slurp/i.test(ua) ? 'Bot / crawler' : 'Desktop';
  const model = t(/Android [\d.]+; ([^;)]+?)(?: Build|\))/) || (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : '');
  return { Browser: browser, 'Browser version': bv, Engine: engine, 'Operating system': os, 'OS version': ov, 'Device type': device, 'Device model': model, Bot: /bot|crawl|spider|slurp|headless/i.test(ua) ? 'Looks like a bot or headless browser' : 'No' };
}
export default function mount(root, ctx) {
  const m = ctx.cfg.mode;
  if (m === 'ua') {
    const ta = textarea({ value: navigator.userAgent }); ta.style.minHeight = '90px'; const out = h('div');
    const run = () => out.replaceChildren(kv(parseUA(ta.value)));
    ta.addEventListener('input', debounce(run, 100));
    const SAMPLES = { 'This app': navigator.userAgent, 'iPhone Safari': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1', 'Android Chrome': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36', 'Windows Edge': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0', 'Googlebot': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' };
    root.append(h('div', { class: 'chips' }, Object.entries(SAMPLES).map(([k, v]) => h('button', { class: 'chip', type: 'button', onclick: () => { ta.value = v; run(); } }, k))), field('User-agent string', ta), out);
    return run();
  }
  if (m === 'keys') {
    const big = h('div', { class: 'key-big' }, '?'); const info = h('div'); const log = h('div');
    const hist = [];
    const on = e => {
      if (!root.isConnected) return window.removeEventListener('keydown', on);
      if (!['F5', 'F12'].includes(e.key) && !(e.ctrlKey || e.metaKey)) e.preventDefault();
      big.textContent = e.key === ' ' ? 'Space' : e.key;
      info.replaceChildren(kv([['event.key', JSON.stringify(e.key)], ['event.code', e.code], ['event.keyCode (old)', e.keyCode], ['event.which (old)', e.which], ['event.location', ['Standard', 'Left', 'Right', 'Numpad'][e.location]], ['Modifiers', ['ctrlKey', 'shiftKey', 'altKey', 'metaKey'].filter(k => e[k]).join(', ') || 'none'], ['Repeat', e.repeat]]));
      hist.unshift([e.key, e.code, e.keyCode]); hist.length = Math.min(hist.length, 10);
      log.replaceChildren(table(['key', 'code', 'keyCode'], hist));
    };
    window.addEventListener('keydown', on);
    root.append(h('div', { class: 'note' }, 'Press any key while this page has focus.'), h('div', { class: 'row center' }, big), info, h('h3', null, 'Recent keys'), log);
    return;
  }
  return info(root);
}
// What Rust reads from the system (crates/files/src/system.rs), and what the app's own window knows.
async function info(root) {
  const n = navigator, s = screen; let c = {}; try { c = await callMeta('files.system') || {}; } catch (e) { console.warn(e); }
  const view = parseUA(n.userAgent); const up = t => { const d = Math.floor(t / 86400), hr = Math.floor(t % 86400 / 3600), m = Math.floor(t % 3600 / 60); return [d && `${d} day${d > 1 ? 's' : ''}`, hr && `${hr} h`, `${m} min`].filter(Boolean).join(' '); };
  const system = [['Computer name', c.name], ['System', c.os || view['Operating system']], ['Version', c.version], ['Build', c.kernel], ['System type', { x86_64: '64-bit (x64)', aarch64: '64-bit (ARM)', arm64: '64-bit (ARM)', x86: '32-bit (x86)' }[c.arch] || c.arch], ['Processor', c.cpu], ['Processor speed', c.mhz ? (c.mhz / 1000).toFixed(2) + ' GHz' : null], ['Cores', c.cores], ['CPU threads', n.hardwareConcurrency || c.threads], ['Memory', c.memory ? fmtBytes(c.memory) : null], ['Memory free now', c.memory ? fmtBytes(c.free) : null], ['Running since', c.uptime ? `${new Date(Date.now() - c.uptime * 1000).toLocaleString()} (${up(c.uptime)})` : null]].filter(r => r[1] != null && r[1] !== '');
  const screenRows = () => [['Language', n.language + (n.languages?.length > 1 ? ` (also ${n.languages.slice(1).join(', ')})` : '')], ['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone], ['Local time', new Date().toString()], ['Pixel ratio', devicePixelRatio], ['Colour depth', s.colorDepth + '-bit'], ['Colour scheme', matchMedia('(prefers-color-scheme: dark)').matches ? 'Dark' : 'Light'], ['Reduced motion', matchMedia('(prefers-reduced-motion: reduce)').matches ? 'Yes' : 'No'], ['Touch screen', n.maxTouchPoints > 0 ? 'Yes' : 'No'], ['Network', n.onLine ? 'Connected' : 'Not connected']];
  const feats = { 'WebAssembly': typeof WebAssembly === 'object', 'WebGL': !!document.createElement('canvas').getContext('webgl'), 'WebGPU': 'gpu' in n, 'Web Crypto': !!crypto.subtle, 'Camera and microphone': !!n.mediaDevices?.getUserMedia, 'Screen recording': !!n.mediaDevices?.getDisplayMedia, 'Direct connections (WebRTC)': 'RTCPeerConnection' in window };
  const all = () => [...system, ['Screen', `${s.width}×${s.height}`], ...screenRows(), ['Web view', `${view.Browser} ${view['Browser version']}`]].map(([k, v]) => `${k}: ${v}`).join('\n');
  root.append(statGrid([['System', c.os || view['Operating system'], 1], ['Memory', c.memory ? fmtBytes(c.memory) : 'Not reported', 1], ['Screen', `${s.width}×${s.height}`, 1], ['Window', `${innerWidth}×${innerHeight}`, 1]]),
    h('h3', null, 'This computer'), kv(system), h('h3', null, 'Screen and region'), kv(screenRows()),
    h('h3', null, 'The web view this app draws its screens with'), kv([['Web view', `${view.Browser} ${view['Browser version']}`], ['User agent', n.userAgent]]), table(['Feature', 'Available'], Object.entries(feats).map(([k, v]) => [k, v ? '✓ Yes' : '— No'])),
    h('div', { class: 'row' }, btn('Copy as text', () => copy(all()))), h('div', { class: 'note' }, 'All of this is read on this computer. Nothing is sent anywhere.'));
}
