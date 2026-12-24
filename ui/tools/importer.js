// Make PDFs (cfg.mode): create (rich-text editor), ebook (EPUB, MOBI, AZW3), tiff (single or multi-page TIFF).
import { h, btn, toast, lib, fileZone, fileRow, baseName, readDataURL, toBlob, makeCanvas } from '../assets/js/ui.js';
import { call } from '../assets/js/native.js';
import { controls } from './_controls.js';
import { SIZE_OPTS } from '../assets/js/pdfkit.js';
import { working, failed, toPdf } from '../assets/js/docsnative.js';
import { showResult } from './pdfmake.js';
import { store } from '../assets/js/store.js';

const docSpec = (o = {}) => [{ key: 'size', type: 'select', label: 'Page size', options: SIZE_OPTS, value: o.size || 'A4' }, { key: 'landscape', type: 'check', label: 'Landscape', value: false }, { key: 'margin', type: 'num', label: 'Margin (mm)', value: o.margin ?? 20, width: '110px' }, { key: 'fontSize', type: 'num', label: 'Text size (pt)', value: o.fontSize || 11, width: '110px' }, { key: 'family', type: 'select', label: 'Font', options: [['serif', 'Serif'], ['sans', 'Sans'], ['mono', 'Monospace']], value: o.family || 'sans' }, { key: 'pageNumbers', type: 'check', label: 'Page numbers', value: true }];

