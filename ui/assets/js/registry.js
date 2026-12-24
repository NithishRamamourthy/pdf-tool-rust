// The tool registry. Each defs/*.js file exports an array of tool entries:
// { id, name, desc, mod, cfg?, cat?, also?: [catIds], kw?: 'search words', accepts?: 'image/*,.pdf', multi?: bool, prio?: number, sym?: 'Ab', note?, group?, alias?: [ids], net?: true (needs a network by nature) }
// `mod` is a file in /tools (without .js). The module's default export is mount(root, { tool, cfg, files }).
import images from '../../defs/images.js';
import pdf from '../../defs/pdf.js';
import data from '../../defs/data.js';
import dev from '../../defs/dev.js';
import text from '../../defs/text.js';
import design from '../../defs/design.js';
import files from '../../defs/files.js';
import util from '../../defs/util.js';
import biz from '../../defs/biz.js';
import social from '../../defs/social.js';
import security from '../../defs/security.js';
import media from '../../defs/media.js';

// Headings inside the PDF category (a tool's `group`).
export const GROUPS = { pdf: [['essentials', 'Everyday'], ['edit', 'Edit and organize'], ['convert', 'Convert and scan'], ['secure', 'Security and privacy'], ['smart', 'Ask, compare and repair'], ['inspect', 'View and inspect']] };
export const CATS = [
  { id: 'image', name: 'Images', sym: 'Im', desc: 'Convert, compress, resize, crop, filter and mock up images.' },
  { id: 'pdf', name: 'PDF', sym: 'Pd', desc: 'Merge, split, reorder, sign, convert and inspect PDF files.' },
  { id: 'media', name: 'Media', sym: 'Av', desc: 'Trim, convert and record audio and video, and make GIFs.' },
  { id: 'data', name: 'Data', sym: 'Da', desc: 'Work with CSV, JSON and YAML: view, clean, chart and convert.' },
  { id: 'dev', name: 'Developer', sym: 'Dv', desc: 'Encoders, formatters, generators and references for code work.' },
  { id: 'text', name: 'Text', sym: 'Tx', desc: 'Count, clean, convert and style text and Markdown.' },
  { id: 'design', name: 'Design', sym: 'Ds', desc: 'Colors, gradients, shadows, CSS generators and SVG tools.' },
  { id: 'files', name: 'Files', sym: 'Fi', desc: 'Zip, unzip, inspect, hash, compare and encrypt files.' },
  { id: 'security', name: 'Security', sym: 'Sc', desc: 'Passwords, keys, hashes, encryption and metadata removal.' },
  { id: 'util', name: 'Utilities', sym: 'Ut', desc: 'Calculators, converters, timers, QR codes and generators.' },
  { id: 'biz', name: 'Business', sym: 'Bz', desc: 'Invoices, receipts, quotes and business calculators.' },
  { id: 'social', name: 'Social', sym: 'So', desc: 'Social images, post formatting and fancy text.' },
];

const all = [images, pdf, media, data, dev, text, design, files, security, util, biz, social].flat();
const seen = new Set();
export const TOOLS = [];
const shares = []; // { share: 'tool-id', also: ['cat'] } lists an existing tool in more categories
for (const t of all) {
  if (t.share) { shares.push(t); continue; }
  if (seen.has(t.id)) { console.warn('Duplicate tool id', t.id); continue; }
  seen.add(t.id);
  t.sym = t.sym || autoSym(t.name);
  TOOLS.push(t);
}
const index = new Map(TOOLS.map(t => [t.id, t]));
for (const t of TOOLS) for (const a of t.alias || []) index.set(a, t); // older ids open the same tool
for (const sh of shares) { const t = index.get(sh.share); if (!t) { console.warn('Shared tool not found', sh.share); continue; } t.also = [...new Set([...(t.also || []), ...sh.also])].filter(c => c !== t.cat); }
export const byId = id => index.get(id);
const perCat = new Map(CATS.map(c => [c.id, []]));
for (const t of TOOLS) {
  if (!perCat.has(t.cat)) throw new Error('Unknown category for ' + t.id + ': ' + t.cat);
  for (const c of [t.cat, ...(t.also || [])]) perCat.get(c)?.push(t);
}
for (const [c, list] of perCat) list.forEach((t, i) => { if (t.cat === c) t.n = i + 1; });
export const toolsIn = id => perCat.get(id) || [];

function autoSym(name) {
  const words = name.replace(/[^A-Za-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !/^(to|and|the|of|a|from|in|by|for|pdf|image|images)$/i.test(w));
  const w = words.length ? words : name.split(/\s+/);
  const s = w.length > 1 ? w[0][0] + w[1][0].toLowerCase() : (w[0] || '??').slice(0, 2);
  return s[0].toUpperCase() + (s[1] || '').toLowerCase();
}
