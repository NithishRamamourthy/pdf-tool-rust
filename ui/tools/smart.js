// Smart tools that run on this device (cfg.mode): chat (ask questions, answers quoted from the pages),
// summary (TextRank summaries), audio (read aloud with the system voices, or save a WAV file).
import { h, btn, download, toast, spinner, err, lib, progressBar, copy, escapeHTML, BASE } from '../assets/js/ui.js';
import { controls } from './_controls.js';
import { openJs, parseRanges, pdfZone, pdfInfoLine, encNote, saveLib } from '../assets/js/pdfkit.js';
import { readPage, paragraphs } from '../assets/js/pdftext.js';
import { sentences, index, rank, terms, stem, topTerms, words } from '../assets/js/textrank.js';
import { htmlToPdf } from '../assets/js/htmlpdf.js';

// The PDF's text as paragraphs with page numbers and heading levels.
async function readDoc(item, idx, onPage) { const js = await openJs(item.bytes); const pages = idx ? parseRanges(idx, js.numPages) : [...Array(js.numPages).keys()]; const paras = [];
  for (const [k, n] of pages.entries()) { onPage?.(k, pages.length); const pg = await readPage(js, n + 1, { images: false }); for (const p of paragraphs(pg.lines)) if (p.text.trim()) paras.push({ page: n + 1, text: p.text.trim(), level: p.level }); }
  const meta = (await js.getMetadata().catch(() => null))?.info || {}; return { js, paras, meta, numPages: js.numPages }; }
function passagesOf(paras) { const out = []; let cur = null;
  for (const p of paras) { const n = words(p.text).length; if (p.level) { cur = null; out.push({ page: p.page, text: p.text, head: true }); continue; }
    if (n > 140) { let buf = ''; for (const s of sentences(p.text)) { if (words(buf + s).length > 110 && buf) { out.push({ page: p.page, text: buf.trim() }); buf = ''; } buf += s + ' '; } if (buf.trim()) out.push({ page: p.page, text: buf.trim() }); cur = null; continue; }
    if (cur && cur.page === p.page && words(cur.text).length + n < 90) cur.text += ' ' + p.text; else { cur = { page: p.page, text: p.text }; out.push(cur); } }
  // give each passage the heading above it, which helps questions that name a section
  let head = ''; for (const p of out) { if (p.head) head = p.text; else p.section = head; } return out; }
const mark = (text, qt) => { const set = new Set(qt); return escapeHTML(text).replace(/[\p{L}\p{N}]+/gu, w => set.has(stem(w.toLowerCase())) ? `<mark>${w}</mark>` : w); };

