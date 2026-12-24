// File inspection, renaming, duplicates, comparing, hashing and archives.
// Results are checked against Python's hashlib, zlib, zipfile and tarfile.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const py = (code, ...args) => execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-I', '-X', 'utf8', '-c', code, ...args]).toString().trim();
const hashes = f => JSON.parse(py(`import hashlib,zlib,sys,json
b=open(sys.argv[1],'rb').read()
print(json.dumps({'MD5':hashlib.md5(b).hexdigest(),'SHA-1':hashlib.sha1(b).hexdigest(),'SHA-256':hashlib.sha256(b).hexdigest(),'SHA-512':hashlib.sha512(b).hexdigest(),'CRC32':'%08x'%zlib.crc32(b)}))`, f));
// Every file inside a ZIP, with its bytes as hex, read by Python.
const zipFiles = f => JSON.parse(py(`import zipfile,sys,json
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
print(json.dumps({i.filename:z.read(i).hex() for i in z.infolist() if not i.is_dir()}))`, f));
const hexOf = f => fs.readFileSync(f).toString('hex');
// Every file under a folder, keyed by its path inside the folder.
const walk = (dir, pre = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name), pre + e.name + '/') : [[pre + e.name, path.join(dir, e.name)]]);
const zones = t => t.page.locator('.tool-body .fz input[type=file]');
const pickFolder = async (t, nth = 1) => { await zones(t).nth(nth).setInputFiles(t.FX('folder')); await t.wait(900); };
const FOLDER = () => walk(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/folder'));
const tmpCopy = (src, name) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'og-')); const p = path.join(d, name); fs.copyFileSync(src, p); return p; };
const csvRows = f => JSON.parse(py(`import csv,sys,json
print(json.dumps(list(csv.reader(open(sys.argv[1], newline='')))))`, f));

