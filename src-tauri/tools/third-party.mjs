// Writes the notices that go into the installer's licenses folder:
//   THIRD-PARTY-RUST.txt     every Rust crate that ends up in the Windows program, with its licence text
//   THIRD-PARTY-SCREENS.txt  the JavaScript libraries and fonts in ui/vendor (details in screen-libraries.json)
// Run after adding a crate or a library:  node src-tauri/tools/third-party.mjs      Fails on a licence the project can't ship.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '../..'), out = path.join(here, '../licenses');
const TARGET = 'x86_64-pc-windows-msvc', LINE = '\n' + '='.repeat(78) + '\n';
const clean = s => s.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();

const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--filter-platform', TARGET, '--manifest-path', path.join(root, 'Cargo.toml')], { maxBuffer: 1 << 29 }));
const pkgs = new Map(meta.packages.map(p => [p.id, p])), nodes = new Map(meta.resolve.nodes.map(n => [n.id, n]));
// Follow normal dependencies only: build and test tools are not in the program. Proc macros run while building, but are listed anyway.
const seen = new Set(), todo = [meta.packages.find(p => p.name === 'offgrid').id];
while (todo.length) { const id = todo.pop(); if (seen.has(id)) continue; seen.add(id); for (const d of nodes.get(id).deps) if (d.dep_kinds.some(k => k.kind === null)) todo.push(d.pkg); }
const crates = [...seen].map(id => pkgs.get(id)).filter(p => p.source).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

// A choice ("MIT OR GPL-2.0") is fine when one side is; with AND every part has to be.
const OK = /^(MIT|MIT-0|Apache-2\.0|Apache-2\.0 WITH LLVM-exception|BSD-1-Clause|BSD-2-Clause|BSD-3-Clause|ISC|Zlib|zlib-acknowledgement|0BSD|Unlicense|CC0-1\.0|BSL-1\.0|MPL-2\.0|Unicode-3\.0|Unicode-DFS-2016|CDLA-Permissive-2\.0|NCSA|IJG|bzip2-1\.0\.6|libpng-2\.0|OFL-1\.1|LicenseRef-UFL-1\.0|Ubuntu-font-1\.0)$/;
function allowed(expr) {
  const s = expr.replace(/\s*\/\s*/g, ' OR ').trim(); let i = 0; const tok = s.match(/\(|\)|[^\s()]+/g) || [];
  const atom = () => { if (tok[i] === '(') { i++; const v = or(); i++; return v; } let t = tok[i++]; if (tok[i] === 'WITH') { t += ' WITH ' + tok[i + 1]; i += 2; } return OK.test(t); };
  const and = () => { let v = atom(); while (tok[i] === 'AND') { i++; const w = atom(); v = v && w; } return v; }; const or = () => { let v = and(); while (tok[i] === 'OR') { i++; const w = and(); v = v || w; } return v; }; return or();
}
const bad = crates.filter(p => !allowed(p.license || '')), texts = new Map(), none = [];
for (const p of crates) {
  const dir = path.dirname(p.manifest_path); const files = fs.readdirSync(dir).filter(f => /^(licen[cs]e|copying|notice|unlicense|copyright)/i.test(f) && fs.statSync(path.join(dir, f)).isFile()); if (p.license_file && !files.includes(p.license_file) && fs.existsSync(path.join(dir, p.license_file))) files.push(p.license_file);
  if (!files.length) none.push(p); for (const f of files) { const t = clean(fs.readFileSync(path.join(dir, f), 'utf8')); if (t) (texts.get(t) || texts.set(t, new Set()).get(t)).add(`${p.name} ${p.version}`); }
}
const who = p => `${p.name} ${p.version}  ${p.license || 'see its licence file'}${p.repository ? '  ' + p.repository : ''}`;
let rust = `Offgrid contains these Rust crates. Their licence texts follow the list.\n\n${crates.map(who).join('\n')}\n`;
if (none.length) rust += `\nThese name their licence but ship no text of their own; the standard text of that licence, found below, applies:\n${none.map(p => `${p.name}: ${p.license}${p.authors?.length ? '  (' + p.authors.join(', ') + ')' : ''}`).join('\n')}\n`;
for (const [t, names] of [...texts].sort((a, b) => b[1].size - a[1].size)) rust += `${LINE}${[...names].join(', ')}\n\n${t}\n`;

const lib = JSON.parse(fs.readFileSync(path.join(here, 'screen-libraries.json'))), vendor = path.join(root, 'ui/vendor'); const used = lib.libraries.filter(l => l.files.some(f => fs.existsSync(path.join(vendor, f))));
const known = new Set(lib.libraries.flatMap(l => l.files.map(f => f.split('/')[0]))); known.add('UTIF-LICENSE'); const strange = fs.readdirSync(vendor).filter(f => !known.has(f));
let js = `Offgrid's screens use these libraries, fonts and lists.\n\n${used.map(l => `${l.name}  ${l.licence}  ${l.url}`).join('\n')}\n`;
for (const l of used) js += `${LINE}${l.name}\n\n${clean(l.text.replace('@apache', 'Licensed under the Apache License, Version 2.0. The full text is at the end of this file.'))}\n`; js += `${LINE}Apache License 2.0\n\n${clean(lib.apache)}\n`;

fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'THIRD-PARTY-RUST.txt'), rust); fs.writeFileSync(path.join(out, 'THIRD-PARTY-SCREENS.txt'), js);
console.log(`${crates.length} crates (${none.length} without a text of their own), ${used.length} libraries.`);
if (bad.length) console.error('Not on the list of licences this project can ship:\n' + bad.map(who).join('\n'));
if (strange.length) console.error('In ui/vendor but not in screen-libraries.json: ' + strange.join(', '));
process.exit(bad.length || strange.length ? 1 : 0);
