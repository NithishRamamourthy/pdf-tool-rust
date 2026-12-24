// Family: generators (passwords, ids, random picks, lorem ipsum, mock data).
import { h, btn, outBox, rand, hex, b64, download, statGrid, copy, textarea, field, select, input, table } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { LOREM } from '../assets/js/textlib.js';
import * as F from '../assets/js/fake.js';

const CH = { lower: 'abcdefghijklmnopqrstuvwxyz', upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', digits: '0123456789', symbols: '!@#$%^&*()-_=+[]{};:,.<>/?~' };
const SIMILAR = /[il1Lo0O]/g;
function password(o) {
  let pool = ''; const req = [];
  for (const k of ['lower', 'upper', 'digits', 'symbols']) if (o[k]) { let set = CH[k]; if (o.noSimilar) set = set.replace(SIMILAR, ''); pool += set; req.push(set); }
  if (o.extra) pool += o.extra;
  if (!pool) throw new Error('Pick at least one character set.');
  for (let tries = 0; tries < 100; tries++) {
    const p = Array.from({ length: o.length }, () => pool[rand.int(pool.length)]).join('');
    if (req.every(set => [...p].some(c => set.includes(c))) || o.length < req.length) return p;
  }
  return Array.from({ length: o.length }, () => pool[rand.int(pool.length)]).join('');
}
const entropy = (len, pool) => len * Math.log2(pool);
function strength(bits) { return bits < 40 ? ['Weak', 'bad'] : bits < 64 ? ['Fair', ''] : bits < 100 ? ['Strong', 'good'] : ['Very strong', 'good']; }
const NANO = '_-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
function uuidv7() { const b = rand.bytes(16); const ts = BigInt(Date.now()); for (let i = 0; i < 6; i++) b[i] = Number((ts >> BigInt(8 * (5 - i))) & 0xffn); b[6] = (b[6] & 0x0f) | 0x70; b[8] = (b[8] & 0x3f) | 0x80; const x = hex(b); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`; }
function loremSentence(first) { const n = 6 + rand.int(10); const w = Array.from({ length: n }, () => rand.pick(LOREM)); if (first) w.splice(0, 5, 'lorem', 'ipsum', 'dolor', 'sit', 'amet'); let s = w.join(' '); if (n > 8) { const i = 3 + rand.int(n - 6); const ws = s.split(' '); ws[i] += ','; s = ws.join(' '); } return s[0].toUpperCase() + s.slice(1) + '.'; }
const many = (n, f) => Array.from({ length: Math.min(Math.max(1, n | 0), 10000) }, (_, i) => f(i));

const FIELD_TYPES = { id: () => 0, uuid: F.uuid, firstName: () => rand.pick(F.FIRST), lastName: () => rand.pick(F.LAST), fullName: () => F.person().name, email: () => F.person().email, phone: F.phone, city: () => rand.pick(F.CITIES), address: F.address, company: F.company,
  jobTitle: () => rand.pick(['Senior', 'Junior', 'Lead', '']) + ' ' + rand.pick(F.JOBS), product: () => rand.pick(F.ADJ) + ' ' + rand.pick(F.PRODUCTS), price: () => +(rand.float() * 500 + 1).toFixed(2), int: () => rand.int(1000), float: () => +(rand.float() * 100).toFixed(3),
  bool: () => rand.int(2) === 1, date: () => F.dateBetween().toISOString().slice(0, 10), datetime: () => F.dateBetween().toISOString(), color: () => '#' + hex(rand.bytes(3)), word: () => rand.pick(F.WORDS), sentence: () => loremSentence(), url: () => `https://${rand.pick(F.WORDS)}.example.com/${rand.pick(F.WORDS)}`, ip: () => [1, 2, 3, 4].map(() => rand.int(256)).join('.'), country: () => rand.pick(['Australia', 'New Zealand', 'India', 'Japan', 'Canada', 'United Kingdom', 'Germany', 'France', 'Brazil', 'Kenya']), status: () => rand.pick(['active', 'pending', 'inactive']) };

const KINDS = {
  password: { controls: [{ key: 'length', type: 'range', label: 'Length', min: 4, max: 128, value: 20 }, { key: 'lower', type: 'check', label: 'a–z', value: true }, { key: 'upper', type: 'check', label: 'A–Z', value: true }, { key: 'digits', type: 'check', label: '0–9', value: true }, { key: 'symbols', type: 'check', label: 'Symbols', value: true }, { key: 'noSimilar', type: 'check', label: 'Avoid look-alikes (l 1 O 0)' }, { key: 'count', type: 'num', label: 'How many', value: 5, min: 1, max: 200 }],
    run: o => { const list = many(o.count, () => password(o)); let pool = 0; for (const k of ['lower', 'upper', 'digits', 'symbols']) if (o[k]) pool += (o.noSimilar ? CH[k].replace(SIMILAR, '') : CH[k]).length; const bits = entropy(o.length, pool || 1); const [lab, cls] = strength(bits); return { text: list.join('\n'), info: `About ${bits.toFixed(0)} bits of entropy per password · `, badge: [lab, cls] }; } },
  passphrase: { controls: [{ key: 'words', type: 'range', label: 'Words', min: 3, max: 12, value: 5 }, { key: 'sep', type: 'select', label: 'Separator', options: [['-', 'Hyphen'], [' ', 'Space'], ['.', 'Dot'], ['_', 'Underscore'], ['', 'None']], value: '-' }, { key: 'cap', type: 'check', label: 'Capitalize', value: true }, { key: 'num', type: 'check', label: 'Add a number', value: true }, { key: 'count', type: 'num', label: 'How many', value: 5 }],
    run: o => { const list = many(o.count, () => { const w = many(o.words, () => { const x = rand.pick(F.WORDS); return o.cap ? x[0].toUpperCase() + x.slice(1) : x; }); if (o.num) w.push(String(rand.int(100))); return w.join(o.sep); }); const bits = o.words * Math.log2(F.WORDS.length) + (o.num ? Math.log2(100) : 0); const [lab, cls] = strength(bits); return { text: list.join('\n'), info: `${F.WORDS.length} word list · about ${bits.toFixed(0)} bits each · `, badge: [lab, cls] }; } },
  string: { controls: [{ key: 'length', type: 'num', label: 'Length', value: 16 }, { key: 'set', type: 'select', label: 'Characters', options: [['alnum', 'Letters and digits'], ['alpha', 'Letters'], ['lower', 'Lowercase'], ['upper', 'Uppercase'], ['digits', 'Digits'], ['hex', 'Hex'], ['urlsafe', 'URL-safe'], ['custom', 'Custom']], value: 'alnum' }, { key: 'custom', label: 'Custom characters', value: 'ABCDEF123' }, { key: 'count', type: 'num', label: 'How many', value: 10 }],
    run: o => { const sets = { alnum: CH.lower + CH.upper + CH.digits, alpha: CH.lower + CH.upper, lower: CH.lower, upper: CH.upper, digits: CH.digits, hex: '0123456789abcdef', urlsafe: NANO, custom: o.custom || 'x' }; const p = sets[o.set]; return many(o.count, () => many(o.length, () => p[rand.int(p.length)]).join('')).join('\n'); } },
  secret: { controls: [{ key: 'bytes', type: 'select', label: 'Strength', options: [[16, '128-bit (16 bytes)'], [32, '256-bit (32 bytes)'], [48, '384-bit (48 bytes)'], [64, '512-bit (64 bytes)']], value: 32 }, { key: 'fmt', type: 'select', label: 'Format', options: [['hex', 'Hex'], ['b64', 'Base64'], ['b64url', 'Base64 URL-safe'], ['env', 'As .env line']], value: 'b64url' }, { key: 'name', label: 'Variable name', value: 'SECRET_KEY' }, { key: 'count', type: 'num', label: 'How many', value: 3 }],
    run: o => many(o.count, () => { const b = rand.bytes(+o.bytes); const v = o.fmt === 'hex' ? hex(b) : o.fmt === 'b64' ? b64.enc(b) : b64.url(b); return o.fmt === 'env' ? `${o.name}=${b64.url(b)}` : v; }).join('\n') },
  hex: { controls: [{ key: 'len', type: 'num', label: 'Hex characters', value: 32 }, { key: 'upper', type: 'check', label: 'Uppercase' }, { key: 'prefix', type: 'check', label: '0x prefix' }, { key: 'count', type: 'num', label: 'How many', value: 10 }],
    run: o => many(o.count, () => { let x = hex(rand.bytes(Math.ceil(o.len / 2))).slice(0, o.len); if (o.upper) x = x.toUpperCase(); return (o.prefix ? '0x' : '') + x; }).join('\n') },
  base64key: { controls: [{ key: 'bytes', type: 'num', label: 'Bytes', value: 32 }, { key: 'url', type: 'check', label: 'URL-safe' }, { key: 'count', type: 'num', label: 'How many', value: 5 }], run: o => many(o.count, () => { const b = rand.bytes(o.bytes); return o.url ? b64.url(b) : b64.enc(b); }).join('\n') },
  pin: { controls: [{ key: 'len', type: 'range', label: 'Digits', min: 3, max: 12, value: 6 }, { key: 'noRepeat', type: 'check', label: 'Avoid easy patterns (1111, 1234)', value: true }, { key: 'count', type: 'num', label: 'How many', value: 10 }],
    run: o => many(o.count, () => { for (;;) { const p = many(o.len, () => rand.int(10)).join(''); if (!o.noRepeat) return p; if (/^(\d)\1+$/.test(p) || '01234567890123456789'.includes(p) || '98765432109876543210'.includes(p)) continue; return p; } }).join('\n') },
  uuid: { controls: [{ key: 'ver', type: 'seg', options: [['4', 'Version 4 (random)'], ['7', 'Version 7 (time-ordered)']], value: '4' }, { key: 'count', type: 'num', label: 'How many', value: 10 }, { key: 'upper', type: 'check', label: 'Uppercase' }, { key: 'nodash', type: 'check', label: 'No hyphens' }, { key: 'braces', type: 'check', label: 'Wrap in { }' }],
    run: o => many(o.count, () => { let u = o.ver === '7' ? uuidv7() : crypto.randomUUID(); if (o.nodash) u = u.replace(/-/g, ''); if (o.upper) u = u.toUpperCase(); return o.braces ? `{${u}}` : u; }).join('\n') },
  nanoid: { controls: [{ key: 'size', type: 'num', label: 'Length', value: 21 }, { key: 'alpha', label: 'Alphabet', value: NANO, grow: 1 }, { key: 'count', type: 'num', label: 'How many', value: 10 }],
    run: o => { const a = o.alpha || NANO; const bits = o.size * Math.log2(a.length); return { text: many(o.count, () => many(o.size, () => a[rand.int(a.length)]).join('')).join('\n'), info: `About ${bits.toFixed(0)} bits of randomness each · ` }; } },
  lorem: { controls: [{ key: 'unit', type: 'select', label: 'Generate', options: [['p', 'Paragraphs'], ['s', 'Sentences'], ['w', 'Words'], ['li', 'List items']], value: 'p' }, { key: 'count', type: 'num', label: 'How many', value: 3 }, { key: 'start', type: 'check', label: 'Start with "Lorem ipsum…"', value: true }, { key: 'html', type: 'check', label: 'Wrap in HTML tags' }],
    run: o => { const n = Math.min(o.count | 0 || 1, 500); let r;
      if (o.unit === 'w') { const w = many(n, () => rand.pick(LOREM)); if (o.start) w.splice(0, 2, 'lorem', 'ipsum'); r = w.slice(0, n).join(' '); }
      else if (o.unit === 's') r = many(n, i => loremSentence(o.start && !i)).join(' ');
      else if (o.unit === 'li') r = many(n, i => loremSentence(o.start && !i).replace(/\.$/, '')).map(x => o.html ? `<li>${x}</li>` : '- ' + x).join('\n');
      else r = many(n, i => many(3 + rand.int(4), j => loremSentence(o.start && !i && !j)).join(' ')).map(p => o.html ? `<p>${p}</p>` : p).join('\n\n');
      if (o.html && o.unit === 'li') r = `<ul>\n${r}\n</ul>`; return r; }, live: true },
  number: { controls: [{ key: 'min', type: 'num', label: 'From', value: 1 }, { key: 'max', type: 'num', label: 'To', value: 100 }, { key: 'count', type: 'num', label: 'How many', value: 1 }, { key: 'decimals', type: 'num', label: 'Decimals', value: 0 }, { key: 'unique', type: 'check', label: 'No repeats' }, { key: 'sort', type: 'check', label: 'Sort' }],
    run: o => { const lo = Math.min(o.min, o.max), hi = Math.max(o.min, o.max); const d = Math.max(0, o.decimals | 0); let list;
      if (d === 0) { const span = Math.floor(hi) - Math.ceil(lo) + 1; if (o.unique && o.count > span) throw new Error(`Only ${span} different whole numbers fit in that range.`); const set = new Set(); list = []; while (list.length < Math.min(o.count, 10000)) { const v = Math.ceil(lo) + rand.int(span); if (o.unique) { if (set.has(v)) continue; set.add(v); } list.push(v); } }
      else list = many(o.count, () => +(lo + rand.float() * (hi - lo)).toFixed(d));
      if (o.sort) list.sort((a, b) => a - b); return { text: list.join('\n'), big: o.count == 1 ? String(list[0]) : null }; } },
  color: { controls: [{ key: 'count', type: 'num', label: 'How many', value: 12 }, { key: 'mode', type: 'select', label: 'Style', options: [['any', 'Any color'], ['pastel', 'Pastel'], ['vivid', 'Vivid'], ['dark', 'Dark'], ['gray', 'Grays']], value: 'any' }],
    run: o => { const col = () => { const hh = rand.int(360); const [s, l] = { any: [rand.int(101), rand.int(101)], pastel: [60 + rand.int(30), 78 + rand.int(12)], vivid: [80 + rand.int(21), 45 + rand.int(15)], dark: [30 + rand.int(50), 12 + rand.int(18)], gray: [0, rand.int(101)] }[o.mode]; return hslHex(hh, s, l); };
      const list = many(o.count, col); return h('div', { class: 'swatches' }, list.map(c => h('div', { class: 'swatch', onclick: () => copy(c), title: 'Copy' }, h('div', { style: { background: c } }), h('span', null, c)))); } },
  name: { controls: [{ key: 'count', type: 'num', label: 'How many', value: 10 }, { key: 'kind', type: 'select', label: 'Kind', options: [['full', 'Full names'], ['first', 'First names'], ['last', 'Last names'], ['user', 'Usernames'], ['company', 'Company names']], value: 'full' }],
    run: o => many(o.count, () => ({ full: () => F.person().name, first: () => rand.pick(F.FIRST), last: () => rand.pick(F.LAST), user: () => rand.pick(F.WORDS) + '_' + rand.pick(F.WORDS) + rand.int(100), company: F.company })[o.kind]()).join('\n') },
  picker: { controls: [{ key: 'items', type: 'textarea', label: 'Items, one per line', value: 'Pizza\nSushi\nTacos\nCurry\nBurgers', rows: 6 }, { key: 'count', type: 'num', label: 'Pick how many', value: 1 }, { key: 'mode', type: 'select', label: 'Mode', options: [['pick', 'Pick winners'], ['shuffle', 'Shuffle the whole list'], ['teams', 'Split into teams']], value: 'pick' }, { key: 'teams', type: 'num', label: 'Teams', value: 2 }],
    run: o => { const items = o.items.split('\n').map(s => s.trim()).filter(Boolean); if (!items.length) throw new Error('Add some items first.'); const sh = rand.shuffle(items);
      if (o.mode === 'shuffle') return sh.join('\n'); if (o.mode === 'teams') { const n = Math.max(1, o.teams | 0); const t = Array.from({ length: n }, () => []); sh.forEach((x, i) => t[i % n].push(x)); return t.map((m, i) => `Team ${i + 1}: ${m.join(', ')}`).join('\n'); }
      const w = sh.slice(0, Math.max(1, o.count | 0)); return { text: w.join('\n'), big: w.length === 1 ? w[0] : null }; } },
  dice: { controls: [{ key: 'what', type: 'seg', options: [['dice', 'Dice'], ['coin', 'Coin']], value: 'dice' }, { key: 'n', type: 'num', label: 'How many', value: 2 }, { key: 'sides', type: 'select', label: 'Sides', options: [4, 6, 8, 10, 12, 20, 100].map(x => [x, 'd' + x]), value: 6 }],
    run: o => { const n = Math.min(Math.max(1, o.n | 0), 100);
      if (o.what === 'coin') { const r = many(n, () => rand.int(2) ? 'Heads' : 'Tails'); const hd = r.filter(x => x === 'Heads').length; return { big: n === 1 ? r[0] : `${hd} heads, ${n - hd} tails`, text: r.join(', ') }; }
      const r = many(n, () => 1 + rand.int(+o.sides)); const face = s => +o.sides === 6 ? '⚀⚁⚂⚃⚄⚅'[s - 1] : ''; return { big: r.map(x => face(x) || x).join(' ') + (n > 1 ? `  = ${r.reduce((a, b) => a + b, 0)}` : ''), text: r.join(', ') }; } },
  mock: null, // handled below
};
function hslHex(hh, s, l) { s /= 100; l /= 100; const k = n => (n + hh / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return '#' + [f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join(''); }

function mockTool(root, ctx) {
  const fmt0 = ctx.cfg.format || 'json';
  const schema = h('div', { class: 'stack' });
  const addField = (name = 'field', type = 'word') => {
    const n = input({ value: name, style: { maxWidth: '200px' } }); const t = select(Object.keys(FIELD_TYPES), type);
    const row = h('div', { class: 'row center' }, n, t, h('button', { class: 'btn small ghost', type: 'button', onclick: () => row.remove() }, 'Remove'));
    row.get = () => [n.value.trim() || 'field', t.value]; schema.append(row);
  };
  [['id', 'id'], ['name', 'fullName'], ['email', 'email'], ['city', 'city'], ['signup', 'date'], ['active', 'bool']].forEach(([a, b]) => addField(a, b));
  const st = {}; const ctl = controls([{ key: 'rows', type: 'num', label: 'Rows', value: 20 }, { key: 'format', type: 'select', label: 'Format', options: [['json', 'JSON'], ['csv', 'CSV'], ['sql', 'SQL INSERT'], ['ndjson', 'JSON lines']], value: fmt0 }, { key: 'table', label: 'SQL table name', value: 'users' }], st);
  const out = outBox(''); const msg = h('div');
  const run = () => {
    const fields = [...schema.children].map(r => r.get());
    const rows = many(st.rows, i => Object.fromEntries(fields.map(([n, t]) => [n, t === 'id' ? i + 1 : FIELD_TYPES[t]()])));
    const q = v => typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : v;
    const csvq = v => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    out.set(st.format === 'csv' ? [fields.map(f => f[0]).join(','), ...rows.map(r => fields.map(f => csvq(r[f[0]])).join(','))].join('\n')
      : st.format === 'sql' ? rows.map(r => `INSERT INTO ${st.table} (${fields.map(f => f[0]).join(', ')}) VALUES (${fields.map(f => q(r[f[0]])).join(', ')});`).join('\n')
      : st.format === 'ndjson' ? rows.map(r => JSON.stringify(r)).join('\n') : JSON.stringify(rows, null, 2));
  };
  root.append(h('h3', null, 'Fields'), schema, h('div', { class: 'row' }, btn('Add field', () => addField('field' + (schema.children.length + 1)), 'small')), ctl,
    h('div', { class: 'row' }, btn('Generate', run, 'primary'), btn('Download', () => download(out.text, 'mock-data.' + ({ json: 'json', csv: 'csv', sql: 'sql', ndjson: 'jsonl' })[st.format]), 'small')), msg, out);
  run();
}

export default function mount(root, ctx) {
  const kind = ctx.cfg.kind;
  if (kind === 'mock') return mockTool(root, ctx);
  const K = KINDS[kind]; const st = {};
  const out = outBox(''); const big = h('div', { class: 'big-out', style: { textAlign: 'center', padding: '10px' } }); const info = h('div', { class: 'row center note' }); const nodeOut = h('div'); const msg = h('div');
  const run = () => {
    msg.replaceChildren();
    try {
      const r = K.run(st);
      if (r instanceof Node) { nodeOut.replaceChildren(r); out.hidden = true; big.hidden = true; info.replaceChildren(); return; }
      const o = typeof r === 'string' ? { text: r } : r;
      out.hidden = false; out.set(o.text); big.hidden = !o.big; big.textContent = o.big || '';
      info.replaceChildren(o.info || '', o.badge ? h('span', { class: 'badge ' + o.badge[1] }, o.badge[0]) : '');
    } catch (e) { msg.replaceChildren(h('div', { class: 'err' }, e.message)); }
  };
  const ctl = controls(K.controls, st, K.live ? run : null);
  if (!K.live) ctl.addEventListener('change', run);
  root.append(ctl, h('div', { class: 'row' }, btn(kind === 'dice' ? 'Roll' : kind === 'picker' ? 'Pick' : 'Generate', run, 'primary'), btn('Copy all', () => copy(out.text), 'small'), btn('Download .txt', () => download(out.text, kind + '.txt', 'text/plain'), 'small')), msg, big, info, out, nodeOut);
  run();
}
