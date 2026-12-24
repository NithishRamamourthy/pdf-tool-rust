// Functional test: opens every tool, gives it a real sample (text, numbers or a file from tests/*/fixtures), runs it and checks what it made.
// The checks came with the two source projects: tests/og (offgrid-tools) and tests/fb (foliobench). tests/app holds new ones.
//
//   node tests/functional.mjs                    every test, on the test bridge at http://127.0.0.1:8790 (cargo run -p testbridge)
//   node tests/functional.mjs '^(merge-pdf|hash)' only tools whose id matches
//   node tests/functional.mjs --show image       print what each tool produced
//   SHARD=0/4                                    run a quarter of the list (run the others at the same time)
//   BASE=http://127.0.0.1:8791/                  another bridge
//   CDP=http://127.0.0.1:9222                    drive the real app (Windows: started with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222)
//   APP=C:\\...\\offgrid.exe                       with CDP: the program to restart when its window stops answering
//   REPORT=out.json                              write results to a file
// Browser for the bridge: set CHROME to a Chrome, Edge or Chromium executable. Needs playwright-core, and python3 with Pillow and pypdf, ffprobe and pdftoppm for some checks.
import { execFileSync, spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';

const here = path.dirname(fileURLToPath(import.meta.url));
const pdfLib = createRequire(import.meta.url)('./vendor/pdf-lib.min.js');
const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const args = process.argv.slice(2);
const SHOW = args.includes('--show');
const pattern = args.find(a => !a.startsWith('--'));
const filter = pattern ? new RegExp(pattern) : null;
const CDP = process.env.CDP;
let base = process.env.BASE || 'http://127.0.0.1:8790/';
const [SI, SN] = (process.env.SHARD || '0/1').split('/').map(Number);

// Every test: { id, suite, fn }. A newer suite replaces an older test of the same tool only where tests/skip.json says so.
const TESTS = [];
const skip = JSON.parse(fs.readFileSync(path.join(here, 'skip.json')));
for (const suite of ['og', 'fb', 'app']) { const dir = path.join(here, suite, 'cases'); if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.mjs')).sort()) { const m = (await import(pathToFileURL(path.join(dir, f)).href)).default || {}; for (const [id, fn] of Object.entries(m)) if (!skip[`${suite}/${id}`]) TESTS.push({ id, suite, fn }); } }
let FX;

let browser, context, page, side; const pageErrors = [];
if (CDP) { await attach(); base = new URL('/', page.url()).href; }
else browser = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns', '--auto-select-desktop-capture-source=Entire screen', '--enable-usermedia-screen-capturing', '--allow-http-screen-capture'] });
const within = (ms, what, p) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${what} took over ${ms / 1000} seconds`)), ms); })]).finally(() => clearTimeout(t)); };
/** The window stopped answering (a system prompt, say): start the app again, so the remaining tests still run. */
async function restartApp() {
  if (!process.env.APP) throw new Error('The app window stopped answering.'); console.log('      (starting the app again)');
  browser.close().catch(() => { }); try { execFileSync('taskkill', ['/F', '/T', '/IM', path.basename(process.env.APP)], { stdio: 'ignore' }); } catch { }
  await new Promise(r => setTimeout(r, 2500)); spawn(process.env.APP, [], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; ; i++) { await new Promise(r => setTimeout(r, 1500)); try { await within(10000, 'Connecting', attach()); await page.waitForSelector('.card', { timeout: 10000 }); return; } catch (e) { if (i > 20) throw new Error('The app did not come back: ' + e.message); } }
}
async function attach() { browser = await chromium.connectOverCDP(CDP); context = browser.contexts()[0]; page = context.pages()[0]; if (!page) throw new Error('The app has no window.'); hook(page);
  await page.addInitScript(() => { window.print = () => { try { top.__printed = (top.__printed || 0) + 1; } catch { } }; }); } // the real print window would wait for a person
function hook(page) {
  page.on('pageerror', e => pageErrors.push(String(e.message || e)));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_FILE_NOT_FOUND|net::ERR_|Failed to load resource/.test(m.text())) pageErrors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? (globalThis.PROMPT_ANSWER ?? '') : undefined).catch(() => { }));
}
// Each test gets a fresh browser session (in the real app: the same window with its storage cleared).
async function freshPage() {
  // A new connection drops what the last test set up on the page (fake clocks, start-up scripts); its storage goes too.
  if (CDP) { await browser.close().catch(() => { }); await attach(); await page.evaluate(async () => { localStorage.clear(); sessionStorage.clear(); for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); }); return; }
  if (context) await context.close().catch(() => { });
  context = await browser.newContext({ viewport: { width: +(process.env.VW || 1280), height: +(process.env.VH || 900) }, permissions: ['clipboard-read', 'clipboard-write', 'camera', 'microphone'] }); page = await context.newPage(); hook(page);
}
/** Do something that saves a file, and get the file the engine wrote: { path, asked (the name the tool gave it) }. */
async function saved(pg, act, timeout = 120000) {
  await pg.evaluate(() => { window.__lastSaved = null; }); await act();
  const h = await pg.waitForFunction(() => window.__lastSaved, null, { timeout }); return h.jsonValue();
}
await freshPage();
await page.goto(base);
await page.waitForSelector('.card');
const ids = await page.evaluate(async () => (await import('./assets/js/registry.js')).TOOLS.map(t => t.id));
const known = new Set(await page.evaluate(async () => { const m = await import('./assets/js/registry.js'); return m.TOOLS.flatMap(t => [t.id, ...(t.alias || [])]); }));

class Fail extends Error { }
const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// ---------- The helper object each test gets ----------
function helpers(id) {
  const body = () => page.locator('.tool-body').first();
  const t = { base, saved, CDP,
    page, id, FX,
    // A blank page for looking at saved HTML. The app's window can't open one, so there it is a page in a separate Edge or Chrome.
    newPage: async () => CDP ? (side ??= await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : { channel: 'msedge' })).newPage() : context.newPage(),
    wait: ms => page.waitForTimeout(ms),
    fail: msg => { throw new Fail(msg); },
    ok(cond, msg) { if (!cond) throw new Fail(msg || 'check failed'); return cond; },
    eq(a, b, msg) { if (norm(a) !== norm(b)) throw new Fail(`${msg ? msg + ': ' : ''}expected "${norm(b).slice(0, 200)}", got "${norm(a).slice(0, 200)}"`); },
    has(text, ...subs) { const s = norm(text); for (const x of subs.flat()) { const ok = x instanceof RegExp ? (x.test(String(text ?? '')) || x.test(s)) : s.includes(norm(x)); if (!ok) throw new Fail(`expected ${x instanceof RegExp ? x : '"' + x + '"'} in "${s.slice(0, 300)}"`); } return s; },
    lacks(text, ...subs) { const s = norm(text); for (const x of subs.flat()) { const bad = x instanceof RegExp ? (x.test(String(text ?? '')) || x.test(s)) : (typeof x === 'string' && /\n/.test(x) ? String(text ?? '').includes(x) : s.includes(norm(x))); if (bad) throw new Fail(`did not expect ${x} in "${s.slice(0, 300)}"`); } return s; },
    near(a, b, tol, msg) { if (!(Math.abs(+a - +b) <= tol)) throw new Fail(`${msg ? msg + ': ' : ''}expected ${b} ± ${tol}, got ${a}`); },
    // Inputs
    async upload(names, nth = 0) {
      names = [].concat(names).map(n => path.isAbsolute(n) ? n : FX(n));
      const zone = body().locator('.fz').filter({ visible: true }).nth(nth);
      const el = zone.locator('input[type=file]');
      // Over a debugging port Playwright sends files as text, which takes a minute for a big one; the browser can open them by path itself.
      if (CDP && names.every(n => fs.statSync(n).isFile()) && names.some(n => fs.statSync(n).size > 4e6)) { const cdp = await context.newCDPSession(page); const mark = 'f' + Date.now(); await el.evaluate((e, m) => { window[m] = e; }, mark); const { result } = await cdp.send('Runtime.evaluate', { expression: `window.${mark}` }); await cdp.send('DOM.setFileInputFiles', { files: names, objectId: result.objectId }); await cdp.detach(); }
      else await el.setInputFiles(names);
      await page.waitForTimeout(600);
    },
    async type(text, nth = 0) { const ta = body().locator('textarea:not([readonly])').filter({ visible: true }).nth(nth); await ta.fill(text); await page.waitForTimeout(450); },
    ctl(key) { return body().locator(`[data-key="${key}"]`).first(); },
    async set(key, value) {
      const node = t.ctl(key);
      if (!(await node.count())) throw new Fail(`no control "${key}"`);
      const seg = node.locator('.seg button, :scope.seg button');
      if (await node.evaluate(n => n.classList.contains('seg'))) { await node.locator('button', { hasText: value }).first().click(); }
      else if (await seg.count()) { await seg.filter({ hasText: value }).first().click(); }
      else if (await node.locator('select').count() || await node.evaluate(n => n.tagName === 'SELECT')) { const s = await node.evaluate(n => n.tagName === 'SELECT') ? node : node.locator('select').first(); await s.selectOption(String(value)); }
      else if (await node.locator('input[type=checkbox]').count()) { await node.locator('input[type=checkbox]').setChecked(!!value); }
      else { const inp = (await node.evaluate(n => /INPUT|TEXTAREA/.test(n.tagName))) ? node : node.locator('input, textarea').first(); if (/range|color/.test(await inp.getAttribute('type') || '')) await inp.evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, String(value)); else { await inp.fill(String(value)); await inp.dispatchEvent('input'); await inp.dispatchEvent('change'); } }
      void seg; await page.waitForTimeout(250);
    },
    field(label, nth = 0) { return body().locator('label.field').filter({ has: page.locator('.lbl', { hasText: label }) }).filter({ visible: true }).nth(nth).locator('input, select, textarea').first(); },
    async fill(label, value, nth = 0) { const el = t.field(label, nth); if (await el.evaluate(n => n.tagName) === 'SELECT') await el.selectOption(String(value)); else { await el.fill(String(value)); await el.dispatchEvent('change'); } await page.waitForTimeout(250); },
    // Fill the text box under a label (skips colour pickers and other non-text inputs in the same field).
    async textIn(label, value, nth = 0) { const el = body().locator('label.field').filter({ has: page.locator('.lbl', { hasText: label }) }).filter({ visible: true }).nth(nth).locator('input[type=text], input:not([type]), input[type=number], input[type=password], input[type=search], input[type=url], input[type=range], textarea').first(); if (await el.getAttribute('type') === 'range') await el.evaluate((e, v) => { e.value = v; }, String(value)); else await el.fill(String(value)); await el.dispatchEvent('input'); await el.dispatchEvent('change'); await page.waitForTimeout(300); },
    // Set the control under a label, whatever kind it is (list, slider, tick box or text).
    async put(label, value, nth = 0) {
      const el = body().locator('label.field').filter({ has: page.locator('.lbl', { hasText: label }) }).filter({ visible: true }).nth(nth).locator('select, textarea, input:not([type=color])').first();
      if (!(await el.count())) throw new Fail(`no field "${label}"`);
      const [tag, type] = await el.evaluate(n => [n.tagName, n.type]);
      if (tag === 'SELECT') await el.selectOption(String(value));
      else if (type === 'checkbox') await el.setChecked(!!value);
      else if (type === 'range') await el.evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, String(value));
      else { await el.fill(String(value)); await el.dispatchEvent('input'); await el.dispatchEvent('change'); }
      await page.waitForTimeout(250);
    },
    async placeholder(ph, value) { const el = body().locator(`[placeholder*="${ph}"]`).filter({ visible: true }).first(); await el.fill(String(value)); await page.waitForTimeout(300); },
    async checkbox(label, on = true) { await body().locator('label', { hasText: label }).filter({ visible: true }).first().locator('input[type=checkbox]').setChecked(on); await page.waitForTimeout(250); },
    async seg(label) { await body().locator('.seg button', { hasText: label }).filter({ visible: true }).first().click(); await page.waitForTimeout(300); },
    button(name) { return body().getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true }).first(); },
    async click(name, wait = 400) { const b = t.button(name); await b.waitFor({ timeout: 20000 }); await b.click(); await page.waitForTimeout(wait); },
    async waitText(re, timeout = 60000) { await page.waitForFunction(r => new RegExp(r[0], r[1]).test(document.querySelector('.tool-body')?.innerText || ''), [re.source, re.flags], { timeout }); },
    async waitButton(name, timeout = 120000) { await t.button(name).waitFor({ timeout }); },
    // Outputs
    // The result box; for tools that show a table or cards instead, the text of that block.
    async out(nth = 0) { const b = body().locator('pre.out-pre').filter({ visible: true }).nth(nth); if (await b.count()) return b.innerText(); const n = body().locator('.node-out').filter({ visible: true }).nth(nth); return (await n.count()) ? n.innerText() : ''; },
    async outs() { return body().locator('pre.out-pre').filter({ visible: true }).allInnerTexts(); },
    async text() { return norm(await body().innerText()); },
    async value(nth = 0) { return body().locator('textarea[readonly], input[readonly]').filter({ visible: true }).nth(nth).inputValue(); },
    async stats() { return page.evaluate(() => { const o = {}; document.querySelectorAll('.tool-body .stat').forEach(s => { const k = s.querySelector('.k')?.innerText.trim(); if (k) o[k] = s.querySelector('.v')?.innerText.trim(); }); document.querySelectorAll('.tool-body .kv').forEach(kv => { const c = [...kv.children]; for (let i = 0; i + 1 < c.length; i += 2) o[c[i].innerText.trim()] = c[i + 1].innerText.trim(); }); return o; }); },
    async errors() { return body().locator('.err').filter({ visible: true }).allInnerTexts(); },
    async noErrors() { const e = await t.errors(); if (e.length) throw new Fail('error shown: ' + norm(e.join(' | ')).slice(0, 300)); },
    // A canvas: size and how many distinct colours it has (blank canvases have 1).
    async canvas(sel = 'canvas') {
      return page.evaluate(sel => { const cs = [...document.querySelectorAll('.tool-body ' + sel)].filter(c => c.offsetParent !== null || c.isConnected); const c = cs.sort((a, b) => b.width * b.height - a.width * a.height)[0]; if (!c) return null; let colors = 0; try { const x = c.getContext('2d'); const d = x.getImageData(0, 0, c.width, c.height).data; const set = new Set(); const step = Math.max(4, Math.floor(d.length / 4 / 20000) * 4); for (let i = 0; i < d.length; i += step) { set.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2] | (d[i + 3] << 24)); if (set.size > 300) break; } colors = set.size; } catch (e) { colors = -1; } return { w: c.width, h: c.height, colors, n: cs.length }; }, sel);
    },
    async image(sel = 'img') { return page.evaluate(async sel => { const im = [...document.querySelectorAll('.tool-body ' + sel)].filter(i => i.src).pop(); if (!im) return null; if (!im.complete) await new Promise(r => { im.onload = im.onerror = r; }); return { w: im.naturalWidth, h: im.naturalHeight, src: im.src.slice(0, 40) }; }, sel); },
    // Click a button that downloads, then describe the downloaded file.
    async download(name = /^Download/, opts = {}) {
      const b = typeof name === 'object' && !(name instanceof RegExp) ? name : t.button(name);
      await b.waitFor({ timeout: opts.timeout || 120000 });
      const d = await saved(page, () => b.click(), opts.timeout); await page.waitForTimeout(50);
      return t.inspect(d.path, d.asked, opts);
    },
    async inspect(file, name = path.basename(file), opts = {}) {
      const whole = fs.readFileSync(file); const buf = CDP && whole.length > 8e6 && !/\.(pdf|zip|png|jpe?g|webp|gif|wav|mp[34]|webm|docx|xlsx|pptx)$/i.test(name) ? whole.subarray(0, 1e6) : whole; // enough to recognise it
      const info = await page.evaluate(async ([b64, name, opts]) => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const { detect } = await import('./assets/js/magic.js');
        const det = detect(bytes); const r = { name, size: bytes.length, ext: det.ext, mime: det.mime };
        const blob = new Blob([bytes], { type: det.mime || '' });
        const { lib } = await import('./assets/js/ui.js');
        try {
          if (/^image\//.test(det.mime) && det.ext !== 'svg' && det.ext !== 'ico') { const bm = await createImageBitmap(blob); r.w = bm.width; r.h = bm.height; const c = new OffscreenCanvas(Math.min(bm.width, 400), Math.min(bm.height, 400)); const x = c.getContext('2d'); x.drawImage(bm, 0, 0, c.width, c.height); const d = x.getImageData(0, 0, c.width, c.height).data; const set = new Set(); let alpha = 0; for (let i = 0; i < d.length; i += 16) { set.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]); if (d[i + 3] < 250) alpha++; } r.colors = set.size; r.transparent = alpha; const p = (fx, fy) => { const i = (Math.floor(fy * (c.height - 1)) * c.width + Math.floor(fx * (c.width - 1))) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; }; r.px = { tl: p(0, 0), c: p(.5, .5), br: p(1, 1) }; }
          if (det.ext === 'gif') { let n = 0; for (let i = 0; i < bytes.length - 1; i++) if (bytes[i] === 0x21 && bytes[i + 1] === 0xF9) n++; r.frames = n; }
          if (det.ext === 'ico') { r.images = bytes[4] | (bytes[5] << 8); }
          if (det.ext === 'svg' || /^(text|application\/(json|xml))/.test(det.mime) || /\.(txt|csv|json|md|html?|svg|xml|ics|vcf|sql|css|js|ts|yml|yaml|tsv|srt|vtt)$/i.test(name)) r.text = new TextDecoder().decode(bytes).slice(0, opts.textLimit || 20000);
          if (det.ext === 'pdf') {
            r.encrypted = /\/Encrypt\s/.test(new TextDecoder('latin1').decode(bytes));
            if (opts.pdfText !== false && !r.encrypted) { try { const pj = await lib.pdfjs(); const d2 = await pj.getDocument({ data: bytes.slice() }).promise; const texts = []; for (let i = 1; i <= Math.min(d2.numPages, 12); i++) { const tc = await (await d2.getPage(i)).getTextContent(); texts.push(tc.items.map(x => x.str).join(' ')); } r.pageText = texts; if (r.pages == null) r.pages = d2.numPages; } catch (e) { r.textError = e.message; } }
          }
          if (['zip', 'docx', 'xlsx', 'pptx', 'epub', 'odt', 'jar'].includes(det.ext)) { const ff = await lib.fflate(); const z = ff.unzipSync(bytes); r.entries = Object.keys(z).filter(k => !k.endsWith('/')); r.folders = Object.keys(z).filter(k => k.endsWith('/')); r.entrySizes = Object.fromEntries(Object.entries(z).map(([k, v]) => [k, v.length])); }
          if (/^audio\//.test(det.mime) || (/^video\//.test(det.mime) && opts.audio)) { try { const ac = new OfflineAudioContext(1, 1, 44100); const ab = await ac.decodeAudioData(bytes.buffer.slice(0)); r.duration = ab.duration; r.channels = ab.numberOfChannels; r.rate = ab.sampleRate; let pk = 0; const ch = ab.getChannelData(0); for (let i = 0; i < ch.length; i += 7) pk = Math.max(pk, Math.abs(ch[i])); r.peak = pk; } catch (e) { r.audioError = e.message; } }
          if (/^video\//.test(det.mime)) { const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(blob); await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('video did not load')); setTimeout(res, 8000); }); r.w = v.videoWidth; r.h = v.videoHeight; r.duration = v.duration; }
        } catch (e) { r.inspectError = e.message; }
        return r;
      }, [buf.toString('base64'), name, opts]);
      if (info.ext === 'pdf') { const { PDFDocument } = pdfLib; // read here, not in the page: the app itself has no need of this library
        try { const doc = await PDFDocument.load(whole, { ignoreEncryption: true, updateMetadata: false }); info.pages = doc.getPageCount(); info.sizes = doc.getPages().map(p => p.getSize()).map(s => [Math.round(s.width), Math.round(s.height)]); info.rotations = doc.getPages().map(p => p.getRotation().angle); info.title = doc.getTitle(); info.author = doc.getAuthor(); try { info.fields = doc.getForm().getFields().length; } catch { info.fields = -1; } } catch (e) { info.pdfError = e.message; } }
      info.file = file; info.size = whole.length;
      return info;
    },
    // Open another tool in the same test (for round trips such as encrypt then decrypt).
    async open(other) { await page.goto(base + '#/t/' + other); await page.reload(); await page.waitForSelector('.tool-body'); await page.waitForTimeout(500); },
    read: f => fs.readFileSync(f),
    // Mean, spread and colour count of a box in an image, given as fractions of its width and height.
    region: (file, box) => JSON.parse(execFileSync(PY, [path.join(here, 'imgcheck.py'), '--region', box.join(','), file]).toString()),
    // Drag the mouse across the biggest visible canvas (or other element), from and to fractions of its size.
    async drag(x0, y0, x1, y1, sel = 'canvas') {
      const els = body().locator(sel).filter({ visible: true }); const n = await els.count(); let bb = null;
      for (let i = 0; i < n; i++) { const b = await els.nth(i).boundingBox(); if (b && (!bb || b.width * b.height > bb.width * bb.height)) bb = b; }
      if (!bb) throw new Fail('nothing to drag on');
      await page.mouse.move(bb.x + bb.width * x0, bb.y + bb.height * y0); await page.mouse.down();
      for (let k = 1; k <= 8; k++) await page.mouse.move(bb.x + bb.width * (x0 + (x1 - x0) * k / 8), bb.y + bb.height * (y0 + (y1 - y0) * k / 8));
      await page.mouse.up(); await page.waitForTimeout(300);
    },
    // Audio and video facts from scripts/mediacheck.py (ffprobe and ffmpeg): duration, codecs, size, loudness and pitch over time.
    media: file => JSON.parse(execFileSync(PY, [path.join(here, 'mediacheck.py'), path.isAbsolute(file) ? file : FX(file)]).toString()),
    // Pixel measurements from scripts/imgcheck.py (Pillow), optionally compared with a reference image.
    measure: (file, ref) => JSON.parse(execFileSync(PY, [path.join(here, 'imgcheck.py'), file, ...(ref ? [path.isAbsolute(ref) ? ref : FX(ref)] : [])]).toString()),
  };
  return t;
}

// ---------- Run ----------
const results = []; let pass = 0, fail = 0, k = -1;
const covered = new Set(TESTS.map(t => t.id));
const list = TESTS.filter(t => known.has(t.id) || (console.log('SKIP ' + t.suite + '/' + t.id + '  not in the app'), false)).filter(t => !filter || filter.test(t.id));
for (const { id, suite, fn: test } of list) {
  if ((++k) % SN !== SI) continue;
  FX = n => { const p = path.join(here, suite, 'fixtures', n); return fs.existsSync(p) ? p : path.join(here, suite === 'fb' ? 'og' : 'fb', 'fixtures', n); };
  const run = async () => {
    pageErrors.length = 0; let status = 'PASS', detail = '';
    try {
      const open = async () => { await freshPage(); await page.goto(base + '#/t/' + id); pageErrors.length = 0; await page.reload(); }; // a new connection repeats the last test's errors, so forget those
      if (CDP) try { await within(25000, 'Opening the page', open()); } catch (e) { console.log('      ' + norm(e.message).slice(0, 200)); await restartApp(); await within(40000, 'Opening the page', open()); } else await open();
      await page.waitForSelector('.tool-body');
      await page.waitForFunction(() => !document.querySelector('.tool-body .spin') || document.querySelector('.tool-body .err'), null, { timeout: 20000 }).catch(() => { });
      await page.waitForTimeout(350);
      const t = helpers(id);
      const ret = await Promise.race([test(t), new Promise((_, rej) => setTimeout(() => rej(new Fail('timed out')), (test.timeout || 90) * 1000).unref())]);
      if (ret && SHOW) detail = typeof ret === 'string' ? ret : JSON.stringify(ret);
      const real = pageErrors.filter(e => !(test.allowErrors || []).some(r => r.test(e)));
      if (real.length) { status = 'FAIL'; detail = 'page error: ' + real.slice(0, 2).join(' | '); }
    } catch (e) { status = 'FAIL'; detail = (e instanceof Fail ? '' : 'error: ') + norm(e.message).slice(0, process.env.LONG ? 3000 : 400); if (pageErrors.length) detail += '  [page: ' + pageErrors.slice(0, 2).join(' | ').slice(0, 300) + ']'; }
    if (SHOW && status === 'PASS' && !detail) detail = norm(await page.locator('.tool-body').innerText({ timeout: 5000 }).catch(() => '')).slice(0, 600);
    return { status, detail };
  };
  const t0 = Date.now(); const r = await run();
  r.status === 'PASS' ? pass++ : fail++;
  results.push({ id, suite, ...r, ms: Date.now() - t0 });
  console.log(`${r.status} ${suite}/${id}  ${((Date.now() - t0) / 1000).toFixed(1)}s${r.detail ? '  ' + r.detail : ''}`);
  if (process.env.REPORT) fs.writeFileSync(process.env.REPORT, JSON.stringify(results, null, 1));
}
const bare = ids.filter(id => !covered.has(id) && (!filter || filter.test(id)));
if (SI === 0 && bare.length) { const al = new Map(await page.evaluate(async () => (await import('./assets/js/registry.js')).TOOLS.map(t => [t.id, t.alias || []]))); const none = bare.filter(id => !al.get(id).some(a => covered.has(a))); if (none.length) console.log('No test for: ' + none.join(', ')); }
console.log(`\n${pass}/${pass + fail} passed, ${fail} failed.`);
if (process.env.REPORT) fs.writeFileSync(process.env.REPORT, JSON.stringify(results, null, 1));
await side?.close(); if (!CDP) await browser.close();
process.exit(fail ? 1 : 0);
