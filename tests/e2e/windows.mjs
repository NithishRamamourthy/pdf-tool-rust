// Checks the installed app on Windows, over the debugging port WebView2 opens when the app is started with
//   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 --use-fake-ui-for-media-stream --use-fake-device-for-media-stream
//   node tests/e2e/windows.mjs shell [folder for screenshots]     the window: engine, saving, rules, sandbox, camera and so on
//   node tests/e2e/windows.mjs verdict results.json 40            fails unless at least 40 tool tests ran and all passed (or are in known-failures.json)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const [mode, a1, a2] = process.argv.slice(2); const summary = s => { console.log(s); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + '\n'); };

if (mode === 'verdict') {
  const r = JSON.parse(fs.readFileSync(a1)), least = +a2; const known = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'known-failures.json')));
  const failed = r.filter(x => x.status !== 'PASS'), fresh = failed.filter(x => !known[`${x.suite}/${x.id}`]);
  summary(`### Tools\n${r.length - failed.length} of ${r.length} tests passed.`); for (const f of failed) summary(`- ${f.suite}/${f.id}: ${f.detail.replace(/[\r\n|]+/g, ' ').slice(0, 300)}${fresh.includes(f) ? '' : `  (known: ${known[`${f.suite}/${f.id}`]})`}`);
  if (!Number.isFinite(least) || r.length < least) { summary(`Only ${r.length} tests ran; expected at least ${a2}.`); process.exit(1); } process.exit(fresh.length ? 1 : 0);
}
if (mode !== 'shell') { console.error('Say shell or verdict.'); process.exit(2); }

const { chromium } = await import('playwright-core'); const { CHECKS } = await import('./checks.mjs');
const shots = a1 || '.'; fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.connectOverCDP(process.env.CDP || 'http://127.0.0.1:9222'); const page = browser.contexts()[0]?.pages()[0];
if (!page || !/^https:\/\/tauri\.localhost\//.test(page.url())) { console.error('The app window was not found. Pages: ' + browser.contexts().flatMap(c => c.pages()).map(p => p.url())); process.exit(1); }
const errors = []; page.on('pageerror', e => errors.push(String(e.message || e)));
let bad = 0, ops = []; summary('### The window');
for (const c of CHECKS) {
  if (c.ops?.some(o => !ops.includes(o))) { bad++; summary(`- FAIL ${c.name}: the engine has no ${c.ops}`); continue; }
  try { const said = c.judge(await page.evaluate(c.page)); summary(`- ok ${c.name}: ${said}`); if (/engine answers/.test(c.name)) ops = await page.evaluate(async () => (await import('/assets/js/native.js')).callMeta('core.ops')); } catch (e) { bad++; summary(`- FAIL ${c.name}: ${e.message}`); }
}
// What this WebView2 can do. Camera, microphone and screen are Chromium's stand-ins here, so this shows that the app lets them through, not that a real device works.
const can = await page.evaluate(async () => {
  const t = (p, ms = 8000) => Promise.race([Promise.resolve().then(p).catch(e => 'no: ' + e.name + ' ' + e.message), new Promise(r => setTimeout(r, ms, 'no: nothing happened (a prompt is waiting?)'))]); const stop = s => { const k = s.getTracks().map(x => x.kind).join('+'); s.getTracks().forEach(x => x.stop()); return 'yes: ' + k; };
  return { version: navigator.userAgentData?.brands?.map(b => b.brand + ' ' + b.version).join(', '), camera: await t(() => navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(stop)),
    'screen capture': typeof navigator.mediaDevices?.getDisplayMedia, 'eye dropper': typeof window.EyeDropper, 'speech voices': await t(async () => { speechSynthesis.getVoices(); await new Promise(r => setTimeout(r, 1500)); return 'yes: ' + speechSynthesis.getVoices().length; }), 'folder choice': 'webkitdirectory' in HTMLInputElement.prototype,
    notifications: typeof Notification === 'undefined' ? 'missing' : await t(() => Notification.requestPermission()), 'full screen': document.fullscreenEnabled, 'clipboard permission': await t(() => navigator.permissions.query({ name: 'clipboard-read' }).then(p => p.state)), 'recording formats': ['video/webm;codecs=vp9', 'video/mp4', 'audio/webm', 'audio/mp4'].filter(m => MediaRecorder.isTypeSupported(m)).join(', ') };
}).catch(e => ({ error: e.message }));
for (const [k, v] of Object.entries(can)) summary(`- ${k}: ${v}`); if (can.error || !/^yes/.test(can.camera)) bad++;
for (const [name, hash] of [['home', '#/'], ['playground', '#/t/web-playground'], ['merge-pdf', '#/t/merge-pdf'], ['photo-editor', '#/t/photo-editor'], ['settings', '#/settings']]) { try { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForTimeout(1500); await page.screenshot({ path: path.join(shots, name + '.png') }); } catch (e) { bad++; summary(`- FAIL screenshot ${name}: ${e.message.split('\n')[0]}`); } }
if (errors.length) { bad++; summary('- FAIL page errors: ' + errors.slice(0, 5).join(' | ')); }
process.exit(bad ? 1 : 0);
