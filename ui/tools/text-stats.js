// Family: live text statistics. cfg.focus picks which numbers lead.
import { h, textarea, field, statGrid, table, fmtNum, debounce, fileZone, btn } from '../assets/js/ui.js';
import { textStats, fmtMin } from '../assets/js/textlib.js';

export default function mount(root, ctx) {
  const focus = ctx.cfg.focus || 'all';
  const inp = textarea({ placeholder: 'Paste or type your text…' }); inp.style.minHeight = '240px';
  const out = h('div', { class: 'stack' });
  const limits = h('select', null, [['', 'No limit'], [280, 'X post (280)'], [500, 'Threads / Mastodon (500)'], [2200, 'Instagram caption (2,200)'], [3000, 'LinkedIn post (3,000)'], [160, 'SMS (160)'], [60, 'Page title (60)'], [160 + 0.1, 'Meta description (160)']].map(([v, l]) => h('option', { value: v }, l)));
  const draw = () => {
    const t = inp.value, s = textStats(t);
    const lines = t ? t.split('\n') : [];
    const blocks = {
      words: [['Words', fmtNum(s.words, 0)], ['Characters', fmtNum(s.chars, 0)], ['Sentences', fmtNum(s.sentences, 0)], ['Reading time', fmtMin(s.readMin)]],
      chars: [['Characters', fmtNum(s.chars, 0)], ['Without spaces', fmtNum(s.charsNoSpaces, 0)], ['Letters', fmtNum(s.letters, 0)], ['Bytes (UTF-8)', fmtNum(s.bytes, 0)], ['Words', fmtNum(s.words, 0)], ['Lines', fmtNum(s.lines, 0)]],
      reading: [['Reading time', fmtMin(s.readMin)], ['Speaking time', fmtMin(s.speakMin)], ['Words', fmtNum(s.words, 0)], ['At 300 wpm (fast)', fmtMin(s.words / 300)]],
      sentences: [['Sentences', fmtNum(s.sentences, 0)], ['Avg words per sentence', fmtNum(s.avgSentence, 1)], ['Words', fmtNum(s.words, 0)]],
      paragraphs: [['Paragraphs', fmtNum(s.paragraphs, 0)], ['Avg words per paragraph', fmtNum(s.paragraphs ? s.words / s.paragraphs : 0, 1)], ['Sentences', fmtNum(s.sentences, 0)]],
      lines: [['Lines', fmtNum(s.lines, 0)], ['Non-empty lines', fmtNum(lines.filter(l => l.trim()).length, 0)], ['Empty lines', fmtNum(lines.filter(l => !l.trim()).length, 0)], ['Longest line', fmtNum(Math.max(0, ...lines.map(l => l.length)), 0) + ' chars']],
    };
    const all = [['Words', fmtNum(s.words, 0)], ['Characters', fmtNum(s.chars, 0)], ['No spaces', fmtNum(s.charsNoSpaces, 0)], ['Sentences', fmtNum(s.sentences, 0)], ['Paragraphs', fmtNum(s.paragraphs, 0)], ['Lines', fmtNum(s.lines, 0)],
      ['Unique words', fmtNum(s.unique, 0)], ['Syllables', fmtNum(s.syllables, 0)], ['Avg word length', fmtNum(s.avgWord, 1)], ['Avg sentence', fmtNum(s.avgSentence, 1) + ' words'], ['Reading time', fmtMin(s.readMin)], ['Speaking time', fmtMin(s.speakMin)],
      ['Flesch reading ease', fmtNum(s.flesch, 0)], ['Grade level', fmtNum(Math.max(0, s.grade), 1)], ['Bytes (UTF-8)', fmtNum(s.bytes, 0)]];
    const lead = blocks[focus] || all;
    const kids = [statGrid(lead)];
    const lim = parseFloat(limits.value);
    if (lim) { const left = Math.floor(lim) - s.chars; kids.push(h('div', { class: left < 0 ? 'err' : 'ok' }, left < 0 ? `${-left} characters over the limit` : `${left} characters left`)); }
    if (focus !== 'all') kids.push(h('details', null, h('summary', { class: 'note', style: { cursor: 'pointer' } }, 'All statistics'), h('div', { style: { marginTop: '10px' } }, statGrid(all))));
    const top = [...s.freq].filter(([w]) => w.length > 3).sort((a, b) => b[1] - a[1]).slice(0, 12);
    if (focus === 'all' || focus === 'words') kids.push(h('h3', null, 'Most used words (4+ letters)'), top.length ? table(['Word', 'Count', 'Share'], top.map(([w, n]) => [w, n, (n / s.words * 100).toFixed(1) + '%']), { numeric: [1, 2] }) : h('div', { class: 'note' }, 'Type some text to see word frequency.'));
    if (focus === 'all') kids.push(h('p', { class: 'note' }, 'Reading ease runs from 0 (very hard) to 100 (very easy); 60 to 70 is plain English. Reading time assumes 238 words a minute, speaking 140.'));
    out.replaceChildren(...kids);
  };
  inp.addEventListener('input', debounce(draw, 60)); limits.addEventListener('change', draw);
  const fz = fileZone({ accept: '.txt,.md,.csv,.html', onFiles: async ([f]) => { inp.value = await f.text(); draw(); } }); fz.style.display = 'none';
  root.append(field('Text', inp), h('div', { class: 'row' }, field('Character limit', limits), btn('Open text file', () => fz.open(), 'small'), btn('Clear', () => { inp.value = ''; draw(); }, 'small ghost')), out, fz);
  if (ctx.files?.[0]) ctx.files[0].text().then(t => { inp.value = t; draw(); }); else draw();
}