/* ---------- Chat ---------- */
function chatMode(root, ctx) { let doc = null, ix = null, passages = []; let item = null; const info = h('div'); const log = h('div', { class: 'chat', 'aria-live': 'polite' }); const sugg = h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } });
  const q = h('textarea', { rows: 2, placeholder: 'Ask about this PDF, e.g. "What is the total due?"', onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } } }); q.style.flex = '1';
  const say = (who, html) => { const m = h('div', { class: 'msg ' + who }); m.innerHTML = html; log.append(m); log.scrollTop = log.scrollHeight; m.scrollIntoView({ block: 'nearest' }); return m; };
  const zone = pdfZone({ onLoad: async r => { item = r; info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); log.replaceChildren(); sugg.replaceChildren(); if (r.encrypted) return; const wait = say('bot', 'Reading the PDF…');
    try { doc = await readDoc(r, null, (k, n) => wait.textContent = `Reading page ${k + 1} of ${n}…`); passages = passagesOf(doc.paras); ix = index(passages.filter(p => !p.head));
      if (!passages.length) { wait.innerHTML = 'This PDF has no text I can read. If it is a scan, run <b>OCR (Searchable PDF)</b> on it first, then ask again.'; return; }
      const heads = doc.paras.filter(p => p.level).map(p => p.text).slice(0, 4); wait.innerHTML = `I've read ${doc.numPages} page${doc.numPages === 1 ? '' : 's'}. Ask me anything about it and I'll answer with quotes from the pages, so you can check them.`;
      for (const s of ['What is this document about?', ...heads.map(x => `What does it say about ${x.replace(/[.:]$/, '').toLowerCase()}?`), 'Who wrote it?']) sugg.append(btn(s, () => { q.value = s; ask(); }, 'small ghost')); } catch (e) { wait.replaceWith(err(e)); } } });
  function ask() { const text = q.value.trim(); if (!text) return; if (!ix) return toast('Add a PDF first.', 'bad'); say('me', escapeHTML(text)); q.value = ''; say('bot', answer(text)); }
  function answer(text) { const t = text.toLowerCase();
    if (/how many pages|page count|number of pages/.test(t)) return `It has <b>${doc.numPages}</b> page${doc.numPages === 1 ? '' : 's'}.`;
    if (/\b(who wrote|author|written by)\b/.test(t)) return doc.meta.Author ? `The file names <b>${escapeHTML(doc.meta.Author)}</b> as the author.` : 'The file does not name an author.' + (doc.paras[0] ? ` It opens with “${escapeHTML(doc.paras[0].text.slice(0, 120))}” on page ${doc.paras[0].page}.` : '');
    if (/what is (this|the) (document|pdf|file) about|summar|overview|main point|tl;?dr/.test(t)) { const all = doc.paras.filter(p => !p.level); const rs = rank(all.flatMap(p => sentences(p.text).map(s => ({ s, page: p.page }))).map(x => x.s)); const flat = all.flatMap(p => sentences(p.text).map(s => ({ s, page: p.page })));
      const top = rs.sort((a, b) => b.score - a.score).slice(0, 3).sort((a, b) => a.i - b.i); const title = doc.meta.Title || doc.paras.find(p => p.level)?.text; return (title ? `It is titled <b>${escapeHTML(title)}</b>. ` : '') + 'The key points:<ul>' + top.map(r => `<li>${escapeHTML(r.s)} <span class="src">p. ${flat[r.i]?.page}</span></li>`).join('') + '</ul>'; }
    const hits = ix.search(text, 4); const qt = ix.qterms(text);
    if (!hits.length) return 'I could not find that in this PDF. Try other words, or a word you expect to see on the page.';
    const cands = hits.slice(0, 3).flatMap((hh, r) => sentences(hh.text).map((s, k) => { const st = new Set(terms(s)); const m = qt.filter(x => st.has(x)).length; return { s, page: hh.page, score: m * 2 + hh.score / (r + 1) + (/\d/.test(s) && /how much|how many|when|total|price|cost|date|amount|number|due/.test(t) ? 1.5 : 0) - k * .05, m }; })).filter(c => c.m).sort((a, b) => b.score - a.score);
    const best = cands.slice(0, 2); if (!best.length) best.push({ s: hits[0].text, page: hits[0].page });
    const more = hits.filter(hh => !best.some(b => hh.text.includes(b.s))).slice(0, 3);
    return best.map(b => `<blockquote>${mark(b.s, qt)}</blockquote><span class="src">Page ${b.page}</span>`).join('') + (more.length ? `<details><summary>Also mentioned on page${more.length > 1 ? 's' : ''} ${[...new Set(more.map(m => m.page))].join(', ')}</summary>${more.map(m => `<p>${mark(m.text.slice(0, 400), qt)}${m.text.length > 400 ? '…' : ''} <span class="src">p. ${m.page}</span></p>`).join('')}</details>` : ''); }
  root.append(zone, info, log, sugg, h('div', { class: 'row', style: { alignItems: 'stretch' } }, q, btn('Ask', ask, 'primary')), h('div', { class: 'note' }, 'Answers come from the PDF itself: Foliobench finds the passages that best match your question and quotes them with their page numbers. Nothing is sent anywhere, and no AI service is used.'), btn('Save this chat (.txt)', () => download(new Blob([[...log.children].map(m => (m.classList.contains('me') ? 'You: ' : 'Foliobench: ') + m.innerText).join('\n\n')], { type: 'text/plain' }), (item?.name || 'pdf') + '-chat.txt'), 'small ghost'));
  if (ctx.files?.length) zone.take(ctx.files); }

