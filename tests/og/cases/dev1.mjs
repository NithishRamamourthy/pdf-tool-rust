// Developer and security tools: hashes, tokens, keys, generators, converters and diffs.
// Wherever possible the output is checked against Node's own crypto or a known published value.
import crypto from 'node:crypto';
import fs from 'node:fs';

const JWT_IO = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const all = (s, re) => [...s.matchAll(re)].map(m => m[1] ?? m[0]);
const uniqCount = a => new Set(a).size;
const totp = (secret, t, digits = 6, period = 30) => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = ''; for (const c of secret.replace(/=+$/, '')) bits += A.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(t / 1000 / period)));
  const hm = crypto.createHmac('sha1', key).update(ctr).digest(); const o = hm[19] & 15;
  return String((hm.readUInt32BE(o) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
};
const pem = (s, kind) => { const m = s.match(new RegExp(`-----BEGIN ${kind}-----[\\s\\S]+?-----END ${kind}-----`)); return m && m[0]; };
async function outText(t) { const v = await t.page.evaluate(() => [...document.querySelectorAll('.tool-body textarea[readonly], .tool-body pre, .tool-body code')].map(e => e.value ?? e.innerText).join('\n')); return v; }

export default {
  'hash-generator': async t => {
    await t.textIn('Text', 'abc'); await t.wait(500); await t.noErrors();
    t.has(await t.text(), 'MD5 900150983cd24fb0d6963f7d28e17f72', 'SHA-1 a9993e364706816aba3e25717850c26c9cd0d89d', 'SHA-256 ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-512 ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f');
    await t.textIn('Text', 'The quick brown fox jumps over the lazy dog'); await t.textIn('HMAC key', 'key'); await t.wait(500);
    t.has(await t.text(), 'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
  },
  'jwt-decoder': async t => {
    await t.textIn('Token', JWT_IO); await t.textIn('Secret', 'your-256-bit-secret'); await t.wait(500); await t.noErrors();
    const s = await t.text(); t.has(s, 'John Doe', 'Subject (sub) 1234567890', /signature (is )?valid|verified/i); t.lacks(s, /invalid signature|does not match/i);
    await t.textIn('Secret', 'wrong-secret'); await t.wait(500); t.has(await t.text(), /invalid|does not match|not valid/i);
  },
  'jwt-generator': async t => {
    await t.textIn('Secret', 'test-secret'); await t.textIn('Payload', '{"sub":"u1","admin":true}'); await t.wait(500); await t.noErrors();
    const tok = (await t.text()).match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/)?.[0]; t.ok(tok, 'no token shown');
    const [hd, pl, sig] = tok.split('.'); const want = crypto.createHmac('sha256', 'test-secret').update(hd + '.' + pl).digest('base64url');
    t.eq(sig, want, 'HS256 signature'); const p = JSON.parse(Buffer.from(pl, 'base64url')); t.ok(p.sub === 'u1' && p.admin === true, 'payload kept');
  },
  'uuid-generator': async t => {
    await t.set('n', 8).catch(() => t.textIn('How many', 8)); await t.click('Generate'); let ids = all(await t.text(), /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/g);
    t.ok(ids.length >= 5 && ids.every(x => /^.{14}4.{4}[89ab]/.test(x)) && uniqCount(ids) === ids.length, 'expected unique version 4 UUIDs, got ' + ids.slice(0, 3));
    await t.seg('Version 7'); await t.click('Generate'); ids = all(await t.text(), /\b([0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\b/g);
    t.ok(ids.length >= 5, 'expected version 7 UUIDs'); const ms = parseInt(ids[0].replace(/-/g, '').slice(0, 12), 16); t.ok(Math.abs(ms - Date.now()) < 60000, 'v7 time stamp is not now');
  },
  'nanoid-generator': async t => { await t.click('Generate'); const ids = all(await t.text(), /\b([A-Za-z0-9_-]{21})\b/g); t.ok(ids.length >= 5 && uniqCount(ids) === ids.length, 'expected unique 21-character IDs'); },
  'timestamp-converter': async t => { await t.textIn('Timestamp', '1700000000'); await t.wait(400); t.has(await t.text(), 'Unix milliseconds 1700000000000', 'ISO 8601 (UTC) 2023-11-14T22:13:20.000Z'); await t.textIn('Timestamp', '2024-02-29T12:00:00Z'); await t.wait(400); t.has(await t.text(), 'Unix seconds 1709208000'); },
  'unix-timestamp': async t => { const n = Math.floor(Date.now() / 1000); const s = await t.text(); const shown = +s.match(/\b(1\d{9})\b/)[1]; t.ok(Math.abs(shown - n) < 5, `clock shows ${shown}, now is ${n}`); },
  'cron-helper': async t => { await t.textIn('Cron expression', '*/15 9-17 * * 1-5'); await t.wait(400); await t.noErrors(); const s = await t.text(); t.has(s, /15 minutes/i, /Monday|weekday/i, /next runs/i); const runs = [...s.matchAll(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [^,]+, \d{4}, (\d{2}):(\d{2}) ?(AM|PM)?/g)].map(m => ({ d: m[1], h: m[4] ? (+m[2] % 12) + (m[4] === 'PM' ? 12 : 0) : +m[2], m: +m[3] }));
    t.ok(runs.length >= 3 && runs.every(r => r.m % 15 === 0 && r.h >= 9 && r.h <= 17 && !['Sat', 'Sun'].includes(r.d)), 'next runs do not fit the expression: ' + JSON.stringify(runs.slice(0, 3))); const bad = await (async () => { await t.textIn('Cron expression', '61 * * * *'); await t.wait(400); return (await t.errors()).length || /invalid|out of range|not valid/i.test(await t.text()); })(); t.ok(bad, 'a minute of 61 should be refused'); },
  'unicode-inspector': async t => { await t.textIn('Text', 'é😀'); await t.wait(400); t.has(await t.text(), '2 code points', 'U+00E9', 'U+1F600', 'F0 9F 98 80', 'C3 A9'); },
  'query-string-builder': async t => { await t.textIn('Base URL', 'https://x.test/p'); await t.wait(400); const s = await t.text(); t.has(s, /https:\/\/x\.test\/p\?q=offline\+tools&page=2&sort=newest/); },
  'utm-builder': async t => { await t.textIn('Website URL', 'https://shop.test/a?ref=1'); await t.wait(400); t.has(await t.text(), /https:\/\/shop\.test\/a\?ref=1&utm_source=newsletter&utm_medium=email&utm_campaign=december_launch/); },
  'curl-converter': async t => {
    await t.textIn('cURL command', `curl -X PUT 'https://h.test/items/7' -H 'X-Key: abc' -H 'Content-Type: application/json' -d '{"qty":2}'`); await t.wait(500); await t.noErrors();
    t.has(await t.text(), 'fetch("https://h.test/items/7"', '"method": "PUT"', '"X-Key": "abc"', /qty/);
    await t.seg('Python requests'); await t.wait(400); t.has(await t.text(), /requests\.put\(\s*"https:\/\/h\.test\/items\/7"/, /X-Key/);
  },
  'curl-generator': async t => { await t.fill('Method', 'DELETE'); await t.textIn('URL', 'https://h.test/x/1'); await t.wait(400); t.has(await t.text(), /curl -X DELETE 'https:\/\/h\.test\/x\/1'/); },
  'fetch-generator': async t => { await t.textIn('URL', 'https://h.test/y'); await t.wait(400); const s = await t.text(); t.has(s, 'fetch("https://h.test/y"', '"method": "POST"', 'JSON.stringify'); },
  'axios-generator': async t => { await t.textIn('URL', 'https://h.test/z'); await t.wait(400); t.has(await t.text(), "import axios from 'axios'", '"url": "https://h.test/z"', '"method": "post"'); },
  'httpie-generator': async t => { await t.textIn('URL', 'https://h.test/w'); await t.wait(400); t.has(await t.text(), /http POST 'https:\/\/h\.test\/w'/, "'Content-Type:application/json'"); },
  'gitignore-generator': async t => { await t.checkbox('Python', true); await t.checkbox('macOS', true); await t.wait(400); const s = await outText(t); t.has(s, '__pycache__/', '.DS_Store'); },
  'commit-builder': async t => { await t.textIn('Scope', 'auth'); await t.textIn('Summary', 'add login with passkeys'); await t.wait(400); t.has(await t.text(), /feat\(auth\): add login with passkeys/); },
  'semver-calculator': async t => { await t.textIn('Current version', '0.9.9'); await t.wait(400); t.has(await t.text(), 'Patch (bug fixes) 0.9.10', 'Minor (new features) 0.10.0', 'Major (breaking) 1.0.0', '1.10.0 > 1.9.3'); },
  'semver-parser': async t => { await t.textIn('Version', '3.2.1-alpha.1+001'); await t.wait(400); t.has(await t.text(), 'Major 3', 'Minor 2', 'Patch 1', 'Pre-release alpha.1', 'Build metadata 001'); },
  'sql-insert-generator': async t => { await t.textIn('Table name', 'people'); await t.textIn('Rows', "id,name\n1,O'Brien\n2,Ana"); await t.wait(400); const s = await t.text(); t.has(s, /INSERT INTO people \(id, name\) VALUES/, "(1, 'O''Brien')", "(2, 'Ana')"); },
  'mock-data-generator': async t => { await t.click('Generate').catch(() => {}); const s = await outText(t); const j = JSON.parse(s.slice(s.indexOf('['), s.lastIndexOf(']') + 1)); t.ok(Array.isArray(j) && j.length >= 5 && j[0].email && /@/.test(j[0].email), 'expected an array of records with emails'); },
  'mock-json-generator': async t => { const s = await outText(t); const j = JSON.parse(s.slice(s.indexOf('['), s.lastIndexOf(']') + 1)); t.ok(Array.isArray(j) && j.length >= 5 && Object.keys(j[0]).length >= 3, 'expected JSON records'); },
  'mock-csv-generator': async t => { const s = await outText(t); const rows = s.trim().split('\n').filter(l => l.includes(',')); const n = rows[0].split(',').length; t.ok(rows.length >= 6 && rows.slice(1, 5).every(r => r.match(/(?:"[^"]*"|[^,])+/g).length === n), 'expected CSV rows with equal columns'); },
  'chmod-calculator': async t => { await t.textIn('Octal', '640'); await t.wait(400); t.has(await t.text(), 'Symbolic -rw-r-----', 'Command chmod 640 file'); },
  'lorem-ipsum': async t => { await t.fill('Generate', 'Words'); await t.textIn('How many', 12); await t.click('Generate'); const s = await outText(t); const w = s.trim().split(/\s+/).filter(Boolean); t.ok(w.length === 12, `expected 12 words, got ${w.length}`); },
  'text-diff': async t => { await t.textIn('Original', 'one\ntwo\nthree'); await t.textIn('Changed', 'one\n2\nthree\nfour'); await t.wait(500); t.has(await t.text(), /\+\d+ added/, /−\d+ removed/, 'four'); },
  'diff-checker': async t => { await t.textIn('Original', 'alpha\nbeta\ngamma'); await t.textIn('Changed', 'alpha\nBETA\ngamma\ndelta'); await t.wait(500); t.has(await t.text(), '+2 added', '−1 removed', '− beta', '+ BETA', '+ delta'); },
  'markdown-diff': async t => { await t.textIn('Original', '# T\n- a\n- b'); await t.textIn('Changed', '# T\n- a\n- c'); await t.wait(500); t.has(await t.text(), '+1 added', '−1 removed', '− - b', '+ - c'); },
  'json-diff': async t => { await t.textIn('Original', '{"a":1,"b":{"c":2},"d":[1,2]}'); await t.textIn('Changed', '{"a":1,"b":{"c":3},"d":[1,2,3],"e":true}'); await t.wait(500); t.has(await t.text(), 'Changed $.b.c 2 3', /Added \$\.d\[2\]/, /Added \$\.e/); },
  'password-generator': async t => { await t.textIn('Length', 24); await t.click('Generate again'); const s = await t.text(); const pw = s.match(/^.*?Generate again (\S{24}) Copy/)?.[1]; t.ok(pw && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw), 'expected a 24-character password with every kind of character, got ' + pw); },
  'passphrase-generator': async t => { await t.textIn('Words', 4); await t.click('Generate again'); const s = await t.text(); const p = s.match(/Generate again (\S+) Copy/)?.[1] || ''; t.ok(p.split('-').length === 4 && p.split('-').every(w => /^[a-z]+$/.test(w)), 'expected 4 hyphenated words, got ' + p); },
  'random-string-generator': async t => { await t.textIn('Length', 40); await t.fill('Characters', 'Hex'); await t.click('Generate again'); const v = all(await t.text(), /\b([0-9a-f]{40})\b/g); t.ok(v.length >= 3 && uniqCount(v) === v.length, 'expected 40-character hex strings'); },
  'secret-key-generator': async t => { await t.fill('Kind of key', 'AES-256 key (32 bytes, hex)'); await t.click('Generate again').catch(() => {}); t.ok(/\b[0-9a-f]{64}\b/.test(await t.text()), 'expected a 64-character hex key'); },
  'random-hex-generator': async t => { await t.textIn('Bytes', 16); await t.click('Generate again'); const v = all(await t.text(), /\b([0-9a-f]{32})\b/g); t.ok(v.length >= 3, 'expected 32-character hex values'); },
  'random-base64-key-generator': async t => { await t.textIn('Bytes', 24); await t.click('Generate again'); const v = all(await t.text(), /(?:^|\s)([A-Za-z0-9+/]{32})(?=\s)/g); t.ok(v.length >= 3 && Buffer.from(v[0], 'base64').length === 24, 'expected base64 keys that decode to 24 bytes'); },
  'pin-generator': async t => { await t.textIn('Digits', 4); await t.click('Generate again'); const v = all(await t.text(), /(?:^|\s)(\d{4}) Copy/g); t.ok(v.length >= 3 && v.every(x => !/^(\d)\1{3}$|1234|^19|^20/.test(x)), 'expected 4-digit PINs, got ' + v); },
  'token-inspector': async t => { await t.textIn('Token', JWT_IO); await t.wait(400); t.has(await t.text(), /JWT|JSON Web Token/, /HS256/); await t.textIn('Token', '550e8400-e29b-41d4-a716-446655440000'); await t.wait(400); t.has(await t.text(), /UUID/, /version 4|v4/i); },
  'totp-generator': async t => {
    const sec = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; await t.textIn('Secret', sec); await t.wait(600);
    const code = (await t.text()).match(/Current code (\d{6})/)?.[1]; const now = Date.now(); const ok = [now - 30000, now, now + 30000].map(x => totp(sec, x));
    t.ok(code && ok.includes(code), `code ${code} is not one of ${ok}`);
  },
  'key-pair-generator': async t => {
    await t.click('Generate key pair'); await t.wait(1500); const s = await outText(t); const pub = pem(s, 'PUBLIC KEY'), priv = pem(s, 'PRIVATE KEY'); t.ok(pub && priv, 'expected PEM keys');
    const k = crypto.createPublicKey(pub); t.eq(k.asymmetricKeyType, 'ec'); t.eq(k.asymmetricKeyDetails.namedCurve, 'prime256v1');
    const sig = crypto.sign('sha256', Buffer.from('x'), crypto.createPrivateKey(priv)); t.ok(crypto.verify('sha256', Buffer.from('x'), k, sig), 'private and public keys do not match');
  },
  'ssh-key-generator': async t => {
    await t.textIn('Comment', 'me@test'); await t.click('Generate key pair'); await t.wait(1500); const s = await outText(t);
    const pub = s.match(/ssh-ed25519 (AAAA[\w+/=]+) me@test/); t.ok(pub, 'expected an ssh-ed25519 public key line');
    const b = Buffer.from(pub[1], 'base64'); t.eq(b.readUInt32BE(0), 11); t.eq(b.slice(4, 15).toString(), 'ssh-ed25519'); t.eq(b.readUInt32BE(15), 32);
    const priv = pem(s, 'OPENSSH PRIVATE KEY'); t.ok(priv, 'expected an OpenSSH private key');
    const pb = Buffer.from(priv.split('\n').slice(1, -1).join(''), 'base64'); t.eq(pb.slice(0, 14).toString(), 'openssh-key-v1'); t.ok(pb.includes(b), 'private key file does not hold the same public key');
  },
  'rsa-key-generator': async t => { await t.click('Generate RSA key pair'); await t.wait(6000); const s = await outText(t); const k = crypto.createPublicKey(pem(s, 'PUBLIC KEY')); t.eq(k.asymmetricKeyDetails.modulusLength, 2048); const priv = crypto.createPrivateKey(pem(s, 'PRIVATE KEY')); const sig = crypto.sign('sha256', Buffer.from('x'), priv); t.ok(crypto.verify('sha256', Buffer.from('x'), k, sig), 'keys do not match'); },
  'encrypt-text': async t => {
    const msg = 'Meet at 7, bring the map. ünïcødé ✓';
    await t.textIn('Text', msg); await t.textIn('Password', 'correct horse'); await t.textIn('Confirm', 'correct horse'); await t.click('Encrypt', 2500);
    const enc = (await t.value()).trim(); t.ok(enc.length > 40 && !enc.includes('Meet'), 'expected ciphertext');
    await t.open('decrypt-text'); await t.textIn('Encrypted text', enc); await t.textIn('Password', 'correct horse'); await t.click('Decrypt', 2500); t.eq(await t.value(), msg, 'round trip');
    await t.textIn('Password', 'wrong'); await t.click('Decrypt', 2500); t.ok((await t.errors()).length, 'a wrong password should show an error');
  },
  'decrypt-text': async t => { await t.textIn('Encrypted text', 'not a real ciphertext'); await t.textIn('Password', 'x'); await t.click('Decrypt', 1500); t.ok((await t.errors()).length, 'bad input should show an error'); },
  'encrypt-file': async t => {
    await t.upload('photo.png'); await t.textIn('Password', 'pa55word!'); await t.textIn('Confirm', 'pa55word!');
    const enc = await t.download('Encrypt and download'); t.ok(/\.ogenc$/.test(enc.name), 'expected .ogenc, got ' + enc.name); t.ok(!t.read(enc.file).includes(t.read(t.FX('photo.png')).slice(100, 140)), 'file is not encrypted');
    await t.open('decrypt-file'); await t.upload(enc.file); await t.textIn('Password', 'pa55word!'); const dec = await t.download('Decrypt and download');
    t.eq(dec.name, 'photo.png'); t.ok(t.read(dec.file).equals(t.read(t.FX('photo.png'))), 'decrypted file differs from the original');
  },
  'decrypt-file': async t => { await t.upload('a.txt'); await t.textIn('Password', 'x'); await t.click('Decrypt and download', 1500); t.ok((await t.errors()).length || /not an|isn't|wrong/i.test(await t.text()), 'a plain text file should be refused'); },
  'random-number-generator': async t => { await t.textIn('From', 1); await t.textIn('To', 6); await t.textIn('How many', 6); await t.checkbox('No repeats', true); await t.checkbox('Sort', true); await t.click('Generate'); t.has(await t.text(), /1 2 3 4 5 6 Copy/); },
  'random-color-generator': async t => { await t.textIn('How many', 7); await t.click('Generate'); const v = all(await t.text(), /(#[0-9a-f]{6})\b/gi); t.ok(v.length === 7, `expected 7 colours, got ${v.length}`); },
  'random-name-generator': async t => { await t.textIn('How many', 6); await t.click('Generate'); const s = await outText(t); t.ok(s.trim().split('\n').filter(Boolean).length === 6, 'expected 6 names'); },
  'random-picker': async t => { await t.textIn('Items', 'Ana\nBen\nCai\nDee\nEli'); await t.textIn('Pick how many', 2); await t.click('Pick'); const s = await outText(t); const got = s.trim().split('\n')[0].split(/,\s*|\n/); const pick = s.match(/\b(Ana|Ben|Cai|Dee|Eli)\b/g); t.ok(pick && uniqCount(pick.slice(0, 2)) === 2, 'expected 2 different names, got ' + s.slice(0, 60)); void got; },
  'dice-roller-coin-flip': async t => { await t.textIn('How many', 3); await t.click('Roll'); const s = await t.text(); const m = s.match(/= (\d+) ([\d, ]+) Copy/); t.ok(m, 'no roll shown'); const v = m[2].split(',').map(Number); t.ok(v.length === 3 && v.every(x => x >= 1 && x <= 6) && v.reduce((a, b) => a + b) === +m[1], 'dice values or total wrong: ' + m[0]); },
  'regex-tester': async t => { await t.textIn('Pattern', '(\\d{4})-(\\d{2})'); await t.textIn('Test text', 'Dates 2024-05 and 1999-12, not 12-2024'); await t.wait(500); t.has(await t.text(), '2 matches', /1 6 2024-05 2024 05/, /2 18 1999-12 1999 12/); },
  'regex-patterns': async t => { t.has(await t.text(), 'Email address', 'URL (http/https)'); const re = (await t.text()).match(/Email address \/(.+?)\/g/)[1]; const r = new RegExp(re); t.ok(r.test('a.b@c.io') && !r.test('nope@'), 'email pattern does not work'); },
};
