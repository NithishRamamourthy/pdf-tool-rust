import { tx, t, lines, uniq, listOut } from './_helpers.js';
import { cases, perLine, slugify, STYLES, STYLE_NAMES, styleText, decorations, upsideDown, toPlain } from '../assets/js/textlib.js';
import { lib, escapeHTML, h, table } from '../assets/js/ui.js';

const C = 'text';
const caseTool = (id, name, key, sample) => tx(C, id, name, `Convert text to ${name}. Works line by line.`, s => perLine(cases[key])(s), { sample }, { also: ['dev'], kw: 'case convert ' + key });
const ext = (id, name, desc, re, opts = {}) => tx(C, id, name, desc, (s, st) => {
  let m = s.match(re) || [];
  if (opts.map) m = m.map(opts.map);
  if (opts.filter) m = m.filter(opts.filter);
  if (st.unique) m = uniq(m.map(x => st.lower ? x.toLowerCase() : x));
  if (st.sort) m = [...m].sort((a, b) => a.localeCompare(b));
  return m.length ? { text: m.join('\n'), note: `${m.length} found` } : 'Nothing found.';
}, { controls: [{ key: 'unique', type: 'check', label: 'Unique only', value: true }, { key: 'sort', type: 'check', label: 'Sort A to Z' }, { key: 'lower', type: 'check', label: 'Ignore case' }], sample: opts.sample }, { also: opts.also, kw: 'extract find list ' + (opts.kw || '') });

async function md(src) { const [m, p] = await Promise.all([lib.marked(), lib.purify()]); return p.sanitize(m.parse(src, { gfm: true })); }