export default {
  'file-inspector': async t => {
    await t.upload('photo.jpg'); await t.wait(800);
    const s = await t.text(); const want = hashes(t.FX('photo.jpg'));
    t.has(s, '640', '480', 'JPEG', want['SHA-256']);
    t.has(s, String(fs.statSync(t.FX('photo.jpg')).size.toLocaleString('en-US')));
    await t.upload(['a.txt', 'doc.pdf']); await t.wait(800);
    const s2 = await t.text(); t.has(s2, /a\.txt/i, /doc\.pdf/i, 'PDF', hashes(t.FX('doc.pdf'))['SHA-256']);
  },
  'file-type-detector': async t => {
    // A PNG wrongly named .jpg must be caught from its bytes.
    const fake = tmpCopy(t.FX('photo.png'), 'holiday.jpg');
    await t.upload([fake, t.FX('a.txt'), t.FX('doc.pdf'), t.FX('arch.zip')]); await t.wait(800);
    const d = await t.download('Download report (CSV)'); const rows = csvRows(d.file);
    t.eq(rows[0].join(','), 'file,real type,mime,suggested extension,extension ok');
    const by = Object.fromEntries(rows.slice(1).map(r => [r[0], r]));
    t.has(by['holiday.jpg'][1], 'PNG'); t.eq(by['holiday.jpg'][2], 'image/png'); t.eq(by['holiday.jpg'][3], 'png'); t.eq(by['holiday.jpg'][4], 'false', 'misnamed PNG flagged');
    t.eq(by['doc.pdf'][2], 'application/pdf'); t.eq(by['doc.pdf'][4], 'true');
    t.eq(by['arch.zip'][3], 'zip'); t.eq(by['arch.zip'][4], 'true');
    t.has(by['a.txt'][1], /text/i);
  },
  'file-size-analyzer': async t => {
    const files = FOLDER(); const total = files.reduce((a, [, p]) => a + fs.statSync(p).size, 0);
    await pickFolder(t); const s = await t.stats();
    t.eq(s.Files, String(files.length), 'file count'); t.has(s['Total size'], (total / 1024).toFixed(1));
    const txt = await t.text(); t.has(txt, '.png', '.txt', 'sub/photo.png');
    // The biggest file heads the largest-files table.
    const first = await t.page.locator('.tool-body table').last().locator('tbody tr').first().innerText(); t.has(first, 'photo.png');
    // Single files work too.
    await t.upload(['a.txt', 'b.txt'], 0); await t.wait(500); t.eq((await t.stats()).Files, '2');
  },
  'batch-rename': async t => {
    await t.upload(['notes.md', 'b.txt', 'a.txt']); await t.wait(500);
    await t.fill('New name pattern', 'Trip {n} {name}'); await t.fill('Start at', '7'); await t.fill('Digits', '3');
    await t.fill('Case', 'kebab'); await t.fill('Find', 'a'); await t.fill('Replace', 'alpha'); await t.wait(500);
    const d = await t.download('Download renamed files (ZIP)'); const z = zipFiles(d.file);
    // Sorted by name: a.txt, b.txt, notes.md.
    t.eq(Object.keys(z).sort().join('|'), ['trip-007-alpha.txt', 'trip-008-b.txt', 'trip-009-notes.md'].join('|'));
    t.eq(z['trip-007-alpha.txt'], hexOf(t.FX('a.txt')), 'bytes kept'); t.eq(z['trip-009-notes.md'], hexOf(t.FX('notes.md')));
    // Regular expressions and repeated names.
    await t.fill('New name pattern', 'same'); await t.fill('Find', ''); await t.fill('Case', ''); await t.wait(400);
    t.has(await t.text(), 'names repeat');
    const d2 = await t.download('Download renamed files (ZIP)'); const z2 = Object.keys(zipFiles(d2.file));
    t.eq(z2.length, 3, 'no file lost to a clash'); t.eq(new Set(z2).size, 3);
    await t.fill('New name pattern', '{name}'); await t.checkbox('Use a regular expression', true); await t.fill('Find', '^(\\w)'); await t.fill('Replace', 'x_$1'); await t.wait(400);
    t.has(await t.text(), 'x_a.txt', 'x_b.txt', 'x_notes.md');
  },
  'duplicate-file-finder': async t => {
    await pickFolder(t); await t.wait(500);
    const s = await t.stats(); t.eq(s['Duplicate groups'], '1'); t.eq(s['Extra copies'], '1'); t.eq(s['Files checked'], String(FOLDER().length)); t.has(s['Space used by copies'], '24');
    const txt = await t.text(); t.has(txt, 'a.txt', 'notes/a-again.txt', '1 empty files were left out');
    const d = await t.download('Download list (CSV)'); const rows = csvRows(d.file);
    t.eq(rows.length, 3); t.ok(rows.slice(1).every(r => r[0] === '1' && r[1] === '24'), 'csv rows ' + JSON.stringify(rows));
    // Files picked one by one, with no duplicates.
    await t.upload(['a.txt', 'b.txt'], 0); await t.wait(600); t.eq((await t.stats())['Duplicate groups'], '0'); t.has(await t.text(), 'No duplicates found');
    await t.upload(['a.txt', 'a-copy.txt', 'b.txt'], 0); await t.wait(600); t.eq((await t.stats())['Duplicate groups'], '1');
  },
  'file-compare': async t => {
    const a = fs.readFileSync(t.FX('a.txt')), b = fs.readFileSync(t.FX('b.txt'));
    let first = -1, diff = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) { diff++; if (first < 0) first = i; } diff += Math.abs(a.length - b.length);
    await t.upload('a.txt', 0); await t.upload('b.txt', 1); await t.wait(600);
    const s = await t.stats(); t.has(await t.text(), 'The files are different');
    t.eq(s['First difference at byte'].split(' ')[0], String(first)); t.eq(s['Bytes that differ'], String(diff));
    t.eq(s.Similarity, (100 - diff / Math.max(a.length, b.length) * 100).toFixed(2) + '%');
    t.has(await t.text(), /text differences: 2 lines added, 1 removed/i, '− second line', '+ changed line', '+ third line');
    await t.upload('a-copy.txt', 1); await t.wait(600); t.has(await t.text(), 'identical, byte for byte');
    // Binary files show bytes around the first difference.
    await t.upload('photo.png', 0); await t.upload('photo2.png', 1); await t.wait(800); t.has(await t.text(), /bytes around the first difference/i);
  },
  'folder-overview': async t => {
    const files = FOLDER();
    await pickFolder(t, 0);
    const s = await t.stats(); t.eq(s.Folder, 'folder'); t.eq(s.Files, String(files.length));
    t.eq(s.Folders, String(new Set(files.map(([k]) => ('folder/' + k).split('/').slice(0, -1).join('/'))).size));
    const d = await t.download('Download list (TSV)'); const lines = d.text.trim().split('\n');
    t.eq(lines[0], 'path\tbytes\tmodified'); t.eq(lines.length - 1, files.length);
    for (const [k, p] of files) { const row = lines.find(l => l.startsWith('folder/' + k + '\t')); t.ok(row, 'listed ' + k); t.eq(row.split('\t')[1], String(fs.statSync(p).size), k + ' size'); }
    // Open every folder in the tree; the deepest file must be listed.
    for (let k = 0; k < 4; k++) for (const d of await t.page.locator('.tool-body details:not([open]) > summary').all()) await d.click().catch(() => {});
    t.has(await t.text(), 'deep', 'c.txt', 'photo.png');
  },
  'hex-viewer': async t => {
    const buf = fs.readFileSync(t.FX('photo.png'));
    await t.upload('photo.png'); await t.wait(500);
    const view = () => t.page.locator('.tool-body .hexview').innerText();
    const v = await view(); t.has(v.split('\n')[0], '00000000  89 50 4e 47 0d 0a 1a 0a  00 00 00 0d 49 48 44 52  .PNG........IHDR');
    t.has(await t.text(), `${buf.length.toLocaleString('en-US')} bytes`, 'PNG');
    await t.checkbox('Search as hex bytes', true); const q = t.page.locator('.tool-body input[placeholder^="Find text"]');
    await q.fill('49 45 4e 44'); await t.click('Find');
    const at = buf.indexOf(Buffer.from('IEND')); t.has(await t.text(), `Match 1 of 1 at 0x${at.toString(16)}`);
    t.has(await view(), at.toString(16).padStart(8, '0').slice(0, 7));
    await t.checkbox('Search as hex bytes', false); await q.fill('IDAT'); await t.click('Find');
    let n = 0, i = -1; while ((i = buf.indexOf('IDAT', i + 1)) >= 0) n++; t.has(await t.text(), `Match 1 of ${n}`);
    const go = t.page.locator('.tool-body input[placeholder^="Go to offset"]'); await go.fill('0x100'); await go.press('Enter'); await t.wait(200);
    t.eq((await view()).split('\n')[0].slice(0, 8), '00000100');
  },
  'file-hash': async t => {
    const want = hashes(t.FX('a.txt'));
    await t.checkbox('CRC32', true); await t.checkbox('SHA-512', true);
    await t.upload('a.txt'); await t.wait(800);
    const s = await t.text(); for (const a of ['MD5', 'SHA-1', 'SHA-256', 'SHA-512', 'CRC32']) t.has(s, want[a]);
    await t.fill('Expected checksum', want['SHA-256'].toUpperCase()); await t.wait(400); t.has(await t.text(), 'The file matches the expected checksum');
    await t.fill('Expected checksum', '0'.repeat(64)); await t.wait(400); t.has(await t.text(), 'No checksum matches');
    await t.fill('Expected checksum', ''); await t.checkbox('Uppercase', true); await t.wait(300); t.has(await t.text(), want.MD5.toUpperCase());
    await t.upload(['a.txt', 'b.txt']); await t.wait(800);
    const d = await t.download('Download SHA-256 list');
    t.eq(d.text, `${want['SHA-256']}  a.txt\n${hashes(t.FX('b.txt'))['SHA-256']}  b.txt\n`);
    // The sums file must verify with the standard sha256sum tool.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'og-')); fs.copyFileSync(t.FX('a.txt'), path.join(dir, 'a.txt')); fs.copyFileSync(t.FX('b.txt'), path.join(dir, 'b.txt'));
    fs.writeFileSync(path.join(dir, 'sums.txt'), d.text);
    t.has(execFileSync('sha256sum', ['-c', 'sums.txt'], { cwd: dir }).toString(), 'a.txt: OK', 'b.txt: OK');
  },
  'zip-extractor': async t => {
    const want = zipFiles(t.FX('arch.zip'));
    await t.upload('arch.zip'); await t.wait(800);
    const s = await t.stats(); t.eq(s.Archive, 'ZIP'); t.eq(s.Files, '3'); t.has(s['Unpacked size'], '48');
    const d = await t.download('Save all as a new ZIP'); t.eq(JSON.stringify(zipFiles(d.file)), JSON.stringify(want), 'same files and bytes');
    const one = await t.download(t.page.locator('.tool-body tr', { hasText: 'sub/c.txt' }).getByRole('button', { name: 'Save' }));
    t.eq(hexOf(one.file), want['sub/c.txt']); t.eq(one.name, 'c.txt');
    // TAR.GZ, read by Python's tarfile.
    const tw = JSON.parse(py(`import tarfile,sys,json
t=tarfile.open(sys.argv[1]); print(json.dumps({m.name:t.extractfile(m).read().hex() for m in t.getmembers() if m.isfile()}))`, t.FX('arch.tgz')));
    await t.upload('arch.tgz'); await t.wait(800); const s2 = await t.stats(); t.eq(s2.Archive, 'TAR.GZ'); t.eq(s2.Files, String(Object.keys(tw).length));
    const d2 = await t.download('Save all as a new ZIP'); t.eq(JSON.stringify(zipFiles(d2.file)), JSON.stringify(tw));
    // Office files are ZIPs too, and a non-archive gets a clear message.
    await t.upload('doc.docx'); await t.wait(800); t.has(await t.text(), 'word/document.xml');
    // A file that is not an archive, even when named .zip, gets a clear message.
    await t.upload(tmpCopy(t.FX('photo.png'), 'fake.zip')); await t.wait(600); t.has(await t.text(), 'does not look like a ZIP');
  },
  'zip-creator': async t => {
    await t.upload(['a.txt', 'b.txt', 'photo.png'], 0); await pickFolder(t, 1);
    await t.fill('ZIP name', 'my bundle'); await t.wait(300);
    t.has(await t.text(), `${3 + FOLDER().length} files`);
    const d = await t.download('Create ZIP'); t.eq(d.name, 'my bundle.zip'); const z = zipFiles(d.file);
    t.eq(z['a.txt'], hexOf(t.FX('a.txt'))); t.eq(z['photo.png'], hexOf(t.FX('photo.png')));
    for (const [k, p] of FOLDER()) t.eq(z['folder/' + k], hexOf(p), 'folder/' + k);
    t.eq(Object.keys(z).length, 3 + FOLDER().length);
    // Without folders, same-named files get a number rather than replacing each other.
    await t.checkbox('Keep folder structure', false); await t.fill('Compression', '9');
    const d2 = await t.download('Create ZIP'); const z2 = zipFiles(d2.file);
    t.eq(Object.keys(z2).length, 3 + FOLDER().length, 'nothing overwritten'); t.ok(Object.keys(z2).every(k => !k.includes('/')), 'flat names');
    t.ok(Object.keys(z2).some(k => /^a \(1\)\.txt$/.test(k)), 'renamed clash: ' + Object.keys(z2));
    t.ok(fs.statSync(d2.file).size <= fs.statSync(d.file).size + 200, 'smallest is not bigger');
  },
  'archive-browser': async t => {
    await t.upload('arch.zip'); await t.wait(800);
    t.has(await t.text(), 'ZIP · 3 files');
    await t.page.locator('.tool-body a', { hasText: 'a.txt' }).first().click(); await t.wait(300);
    t.has(await t.page.locator('.tool-body .grid2 > .panel').last().innerText(), fs.readFileSync(t.FX('a.txt'), 'utf8').trim());
    const f = t.page.locator('.tool-body input[placeholder="Filter by name"]'); await f.fill('c.txt'); await t.wait(400);
    const side = await t.page.locator('.tool-body .grid2 > .panel').first().innerText(); t.has(side, 'c.txt'); t.lacks(side, 'b.txt');
    await t.upload('arch.tgz'); await t.wait(800); t.has(await t.text(), 'TAR.GZ · 2 files');
    // Pictures inside an archive preview as images.
    const z = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'og-')), 'pics.zip');
    py(`import zipfile,sys
z=zipfile.ZipFile(sys.argv[1],'w'); z.write(sys.argv[2],'img/photo.png'); z.close()`, z, t.FX('photo.png'));
    await t.upload(z); await t.wait(800); await t.page.locator('.tool-body summary', { hasText: 'img' }).first().click(); await t.page.locator('.tool-body a', { hasText: 'photo.png' }).first().click(); await t.wait(500);
    const im = await t.image(); t.eq(im.w, 640); t.eq(im.h, 480);
  },
};
