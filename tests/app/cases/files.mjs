// Files, Security and Data tools: what the Rust engine adds to the two source projects.
// Results are checked with Python, unzip and openssl, and against files the web version of Offgrid made.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const FX = n => path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../../og/fixtures', n);
const PY = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const py = (code, ...args) => execFileSync(PY, ['-I', '-X', 'utf8', '-c', code, ...args]).toString().trim();
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'og-'));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const zipFiles = f => JSON.parse(py(`import zipfile,sys,json
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
print(json.dumps({i.filename:[z.read(i).hex(),list(i.date_time)] for i in z.infolist()}))`, f));
const file0 = t => t.page.locator('.tool-body .fz input[type=file]').first();
const unlock = async (t, pw) => { await t.textIn('Password', pw); await t.click('Unlock', 200); await t.page.waitForFunction(() => !document.querySelector('.tool-body .progress'), null, { timeout: 60000 }); };
// A big file with no repeats and a marker across the 4 MB and 8 MB joins, where pieces meet.
let BIG; const big = () => { if (BIG) return BIG; const p = path.join(dir(), 'big.bin'); const b = crypto.randomBytes(1 << 20); const all = Buffer.concat(Array.from({ length: 40 }, (_, i) => { const c = Buffer.from(b); c.writeUInt32LE(i, 0); return c; })); all.write('NEEDLE-ONE', (4 << 20) - 4); all.write('NEEDLE-TWO', (8 << 20) - 9); fs.writeFileSync(p, all); return BIG = p; };

// Locked with "open sesame" by 7-Zip's AES-256, names hidden too. Holds notes/plan.txt and list.csv.
const LOCKED_7Z = 'N3q8ryccAASBEAKw0AAAAAAAAABUAAAAAAAAAAyhvRqORQGDCJ8sN4NarQJjR6VVGO+HWoKXc0IyPi3G0LDFIcUW9w72h1MmItifMHTb9B9F14ukxCXWW7KfoBH8bKwz41wpt0vQ2YK2TsM2jYA6IwU1W0wru+w9q/ggM8PZncv5yKtx4AwI6M22zM8sV7spL9Fuu2ZrXZhVeODB5iiCeJ1sm+StKYXghLNuNHkp/xqs3iqVJhfiQ2QZ3cbaqCz626dSVSpICqi8L0+KlbXP7swM/Ibex4YhalNLspzKwtmbXOmUO4lehdkHWuYJdzEcFwYwAQmAoAoBnnp6tAAHCwEAAiQG8QcBItP/910ERbI4OGkxYuDdUNyw13rD8GU7QDe4J3buDWBONOgjAwEBBV0AAIAAAQAMgJ+AwAoBhvvVIAAA';
// A ZIP locked the WinZip AES-256 way, put together from the published description.
const AES_ZIP = `import struct,os,hmac,hashlib,zlib,sys
from cryptography.hazmat.primitives.ciphers import Cipher,algorithms,modes
pw=b'open sesame'; data=b'top secret line\\n'*400; c=zlib.compressobj(6,8,-15); z=c.compress(data)+c.flush()
salt=os.urandom(16); k=hashlib.pbkdf2_hmac('sha1',pw,salt,1000,66); e=Cipher(algorithms.AES(k[:32]),modes.ECB()).encryptor()
ks=b''.join(e.update((i+1).to_bytes(16,'little')) for i in range(len(z)//16+1)); ct=bytes(a^b for a,b in zip(z,ks)); body=salt+k[64:]+ct+hmac.new(k[32:64],ct,'sha1').digest()[:10]
name=b'secret/data.txt'; ex=struct.pack('<HHH2sBH',0x9901,7,2,b'AE',3,8)
lh=struct.pack('<IHHHHHIIIHH',0x04034b50,51,1,99,0,0x5a21,0,len(body),len(data),len(name),len(ex))+name+ex
cd=struct.pack('<IHHHHHHIIIHHHHHII',0x02014b50,51,51,1,99,0,0x5a21,0,len(body),len(data),len(name),len(ex),0,0,0,0,0)+name+ex
open(sys.argv[1],'wb').write(lh+body+cd+struct.pack('<IHHHHIIH',0x06054b50,0,0,1,1,len(cd),len(lh+body),0))`;

