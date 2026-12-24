// Starts the real window on Linux and drives it. For development only: the app ships on Windows, where windows.mjs does the same.
//   cargo install tauri-driver;  xvfb-run -a node tests/e2e/linux.mjs target/debug/offgrid [folder for screenshots]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CHECKS } from './checks.mjs';
const app = path.resolve(process.argv[2]), shots = process.argv[3] || os.tmpdir(), port = +(process.env.PORT || 8807);
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'offgrid-home-')); fs.mkdirSync(home + '/Downloads'); fs.mkdirSync(home + '/.config'); fs.writeFileSync(home + '/.config/user-dirs.dirs', 'XDG_DOWNLOAD_DIR="$HOME/Downloads"\n');
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: home + '/.config', XDG_CACHE_HOME: home + '/.cache', XDG_DATA_HOME: home + '/.local/share', WEBKIT_DISABLE_COMPOSITING_MODE: '1' };
const driver = spawn(process.env.TAURI_DRIVER || 'tauri-driver', ['--port', port, '--native-port', port + 1], { env, stdio: ['ignore', 'inherit', 'inherit'] });
const wd = async (method, url, body) => { const r = await fetch(`http://127.0.0.1:${port}${url}`, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json' } }); const j = await r.json(); if (j.value?.error) throw new Error(j.value.error + ': ' + j.value.message); return j.value; };
await new Promise(r => setTimeout(r, 1500));
let bad = 0, id;
try {
  id = (await wd('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: app } } } })).sessionId; const S = '/session/' + id;
  await wd('POST', S + '/timeouts', { script: 180000 });
  const run = (fn, ...args) => wd('POST', S + '/execute/async', { script: `const done = arguments[arguments.length - 1]; (${fn})(...[].slice.call(arguments, 0, -1)).then(v => done({ v }), e => done({ e: String(e && e.stack || e) }))`, args }).then(r => { if (r.e) throw new Error(r.e); return r.v; });
  const shot = async name => { const f = path.join(shots, name + '.png'); fs.writeFileSync(f, Buffer.from(await wd('GET', S + '/screenshot'), 'base64')); console.log('      ' + f); };
  let ops = [];
  for (const c of CHECKS) {
    if (c.ops?.some(o => !ops.includes(o))) { console.log('SKIP  ' + c.name + '  (this build has no ' + c.ops + ')'); continue; }
    try { const said = c.judge(await run(c.page)); console.log('PASS  ' + c.name + '  ' + said); if (/engine answers/.test(c.name)) ops = await run(async () => (await import('/assets/js/native.js')).callMeta('core.ops')); } catch (e) { bad++; console.log('FAIL  ' + c.name + '  ' + e.message); }
  }
  await run(async () => { location.hash = '#/'; await new Promise(r => setTimeout(r, 800)); }); await shot('home');
  await run(async () => { location.hash = '#/t/web-playground'; await new Promise(r => setTimeout(r, 2500)); }); await shot('playground');
  await run(async () => { location.hash = '#/t/file-hash'; await new Promise(r => setTimeout(r, 1200)); }); await shot('tool');
  if (process.env.EXTRA) { const x = await import(path.resolve(process.env.EXTRA)); bad += await x.default({ run, shot, wd, S, home, wait: ms => new Promise(r => setTimeout(r, ms)) }); }
} catch (e) { bad++; console.log('FAIL  ' + e.message); }
finally { if (id) await wd('DELETE', '/session/' + id).catch(() => { }); await new Promise(r => setTimeout(r, 1500)); driver.kill(); }
const work = path.join(home, '.local/share/com.nithishramamourthy.offgrid/work'); const left = fs.existsSync(work) ? fs.readdirSync(work) : ['(no work folder)']; console.log('left behind after closing: ' + (left.join(', ') || 'nothing')); console.log('home was ' + home);
console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
