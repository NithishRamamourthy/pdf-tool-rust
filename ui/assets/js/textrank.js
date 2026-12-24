// Plain-language text tools that run locally: sentence splitting, a small stemmer, BM25 search and TextRank summaries.
export const STOP = new Set('a an and are as at be been but by can could did do does for from had has have he her hers him his how i if in into is it its just me more most my no not of on or our out over said she so some such than that the their them then there these they this those through to too under up us was we were what when where which while who whom why will with would you your yours also may might must shall should about after again all am any because before being below between both down during each few further here how once only other own same very s t don now ve ll re yes'.split(' '));
export const sentences = text => (String(text).replace(/\s+/g, ' ').match(/[^.!?。！？]+(?:[.!?。！？]+["'”’)]*|$)/g) || []).map(s => s.trim()).filter(s => s.length > 1);
export const stem = w => w.length < 5 ? w : w.replace(/(ational|tional)$/, 'tion').replace(/(ies|ied)$/, 'y').replace(/(ing|edly|ed|ly|ness|ment|ments|ers|er|es|s)$/, '').replace(/(.)\1$/, '$1');
export const words = s => (String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) || []);
export const terms = s => words(s).filter(w => !STOP.has(w) && (w.length > 1 || /\d/.test(w))).map(stem);

// BM25 over passages [{ text, page }]
export function index(passages) { const docs = passages.map(p => terms(p.text)); const df = new Map(); docs.forEach(d => new Set(d).forEach(t => df.set(t, (df.get(t) || 0) + 1))); const avg = docs.reduce((a, d) => a + d.length, 0) / (docs.length || 1); const N = docs.length;
  return { search(q, k = 5) { const qt = [...new Set(terms(q))]; if (!qt.length) return []; return docs.map((d, i) => { const tf = new Map(); d.forEach(t => tf.set(t, (tf.get(t) || 0) + 1)); let s = 0, hit = 0; for (const t of qt) { const f = tf.get(t) || 0; if (!f) continue; hit++; const idf = Math.log(1 + (N - df.get(t) + .5) / (df.get(t) + .5)); s += idf * f * 2.2 / (f + 1.2 * (.25 + .75 * d.length / (avg || 1))); } return { i, score: s * (1 + hit / qt.length), hit, ...passages[i] }; }).filter(r => r.score > 0).sort((a, b) => b.score - a.score).slice(0, k); }, qterms: q => [...new Set(terms(q))] }; }

// TextRank: rank sentences by how much they share with the rest of the text.
export function rank(sents) { const toks = sents.map(s => new Set(terms(s))); const n = sents.length; if (!n) return []; const df = new Map(); toks.forEach(t => t.forEach(w => df.set(w, (df.get(w) || 0) + 1)));
  const idf = w => Math.log(1 + n / (df.get(w) || 1)); const W = Array.from({ length: n }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { let s = 0; for (const w of toks[i]) if (toks[j].has(w)) s += idf(w); if (s) { s /= Math.log(2 + toks[i].size) + Math.log(2 + toks[j].size); W[i][j] = W[j][i] = s; } }
  const out = W.map(r => r.reduce((a, b) => a + b, 0)); let sc = new Float32Array(n).fill(1);
  for (let it = 0; it < 40; it++) { const nx = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) if (W[j][i] && out[j]) s += W[j][i] / out[j] * sc[j]; nx[i] = .15 + .85 * s; } sc = nx; }
  return sents.map((s, i) => ({ s, i, score: sc[i] * Math.min(1, toks[i].size / 6) * (toks[i].size > 45 ? .6 : 1) })); }
export function topTerms(text, k = 10) { const ws = words(text).filter(w => !STOP.has(w) && w.length > 3 && !/^\d+$/.test(w)); const m = new Map(); for (const w of ws) m.set(w, (m.get(w) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(x => x[0]); }