/* ---------- Create PDF: a small word processor ---------- */
function createMode(root) { const s = {}; const out = h('div'); const KEY = 'fb.create.draft';
  const ed = h('div', { class: 'rte', contenteditable: 'true', spellcheck: 'true', 'aria-label': 'Document' }); ed.innerHTML = store.get(KEY, '') || '<h1>Untitled document</h1><p>Start writing here. Use the buttons above for headings, lists, tables and pictures.</p>';
  const cmd = (c, v) => { ed.focus(); document.execCommand(c, false, v); save(); };
  const save = () => store.set(KEY, ed.innerHTML); ed.addEventListener('input', save);
  const block = tag => cmd('formatBlock', tag);
  const pic = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { const f = pic.files[0]; if (!f) return; const url = await readDataURL(f); cmd('insertHTML', `<img src="${url}" alt="" style="max-width:100%">`); pic.value = ''; } });
  const table = () => { const r = Math.max(1, Math.min(30, +prompt('How many rows?', '3') || 3)), c = Math.max(1, Math.min(10, +prompt('How many columns?', '3') || 3)); let html = '<table><thead><tr>' + Array.from({ length: c }, (_, i) => `<th>Heading ${i + 1}</th>`).join('') + '</tr></thead><tbody>'; for (let i = 1; i < r; i++) html += '<tr>' + Array.from({ length: c }, () => '<td>&nbsp;</td>').join('') + '</tr>'; cmd('insertHTML', html + '</tbody></table><p></p>'); };
  const B = (label, title, fn) => h('button', { type: 'button', class: 'btn small ghost', title, onmousedown: e => e.preventDefault(), onclick: fn }, label);
  const bar = h('div', { class: 'rte-bar' }, B('B', 'Bold (Ctrl B)', () => cmd('bold')), B('I', 'Italic (Ctrl I)', () => cmd('italic')), B('U', 'Underline (Ctrl U)', () => cmd('underline')), B('S', 'Strike through', () => cmd('strikeThrough')), B('H1', 'Title', () => block('h1')), B('H2', 'Heading', () => block('h2')), B('H3', 'Small heading', () => block('h3')), B('¶', 'Normal text', () => block('p')), B('• List', 'Bulleted list', () => cmd('insertUnorderedList')), B('1. List', 'Numbered list', () => cmd('insertOrderedList')), B('❝', 'Quote', () => block('blockquote')), B('{ }', 'Code', () => block('pre')), B('⟵', 'Align left', () => cmd('justifyLeft')), B('↔', 'Centre', () => cmd('justifyCenter')), B('⟶', 'Align right', () => cmd('justifyRight')), B('Link', 'Add a link', () => { const u = prompt('Link address (https://…)'); if (u && /^(https?:|mailto:)/i.test(u)) cmd('createLink', u); }), B('Table', 'Insert a table', table), B('Picture', 'Insert a picture', () => pic.click()), B('―', 'Divider line', () => cmd('insertHorizontalRule')), B('Clear', 'Remove formatting', () => cmd('removeFormat')), pic);
  const ctl = controls([{ key: 'title', label: 'File name', value: 'document', width: '200px' }, ...docSpec({ family: 'serif' })], s);
  const run = async () => { try { const title = ed.querySelector('h1')?.textContent.trim() || s.title || 'Document'; const r = await working(out, 'Laying out the pages…', job => toPdf('html', ed.innerHTML, { ...s, title }, job)); await showResult(out, r.blob, (s.title || 'document').replace(/[\\/:*?"<>|]+/g, '-') + '.pdf'); } catch (e) { failed(out, e); } };
  root.append(bar, ed, h('div', { class: 'note' }, 'Your draft is kept on this computer while you write.'), ctl, h('div', { class: 'row' }, btn('Save as PDF', run, 'primary'), btn('Start over', () => { if (confirm('Clear the document?')) { ed.innerHTML = '<h1>Untitled document</h1><p></p>'; save(); } }, 'ghost')), out); }

/* ---------- e-books ---------- */
function ebookMode(root, ctx) { const s = {}; let file = null; const info = h('div'); const out = h('div');
  const zone = fileZone({ accept: '.epub,.mobi,.azw3,.azw,.prc', label: 'Choose an e-book', sub: 'EPUB, MOBI, AZW or AZW3, without DRM.', onFiles: ([f]) => { file = f; info.replaceChildren(fileRow(f)); } });
  const ctl = controls([...docSpec({ family: 'serif', size: 'A5', margin: 14, fontSize: 10.5 }), { key: 'cover', type: 'check', label: 'Include the cover', value: true }], s);
  const run = async () => { if (!file) return toast('Add an e-book first.', 'bad'); try { const r = await working(out, 'Reading the book…', job => toPdf('ebook', file, s, job)); await showResult(out, r.blob, (r.meta.title || baseName(file.name)).replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) + '.pdf'); } catch (e) { failed(out, e); } };
  root.append(zone, info, ctl, h('div', { class: 'row' }, btn('Make PDF', run, 'primary')), out); if (ctx.files?.length) zone.take(ctx.files); }

/* ---------- TIFF to PDF ---------- */
function tiffMode(root, ctx) { const s = {}; let files = []; const list = h('div'); const out = h('div');
  const zone = fileZone({ accept: '.tif,.tiff,image/tiff', multiple: true, label: 'Choose TIFF files', sub: 'Every page of every file becomes a PDF page, in order.', onFiles: fs => { files.push(...fs); list.replaceChildren(...files.map(f => fileRow(f))); } });
  const ctl = controls([{ key: 'size', type: 'select', label: 'Page size', options: [['fit', 'Same as the image'], ...SIZE_OPTS], value: 'fit' }, { key: 'margin', type: 'num', label: 'Margin (mm)', value: 0, width: '110px' }, { key: 'enc', type: 'select', label: 'Store pictures as', options: [['auto', 'Automatic'], ['png', 'Lossless (PNG)'], ['jpeg', 'Smaller (JPG)']], value: 'auto' }], s);
  // Rare kinds of TIFF the engine can't decode are decoded here with UTIF and handed over as pictures.
  const drawn = async job => { const U = await lib.utif(); const inputs = [], scales = []; for (const f of files) { const buf = await f.arrayBuffer(); const ifds = U.decode(buf).filter(d => d.t256); if (!ifds.length) throw new Error(`${f.name} has no pictures in it.`); for (const ifd of ifds) { job.check(); U.decodeImage(buf, ifd); const w = ifd.width, hh = ifd.height; if (!w || !hh || !ifd.data?.length) throw new Error(`${f.name} is stored in a way that can't be read here. Open it in a picture program and save it as PNG first.`); const px = U.toRGBA8(ifd); const [c, x] = makeCanvas(w, hh); x.putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, w * hh * 4), w, hh), 0, 0); const res = ifd.t282 ? ifd.t282[0] / (ifd.t282[1] || 1) : 0; const dpi = res ? (ifd.t296?.[0] === 3 ? res * 2.54 : res) : 72; inputs.push({ name: f.name, data: await toBlob(c, 'image/png') }); scales.push(72 / dpi); } } return call('docs.images_to_pdf', { ...s, scales }, inputs, job); };
  const run = async () => { if (!files.length) return toast('Add a TIFF file first.', 'bad'); try { const r = await working(out, 'Reading the TIFF pages…', async job => { try { return await call('docs.tiff_to_pdf', s, files, job); } catch (e) { if (e.code !== 'undecodable') throw e; return drawn(job); } }); await showResult(out, r.files[0].blob, (files.length === 1 ? baseName(files[0].name) : 'tiff-pages') + '.pdf'); } catch (e) { failed(out, e); } };
  root.append(zone, list, ctl, h('div', { class: 'row' }, btn('Make PDF', run, 'primary')), out); if (ctx.files?.length) zone.take(ctx.files); }

export default function mount(root, ctx) { const m = ctx.cfg.mode; if (m === 'create') return createMode(root, ctx); if (m === 'ebook') return ebookMode(root, ctx); return tiffMode(root, ctx); }
