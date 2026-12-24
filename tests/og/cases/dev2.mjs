// Browser info, HTTP client, playgrounds, code images, Markdown, LaTeX and fonts.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const clip = t => t.page.evaluate(() => navigator.clipboard.readText());
const frame = t => t.page.frameLocator('.tool-body iframe').first();
const consoleText = t => t.page.locator('.tool-body .console').innerText();
const setArea = async (t, label, value) => { const a = t.field(label); await a.fill(value); await a.dispatchEvent('input'); };
const UA = {
  iphone: ['iPhone Safari', { Browser: 'Safari', 'Browser version': '17.4', Engine: 'WebKit', 'Operating system': 'iOS', 'OS version': '17.4', 'Device type': 'Mobile' }],
  android: ['Android Chrome', { Browser: 'Chrome', 'Browser version': '124.0.0.0', Engine: 'Blink', 'Operating system': 'Android', 'OS version': '14', 'Device type': 'Mobile', 'Device model': 'Pixel 8' }],
  edge: ['Windows Edge', { Browser: 'Microsoft Edge', Engine: 'Blink', 'Operating system': 'Windows', 'OS version': '10 or 11', 'Device type': 'Desktop' }],
};
const LATEX = String.raw`\documentclass{article}
\title{Test Title}
\author{Jane Tester}
\begin{document}
\maketitle
\section{Intro}
Energy is $E=mc^2$ and this is \textbf{bold} text.
\begin{itemize}
\item One
\item Two
\end{itemize}
$$\int_0^1 x\,dx = \frac{1}{2}$$
\end{document}`;
const MD = '# Title\n\nSome **bold** and a [link](https://example.com).\n\n- [x] done\n- [ ] todo\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<script>window.__x=1</script><img src="x" onerror="window.__y=1">';
const playground = async (t, mode) => {
  const d = await t.download('Download as .html'); t.lacks(d.text, '__og'); t.has(d.text, '<!doctype html>'); return d;
};
const fontLoaded = (t, fam, weight = 400) => t.page.evaluate(async ([f, w]) => { await document.fonts.load(`${w} 20px ${f}`); return document.fonts.check(`${w} 20px ${f}`) && [...document.fonts].some(x => x.family.replace(/['"]/g, '') === f.replace(/['"]/g, '') && x.status === 'loaded'); }, [fam, weight]);

// Errors the test code throws on purpose inside the preview are expected, not faults of the tool.
const expect = (re, fn) => Object.assign(fn, { allowErrors: re });
export default {
  'user-agent-inspector': async t => {
    for (const [btn, want] of Object.values(UA)) { await t.page.locator('.tool-body .chip', { hasText: btn }).click(); await t.wait(250); const s = await t.stats(); for (const [k, v] of Object.entries(want)) t.eq(s[k], v, `${btn} ${k}`); }
    await setArea(t, 'User-agent string', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7; rv:126.0) Gecko/20100101 Firefox/126.0'); await t.wait(300);
    const s = await t.stats(); t.ok(s.Browser === 'Firefox' && s['Browser version'] === '126.0' && s.Engine === 'Gecko' && s['Operating system'] === 'macOS' && s['OS version'] === '10.15.7', 'typed Firefox string: ' + JSON.stringify(s));
    await t.page.locator('.tool-body .chip', { hasText: 'Googlebot' }).click(); await t.wait(250); t.has((await t.stats()).Bot, 'bot');
  },
  'browser-info': async t => {
    const real = await t.page.evaluate(() => ({ lang: navigator.language, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, w: innerWidth, h: innerHeight, sw: screen.width, sh: screen.height, cores: navigator.hardwareConcurrency }));
    const s = await t.stats(); t.eq(s.Window, `${real.w}×${real.h}`); t.eq(s.Screen, `${real.sw}×${real.sh}`); t.has(s.Language, real.lang); t.eq(s['Time zone'], real.tz); t.eq(s['CPU threads'], String(real.cores)); t.has(s.Browser, 'Chrome');
    t.has(await t.text(), 'WebAssembly ✓ Yes', 'Web Crypto ✓ Yes');
  },
  'keyboard-inspector': async t => {
    await t.page.keyboard.press('Shift+KeyA'); await t.wait(200); let s = await t.stats();
    t.eq(s['event.key'], '"A"'); t.eq(s['event.code'], 'KeyA'); t.eq(s['event.keyCode (old)'], '65'); t.eq(s.Modifiers, 'shiftKey');
    await t.page.keyboard.press('Numpad5'); await t.page.keyboard.press('ArrowLeft'); await t.wait(200); s = await t.stats(); t.eq(s['event.code'], 'ArrowLeft'); t.eq(s['event.keyCode (old)'], '37');
    const rows = await t.page.locator('.tool-body table tbody tr').allInnerTexts(); t.ok(rows.length >= 3 && /^ArrowLeft/.test(rows[0]) && /Numpad5/.test(rows[1]), 'recent keys list: ' + rows.slice(0, 3));
  },
  'http-client': async t => {
    const url = new URL('fixtures/data.json', t.page.url()).href; const want = fs.readFileSync(t.FX('data.json'), 'utf8');
    await t.fill('URL', url); await t.click('Send request'); await t.waitText(/Status/); let s = await t.stats();
    t.eq(s.Status, '200 OK'); t.eq(s.Type, 'application/json'); t.eq(s.Size, '307 B'.replace('307', String(Buffer.byteLength(want))).replace(/^(\d+) B$/, (m, n) => +n >= 1024 ? m : m));
    t.eq(JSON.stringify(JSON.parse(await t.out())), JSON.stringify(JSON.parse(want)), 'response body');
    await t.click('Copy as curl'); const cmd = await clip(t); t.has(cmd, `curl '${url}'`, "-H 'Accept: application/json'");
    const viaCurl = execFileSync('bash', ['-c', cmd.replace(/^curl /, 'curl -s ')]).toString(); t.eq(viaCurl, want, 'the copied curl command fetches the same thing');
    await t.fill('URL', url.replace('data.json', 'missing.json')); await t.click('Send request'); await t.waitText(/404/); t.eq((await t.stats()).Status, '404 Not Found');
    await t.fill('Method', 'POST'); await t.fill('Body', '{"a":1}'); await t.click('Copy as fetch()'); const f = await clip(t); t.has(f, '"method": "POST"', 'JSON.stringify(', '"a": 1');
  },
  'web-playground': expect([/missingFn/], async t => {
    await setArea(t, 'HTML', '<p id="o">start</p>'); await setArea(t, 'CSS', '#o { color: rgb(10, 20, 30); }'); await setArea(t, 'JavaScript', "document.getElementById('o').textContent = 'changed ' + (6 * 7); console.log('ready', 1 + 1); missingFn();");
    await t.click('Run (Ctrl+Enter)', 1200);
    const o = frame(t).locator('#o'); t.eq(await o.innerText(), 'changed 42'); t.eq(await o.evaluate(e => getComputedStyle(e).color), 'rgb(10, 20, 30)');
    const c = await consoleText(t); t.has(c, 'ready 2', /error: .*missingFn.*line 1/);
    const d = await playground(t); t.has(d.text, '<p id="o">start</p>', '#o { color: rgb(10, 20, 30); }', "'changed ' + (6 * 7)");
  }),
  'css-playground': async t => {
    await setArea(t, 'CSS', '.card { width: 123px; background: rgb(200, 100, 50); }'); await t.click('Run (Ctrl+Enter)', 1000);
    const card = frame(t).locator('.card'); t.eq(await card.evaluate(e => getComputedStyle(e).backgroundColor), 'rgb(200, 100, 50)'); t.eq(await card.evaluate(e => e.getBoundingClientRect().width), 123);
    await setArea(t, 'HTML', '<div class="card">Hello</div><script>document.title="x"</script>'); await t.click('Run (Ctrl+Enter)', 1000); t.eq(await frame(t).locator('.card').innerText(), 'Hello');
    const d = await playground(t); t.has(d.text, 'rgb(200, 100, 50)');
  },
  'js-playground': expect([/reading 'x'/, /nope/], async t => {
    await setArea(t, 'JavaScript', "const a = [3, 1, 2].sort();\nconsole.log('sorted', a);\nconsole.warn('careful');\nconsole.table([{ n: 1 }]);\nPromise.reject(new Error('nope'));\nnull.x;");
    await t.click('Run (Ctrl+Enter)', 1200); const c = await consoleText(t);
    t.has(c, 'sorted [ 1, 2, 3 ]', 'warn: careful', '"n": 1', /error: .*null.*line 6/i, /nope/);
  }),
  'code-to-image': async t => {
    await setArea(t, 'Code', 'def add(a, b):\n    """Add two numbers."""\n    return a + b\n\nprint(add(2, 3))'); await t.fill('Title', 'add.py'); await t.wait(400); await t.noErrors();
    const kw = await t.page.locator('.tool-body .code-card .hljs-keyword').allInnerTexts(); t.ok(kw.includes('def') && kw.includes('return'), 'Python keywords not highlighted: ' + kw);
    t.has(await t.page.locator('.tool-body .code-card .bar').innerText(), 'add.py');
    const box = await t.page.locator('.tool-body .code-card').boundingBox();
    const a = await t.download('Download PNG'); t.eq(a.ext, 'png'); t.near(a.w, box.width * 2, 2, 'width at 2×'); t.near(a.h, box.height * 2, 2, 'height at 2×');
    const m = t.measure(a.file); t.ok(m.colors > 200, 'picture looks empty: ' + m.colors + ' colours');
    const win = t.region(a.file, [0.2, 0.3, 0.8, 0.7]); t.ok(win.lum < 80 && win.std > 8, `code window not drawn (lum ${win.lum}, std ${win.std})`);
    const b = await t.download('Download PNG (4x)'); t.near(b.w, box.width * 4, 3, 'width at 4×');
    await t.fill('Background', 'None (transparent)'); await t.checkbox('Line numbers', true); await t.wait(300);
    t.eq(await t.page.locator('.tool-body .code-card pre span[style*="user-select"]').count(), 5, 'line numbers'); const c = await t.download('Download PNG'); t.ok(c.transparent > 0, 'background should be transparent');
  },
  // In the app the page's own rules stop the onerror before the clean-up even sees it, and say so in the console.
  'markdown-editor': expect([/inline event handler/], async t => {
    await t.type(MD); await t.wait(400); const pv = t.page.locator('.tool-body .md-body');
    t.eq(await pv.locator('h1').innerText(), 'Title'); t.eq(await pv.locator('strong').innerText(), 'bold'); t.eq(await pv.locator('a').getAttribute('href'), 'https://example.com');
    t.eq(await pv.locator('input[type=checkbox]').count(), 2); t.eq(await pv.locator('input[type=checkbox]:checked').count(), 1); t.eq(await pv.locator('td').allInnerTexts().then(a => a.join(',')), '1,2');
    t.eq(await pv.locator('script').count(), 0, 'script removed'); t.eq(await pv.locator('img').getAttribute('onerror'), null, 'onerror removed'); t.eq(await t.page.evaluate(() => window.__x || window.__y || 0), 0, 'nothing ran');
    const md = await t.download('Save .md'); t.eq(md.text, MD); const ht = await t.download('Save .html'); t.has(ht.text, '<!doctype html>', '<h1', '<table>'); t.lacks(ht.text, '<script');
    await t.type('hello world'); await t.page.locator('.tool-body textarea').first().evaluate(e => e.setSelectionRange(0, 5)); await t.click('B');
    t.eq(await t.page.locator('.tool-body textarea').first().inputValue(), '**hello** world', 'bold button'); t.has(await t.text(), '2 words');
    await t.page.reload(); await t.page.waitForSelector('.tool-body textarea'); await t.wait(500); t.eq(await t.page.locator('.tool-body textarea').first().inputValue(), '**hello** world', 'text kept after reload');
  }),
  'markdown-preview': async t => {
    await t.page.locator('.tool-body .fz input[type=file]').first().setInputFiles(t.FX('notes.md')); await t.wait(500);
    const pv = t.page.locator('.tool-body .md-body'); t.eq(await pv.locator('h1').innerText(), 'Notes'); t.eq(await pv.locator('h2').innerText(), 'Section two'); t.eq(await pv.locator('li').count(), 2);
    const md = await t.download('Save .md'); t.eq(md.text, fs.readFileSync(t.FX('notes.md'), 'utf8'));
  },
  'latex-editor': async t => {
    await t.type(LATEX); await t.wait(600); await t.noErrors(); const pv = t.page.locator('.tool-body .md-body');
    const txt = await pv.innerText(); t.has(txt, 'Test Title', 'Jane Tester', 'Intro', 'bold'); t.lacks(txt, '\\begin', '\\item', '$');
    t.eq(await pv.locator('b').innerText(), 'bold'); t.eq(await pv.locator('li').count(), 2); t.ok(await pv.locator('.katex').count() >= 2, 'maths not typeset'); t.eq(await pv.locator('.katex-display').count(), 1);
    t.eq(await pv.locator('.katex-error, .err').count(), 0, 'maths error');
    const tex = await t.download('Save .tex'); t.eq(tex.text, LATEX);
    const ht = await t.download('Save HTML'); t.lacks(ht.text, 'cdn.', 'https://'); t.has(ht.text, '<math', 'display="block"', '<mfrac>', 'Test Title');
    const p2 = await t.newPage(); await p2.setContent(ht.text); const w = await p2.locator('math').first().evaluate(e => e.getBoundingClientRect().width); await p2.close(); t.ok(w > 5, 'saved maths does not draw offline');
  },
  'font-pairing': async t => {
    await t.page.locator('.tool-body button', { hasText: 'Space Grotesk + Inter' }).first().click(); await t.wait(400);
    const [hf, bf] = await t.page.locator('.tool-body .fcard > div').evaluateAll(a => a.slice(0, 3).map(e => getComputedStyle(e).fontFamily));
    t.has(hf, 'OG space-grotesk'); t.has(bf, 'OG inter');
    t.ok(await fontLoaded(t, "'OG space-grotesk'", 700), 'heading font file did not load'); t.ok(await fontLoaded(t, "'OG inter'"), 'body font file did not load');
    const css = await t.out(); t.has(css, 'Heading: Space Grotesk. Body: Inter.', "font-family: 'OG space-grotesk', sans-serif;");
    await t.click('Swap'); t.has(await t.out(), 'Heading: Inter. Body: Space Grotesk.');
    await t.set('title', 'Custom heading'); t.has(await t.page.locator('.tool-body .fcard').innerText(), 'Custom heading');
  },
  'font-preview': async t => {
    const ids = await t.page.evaluate(async () => (await import('./tools/fonts.js')).BUNDLED.map(b => b[0]));
    for (const id of ids) t.ok(await fontLoaded(t, `'OG ${id}'`), `bundled font ${id} does not load`);
    await t.upload(t.FX('../../../ui/vendor/fonts/caveat-latin-700-normal.woff2')); await t.wait(800);
    t.has(await t.text(), 'caveat-latin-700-normal (your file)'); t.ok(await fontLoaded(t, "'Local caveat-latin-700-normal'", 700), 'dropped font not usable');
    await t.set('only', 'Monospace'); await t.wait(300); t.eq(await t.page.locator('.tool-body .fcard').count(), 1, 'only the monospace font');
    await t.set('text', 'Zebra 42'); await t.set('size', 50); await t.wait(300); const el = t.page.locator('.tool-body .fcard > div').nth(1);
    t.eq(await el.innerText(), 'Zebra 42'); t.eq(await el.evaluate(e => getComputedStyle(e).fontSize), '50px');
    await t.page.locator('.tool-body .fcard button', { hasText: 'Copy CSS' }).first().click(); t.has(await clip(t), "font-family: 'OG jetbrains-mono'");
  },
};