/* ---------- Summary ---------- */
export function summarize(paras, style, length) { const body = paras.filter(p => !p.level); const flat = body.flatMap(p => sentences(p.text).filter(s => words(s).length >= 4).map(s => ({ s, page: p.page }))); if (!flat.length) return { text: '', html: '' };
  const n = { short: [4, 1, 2], medium: [7, 2, 3], long: [12, 3, 5] }[length]; const r = rank(flat.map(f => f.s));
  if (style === 'quick') { const top = [...r].sort((a, b) => b.score - a.score).slice(0, n[2]).sort((a, b) => a.i - b.i).map(x => x.s); return { text: top.join(' '), html: `<p>${escapeHTML(top.join(' '))}</p>` }; }
  if (style === 'bullets') { const top = [...r].sort((a, b) => b.score - a.score).slice(0, n[0]).sort((a, b) => a.i - b.i); return { text: top.map(x => '• ' + x.s + ` (p. ${flat[x.i].page})`).join('\n'), html: '<ul>' + top.map(x => `<li>${escapeHTML(x.s)} <span class="src">p. ${flat[x.i].page}</span></li>`).join('') + '</ul>' }; }
  // detailed: an outline under each heading
  const secs = []; let cur = { title: 'Introduction', items: [] }; secs.push(cur); let k = 0; const score = new Map(r.map(x => [x.i, x.score]));
  for (const p of paras) { if (p.level && p.level <= 2) { cur = { title: p.text, items: [], page: p.page }; secs.push(cur); continue; } if (p.level) continue; for (const s of sentences(p.text).filter(s => words(s).length >= 4)) { cur.items.push({ s, i: k, page: p.page }); k++; } }
  const used = secs.filter(s => s.items.length); const text = [], html = [];
  for (const s of used) { const top = [...s.items].sort((a, b) => score.get(b.i) - score.get(a.i)).slice(0, n[1]).sort((a, b) => a.i - b.i); text.push(s.title + '\n' + top.map(x => '  • ' + x.s).join('\n')); html.push(`<h3>${escapeHTML(s.title)}</h3><ul>${top.map(x => `<li>${escapeHTML(x.s)} <span class="src">p. ${x.page}</span></li>`).join('')}</ul>`); }
  return { text: text.join('\n\n'), html: html.join('') }; }
function summaryMode(root, ctx) { const s = {}; let item = null; const info = h('div'); const out = h('div', { class: 'node-out' }); let last = null;
  const ctl = controls([{ key: 'style', type: 'seg', label: 'Style', options: [['bullets', 'Key bullets'], ['detailed', 'Detailed outline'], ['quick', 'Quick paragraph']], value: 'bullets' }, { key: 'length', type: 'select', label: 'Length', options: [['short', 'Short'], ['medium', 'Medium'], ['long', 'Long']], value: 'medium' }, { key: 'range', label: 'Pages', value: 'all', width: '150px' }], s, () => item && go());
  const zone = pdfZone({ onLoad: r => { item = r; info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); if (!r.encrypted) go(); } });
  let cache = null; async function go() { out.replaceChildren(spinner('Reading…')); try { if (!cache || cache.key !== item.file.name + s.range) cache = { key: item.file.name + s.range, doc: await readDoc(item, s.range) }; const d = cache.doc; const all = d.paras.map(p => p.text).join(' ');
      if (!all.trim()) { out.replaceChildren(err('This PDF has no text to summarise. If it is a scan, run OCR (Searchable PDF) first.')); return; } const sm = summarize(d.paras, s.style, s.length); const wc = words(all).length; last = { ...sm, title: d.meta.Title || item.name };
      const body = h('div'); body.innerHTML = sm.html; out.replaceChildren(h('div', { class: 'stat-grid' }, ...[['Words', wc.toLocaleString()], ['Reading time', Math.max(1, Math.round(wc / 230)) + ' min'], ['Summary', words(sm.text).length + ' words']].map(([k, v]) => h('div', { class: 'stat' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v)))),
        h('div', { class: 'note' }, 'Main topics: ' + topTerms(all, 8).join(', ')), body, h('div', { class: 'row' }, btn('Copy', () => copy(sm.text), 'small'), btn('Download .txt', () => download(new Blob([sm.text], { type: 'text/plain' }), item.name + '-summary.txt'), 'small'), btn('Download PDF', async () => { const doc = await htmlToPdf(`<h1>Summary of ${escapeHTML(last.title)}</h1>` + sm.html.replace(/<span class="src">(.*?)<\/span>/g, '($1)'), { size: 'A4', margin: 20, fontSize: 11, family: 'serif', pageNumbers: true }); download(await saveLib(doc), item.name + '-summary.pdf'); }, 'small')));
    } catch (e) { console.error(e); out.replaceChildren(err(e)); } }
  root.append(zone, info, ctl, out, h('div', { class: 'note' }, 'The summary is made from the PDF\'s own sentences, picked by how central each one is to the whole text. It runs on this device.')); if (ctx.files?.length) zone.take(ctx.files); }