export default [
  t(C, 'markdown-editor', 'Markdown Editor', 'Write Markdown with a live preview, a formatting toolbar, autosave, and export to .md, HTML or PDF.', 'md-editor', {}, { accepts: '.md,.markdown,.txt', prio: 2, kw: 'md write notes' }),
  t(C, 'markdown-preview', 'Markdown Preview', 'Paste Markdown and see it rendered, with GitHub-style tables and task lists.', 'md-editor', { mode: 'preview' }, { accepts: '.md,.markdown' }),
  t(C, 'latex-editor', 'LaTeX Math Editor', 'Type LaTeX math and simple document markup and see it typeset instantly with KaTeX. Export to HTML or PDF.', 'latex', {}, { also: ['pdf'], accepts: '.tex', kw: 'tex katex equation formula', note: 'This editor typesets math and common text commands. It is not a full TeX engine, so packages and custom macros beyond KaTeX are not supported.' }),
  tx(C, 'text-cleaner', 'Text Cleaner', 'Tidy messy text: trim lines, collapse spaces, drop empty lines, strip tags and fix quotes in one go.', (s, o) => {
    let r = s;
    if (o.html) r = r.replace(/<[^>]*>/g, '');
    if (o.quotes) r = r.replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...');
    if (o.invisible) r = r.replace(/[​-‍﻿­]/g, '').replace(/ /g, ' ');
    if (o.spaces) r = r.replace(/[ \t]+/g, ' ');
    if (o.trim) r = r.split('\n').map(l => l.trim()).join('\n');
    if (o.empty) r = r.split('\n').filter(l => l.trim()).join('\n');
    else if (o.blank) r = r.replace(/\n{3,}/g, '\n\n');
    if (o.breaks) r = r.replace(/([^\n])\n(?!\n)/g, '$1 ');
    return r;
  }, { controls: [
    { key: 'trim', type: 'check', label: 'Trim each line', value: true }, { key: 'spaces', type: 'check', label: 'Collapse spaces', value: true },
    { key: 'blank', type: 'check', label: 'Max one blank line', value: true }, { key: 'empty', type: 'check', label: 'Remove all empty lines' },
    { key: 'html', type: 'check', label: 'Strip HTML tags' }, { key: 'quotes', type: 'check', label: 'Straighten quotes and dashes', value: true },
    { key: 'invisible', type: 'check', label: 'Remove invisible characters', value: true }, { key: 'breaks', type: 'check', label: 'Join broken lines (PDF paste)' }],
    sample: '  Hello   “world”  —  this​ text\n\n\n\nhas   extra    spaces.  ' }, { prio: 1 }),
  t(C, 'text-analyzer', 'Text Analyzer', 'Full statistics for any text: words, sentences, readability, reading time and most common words.', 'text-stats', { focus: 'all' }, { accepts: '.txt,.md', prio: 1 }),
  t(C, 'word-counter', 'Word Counter', 'Count words as you type, with characters, sentences and reading time alongside.', 'text-stats', { focus: 'words' }, { accepts: '.txt,.md', prio: 2 }),
  t(C, 'character-counter', 'Character Counter', 'Count characters with and without spaces, letters, bytes and lines.', 'text-stats', { focus: 'chars' }, { accepts: '.txt,.md' }),
  t(C, 'reading-time', 'Reading Time', 'Estimate how long a text takes to read silently and to speak aloud.', 'text-stats', { focus: 'reading' }, { accepts: '.txt,.md' }),
  t(C, 'sentence-counter', 'Sentence Counter', 'Count sentences and see the average sentence length.', 'text-stats', { focus: 'sentences' }),
  t(C, 'paragraph-counter', 'Paragraph Counter', 'Count paragraphs separated by blank lines.', 'text-stats', { focus: 'paragraphs' }),
  t(C, 'line-counter', 'Line Counter', 'Count total, empty and non-empty lines.', 'text-stats', { focus: 'lines' }),
  tx(C, 'remove-duplicate-lines', 'Remove Duplicate Lines', 'Keep the first copy of each line and drop repeats.', (s, o) => {
    const seen = new Set(); let removed = 0;
    const out = lines(s).filter(l => { const k = (o.trim ? l.trim() : l); const kk = o.ci ? k.toLowerCase() : k; if (o.keepEmpty && !k) return true; if (seen.has(kk)) { removed++; return false; } seen.add(kk); return true; });
    return out.join('\n');
  }, { controls: [{ key: 'ci', type: 'check', label: 'Ignore case' }, { key: 'trim', type: 'check', label: 'Ignore surrounding spaces', value: true }, { key: 'keepEmpty', type: 'check', label: 'Keep empty lines' }], sample: 'apple\nbanana\napple\ncherry\nBanana' }, { prio: 1, kw: 'dedupe unique' }),
  tx(C, 'sort-lines', 'Sort Lines', 'Sort lines alphabetically, numerically or by length, ascending or descending.', (s, o) => {
    let l = lines(s); if (o.dropEmpty) l = l.filter(x => x.trim());
    const coll = new Intl.Collator(undefined, { numeric: o.mode === 'natural', sensitivity: o.ci ? 'base' : 'variant' });
    const cmp = { alpha: (a, b) => coll.compare(a, b), natural: (a, b) => coll.compare(a, b), numeric: (a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0), length: (a, b) => a.length - b.length }[o.mode];
    l.sort(cmp); if (o.desc) l.reverse(); return l.join('\n');
  }, { controls: [{ key: 'mode', type: 'select', label: 'Sort by', options: [['alpha', 'Alphabetical'], ['natural', 'Natural (file2 before file10)'], ['numeric', 'Number value'], ['length', 'Line length']], value: 'alpha' }, { key: 'desc', type: 'check', label: 'Descending' }, { key: 'ci', type: 'check', label: 'Ignore case', value: true }, { key: 'dropEmpty', type: 'check', label: 'Drop empty lines' }], sample: 'pear\nApple\nfig\nbanana\n10 items\n2 items' }),
  tx(C, 'reverse-lines', 'Reverse Lines', 'Flip the order of lines, or reverse the characters on each line.', (s, o) => o.mode === 'lines' ? lines(s).reverse().join('\n') : o.mode === 'chars' ? lines(s).map(l => [...l].reverse().join('')).join('\n') : [...s].reverse().join(''),
    { controls: [{ key: 'mode', type: 'seg', options: [['lines', 'Line order'], ['chars', 'Characters per line'], ['all', 'Whole text']], value: 'lines' }], sample: 'first\nsecond\nthird' }),
  tx(C, 'remove-empty-lines', 'Remove Empty Lines', 'Delete blank lines, including lines that only hold spaces.', (s, o) => lines(s).filter(l => o.ws ? l.trim() : l).join('\n'), { controls: [{ key: 'ws', type: 'check', label: 'Treat space-only lines as empty', value: true }], sample: 'one\n\n   \ntwo\n\n\nthree' }),
  tx(C, 'shuffle-lines', 'Shuffle Lines', 'Put lines in a random order using a fair shuffle.', s => { const l = lines(s); for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l.join('\n'); }, { live: false, runLabel: 'Shuffle', sample: 'Alice\nBob\nCarol\nDave\nErin' }),
  tx(C, 'trim-whitespace', 'Trim Whitespace', 'Remove spaces and tabs from the start, the end, or both ends of every line.', (s, o) => lines(s).map(l => o.side === 'both' ? l.trim() : o.side === 'start' ? l.trimStart() : l.trimEnd()).join('\n'), { controls: [{ key: 'side', type: 'seg', options: [['both', 'Both ends'], ['start', 'Start'], ['end', 'End']], value: 'both' }], sample: '   padded line   \n\ttabbed\t' }),
  tx(C, 'remove-extra-spaces', 'Remove Extra Spaces', 'Collapse runs of spaces and tabs into one space.', (s, o) => { let r = s.replace(/[ \t ]+/g, ' '); if (o.trim) r = r.split('\n').map(x => x.trim()).join('\n'); return r; }, { controls: [{ key: 'trim', type: 'check', label: 'Also trim lines', value: true }], sample: 'Too    many     spaces   here.' }),
  tx(C, 'line-numbers', 'Line Numbers', 'Add numbers to each line, with your choice of start, padding and separator.', (s, o) => { const l = lines(s); const w = String(o.start + l.length - 1).length; let n = o.start; return l.map(x => (o.skip && !x.trim()) ? x : String(n++).padStart(o.pad ? w : 0, o.pad === 'zero' ? '0' : ' ') + o.sep + x).join('\n'); },
    { controls: [{ key: 'start', type: 'num', label: 'Start at', value: 1 }, { key: 'sep', type: 'text', label: 'Separator', value: '. ' }, { key: 'pad', type: 'select', label: 'Padding', options: [['', 'None'], ['space', 'Spaces'], ['zero', 'Zeros']], value: '' }, { key: 'skip', type: 'check', label: 'Skip empty lines' }], sample: 'alpha\nbeta\ngamma' }),
  ext('extract-urls', 'Extract URLs', 'Pull every web link out of a block of text.', /\bhttps?:\/\/[^\s<>"'()]+[^\s<>"'().,;:!?]/gi, { kw: 'links', sample: 'See https://example.com/a and http://test.org/page?x=1.' }),
  ext('extract-emails', 'Extract Emails', 'Find every email address in a block of text.', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, { sample: 'Write to sam@example.com or info@test.co.uk.' }),
  ext('extract-hashtags', 'Extract Hashtags', 'List the hashtags used in a post or caption.', /(?:^|[^\w#])(#[\p{L}\p{N}_]+)/gu, { also: ['social'], map: x => x.trim().replace(/^[^#]*/, ''), sample: 'Loving #Sydney sunsets #travel #photography' }),
  ext('extract-mentions', 'Extract Mentions', 'List the @handles mentioned in a post or thread.', /(?:^|[^\w@])(@[A-Za-z0-9_.]+)/g, { also: ['social'], map: x => x.trim().replace(/^[^@]*/, ''), sample: 'Thanks @alex and @sam_dev for the help!' }),
  ext('extract-numbers', 'Extract Numbers', 'Pull out every number, including decimals and negatives.', /-?\d[\d,]*(?:\.\d+)?/g, { sample: 'Order 42 costs $1,299.50, a discount of -15.5%.' }),
  ext('extract-phone-numbers', 'Extract Phone Numbers', 'Find phone numbers in common local and international formats.', /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{1,4}(?:[\s.-]?\d{2,4}){1,4}/g, { filter: x => { const d = x.replace(/\D/g, '').length; return d >= 8 && d <= 15; }, sample: 'Call 0412 345 678 or +61 2 9876 5432, or (02) 1234 5678.' }),
  tx(C, 'case-converter', 'Case Converter', 'See your text in every case at once: upper, lower, title, sentence, camel, snake and more.', s => {
    const rows = [['UPPERCASE', 'upper'], ['lowercase', 'lower'], ['Title Case', 'title'], ['Sentence case', 'sentence'], ['camelCase', 'camel'], ['PascalCase', 'pascal'], ['snake_case', 'snake'], ['kebab-case', 'kebab'], ['CONSTANT_CASE', 'constant'], ['dot.case', 'dot'], ['path/case', 'path'], ['Train-Case', 'train'], ['aLtErNaTiNg', 'alternating'], ['iNVERSE', 'inverse']];
    return h('div', { class: 'stack' }, rows.map(([l, k]) => { const v = cases[k](s); return h('div', { class: 'file-item' }, h('span', { style: { width: '130px', color: 'var(--muted)', flex: 'none' } }, l), h('span', { class: 'fname mono' }, v), h('button', { class: 'btn small', onclick: () => navigator.clipboard.writeText(v) }, 'Copy')); }));
  }, { sample: 'the quick brown fox jumps' }, { prio: 2, also: ['dev'] }),
  caseTool('camel-case', 'camelCase', 'camel', 'user account id'),
  caseTool('pascal-case', 'PascalCase', 'pascal', 'user account id'),
  caseTool('snake-case', 'snake_case', 'snake', 'User Account ID'),
  caseTool('kebab-case', 'kebab-case', 'kebab', 'User Account ID'),
  caseTool('constant-case', 'CONSTANT_CASE', 'constant', 'max retry count'),
  caseTool('dot-case', 'dot.case', 'dot', 'app settings theme'),
  caseTool('path-case', 'path/case', 'path', 'src components button'),
  caseTool('lowercase', 'lowercase', 'lower', 'MAKE THIS QUIET'),
  caseTool('uppercase', 'UPPERCASE', 'upper', 'make this loud'),
  caseTool('title-case', 'Title Case', 'title', 'a tale of two cities'),
  caseTool('sentence-case', 'Sentence case', 'sentence', 'THIS IS SHOUTING. please calm down.'),
  tx(C, 'slug-generator', 'Slug Generator', 'Turn a title into a clean URL slug, with accents removed.', (s, o) => perLine(l => slugify(l, o.sep, o.lower))(s), { controls: [{ key: 'sep', type: 'select', label: 'Separator', options: [['-', 'Hyphen -'], ['_', 'Underscore _'], ['.', 'Dot .']], value: '-' }, { key: 'lower', type: 'check', label: 'Lowercase', value: true }], sample: 'Café Déjà Vu: 10 Tips for 2026!' }, { also: ['dev'], kw: 'url permalink' }),
  t(C, 'lorem-ipsum', 'Lorem Ipsum', 'Generate placeholder paragraphs, sentences, words or list items.', 'gen', { kind: 'lorem' }, { also: ['design'], kw: 'placeholder dummy text' }),
  t(C, 'text-diff', 'Text Diff', 'Compare two texts and see added and removed words or lines highlighted.', 'diff', { mode: 'text' }, { kw: 'compare difference' }),
  tx(C, 'find-replace', 'Find & Replace', 'Search and replace in text, with whole-word, case and regular expression options.', (s, o) => {
    if (!o.find) return s;
    let re; const flags = 'g' + (o.ci ? 'i' : '') + 'u';
    const src = o.regex ? o.find : o.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    re = new RegExp(o.word ? `\\b(?:${src})\\b` : src, flags);
    const n = (s.match(re) || []).length;
    const out = s.replace(re, o.regex ? o.replace.replace(/\\n/g, '\n').replace(/\\t/g, '\t') : o.replace.replace(/\$/g, '$$$$'));
    return { text: out, note: `${n} replacement${n === 1 ? '' : 's'}` };
  }, { controls: [{ key: 'find', label: 'Find', value: 'cat' }, { key: 'replace', label: 'Replace with', value: 'dog' }, { key: 'ci', type: 'check', label: 'Ignore case' }, { key: 'word', type: 'check', label: 'Whole words' }, { key: 'regex', type: 'check', label: 'Regular expression' }], sample: 'The cat sat. A catalog for the Cat.' }, { prio: 1 }),
  tx(C, 'whitespace-visualizer', 'Whitespace Visualizer', 'Show spaces, tabs, line endings and invisible characters so you can spot stray whitespace.', s => ({
    html: '<pre class="out-pre">' + escapeHTML(s).replace(/\r\n/g, '<mark title="CRLF">␍␊</mark>\n').replace(/\r/g, '<mark>␍</mark>').replace(/ /g, '<span style="color:var(--muted)">·</span>').replace(/\t/g, '<span style="color:var(--accent)">→   </span>')
      .replace(/ /g, '<mark title="no-break space">⍽</mark>').replace(/[​-‍﻿]/g, m => `<mark title="U+${m.charCodeAt(0).toString(16).toUpperCase()}">⌀</mark>`).replace(/\n/g, '<span style="color:var(--muted)">↵</span>\n') + '</pre>'
  }), { sample: 'Two  spaces\tand a tab \nTrailing space here  ​' }, { also: ['dev'] }),
  tx(C, 'markdown-to-html', 'Markdown to HTML', 'Convert Markdown into clean HTML you can paste into a page.', async s => (await lib.marked()).parse(s, { gfm: true }), { sample: '# Title\n\nSome **bold** text and a [link](https://example.com).\n\n- one\n- two', download: 'document.html' }, { accepts: '.md,.markdown' }),
  tx(C, 'html-to-markdown', 'HTML to Markdown', 'Convert HTML into readable Markdown.', async s => { const T = await lib.turndown(); return new T({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' }).turndown(s); }, { sample: '<h2>Hello</h2><p>This is <strong>bold</strong> and <a href="https://example.com">a link</a>.</p><ul><li>One</li><li>Two</li></ul>', download: 'document.md' }, { accepts: '.html,.htm' }),
  tx(C, 'markdown-toc', 'Markdown TOC Generator', 'Build a linked table of contents from the headings in a Markdown file.', (s, o) => {
    const used = {}; const out = [];
    let inCode = false;
    for (const l of lines(s)) {
      if (/^```/.test(l)) inCode = !inCode; if (inCode) continue;
      const m = l.match(/^(#{1,6})\s+(.+?)\s*#*$/); if (!m || m[1].length > o.depth) continue;
      let slug = m[2].toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');
      if (used[slug] != null) slug += '-' + (++used[slug]); else used[slug] = 0;
      out.push('  '.repeat(m[1].length - 1) + `- [${m[2].replace(/[*_`]/g, '')}](#${slug})`);
    }
    return listOut(out, 'No headings found.');
  }, { controls: [{ key: 'depth', type: 'select', label: 'Deepest level', options: [[2, 'H2'], [3, 'H3'], [4, 'H4'], [6, 'H6']], value: 3 }], sample: '# Guide\n## Install\n## Usage\n### Options\n## FAQ' }, { accepts: '.md' }),
  tx(C, 'markdown-link-extractor', 'Markdown Link Extractor', 'List every link and image in a Markdown file with its text.', s => {
    const rows = []; for (const m of s.matchAll(/(!?)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) rows.push([m[1] ? 'Image' : 'Link', m[2], m[3]]);
    for (const m of s.matchAll(/^\s*\[([^\]]+)\]:\s*(\S+)/gm)) rows.push(['Reference', m[1], m[2]]);
    for (const m of s.matchAll(/<(https?:\/\/[^>]+)>/g)) rows.push(['Autolink', '', m[1]]);
    return rows.length ? table(['Type', 'Text', 'URL'], rows) : 'No links found.';
  }, { sample: 'Read [the docs](https://example.com/docs) and see ![logo](logo.png).\n\n[ref]: https://example.org' }, { accepts: '.md' }),
  tx(C, 'markdown-formatter', 'Markdown Formatter', 'Tidy Markdown: consistent headings, list markers, spacing and no trailing spaces.', (s, o) => {
    let inCode = false; const out = [];
    for (let l of lines(s)) {
      if (/^\s*```/.test(l)) { inCode = !inCode; out.push(l); continue; }
      if (inCode) { out.push(l); continue; }
      l = l.replace(/[ \t]+$/, '');
      l = l.replace(/^(#{1,6})([^#\s])/, '$1 $2').replace(/^(#{1,6})\s+(.*?)\s*#+\s*$/, '$1 $2');
      l = l.replace(/^(\s*)[*+]\s+/, `$1${o.bullet} `).replace(/^(\s*)-\s+/, `$1${o.bullet} `);
      if (/^#{1,6}\s/.test(l) && out.length && out[out.length - 1] !== '') out.push('');
      out.push(l);
      if (/^#{1,6}\s/.test(l)) out.push('');
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }, { controls: [{ key: 'bullet', type: 'seg', options: [['-', '- bullets'], ['*', '* bullets']], value: '-' }], sample: '#Title\nSome text   \n* one\n+ two\n## Section ##\nMore' }, { accepts: '.md' }),
  tx(C, 'duplicate-word-finder', 'Duplicate Word Finder', 'Find words that repeat back to back ("the the") and the most repeated words overall.', s => {
    const doubles = [...s.matchAll(/\b(\p{L}+)\s+\1\b/giu)].map(m => m[0]);
    const freq = {}; for (const w of s.toLowerCase().match(/\p{L}{3,}/gu) || []) freq[w] = (freq[w] || 0) + 1;
    const top = Object.entries(freq).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 40);
    return h('div', { class: 'stack' }, h('h3', null, 'Back-to-back repeats'), doubles.length ? table(['Repeat'], doubles.map(d => [d])) : h('div', { class: 'note' }, 'None found.'), h('h3', null, 'Repeated words (3+ letters)'), top.length ? table(['Word', 'Times'], top, { numeric: [1] }) : h('div', { class: 'note' }, 'No word appears twice.'));
  }, { sample: 'This is is a test. The report the team wrote was a good report.' }),
  tx(C, 'repeated-phrase-finder', 'Repeated Phrase Finder', 'Spot phrases of two or more words that you use again and again.', (s, o) => {
    const w = s.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []; const f = {}; o = { ...o, n: +o.n, min: +o.min || 2 };
    for (let i = 0; i + o.n <= w.length; i++) { const p = w.slice(i, i + o.n).join(' '); f[p] = (f[p] || 0) + 1; }
    const top = Object.entries(f).filter(([, n]) => n >= o.min).sort((a, b) => b[1] - a[1]).slice(0, 60);
    return top.length ? table(['Phrase', 'Times'], top, { numeric: [1] }) : 'No phrase repeats that often.';
  }, { controls: [{ key: 'n', type: 'select', label: 'Phrase length', options: [[2, '2 words'], [3, '3 words'], [4, '4 words'], [5, '5 words']], value: 3 }, { key: 'min', type: 'num', label: 'At least', value: 2 }], sample: 'at the end of the day we ship. At the end of the day the work matters. at the end of the day.' }),
  tx(C, 'strip-html-tags', 'Strip HTML Tags', 'Remove HTML tags and keep the readable text, with entities decoded.', (s, o) => {
    const d = new DOMParser().parseFromString(s, 'text/html'); d.querySelectorAll('script,style').forEach(e => e.remove());
    if (o.breaks) d.querySelectorAll('br').forEach(b => b.replaceWith('\n')), d.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,tr').forEach(e => e.append('\n'));
    return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
  }, { controls: [{ key: 'breaks', type: 'check', label: 'Keep line breaks for blocks', value: true }], sample: '<h1>Title</h1><p>Hello <b>world</b> &amp; friends.</p><script>alert(1)</script>' }, { accepts: '.html,.htm,.txt' }),
  tx(C, 'smart-quotes', 'Smart Quotes to Straight', 'Replace curly quotes, long dashes and ellipses with plain keyboard characters.', s => s.replace(/[‘’‚‛′]/g, "'").replace(/[“”„‟″]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...'), { sample: '“Smart” quotes — and ‘single’ ones…' }, { kw: 'curly typographic' }),
  t(C, 'markdown-diff', 'Markdown Diff', 'Compare two Markdown documents line by line, or as rendered output.', 'diff', { mode: 'markdown' }, { accepts: '.md' }),
  tx(C, 'fancy-text', 'Fancy Text Generator', 'Write in bold, italic, script, gothic, bubble and other Unicode styles that paste anywhere.', s => h('div', { class: 'stack' },
    [...Object.keys(STYLES).map(k => [STYLE_NAMES[k], styleText(s, k)]), ['Strikethrough', decorations.strike(s)], ['Underline', decorations.underline(s)], ['Upside down', upsideDown(s)]]
      .map(([n, v]) => h('div', { class: 'file-item' }, h('span', { style: { width: '130px', color: 'var(--muted)', flex: 'none' } }, n), h('span', { class: 'fname', style: { fontSize: '17px' } }, v), h('button', { class: 'btn small', onclick: () => navigator.clipboard.writeText(v) }, 'Copy')))), { sample: 'Offgrid tools 2026' }, { also: ['social'], prio: 1, kw: 'unicode font instagram bio' }),
  tx(C, 'bold-text', 'Bold Text Generator', 'Make bold Unicode text for bios and posts where formatting is not allowed.', (s, o) => styleText(s, o.v), { controls: [{ key: 'v', type: 'seg', options: [['bold', 'Serif bold'], ['sansBold', 'Sans bold']], value: 'bold' }], sample: 'Bold statement' }, { also: ['social'] }),
  tx(C, 'italic-text', 'Italic Text Generator', 'Make italic Unicode text that keeps its style when pasted.', (s, o) => styleText(s, o.v), { controls: [{ key: 'v', type: 'seg', options: [['italic', 'Serif italic'], ['sansItalic', 'Sans italic'], ['boldItalic', 'Bold italic']], value: 'italic' }], sample: 'Gently slanted' }, { also: ['social'] }),
  tx(C, 'cursive-text', 'Cursive Text Generator', 'Write in script letters for a handwritten look.', (s, o) => styleText(s, o.v), { controls: [{ key: 'v', type: 'seg', options: [['script', 'Script'], ['boldScript', 'Bold script']], value: 'script' }], sample: 'Lovely handwriting' }, { also: ['social'] }),
  tx(C, 'strikethrough-text', 'Strikethrough Text', 'Cross out text with combining characters that work in most apps.', (s, o) => decorations[o.v](s), { controls: [{ key: 'v', type: 'seg', options: [['strike', 'Strike'], ['slash', 'Slash'], ['underline', 'Underline'], ['doubleUnderline', 'Double underline']], value: 'strike' }], sample: 'old price' }, { also: ['social'] }),
  tx(C, 'upside-down-text', 'Upside Down Text', 'Flip text upside down and back to front.', s => upsideDown(s), { sample: 'Hello world!' }, { also: ['social'] }),
  tx(C, 'small-caps-text', 'Small Caps Text', 'Turn lowercase letters into small capitals.', s => styleText(s, 'smallCaps'), { sample: 'quiet elegance' }, { also: ['social'] }),
  tx(C, 'bubble-text', 'Bubble Text', 'Put letters and numbers in circles or squares.', (s, o) => styleText(s, o.v), { controls: [{ key: 'v', type: 'seg', options: [['bubble', 'Circles'], ['blackBubble', 'Dark circles'], ['squared', 'Squares']], value: 'bubble' }], sample: 'Bubble 123' }, { also: ['social'] }),
  tx(C, 'fancy-to-plain', 'Fancy Text to Plain Text', 'Turn styled Unicode letters back into normal, searchable text.', s => toPlain(s), { sample: '𝐁𝐨𝐥𝐝 𝓼𝓬𝓻𝓲𝓹𝓽 ⓑⓤⓑⓑⓛⓔ ꜱᴍᴀʟʟ' }, { kw: 'normalize unicode decode' }),
  tx(C, 'text-redactor', 'Text Redactor', 'Black out emails, phone numbers, card numbers, IP addresses and words you choose before sharing text.', (s, o) => {
    const rules = [];
    if (o.email) rules.push(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi);
    if (o.card) rules.push(/\b(?:\d[ -]?){13,19}\b/g);
    if (o.phone) rules.push(/(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{1,4}(?:[\s.-]?\d{2,4}){1,4}/g);
    if (o.ip) rules.push(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g);
    if (o.url) rules.push(/\bhttps?:\/\/\S+/gi);
    for (const w of o.words.split(',').map(x => x.trim()).filter(Boolean)) rules.push(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'));
    let r = s; let n = 0;
    for (const re of rules) r = r.replace(re, m => { n++; return o.style === 'block' ? '█'.repeat(m.length) : o.style === 'tag' ? '[REDACTED]' : '*'.repeat(m.length); });
    return { text: r, note: `${n} item${n === 1 ? '' : 's'} redacted` };
  }, { controls: [{ key: 'email', type: 'check', label: 'Emails', value: true }, { key: 'phone', type: 'check', label: 'Phone numbers', value: true }, { key: 'card', type: 'check', label: 'Card numbers', value: true }, { key: 'ip', type: 'check', label: 'IP addresses' }, { key: 'url', type: 'check', label: 'URLs' },
    { key: 'words', label: 'Also hide these words (comma separated)', value: '', grow: 1 }, { key: 'style', type: 'select', label: 'Replace with', options: [['block', '█████'], ['tag', '[REDACTED]'], ['star', '*****']], value: 'block' }],
    sample: 'Contact Jane at jane.doe@example.com or 0412 345 678. Card 4111 1111 1111 1111. Server 10.0.0.12.' }, { also: ['security'], kw: 'privacy hide pii' }),
];