export default {
  'zip-extractor': async t => {
    const d = dir(); const aes = path.join(d, 'aes.zip'); py(AES_ZIP, aes);
    await t.upload(aes); await t.waitText(/is locked with a password/); await unlock(t, 'open Sesame'); t.has((await t.errors()).join(), 'does not open this archive');
    await unlock(t, 'open sesame'); let s = await t.stats(); t.eq(s.Archive, 'ZIP'); t.eq(s.Files, '1');
    const one = await t.download(t.page.locator('.tool-body tr', { hasText: 'secret/data.txt' }).getByRole('button', { name: 'Save' })); t.eq(fs.readFileSync(one.file, 'latin1'), 'top secret line\n'.repeat(400));
    const z = zipFiles((await t.download('Save all as a new ZIP')).file); t.eq(Object.keys(z).join(), 'secret/data.txt'); t.eq(Buffer.from(z['secret/data.txt'][0], 'hex').toString(), 'top secret line\n'.repeat(400), 'the new ZIP is not locked');
    // 7z, with the names locked as well.
    const seven = path.join(d, 'notes.7z'); fs.writeFileSync(seven, Buffer.from(LOCKED_7Z, 'base64')); await t.upload(seven); await t.waitText(/is locked with a password/); t.lacks(await t.text(), 'plan.txt'); await unlock(t, 'nope'); t.ok((await t.errors()).length, 'wrong password accepted'); await unlock(t, 'open sesame'); s = await t.stats(); t.eq(s.Archive, '7Z'); t.eq(s.Files, '2'); t.has(await t.text(), 'notes/plan.txt', 'list.csv');
    // Names that try to leave the folder are made safe, links are left out, and a bomb is refused.
    const bad = path.join(d, 'bad.zip'), bomb = path.join(d, 'bomb.zip'); py(`import zipfile,sys,struct
z=zipfile.ZipFile(sys.argv[1],'w'); z.writestr('../../up-${process.pid}.txt','one'); z.writestr('C:\\\\Windows\\\\x.txt','two'); z.writestr('ok/fine.txt','three')
i=zipfile.ZipInfo('link'); i.create_system=3; i.external_attr=0o120777<<16; z.writestr(i,'/etc/passwd'); z.close()
z=zipfile.ZipFile(sys.argv[2],'w',8); z.writestr('zeros',b'0'*1000000); z.close(); b=bytearray(open(sys.argv[2],'rb').read()); p=b.rfind(b'PK\\x01\\x02'); b[p+24:p+28]=struct.pack('<I',4000000000); b[22:26]=struct.pack('<I',4000000000); open(sys.argv[2],'wb').write(b)`, bad, bomb);
    await t.upload(bad); await t.waitText(/ok\/fine\.txt/); t.has(await t.text(), '2 names point outside the folder', '1 link to another file was left out', 'Windows/x.txt'); t.lacks(await t.text(), '..', 'C:');
    if (!t.CDP) { // the real app asks for the folder in a window of its own
      const picked = path.join(path.dirname(one.file), 'picked'); fs.rmSync(picked, { recursive: true, force: true }); await t.click('Extract to a folder…'); await t.waitText(/Extracted 3 files to/); t.eq(fs.readFileSync(path.join(picked, `up-${process.pid}.txt`), 'utf8'), 'one'); t.eq(fs.readFileSync(path.join(picked, 'ok/fine.txt'), 'utf8'), 'three'); t.eq(fs.readFileSync(path.join(picked, 'Windows/x.txt'), 'utf8'), 'two');
    }
    await t.upload(bomb); await t.waitText(/fill up a disk/);
    for (const [n, b, want] of [['cut.zip', fs.readFileSync(FX('arch.zip')).subarray(0, 200), /damaged or incomplete/], ['a.rar', Buffer.from('Rar!\x1a\x07\x01\x00', 'latin1'), /RAR.*not supported/], ['none.zip', Buffer.alloc(0), /empty/]]) { const f = path.join(d, n); fs.writeFileSync(f, b); await t.upload(f); await t.waitText(want); }
  },
  'archive-browser': async t => {
    const f = path.join(dir(), 'notes.7z'); fs.writeFileSync(f, Buffer.from(LOCKED_7Z, 'base64')); await t.upload(f); await t.waitText(/locked/); await unlock(t, 'open sesame'); t.has(await t.text(), '7Z · 2 files');
    await t.page.locator('.tool-body summary', { hasText: 'notes' }).nth(1).click(); await t.page.locator('.tool-body a', { hasText: 'plan.txt' }).click(); await t.wait(400); t.has(await t.page.locator('.tool-body .grid2 > .panel').last().innerText(), 'Meet at seven.');
    const x = path.join(dir(), 'x.tar.xz'); py(`import tarfile,sys\nt=tarfile.open(sys.argv[1],'w:xz'); t.add(sys.argv[2],'pics/p.png'); t.close()`, x, FX('photo.png')); await t.upload(x); await t.waitText(/TAR\.XZ · 1 files/); await t.page.locator('.tool-body summary', { hasText: 'pics' }).click(); await t.page.locator('.tool-body a', { hasText: 'p.png' }).click(); await t.wait(400); t.eq((await t.image()).w, 640);
  },
  'zip-creator': async t => {
    const d = dir(); const a = path.join(d, 'when.txt'); fs.writeFileSync(a, 'hello\n'.repeat(300)); const at = new Date(2021, 5, 7, 8, 9, 10); fs.utimesSync(a, at, at);
    await t.upload([a, FX('photo.png')]); let r = await t.download('Create ZIP'); const z = zipFiles(r.file); t.eq(Object.keys(z).join(), 'when.txt,photo.png'); const local = await t.page.evaluate(ms => { const x = new Date(ms); return [x.getFullYear(), x.getMonth() + 1, x.getDate(), x.getHours(), x.getMinutes(), x.getSeconds()]; }, at.getTime()); t.eq(z['when.txt'][1].join(), local.join(), 'date kept'); process.platform === 'win32' ? py(`import zipfile,sys\nassert zipfile.ZipFile(sys.argv[1]).testzip() is None`, r.file) : execFileSync('unzip', ['-tq', r.file]);
    await t.fill('Kind of archive', 'tgz'); r = await t.download('Create TAR.GZ'); t.eq(r.name, 'archive.tar.gz'); t.eq(py(`import tarfile,sys\nt=tarfile.open(sys.argv[1],'r:gz'); m=t.getmembers(); print(m[0].name,m[0].size,m[0].mtime,len(m),t.extractfile(m[0]).read()[:6])`, r.file), `when.txt 1800 ${at.getTime() / 1000} 2 b'hello\\n'`);
    await t.upload(big()); await t.fill('Kind of archive', 'zip'); await t.fill('Compression', '1'); r = await t.download('Create ZIP'); t.eq(py(`import zipfile,sys,hashlib\nprint(hashlib.sha256(zipfile.ZipFile(sys.argv[1]).read('big.bin')).hexdigest())`, r.file), sha(fs.readFileSync(big())), '40 MB file');
  },
  'file-hash': async t => { await t.checkbox('SHA-512', true); await t.upload(big()); await t.waitText(/SHA-256\s+[0-9a-f]{64}/); const b = fs.readFileSync(big()); const s = await t.text(); for (const [n, a] of [['MD5', 'md5'], ['SHA-1', 'sha1'], ['SHA-256', 'sha256'], ['SHA-512', 'sha512']]) t.has(s, `${n} ${crypto.createHash(a).update(b).digest('hex')}`); },
  'file-compare': async t => {
    const f = path.join(dir(), 'other.bin'); const b = fs.readFileSync(big()); b[31_000_000] ^= 255; fs.writeFileSync(f, b); await t.upload(big(), 0); await t.upload(f, 1); await t.waitText(/The files are different/); const s = await t.stats(); t.eq(s['First difference at byte'], '31,000,000 (0x1d905c0)'); t.eq(s['Bytes that differ'], '1'); t.has(await t.text(), '01d905c0', sha(b));
    await t.upload(big(), 1); await t.waitText(/The files are identical/);
  },
  'hex-viewer': async t => {
    await t.upload(big()); for (const [q, at] of [['NEEDLE-ONE', (4 << 20) - 4], ['NEEDLE-TWO', (8 << 20) - 9]]) { await t.placeholder('Find text', q); await t.click('Find'); await t.waitText(new RegExp(`Match 1 of 1 at 0x${at.toString(16)}`));  await t.wait(400); t.eq((await t.page.locator('.hexview mark').allInnerTexts()).filter(x => x.length === 1).join(''), q); }
    await t.placeholder('Go to offset', '0x2700000'); await t.page.keyboard.press('Enter'); await t.wait(300); t.has(await t.page.locator('.hexview').innerText(), '02700000'); const first = (await t.page.locator('.hexview').innerText()).split('\n')[0]; t.has(first.replace(/\s+/g, ' '), fs.readFileSync(big()).subarray(0x2700000, 0x2700004).toString('hex').match(/../g).join(' '));
  },
  'batch-rename': async t => {
    if (t.CDP) return; await t.upload([FX('a.txt'), FX('b.txt')]); await t.fill('New name pattern', 'same'); await t.wait(300); const z = await t.download('Download renamed files (ZIP)'); t.eq(Object.keys(zipFiles(z.file)).join(), 'same.txt,same (1).txt');
    const picked = path.join(path.dirname(z.file), 'picked'); fs.rmSync(picked, { recursive: true, force: true }); await t.click('Save renamed copies to a folder…'); await t.waitText(/Saved 2 renamed copies/); t.eq(fs.readdirSync(picked).sort().join(), 'same (1).txt,same.txt'); t.eq(fs.readFileSync(path.join(picked, 'same.txt'), 'utf8'), fs.readFileSync(FX('a.txt'), 'utf8'));
  },
  // Made by the web version of Offgrid, so files locked there still open here.
  'decrypt-file': async t => {
    const f = path.join(dir(), 'x.ogenc'); fs.writeFileSync(f, Buffer.from('T0dFTkMxDc2qLozpjJQTZVDixhRnPEIxyqCpLl6cDwdXdHfAZs75Tc//XOHRM7MIFf6DqL1Jh8cVWGk3NQS+xdJuQGbnF1BnFv8uCOOD5Eiol9nhBEwkr1LtCS1DSnEb+h08n4CCmbC2DP7FGA==', 'base64'));
    await t.upload(f); await t.textIn('Password', 'pässword'); const d = await t.download('Decrypt and download'); t.eq(d.name, 'nötes.txt'); t.eq(fs.readFileSync(d.file, 'utf8'), 'Meet at seven ✓ — bring the map, 0123456789'); await t.textIn('Password', 'password'); await t.click('Decrypt and download'); await t.waitText(/Wrong password/);
  },
  'encrypt-file': async t => {
    await t.upload(big()); await t.textIn('Password', 'p✓ss'); await t.textIn('Confirm', 'p✓ss'); const e = await t.download('Encrypt and download');
    t.eq(py(`import sys,hashlib\nfrom cryptography.hazmat.primitives.ciphers.aead import AESGCM\nb=open(sys.argv[1],'rb').read(); k=hashlib.pbkdf2_hmac('sha256','p✓ss'.encode(),b[6:22],310000,32); p=AESGCM(k).decrypt(b[22:34],b[34:],None); n=int.from_bytes(p[:2],'big'); print(p[2:2+n].decode(),hashlib.sha256(p[2+n:]).hexdigest())`, e.file), 'big.bin ' + sha(fs.readFileSync(big())), 'read by Python');
    await t.open('decrypt-file'); await t.upload(e.file); await t.textIn('Password', 'p✓ss'); const d = await t.download('Decrypt and download'); t.eq(sha(fs.readFileSync(d.file)), sha(fs.readFileSync(big())));
  },
  'key-pair-generator': async t => {
    for (const [kind, type, curve] of [['P-384', 'ec', 'secp384r1'], ['P-521', 'ec', 'secp521r1'], ['ECDH-P-256', 'ec', 'prime256v1'], ['Ed25519', 'ed25519'], ['X25519', 'x25519'], ['RSA', 'rsa']]) {
      await t.fill('Algorithm', kind); await t.click('Generate key pair'); await t.waitText(new RegExp('Algorithm\\s+' + kind.replace('ECDH-', 'ECDH ').slice(0, 5).replace('P-', 'ECDSA P-'))); const [pub, priv, pj, sj] = await t.outs(); const k = crypto.createPrivateKey(priv); t.eq(k.asymmetricKeyType, type); if (curve) t.eq(k.asymmetricKeyDetails.namedCurve, curve);
      t.eq(crypto.createPublicKey(priv).export({ type: 'spki', format: 'pem' }).trim(), pub.trim(), kind); t.eq(crypto.createPublicKey({ key: JSON.parse(pj), format: 'jwk' }).export({ type: 'spki', format: 'pem' }).trim(), pub.trim(), kind + ' JWK'); t.eq(crypto.createPrivateKey({ key: JSON.parse(sj), format: 'jwk' }).export({ type: 'pkcs8', format: 'der' }).length, k.export({ type: 'pkcs8', format: 'der' }).length);
      // Web Crypto, where these keys are often used, takes them too.
      const use = { ec: kind.startsWith('ECDH') ? { name: 'ECDH', namedCurve: 'P-256' } : { name: 'ECDSA', namedCurve: kind }, ed25519: { name: 'Ed25519' }, x25519: { name: 'X25519' }, rsa: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } }[type]; t.ok(await t.page.evaluate(async ([jwk, alg]) => !!(await crypto.subtle.importKey('jwk', jwk, alg, true, jwk.key_ops)), [JSON.parse(sj), use]), kind + ' opens in Web Crypto');
    }
  },
  'rsa-key-generator': async t => { await t.fill('Key size', '4096'); await t.fill('Use', 'RSA-OAEP'); await t.click('Generate RSA key pair'); await t.waitText(/BEGIN RSA PRIVATE KEY/); const o = await t.outs(); const d = dir(); fs.writeFileSync(path.join(d, 'k'), o[1]); fs.writeFileSync(path.join(d, 'k1'), o[3]); for (const f of ['k', 'k1']) t.has(execFileSync('openssl', ['rsa', '-in', path.join(d, f), '-check', '-noout', '-text'], { stdio: 'pipe' }).toString(), 'RSA key ok', '4096 bit'); t.eq(crypto.createPublicKey(o[1]).export({ type: 'pkcs1', format: 'pem' }).trim(), o[2].trim()); t.eq(JSON.parse(o[4]).alg, 'RSA-OAEP-256'); },
  'ssh-key-generator': async t => { await t.fill('Key type', 'rsa3072'); await t.textIn('Comment', 'me@test'); await t.click('Generate key pair'); await t.waitText(/BEGIN RSA PRIVATE KEY/); const [pub, priv] = await t.outs(); t.eq(py(`import sys\nfrom cryptography.hazmat.primitives.serialization import *\nprint(load_pem_private_key(sys.argv[1].encode(),None).public_key().public_bytes(Encoding.OpenSSH,PublicFormat.OpenSSH).decode())`, priv) + ' me@test', pub.trim()); },
  // The server sends no CORS headers, which stopped the web version.
  'http-client': async t => {
    const seen = []; const srv = http.createServer((q, r) => { let b = ''; q.on('data', c => b += c); q.on('end', () => { seen.push({ m: q.method, u: q.url, h: q.headers, b }); if (q.url === '/go') { r.writeHead(302, { Location: '/data' }); return r.end(); } if (q.url === '/slow') return setTimeout(() => r.end('late'), 4000); if (q.url === '/pic') { r.writeHead(200, { 'Content-Type': 'image/png' }); return r.end(fs.readFileSync(FX('photo.png'))); } if (q.url === '/data') { r.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': ['a=1', 'b=2'], 'X-Thing': 'yes' }); return r.end('{"ok":true,"n":[1,2]}'); } r.writeHead(404); r.end('no'); }); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`; const send = async u => { await t.fill('URL', base + u); await t.click('Send request'); await t.page.waitForFunction(() => !document.querySelector('.tool-body .progress'), null, { timeout: 20000 }); };
    try {
      await t.fill('Method', 'POST'); await t.textIn('Headers', 'Cookie: s=1\nUser-Agent: tester\nX-Mine: u'); await t.textIn('Body', '{"a":1}'); await send('/data'); const s = await t.stats(); t.eq(s.Status, '200 OK'); t.eq(s.Type, 'application/json'); t.eq(s['x-thing'], 'yes'); t.has(await t.text(), 'a=1', 'b=2'); t.eq(await t.out(), JSON.stringify({ ok: true, n: [1, 2] }, null, 2));
      t.eq(seen[0].m + seen[0].b, 'POST{"a":1}'); t.eq(seen[0].h.cookie + seen[0].h['user-agent'] + seen[0].h['x-mine'], 's=1testeru', 'headers a web page may not set');
      await t.fill('Method', 'GET'); await send('/go'); t.has(await t.text(), 'Sent on to', '200 OK'); await t.checkbox('Follow redirects', false); await send('/go'); t.eq((await t.stats()).Status, '302 Found'); await send('/nope'); t.eq((await t.stats()).Status, '404 Not Found');
      await send('/pic'); t.eq((await t.image()).w, 640); const d = await t.download('Save body'); t.ok(fs.readFileSync(d.file).equals(fs.readFileSync(FX('photo.png'))), 'body saved byte for byte'); t.eq(d.name, 'pic.png');
      await t.fill('Give up after', 1); await send('/slow'); t.has((await t.errors()).join(), 'no complete answer within 1 second'); await t.fill('URL', 'file:///etc/passwd'); await t.click('Send request'); await t.waitText(/should start with http/);
    } finally { srv.close(); srv.closeAllConnections?.(); }
    await t.fill('Give up after', 20); await send('/data'); t.has((await t.errors()).join(), 'Nothing is answering');
  },
  'font-preview': async t => {
    await t.upload(FX('../../../ui/vendor/fonts/caveat-latin-700-normal.woff2')); await t.wait(600); t.has(await t.text(), 'caveat-latin-700-normal (your file)');
    await t.click('Show my installed fonts'); await t.page.waitForFunction(() => /installed fonts added/.test(document.body.innerText), null, { timeout: 20000 }); const n = await t.page.locator('.tool-body .fcard').count(); t.ok(n > 10, `only ${n} fonts listed`); t.has(await t.page.locator('.tool-body select').first().inputValue(), 'local'); t.has(await t.text(), 'caveat-latin-700-normal (your file)'); return `${n} fonts`;
  },
  'browser-info': async t => {
    await t.waitText(/Processor/); const s = await t.stats(); const real = await t.page.evaluate(() => ({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, lang: navigator.language, w: innerWidth, h: innerHeight, sw: screen.width, sh: screen.height }));
    t.eq(s.Window, `${real.w}×${real.h}`); t.eq(s.Screen, `${real.sw}×${real.sh}`); t.has(s.Language, real.lang); t.eq(s['Time zone'], real.tz); t.eq(s['CPU threads'], String(os.cpus().length)); t.has(s.Processor, os.cpus()[0].model.trim().slice(0, 10)); const gb = os.totalmem() / 2 ** 30, shown = parseFloat(s.Memory); t.ok(Math.abs(shown - gb) < .06, `memory shown as ${s.Memory}, really ${gb}`); t.eq(s['Computer name'], os.hostname()); t.has(s['Web view'], /\d/); t.has(await t.text(), 'WebAssembly ✓ Yes', 'Web Crypto ✓ Yes'); t.lacks(await t.text(), 'Cookies', 'Do Not Track');
  },
  'csv-studio': async t => {
    // Dates, money and percentages come in as Excel shows them, and go out as real numbers.
    const f = path.join(dir(), 'in.xlsx'); py(`import openpyxl,sys,datetime\nw=openpyxl.Workbook(); s=w.active; s.append(['day','price','share','code','sum']); s.append([datetime.date(2026,1,15),1200.5,.25,'007','=1+1']); s['A2'].number_format='yyyy-mm-dd'; s['B2'].number_format='"$"#,##0.00'; s['C2'].number_format='0%'; w.create_sheet('More'); w.save(sys.argv[1])`, f);
    await file0(t).setInputFiles(f); await t.wait(900); const c = await t.download('Download CSV'); t.has(c.text, 'day,price,share,code,sum\n2026-01-15,"$1,200.50",25%,007,');
    await t.type('id,name,n\n1,"Chen, ""W""",1e3\n2,é ✓,"1,234.5"\n3,,-7'); const x = await t.download('Download Excel'); t.eq(py(`import openpyxl,sys,json\nprint(json.dumps(list(openpyxl.load_workbook(sys.argv[1])['Sheet1'].iter_rows(values_only=True)),ensure_ascii=False))`, x.file), '[["id", "name", "n"], [1, "Chen, \\"W\\"", 1000], [2, "é ✓", 1234.5], [3, null, -7]]');
  },
};