/* ---------- Audio ---------- */
function wav(chunks, rate) { const len = chunks.reduce((a, c) => a + c.length, 0); const b = new ArrayBuffer(44 + len * 2); const v = new DataView(b); const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, len * 2, true);
  let o = 44; for (const c of chunks) for (let i = 0; i < c.length; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, c[i])) * 32767, true); return new Blob([b], { type: 'audio/wav' }); }
function audioMode(root, ctx) { const s = {}; let item = null, doc = null; const info = h('div'); const view = h('div', { class: 'read-view', style: { maxHeight: '420px', overflow: 'auto', padding: '12px', border: '1px solid var(--line)', borderRadius: 'var(--r)', background: 'var(--card)' } }); const msg = h('div', { class: 'note' }); const bar = progressBar(); bar.style.display = 'none';
  const synth = window.speechSynthesis; const voiceSel = h('select'); let spans = [], at = 0, playing = false, paused = false;
  const loadVoices = () => { const vs = synth ? synth.getVoices() : []; voiceSel.replaceChildren(...vs.map((v, i) => h('option', { value: i }, `${v.name} (${v.lang})${v.localService ? '' : ' · online'}`))); const def = vs.findIndex(v => v.default && /^en/i.test(v.lang)); if (def >= 0) voiceSel.value = def; else { const en = vs.findIndex(v => /^en/i.test(v.lang)); if (en >= 0) voiceSel.value = en; } if (!vs.length) voiceSel.append(h('option', { value: '' }, 'System voice')); };
  if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }
  const ctl = controls([{ key: 'rate', type: 'range', label: 'Speed', min: .5, max: 2, step: .1, value: 1, unit: '×' }, { key: 'pitch', type: 'range', label: 'Pitch', min: .5, max: 1.5, step: .1, value: 1 }, { key: 'range', label: 'Pages', value: 'all', width: '150px' }], s);
  const zone = pdfZone({ onLoad: async r => { item = r; stop(); info.replaceChildren(pdfInfoLine(r), r.encrypted ? encNote() : ''); if (r.encrypted) return; view.replaceChildren(spinner('Reading the text…'));
    try { doc = await readDoc(r, s.range); spans = []; view.replaceChildren(); let pg = 0; for (const p of doc.paras) { if (p.page !== pg) { pg = p.page; view.append(h('div', { class: 'note', style: { margin: '10px 0 4px' } }, `Page ${pg}`)); } const el = h(p.level ? 'h3' : 'p', { style: { margin: '4px 0', cursor: 'pointer' } }); for (const sn of sentences(p.text)) { const sp = h('span', { onclick: () => { at = spans.indexOf(sp); playFrom(at); } }, sn + ' '); spans.push(sp); el.append(sp); } view.append(el); }
      if (!spans.length) view.replaceChildren(err('This PDF has no text to read. If it is a scan, run OCR (Searchable PDF) first.')); else msg.textContent = `${spans.length} sentences. Press Play, or click a sentence to start there.`; } catch (e) { view.replaceChildren(err(e)); } } });
  function speak(i) { if (i >= spans.length) { stop(); msg.textContent = 'Finished.'; return; } at = i; spans.forEach(x => x.classList.remove('mark-hit')); spans[i].classList.add('mark-hit'); spans[i].scrollIntoView({ block: 'nearest' });
    const u = new SpeechSynthesisUtterance(spans[i].textContent); const v = synth.getVoices()[+voiceSel.value]; if (v) { u.voice = v; u.lang = v.lang; } u.rate = +s.rate || 1; u.pitch = +s.pitch || 1; u.onend = () => { if (playing && !paused) speak(at + 1); }; u.onerror = e => { if (e.error !== 'interrupted' && e.error !== 'canceled') msg.textContent = 'The voice stopped: ' + e.error; }; synth.speak(u); }
  function playFrom(i) { if (!synth) return toast('This browser has no read-aloud voices.', 'bad'); if (!spans.length) return toast('Add a PDF with text first.', 'bad'); synth.cancel(); playing = true; paused = false; speak(i); }
  function stop() { playing = false; paused = false; synth?.cancel(); spans.forEach(x => x.classList.remove('mark-hit')); }
  const pauseBtn = btn('Pause', () => { if (!playing) return; if (paused) { paused = false; synth.resume(); pauseBtn.textContent = 'Pause'; } else { paused = true; synth.pause(); pauseBtn.textContent = 'Resume'; } });
  async function saveWav() { if (!spans.length) return toast('Add a PDF with text first.', 'bad'); stop(); bar.style.display = ''; bar.set(0);
    try { msg.textContent = 'Loading the voice model. The first time, about 30 MB downloads from Hugging Face; after that it is kept in this browser.'; const T = await lib.transformers(); T.env.allowLocalModels = false; T.env.backends.onnx.wasm.wasmPaths = BASE + 'vendor/transformers/'; T.env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
      const tts = await T.pipeline('text-to-speech', 'Xenova/mms-tts-eng', { dtype: 'q8', progress_callback: p => { if (p.status === 'progress' && p.total) bar.set(p.loaded / p.total * .3); } }); const chunks = []; let rate = 16000; const gap = n => new Float32Array(Math.round(rate * n));
      for (let i = 0; i < spans.length; i++) { msg.textContent = `Making audio: sentence ${i + 1} of ${spans.length}…`; const t = spans[i].textContent.trim(); if (!t) continue; const o = await tts(t.slice(0, 600)); rate = o.sampling_rate; chunks.push(o.audio, gap(.35)); bar.set(.3 + .7 * (i + 1) / spans.length); }
      download(wav(chunks, rate), item.name + '.wav'); msg.textContent = 'Saved the audio as a WAV file.'; } catch (e) { console.error(e); msg.replaceChildren(err('The voice model could not be loaded (' + (e.message || e) + '). Saving audio needs an internet connection the first time.')); } bar.style.display = 'none'; }
  root.append(zone, info, h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Voice'), voiceSel)), ctl, h('div', { class: 'row' }, btn('Play', () => playFrom(at), 'primary'), pauseBtn, btn('Stop', () => { stop(); at = 0; msg.textContent = ''; }), btn('Save as audio (WAV)', saveWav)), bar, msg, view,
    h('div', { class: 'note' }, 'Play uses the voices built into your device and works offline. Saving a WAV file uses an English voice model that downloads once from Hugging Face.'));
  if (ctx.files?.length) zone.take(ctx.files); }

export default function mount(root, ctx) { const m = ctx.cfg.mode; if (m === 'chat') return chatMode(root, ctx); if (m === 'summary') return summaryMode(root, ctx); return audioMode(root, ctx); }
