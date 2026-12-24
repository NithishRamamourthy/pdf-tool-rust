// Code snippet to a styled PNG image.
import { h, field, textarea, select, color, range, btn, lib, check, download, debounce, input } from '../assets/js/ui.js';
import { encode } from '../assets/js/imgio.js';

const THEMES = { 'Night': ['#0d1117', '#c9d1d9', 'dark'], 'Ink': ['#1e1e2e', '#cdd6f4', 'dark'], 'Paper': ['#fdfbf6', '#24292f', 'light'], 'Mint': ['#0f1f1a', '#d8efe4', 'dark'] };
const BGS = { 'Amber dusk': 'linear-gradient(135deg,#f2b33d,#d9534f)', 'Ocean': 'linear-gradient(135deg,#2193b0,#6dd5ed)', 'Forest': 'linear-gradient(135deg,#134e5e,#71b280)', 'Grape': 'linear-gradient(135deg,#8e2de2,#4a00e0)', 'Slate': 'linear-gradient(135deg,#334155,#0f172a)', 'Sand': 'linear-gradient(135deg,#e6dada,#c9b69c)', 'None (transparent)': 'transparent' };
export default async function mount(root) {
  const hljs = await lib.hljs();
  const code = textarea({ class: 'mono', value: "function greet(name) {\n  // Say hello politely\n  const time = new Date().getHours();\n  return `${time < 12 ? 'Good morning' : 'Hello'}, ${name}!`;\n}\n\nconsole.log(greet('Offgrid'));" }); code.style.minHeight = '170px';
  const lang = select([['auto', 'Detect automatically'], ...['javascript', 'typescript', 'python', 'java', 'csharp', 'cpp', 'go', 'rust', 'php', 'ruby', 'sql', 'bash', 'json', 'xml', 'css', 'yaml', 'kotlin', 'swift', 'powershell'].map(x => [x, x])], 'auto');
  const theme = select(Object.keys(THEMES), 'Night'); const bg = select(Object.keys(BGS), 'Amber dusk');
  const pad = range('Padding', { min: 0, max: 96, value: 48, unit: 'px' }); const fs = range('Font size', { min: 11, max: 24, value: 15, unit: 'px' });
  const title = input({ value: 'greet.js' }); const nums = check('Line numbers', false); const dots = check('Window buttons', true);
  const stage = h('div', { style: { overflow: 'auto' } });
  let card;
  function render() {
    const [wbg, ink, mode] = THEMES[theme.value];
    const res = lang.value === 'auto' ? hljs.highlightAuto(code.value) : hljs.highlight(code.value, { language: lang.value, ignoreIllegals: true });
    const lines = res.value.split('\n'); const html = nums.input.checked ? lines.map((l, i) => `<span style="opacity:.4;user-select:none;display:inline-block;width:2.2em">${i + 1}</span>${l}`).join('\n') : res.value;
    const pre = h('pre', { class: 'hljs', html, style: { background: 'transparent', color: ink, fontSize: fs.value + 'px', filter: mode === 'light' ? 'none' : null } });
    card = h('div', { class: 'code-card', style: { background: BGS[bg.value], padding: pad.value + 'px' } },
      h('div', { class: 'code-win' + (mode === 'light' ? ' light' : ''), style: { background: wbg } },
        h('div', { class: 'bar' }, dots.input.checked ? ['#ff5f57', '#febc2e', '#28c840'].map(c => h('i', { style: { background: c } })) : null, h('span', { style: { color: ink, opacity: .6, fontSize: '12px', fontFamily: 'var(--mono)', marginLeft: '8px' } }, title.value)), pre));
    stage.replaceChildren(card);
  }
  async function exportPng(scale = 2) {
    const r = card.getBoundingClientRect();
    const css = [...document.styleSheets].map(s => { try { return [...s.cssRules].map(r => r.cssText).join('\n'); } catch { return ''; } }).join('\n');
    const xml = new XMLSerializer().serializeToString(card);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${r.width}" height="${r.height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css.replace(/url\([^)]*\)/g, 'none')}</style>${xml}</div></foreignObject></svg>`;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
    const c = document.createElement('canvas'); c.width = r.width * scale; c.height = r.height * scale; const x = c.getContext('2d'); x.scale(scale, scale); x.drawImage(img, 0, 0);
    download(await encode(c, 'png'), (title.value || 'code').replace(/\W+/g, '-') + '.png');
  }
  const deb = debounce(render, 120);
  [code, title].forEach(x => x.addEventListener('input', deb)); [lang, theme, bg].forEach(x => x.addEventListener('change', render)); [pad, fs].forEach(x => x.addEventListener('input', render)); [nums, dots].forEach(x => x.input.addEventListener('change', render));
  root.append(field('Code', code), h('div', { class: 'row' }, field('Language', lang), field('Window theme', theme), field('Background', bg), field('Title', title)), h('div', { class: 'row' }, pad, fs, nums, dots),
    h('div', { class: 'row' }, btn('Download PNG', () => exportPng(2), 'primary'), btn('Download PNG (4x)', () => exportPng(4), 'small')), stage);
  render();
}
