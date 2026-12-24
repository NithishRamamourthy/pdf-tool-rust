// Font preview and font pairing. Uses the bundled open-licence fonts, fonts the user drops in, and installed fonts.
import { h, btn, fileZone, outBox, loadCSS, copy, select, debounce, baseName, toast } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { callMeta } from '../assets/js/native.js';

export const BUNDLED = [
  ['inter', 'Inter', 'sans'], ['dm-sans', 'DM Sans', 'sans'], ['ibm-plex-sans', 'IBM Plex Sans', 'sans'], ['montserrat', 'Montserrat', 'sans'], ['poppins', 'Poppins', 'sans'], ['space-grotesk', 'Space Grotesk', 'sans'], ['oswald', 'Oswald', 'display'],
  ['lora', 'Lora', 'serif'], ['merriweather', 'Merriweather', 'serif'], ['playfair-display', 'Playfair Display', 'serif'], ['fraunces', 'Fraunces', 'serif'], ['source-serif-4', 'Source Serif 4', 'serif'], ['roboto-slab', 'Roboto Slab', 'slab'],
  ['jetbrains-mono', 'JetBrains Mono', 'mono'], ['caveat', 'Caveat', 'hand'],
];
const SYSTEM = [['system-ui, sans-serif', 'System UI'], ['Georgia, serif', 'Georgia'], ['"Times New Roman", serif', 'Times New Roman'], ['Arial, sans-serif', 'Arial'], ['Verdana, sans-serif', 'Verdana'], ['"Trebuchet MS", sans-serif', 'Trebuchet MS'], ['"Courier New", monospace', 'Courier New'], ['ui-monospace, monospace', 'System mono']];
const fam = id => `'OG ${id}'`;
const fallback = k => ({ serif: 'serif', slab: 'serif', mono: 'monospace', hand: 'cursive' }[k] || 'sans-serif');
export const PAIRS = [
  ['playfair-display', 'lora', 'Classic editorial'], ['playfair-display', 'inter', 'Elegant and modern'], ['fraunces', 'inter', 'Warm and friendly'], ['montserrat', 'merriweather', 'Clean headline, readable serif body'],
  ['oswald', 'source-serif-4', 'Strong news style'], ['space-grotesk', 'inter', 'Tech product'], ['poppins', 'lora', 'Geometric with a bookish body'], ['roboto-slab', 'ibm-plex-sans', 'Sturdy and practical'],
  ['dm-sans', 'dm-sans', 'One family, simple'], ['merriweather', 'ibm-plex-sans', 'Serif headline, crisp sans body'], ['fraunces', 'source-serif-4', 'All serif, literary'], ['space-grotesk', 'jetbrains-mono', 'Developer docs'],
  ['caveat', 'dm-sans', 'Handwritten accent'], ['montserrat', 'inter', 'Neutral startup'], ['playfair-display', 'source-serif-4', 'Magazine'],
];
const meta = id => BUNDLED.find(b => b[0] === id);
const stackOf = id => `${fam(id)}, ${fallback(meta(id)[2])}`;
const realName = id => meta(id)[1];

