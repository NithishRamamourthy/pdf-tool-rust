// HTML/CSS/JS playground in a sandboxed iframe (cfg.mode: web | css | js).
import { h, field, textarea, btn, check, debounce, download } from '../assets/js/ui.js';
import { store } from '../assets/js/store.js';
import { sandboxURL } from '../assets/js/native.js';

const D = {
  web: { html: '<main>\n  <h1>Hello, Offgrid</h1>\n  <button id="b">Click me</button>\n  <p id="out"></p>\n</main>', css: 'body { font-family: system-ui; padding: 2rem; background: #f6f3ea; }\nh1 { color: #b8730f; }\nbutton { padding: .5rem 1rem; border-radius: 8px; border: 0; background: #1b2420; color: white; }', js: "let n = 0;\ndocument.getElementById('b').onclick = () => {\n  n++;\n  document.getElementById('out').textContent = `Clicked ${n} time(s)`;\n  console.log('click', n);\n};" },
  css: { html: '<div class="card">\n  <h2>Card title</h2>\n  <p>Change the CSS on the left to restyle this card.</p>\n  <a class="btn" href="#">Action</a>\n</div>', css: '.card {\n  max-width: 320px; margin: 2rem auto; padding: 1.5rem;\n  border-radius: 16px; background: white;\n  box-shadow: 0 10px 30px rgba(0,0,0,.12);\n  font-family: system-ui;\n}\n.btn { display: inline-block; padding: .5rem 1rem; background: #2563eb; color: #fff; border-radius: 8px; text-decoration: none; }', js: '' },
  js: { html: '', css: '', js: "// console.log output appears below.\nconst nums = [5, 3, 8, 1];\nconsole.log('sorted', [...nums].sort((a, b) => a - b));\nconsole.log('sum', nums.reduce((a, b) => a + b, 0));\nconsole.table(nums.map(n => ({ n, square: n * n })));" },
};
const BRIDGE = `<script>(function(){const send=(t,a)=>parent.postMessage({__og:1,t,a:a.map(x=>{try{return typeof x==='string'?x:JSON.stringify(x,null,2)}catch{return String(x)}})},'*');['log','info','warn','error','table','debug'].forEach(k=>{const o=console[k];console[k]=(...a)=>{send(k,a);o&&o.apply(console,a)}});addEventListener('error',e=>send('error',[e.message+' (line '+e.lineno+')']));addEventListener('unhandledrejection',e=>send('error',['Unhandled promise rejection: '+(e.reason&&e.reason.message||e.reason)]));})();<\/script>`;
export default function mount(root, ctx) {
  const mode = ctx.cfg.mode; const key = 'play-' + mode; const saved = store.get(key, D[mode]);
  const ed = { html: textarea({ value: saved.html }), css: textarea({ value: saved.css }), js: textarea({ value: saved.js }) };
  const frame = h('iframe', { class: 'play-frame', sandbox: 'allow-scripts allow-modals', title: 'Preview' });
  const con = h('div', { class: 'console' }); const auto = check('Run as I type', mode !== 'js');
  const build = () => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${ed.css.value}</style>${BRIDGE}</head><body>${mode === 'js' ? '' : ed.html.value}<script>${mode === 'css' ? '' : ed.js.value.replace(/<\/script/gi, '<\\/script')}<\/script></body></html>`;
  function run() { store.set(key, { html: ed.html.value, css: ed.css.value, js: ed.js.value }); con.replaceChildren(); frame.src = sandboxURL(); }
  const onMsg = e => { if (!root.isConnected) return removeEventListener('message', onMsg); if (e.source !== frame.contentWindow) return;
    if (e.data?.__ogReady) return frame.contentWindow.postMessage({ html: build() }, '*'); // the empty sandbox page has loaded: fill it
    if (!e.data?.__og) return; con.append(h('div', { class: { error: 'e', warn: 'w', info: 'i' }[e.data.t] || '' }, (e.data.t === 'log' ? '' : e.data.t + ': ') + e.data.a.join(' '))); con.scrollTop = 1e9; };
  addEventListener('message', onMsg);
  const deb = debounce(() => auto.input.checked && run(), 500);
  Object.values(ed).forEach(t => { t.addEventListener('input', deb); t.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); const s = t.selectionStart; t.setRangeText('  ', s, t.selectionEnd, 'end'); } if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') run(); }); });
  const panes = mode === 'web' ? [['HTML', ed.html], ['CSS', ed.css], ['JavaScript', ed.js]] : mode === 'css' ? [['CSS', ed.css], ['HTML', ed.html]] : [['JavaScript', ed.js]];
  root.append(h('div', { class: 'row' }, btn('Run (Ctrl+Enter)', run, 'primary'), auto, btn('Reset to example', () => { Object.entries(D[mode]).forEach(([k, v]) => ed[k].value = v); run(); }, 'small ghost'), btn('Download as .html', () => download(build().replace(BRIDGE, ''), 'playground.html', 'text/html'), 'small')),
    h('div', { class: 'play-grid' }, panes.map(([l, t]) => field(l, t))), mode === 'js' ? null : field('Preview', frame), field('Console', con), mode === 'js' ? frame : null);
  if (mode === 'js') frame.style.display = 'none';
  run();
}
