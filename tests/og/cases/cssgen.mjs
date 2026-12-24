// CSS generators: every rule they print must be accepted by the browser, the live preview must use it,
// sizes must match the maths, and the PNG downloads are measured with Pillow.
const decls = css => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[;{\n])\s*(-?-?[a-z][-a-z0-9]*)\s*:\s*([^;{}]+);/g)].map(m => [m[1], m[2].trim()]);
const valid = async (t, css) => {
  const ds = decls(css); t.ok(ds.length > 0, 'no CSS shown');
  const bad = await t.page.evaluate(ds => ds.filter(([p, v]) => { const d = document.createElement('div'); d.style.setProperty(p, v); return !p.startsWith('-webkit-') && d.style.getPropertyValue(p) === ''; }).map(x => x.join(': ')), ds);
  t.ok(!bad.length, 'CSS the browser rejects: ' + bad.join(' | ').slice(0, 300)); return Object.fromEntries(ds);
};
const css = t => t.out(0);
const prevStyle = (t, sel, props) => t.page.evaluate(([sel, props]) => { const e = document.querySelector('.tool-body .gen-prev' + (sel ? ' ' + sel : '')); const c = getComputedStyle(e); return Object.fromEntries(props.map(p => [p, c.getPropertyValue(p)])); }, [sel, props]);
const preset = (t, name) => t.page.locator('.tool-body button', { hasText: new RegExp('^' + name + '$') }).first().click().then(() => t.wait(250));
const pngSize = async (t, w, h) => { const i = t.page.locator('.tool-body span.row input[type=number]'); await i.nth(0).fill(String(w)); await i.nth(1).fill(String(h)); };
const near3 = (t, a, b, tol, msg) => a.forEach((v, i) => t.near(v, b[i], tol, msg));
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
// Measure a CSS length inside a frame of a given width, so vw units resolve as they would on that screen.
const atWidth = (t, rule, width) => t.page.evaluate(([rule, width]) => new Promise(res => { const f = document.createElement('iframe'); f.style.cssText = `width:${width}px!important;max-width:none!important;min-width:0!important;height:200px;position:fixed;left:0;top:0;border:0`; f.srcdoc = `<style>html{font-size:16px}#x{${rule}}</style><div id="x">x</div>`;
  const check = () => { const d = f.contentDocument, x = d && d.getElementById('x'); if (!x || f.contentWindow.innerWidth !== width) return setTimeout(check, 20); res(parseFloat(getComputedStyle(x).fontSize)); f.remove(); }; document.body.append(f); check(); }), [rule, width]);
const lum = c => (Math.max(...c) + Math.min(...c)) / 2;