export default function mount(root, ctx) {
  loadCSS('vendor/fonts/fonts.css');
  const mode = ctx.cfg.mode; const local = []; // [stack, label]
  const fontOptions = () => [...BUNDLED.map(b => [stackOf(b[0]), `${b[1]} (bundled)`]), ...local, ...SYSTEM];
  const addFiles = async fs => { for (const f of fs) { try { const n = 'Local ' + baseName(f.name).replace(/[^\w -]/g, '').slice(0, 40); const ff = new FontFace(n, await f.arrayBuffer()); await ff.load(); document.fonts.add(ff); local.unshift([`'${n}'`, baseName(f.name) + ' (your file)']); } catch { toast('Could not read ' + f.name + ' as a font', 'bad'); } } rebuild(); };
  const zone = fileZone({ accept: '.ttf,.otf,.woff,.woff2', multiple: true, label: 'Drop your own font files to try them', sub: 'TTF, OTF, WOFF or WOFF2, used here only and not installed', onFiles: addFiles });
  const body = h('div', { class: 'stack' });
  let rebuild;
  if (mode === 'preview') {
    const s = {}; const grid = h('div', { class: 'stack' });
    const spec = () => [{ key: 'text', label: 'Preview text', value: s.text ?? 'The quick brown fox jumps over the lazy dog 0123456789', grow: 1 }, { key: 'size', type: 'range', label: 'Size', min: 10, max: 120, value: s.size ?? 36, unit: 'px' }, { key: 'weight', type: 'seg', options: [['400', 'Regular'], ['700', 'Bold']], value: s.weight ?? '400' }, { key: 'italic', type: 'check', label: 'Italic', value: s.italic }, { key: 'lh', type: 'range', label: 'Line height', min: .8, max: 2.4, step: .05, value: s.lh ?? 1.3 }, { key: 'ls', type: 'range', label: 'Letter spacing', min: -5, max: 20, step: .5, value: s.ls ?? 0, unit: 'px' }, { key: 'fg', type: 'color', label: 'Text', value: s.fg ?? '#1f2937' }, { key: 'bg', type: 'color', label: 'Background', value: s.bg ?? '#ffffff' }, { key: 'only', type: 'select', label: 'Show', options: [['all', 'All fonts'], ['sans', 'Sans serif'], ['serif', 'Serif and slab'], ['mono', 'Monospace'], ['local', 'My files and installed']], value: s.only ?? 'all' }];
    const draw = () => { const list = fontOptions().filter(([st, lb]) => { const b = BUNDLED.find(x => stackOf(x[0]) === st); if (s.only === 'all') return true; if (s.only === 'local') return !b; if (!b) return false; return s.only === 'serif' ? ['serif', 'slab'].includes(b[2]) : s.only === b[2]; });
      grid.replaceChildren(...list.map(([st, lb]) => h('div', { class: 'fcard', style: { background: s.bg, color: s.fg, padding: '14px 16px', borderRadius: '10px', border: '1px solid var(--line)' } }, h('div', { class: 'row center', style: { justifyContent: 'space-between', marginBottom: '6px' } }, h('span', { style: { font: '600 12px system-ui', opacity: .65 } }, lb), btn('Copy CSS', () => copy(`font-family: ${st};\nfont-size: ${s.size}px;\nfont-weight: ${s.weight};${s.italic ? '\nfont-style: italic;' : ''}\nline-height: ${s.lh};${s.ls ? `\nletter-spacing: ${s.ls}px;` : ''}`), 'small ghost')),
        h('div', { style: { fontFamily: st, fontSize: s.size + 'px', fontWeight: s.weight, fontStyle: s.italic ? 'italic' : 'normal', lineHeight: s.lh, letterSpacing: s.ls + 'px', overflowWrap: 'anywhere' } }, s.text || 'Aa')))); };
    let ctl; rebuild = () => { const n = controls(spec(), s, debounce(draw, 60)); ctl ? ctl.replaceWith(n) : null; ctl = n; draw(); return n; };
    const instBtn = btn('Show my installed fonts', async () => { instBtn.disabled = true; try { const fs = await callMeta('files.fonts'); const seen = new Set(local.map(l => l[1])); let n = 0;
      for (const f of fs) { if (seen.has(f.family)) continue; seen.add(f.family); local.push([`"${f.family.replace(/["\\]/g, '\\$&')}"`, f.family]); n++; } s.only = 'local'; rebuild(); toast(n ? `${n} installed fonts added.` : 'No other fonts were found.'); } catch (e) { toast('The installed fonts could not be read: ' + e.message, 'bad'); } instBtn.disabled = false; }, 'small');
    ctl = controls(spec(), s, debounce(draw, 60)); body.append(h('div', { class: 'row' }, zone, instBtn), ctl, grid); draw();
  } else {
    const s = { hf: stackOf('playfair-display'), bf: stackOf('lora') }; const prev = h('div', { class: 'fcard', style: { padding: '28px 30px', borderRadius: '12px', border: '1px solid var(--line)' } }); const code = outBox('', { lang: 'css' }); const list = h('div', { class: 'stack', style: { gap: '6px' } }); let hs, bs, ctl;
    const draw = () => { prev.style.background = s.bg; prev.style.color = s.fg;
      prev.replaceChildren(h('div', { style: { fontFamily: s.hf, fontWeight: 700, fontSize: s.hsize + 'px', lineHeight: 1.1, marginBottom: '12px' } }, s.title), h('div', { style: { fontFamily: s.bf, fontSize: '14px', opacity: .7, marginBottom: '14px', textTransform: 'uppercase', letterSpacing: '1px' } }, 'A short subheading in the body font'), h('div', { style: { fontFamily: s.hf, fontWeight: 700, fontSize: Math.round(s.hsize * .55) + 'px', margin: '18px 0 8px' } }, 'A second-level heading'), h('p', { style: { fontFamily: s.bf, fontSize: s.bsize + 'px', lineHeight: 1.65, margin: 0 } }, s.para));
      const hn = (fontOptions().find(o => o[0] === s.hf) || [, s.hf])[1].replace(' (bundled)', ''), bn = (fontOptions().find(o => o[0] === s.bf) || [, s.bf])[1].replace(' (bundled)', '');
      code.set(`/* Heading: ${hn}. Body: ${bn}. */\n/* The bundled fonts have open licences. Search for them by name to download them for your site. */\nh1, h2, h3 {\n  font-family: ${s.hf};\n  font-weight: 700;\n  line-height: 1.15;\n}\nbody {\n  font-family: ${s.bf};\n  font-size: ${s.bsize}px;\n  line-height: 1.65;\n}`); };
    const sync = () => { hs.value = s.hf; bs.value = s.bf; draw(); };
    rebuild = () => { const o = fontOptions(); const nh = select(o, s.hf), nb = select(o, s.bf); nh.onchange = () => { s.hf = nh.value; draw(); }; nb.onchange = () => { s.bf = nb.value; draw(); }; if (hs) { hs.replaceWith(nh); bs.replaceWith(nb); } hs = nh; bs = nb; draw(); };
    ctl = controls([{ key: 'title', label: 'Heading text', value: 'Good type makes reading feel easy', grow: 1 }, { key: 'hsize', type: 'range', label: 'Heading size', min: 20, max: 80, value: 44, unit: 'px' }, { key: 'bsize', type: 'range', label: 'Body size', min: 12, max: 24, value: 17, unit: 'px' }, { key: 'fg', type: 'color', label: 'Text', value: '#1f2937' }, { key: 'bg', type: 'color', label: 'Background', value: '#fffdf8' }, { key: 'para', type: 'textarea', label: 'Body text', rows: 3, value: 'A good pairing gives headings personality while the body stays calm and easy to read. Contrast in style, such as a serif with a sans serif, usually works better than two fonts that are almost the same.' }], s, debounce(draw, 60));
    rebuild();
    list.append(...PAIRS.map(([a, b, why]) => h('button', { type: 'button', class: 'btn ghost', style: { justifyContent: 'flex-start', textAlign: 'left', display: 'block', width: '100%' }, onclick: () => { s.hf = stackOf(a); s.bf = stackOf(b); sync(); } }, h('span', { style: { fontFamily: stackOf(a), fontWeight: 700, fontSize: '18px' } }, realName(a)), ' + ', h('span', { style: { fontFamily: stackOf(b), fontSize: '16px' } }, realName(b)), h('div', { class: 'muted', style: { fontSize: '12px' } }, why))));
    body.append(h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Heading font'), hs), h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Body font'), bs), btn('Random pair', () => { const p = PAIRS[Math.floor(Math.random() * PAIRS.length)]; s.hf = stackOf(p[0]); s.bf = stackOf(p[1]); sync(); }), btn('Swap', () => { [s.hf, s.bf] = [s.bf, s.hf]; sync(); }, 'small')), ctl, h('div', { class: 'cols', style: { gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)' } }, prev, h('div', null, h('div', { class: 'lbl' }, 'Suggested pairs'), list)), zone, h('div', { class: 'lbl' }, 'CSS'), code);
  }
  root.append(body);
}