export default {
  'gradient-generator': async t => {
    await preset(t, 'Ocean'); await t.set('angle', 90); let c = await css(t); t.has(c, 'background: linear-gradient(90deg, #2193b0 0%, #6dd5ed 100%);'); await valid(t, c);
    t.has((await prevStyle(t, '', ['background-image']))['background-image'], 'linear-gradient(90deg, rgb(33, 147, 176) 0%, rgb(109, 213, 237) 100%)');
    await pngSize(t, 400, 200); const p = await t.download('Download PNG'); t.ok(p.w === 400 && p.h === 200, `PNG ${p.w}×${p.h}`);
    near3(t, t.region(p.file, [0, 0.4, 0.02, 0.6]).mean, [33, 147, 176], 8, 'left edge colour'); near3(t, t.region(p.file, [0.98, 0.4, 1, 0.6]).mean, [109, 213, 237], 8, 'right edge colour');
    await t.fill('Opacity %', 40, 1); c = await css(t); t.has(c, 'rgba(109, 213, 237, 0.4) 100%');
    await t.set('type', 'Conic'); await t.set('rep', true); c = await css(t); t.has(c, 'repeating-conic-gradient(from 90deg'); await valid(t, c);
    await t.set('type', 'Radial'); c = await css(t); t.has(c, 'radial-gradient('); await valid(t, c);
  },
  'shadow-generator': async t => {
    await preset(t, 'Hard'); await t.set('r', 30); const c = await css(t); t.has(c, 'box-shadow: 6px 6px 0px 0px #000000;', 'border-radius: 30px;'); await valid(t, c);
    const s = await prevStyle(t, 'div', ['box-shadow', 'border-top-left-radius']); t.eq(s['box-shadow'], 'rgb(0, 0, 0) 6px 6px 0px 0px'); t.eq(s['border-top-left-radius'], '30px');
    await t.click('+ Add'); await t.checkbox('Inset', true); const c2 = await css(t); t.eq(decls(c2).find(d => d[0] === 'box-shadow')[1].split(/,\s*(?![^(]*\))/).length, 2, 'two layers'); t.has(c2, 'inset'); await valid(t, c2);
    t.has((await prevStyle(t, 'div', ['box-shadow']))['box-shadow'], 'inset');
  },
  'border-radius-generator': async t => {
    await t.set('tl', 10); await t.set('tr', 20); await t.set('br', 30); await t.set('bl', 40); let c = await css(t); t.eq(c.trim(), 'border-radius: 10px 20px 30px 40px;');
    const s = await prevStyle(t, 'div', ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius']); t.eq(Object.values(s).join(' '), '10px 20px 30px 40px');
    await t.set('unit', '%'); c = await css(t); t.eq(c.trim(), 'border-radius: 10% 20% 30% 40%;'); await valid(t, c);
    for (const k of ['tl', 'tr', 'br', 'bl']) await t.set(k, 50); t.eq((await css(t)).trim(), 'border-radius: 50%;', 'equal corners are written once');
  },
  'type-scale-generator': async t => {
    await t.set('base', 18); await t.set('ratio', '1.25'); const c = await css(t); const d = await valid(t, c);
    const names = { display: 6, h1: 5, h2: 4, h3: 3, h4: 2, h5: 1, body: 0, small: -1, tiny: -2 };
    for (const [n, k] of Object.entries(names)) t.eq(d['--text-' + n], +(18 * 1.25 ** k / 16).toFixed(3) + 'rem', n);
    const sizes = await t.page.locator('.tool-body .gen-prev > div > :nth-child(2)').evaluateAll(a => a.map(e => parseFloat(getComputedStyle(e).fontSize)));
    t.near(sizes[0], 18 * 1.25 ** 6, 0.1, 'largest sample size'); t.near(sizes.at(-1), 18 / 1.25 ** 2, 0.1, 'smallest sample size');
  },
  'spacing-calculator': async t => {
    await t.set('base', 4); await t.set('kind', 'linear'); await t.set('n', 5); await t.set('prefix', 'gap'); let d = await valid(t, await css(t));
    t.eq(JSON.stringify(Object.entries(d)), JSON.stringify([1, 2, 3, 4, 5].map(i => [`--gap-${i}`, `${i * 4 / 16}rem`])), 'linear scale');
    await t.set('kind', 'fib'); d = await valid(t, await css(t)); t.eq(Object.values(d).join(','), [1, 2, 3, 5, 8].map(f => `${f * 2 / 16}rem`).join(','), 'Fibonacci scale');
    await t.set('kind', 'geo'); d = await valid(t, await css(t)); t.eq(Object.values(d).join(','), [1, 2, 4, 8, 16].map(f => `${f / 16}rem`).join(','), 'doubling scale');
  },
  'text-shadow-generator': async t => {
    await preset(t, '3D'); await t.set('text', 'Hi there'); const c = await css(t); await valid(t, c);
    t.has(c, 'text-shadow: 1px 1px 0px #999999, 2px 2px 0px #888888, 3px 3px 0px #777777, 4px 4px 0px #666666, 6px 8px 10px rgba(0, 0, 0, 0.4);');
    const s = await prevStyle(t, 'div', ['text-shadow']); t.eq(s['text-shadow'].split(/,\s*(?![^(]*\))/).length, 5, 'preview uses five layers'); t.eq(await t.page.locator('.tool-body .gen-prev div').innerText(), 'Hi there');
  },
  'glassmorphism-generator': async t => {
    await t.set('blur', 20); await t.set('alpha', 50); await t.set('tint', '#000000'); const c = await css(t); const d = await valid(t, c);
    t.eq(d.background, 'rgba(0, 0, 0, 0.5)'); t.eq(d['backdrop-filter'], 'blur(20px) saturate(160%)');
    const s = await prevStyle(t, 'div', ['backdrop-filter', 'background-color']); t.eq(s['backdrop-filter'], 'blur(20px) saturate(1.6)'); t.eq(s['background-color'], 'rgba(0, 0, 0, 0.5)');
  },
  'neumorphism-generator': async t => {
    await t.set('c', '#3366cc'); await t.set('d', 10); await t.set('b', 20); let c = await css(t); const d = await valid(t, c);
    const m = d['box-shadow'].match(/^10px 10px 20px (#[0-9a-f]{6}), -10px -10px 20px (#[0-9a-f]{6})$/); t.ok(m, 'shadow format: ' + d['box-shadow']);
    const base = hexRgb('#3366cc'), dark = hexRgb(m[1]), light = hexRgb(m[2]); t.ok(lum(dark) < lum(base) - 20 && lum(light) > lum(base) + 20, `shadow shades ${m[1]} ${m[2]}`);
    t.ok(dark[2] > dark[0] && light[2] > light[0], 'shades keep the blue hue');
    await t.set('shape', 'Pressed'); c = await css(t); t.has(c, 'box-shadow: inset 10px 10px 20px'); await valid(t, c);
    await t.set('shape', 'Concave'); c = await css(t); t.has(c, 'background: linear-gradient(145deg,'); await valid(t, c);
  },
  'neo-brutalism-generator': async t => {
    await t.set('bw', 5); await t.set('off', 10); await t.set('ink', '#ff0000'); const c = await css(t); const d = await valid(t, c);
    t.eq(d.border, '5px solid #ff0000'); t.eq(d['box-shadow'], '10px 10px 0 0 #ff0000'); t.has(c, 'translate(5px, 5px)');
    const s = await prevStyle(t, 'div', ['border-top-width', 'box-shadow']); t.eq(s['border-top-width'], '5px'); t.eq(s['box-shadow'], 'rgb(255, 0, 0) 10px 10px 0px 0px');
  },
  'css-button-generator': async t => {
    await t.set('text', 'Buy now'); await t.set('style', 'Outline'); await t.set('fs', 20); await t.set('fw', '700'); await t.set('bg', '#0a7a3c');
    const c = await css(t); await valid(t, c); t.has(c, '.btn {', 'font: 700 20px/1.2', 'border: 2px solid #0a7a3c;', '.btn:hover', '.btn:focus-visible');
    const b = await t.page.evaluate(() => { const e = document.querySelector('.tool-body .gen-prev button'); const s = getComputedStyle(e); return { text: e.innerText, fs: s.fontSize, fw: s.fontWeight, bw: s.borderTopWidth, bc: s.borderTopColor, bg: s.backgroundColor }; });
    t.eq(JSON.stringify(b), JSON.stringify({ text: 'Buy now', fs: '20px', fw: '700', bw: '2px', bc: 'rgb(10, 122, 60)', bg: 'rgba(0, 0, 0, 0)' }), 'preview button');
    t.eq((await t.out(1)).trim(), '<button class="btn" type="button">Buy now</button>');
    await t.click('Copy CSS'); t.eq(await t.page.evaluate(() => navigator.clipboard.readText()), c);
  },
  'css-blob-generator': async t => {
    await t.set('size', 200); const c1 = await css(t); const d = await valid(t, c1); t.eq(d.width, '200px'); t.ok(/^\d+% \d+% \d+% \d+% \/ \d+% \d+% \d+% \d+%$/.test(d['border-radius']), 'border-radius ' + d['border-radius']);
    await t.click('Randomise'); t.ok((await css(t)) !== c1, 'Randomise changed nothing');
    const svg = await t.download('Download SVG'); t.has(svg.text, '<path', 'linearGradient'); t.ok(/ d="M[\d.,]+(C[\d.,\s-]+)+Z?"/.test(svg.text), 'blob path');
    const p = await t.download('Download PNG'); t.ok(p.w === 400 && p.h === 400, `PNG ${p.w}×${p.h}`); const r = t.region(p.file, [0.45, 0.45, 0.55, 0.55]); t.ok(r.alpha > 250, 'blob centre is empty'); t.ok(t.region(p.file, [0, 0, 0.03, 0.03]).alpha < 5, 'corner should be transparent');
    await t.set('anim', true); const c3 = await css(t); t.has(c3, '@keyframes blob', 'animation: blob 8s');
  },
  'css-noise-generator': async t => {
    const c = await css(t); await valid(t, c); await pngSize(t, 300, 200);
    const p = await t.download('Download PNG'); t.ok(p.w === 300 && p.h === 200, `PNG ${p.w}×${p.h}`); const r = t.region(p.file, [0.1, 0.1, 0.9, 0.9]); t.ok(r.std > 4 && r.colors > 500, `no grain in the picture (std ${r.std})`);
    t.ok(r.mean[2] > r.mean[0] + 40, 'picture lost the blue base colour: ' + r.mean);
    await t.set('op', 0); await t.set('grad', false); const q = await t.download('Download PNG'); t.ok(t.region(q.file, [0.1, 0.1, 0.9, 0.9]).std < 2, 'strength 0 should be flat');
  },
  'css-clamp-generator': async t => {
    await t.set('min', 18); await t.set('max', 32); await t.set('vmin', 375); await t.set('vmax', 1280); await t.set('root', 16); const c = await css(t); await valid(t, c);
    t.eq(c.trim(), 'font-size: clamp(1.125rem, 0.7624rem + 1.547vw, 2rem);');
    for (const [w, want] of [[320, 18], [768, 18 + 14 * (768 - 375) / 905], [1024, 18 + 14 * (1024 - 375) / 905], [1600, 32]]) t.near(await atWidth(t, c, w), want, 0.05, `size at ${w}px`);
    await t.set('min', 40); await t.set('max', 20); const c2 = await css(t); t.near(await atWidth(t, c2, 375), 40, 0.05, 'shrinking size on phones'); t.near(await atWidth(t, c2, 1280), 20, 0.05, 'shrinking size on desktop');
  },
  'responsive-font-calculator': async t => {
    const c = await css(t); const d = await valid(t, c); const rows = (await t.page.locator('.tool-body table tbody tr').allInnerTexts()).map(r => r.split('\t'));
    t.eq(rows.length, 8);
    for (const [k, phone, desk] of rows) { const rule = `font-size:${d['--step-' + (+k < 0 ? 'n' + -k : k)]}`; t.near(await atWidth(t, rule, 375), parseFloat(phone), 0.06, `step ${k} on a phone`); t.near(await atWidth(t, rule, 1280), parseFloat(desk), 0.06, `step ${k} on desktop`); }
  },
  'mesh-gradient-generator': async t => {
    await t.click('+ Add'); await t.set('blur', 40); const c = await css(t); await valid(t, c); t.eq((c.match(/radial-gradient\(/g) || []).length, 5); t.has(c, 'transparent 40%');
    t.eq(((await prevStyle(t, '', ['background-image']))['background-image'].match(/radial-gradient/g) || []).length, 5, 'preview uses five spots');
    await pngSize(t, 500, 300); const p = await t.download('Download PNG'); t.ok(p.w === 500 && p.h === 300, `PNG ${p.w}×${p.h}`);
    near3(t, t.region(p.file, [0.08, 0.12, 0.12, 0.18]).mean, hexRgb('#ff9a8b'), 30, 'first spot colour at 10% 15%');
    await t.click('Randomise'); t.ok((await css(t)) !== c, 'Randomise changed nothing');
  },
  'css-pattern-generator': async t => {
    const opts = await t.ctl('p').locator('option').evaluateAll(a => a.map(o => o.value)); t.eq(opts.length, 12);
    await pngSize(t, 200, 200);
    for (const p of opts) {
      await t.set('p', p); const c = await css(t); await valid(t, c);
      const f = await t.download('Download PNG'); const r = t.region(f.file, [0, 0, 1, 1]); t.ok(f.w === 200 && r.std > 3 && r.colors > 1, `${p} picture looks blank (std ${r.std})`);
    }
    await t.set('p', 'checker'); await t.set('size', 40); await t.set('op', 100); await t.set('c2', '#000000'); await t.set('c1', '#ffffff');
    const f = await t.download('Download PNG'); const a = t.region(f.file, [0.02, 0.02, 0.08, 0.08]).lum, b = t.region(f.file, [0.12, 0.02, 0.18, 0.08]).lum;
    t.ok(Math.abs(a - b) > 200, `checkerboard squares should alternate black and white (${a} vs ${b})`);
  },
};
