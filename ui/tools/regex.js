// Regex tester, with a patterns library (cfg.mode 'library').
import { h, field, input, textarea, btn, check, table, err, escapeHTML, copy, debounce } from '../assets/js/ui.js';
import { store } from '../assets/js/store.js';

export const PATTERNS = [
  ['Email address', '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}', 'g', 'Write to ana@example.com or support@mail.test.'],
  ['URL (http/https)', 'https?:\\/\\/[^\\s/$.?#].[^\\s]*', 'gi', 'See https://example.com/docs?x=1 and http://test.org.'],
  ['Domain name', '\\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,}\\b', 'gi', 'mail.example.co.uk and offgrid.dev'],
  ['IPv4 address', '\\b(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\b', 'g', 'Hosts 192.168.1.10, 10.0.0.255 and 999.1.1.1'],
  ['IPv6 address (full or compressed)', '(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|(?:[0-9a-fA-F]{1,4}:){1,7}:|::(?:[0-9a-fA-F]{1,4}:){0,6}[0-9a-fA-F]{1,4}', 'g', '2001:db8::1 and fe80:0:0:0:0:0:0:1'],
  ['MAC address', '\\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\\b', 'g', '00:1A:2B:3C:4D:5E'],
  ['Date YYYY-MM-DD', '\\b\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])\\b', 'g', 'From 2026-12-01 to 2026-13-40'],
  ['Date DD/MM/YYYY', '\\b(?:0?[1-9]|[12]\\d|3[01])\\/(?:0?[1-9]|1[0-2])\\/\\d{4}\\b', 'g', 'Due 25/12/2026 or 1/2/2027'],
  ['Time 24h HH:MM(:SS)', '\\b(?:[01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?\\b', 'g', 'Meet at 09:30 or 18:45:10'],
  ['Time 12h', '\\b(?:1[0-2]|0?[1-9]):[0-5]\\d\\s?(?:[AaPp][Mm])\\b', 'g', '7:15 am and 12:00PM'],
  ['Phone (international)', '\\+?\\d{1,3}[\\s.-]?\\(?\\d{1,4}\\)?(?:[\\s.-]?\\d{2,4}){2,4}', 'g', '+61 2 9876 5432, (02) 1234 5678'],
  ['Australian mobile', '\\b(?:\\+?61\\s?|0)4\\d{2}\\s?\\d{3}\\s?\\d{3}\\b', 'g', '0412 345 678 or +61 412345678'],
  ['US ZIP code', '\\b\\d{5}(?:-\\d{4})?\\b', 'g', '90210 and 10001-1234'],
  ['UK postcode', '\\b[A-Z]{1,2}\\d[A-Z\\d]?\\s?\\d[A-Z]{2}\\b', 'gi', 'SW1A 1AA, M1 1AE'],
  ['Hex colour', '#(?:[0-9a-fA-F]{3,4}){1,2}\\b', 'g', 'color: #fff; background: #1a2b3c80'],
  ['UUID', '\\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\b', 'gi', 'id 3f2504e0-4f89-41d3-9a0c-0305e82c3301'],
  ['Strong password (8+, upper, lower, digit, symbol)', '^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[^\\w\\s]).{8,}$', 'gm', 'weakpass\nStr0ng!Pass'],
  ['Username (3–16 letters, digits, _ -)', '^[a-zA-Z0-9_-]{3,16}$', 'gm', 'nithish_k\nab\nvery-long-username-here'],
  ['Slug', '^[a-z0-9]+(?:-[a-z0-9]+)*$', 'gm', 'my-first-post\nNot A Slug'],
  ['Whole number', '-?\\b\\d+\\b', 'g', 'Items: 3, -12, 450'],
  ['Decimal number', '-?\\d+(?:\\.\\d+)?', 'g', 'Pi is 3.14159, debt -20.5'],
  ['Currency amount', '[$€£¥]\\s?\\d{1,3}(?:,\\d{3})*(?:\\.\\d{2})?', 'g', 'Total $1,299.00 or €45'],
  ['Credit card number (format only)', '\\b(?:\\d{4}[\\s-]?){3}\\d{4}\\b', 'g', '4111 1111 1111 1111'],
  ['Hashtag', '(?<![\\w#])#[\\p{L}\\p{N}_]+', 'gu', 'Loving #offline #tools_2026'],
  ['@mention', '(?<![\\w@])@[A-Za-z0-9_]{1,30}', 'g', 'thanks @nithish and @team_lead'],
  ['HTML tag', '<\\/?[a-zA-Z][a-zA-Z0-9-]*(?:\\s[^<>]*)?\\/?>', 'g', '<p class="x">Hi <br/> there</p>'],
  ['HTML comment', '<!--[\\s\\S]*?-->', 'g', 'a <!-- note --> b'],
  ['Duplicate word', '\\b(\\w+)\\s+\\1\\b', 'gi', 'This is is a test test.'],
  ['Leading/trailing spaces', '^\\s+|\\s+$', 'gm', '  padded line  '],
  ['Multiple spaces', ' {2,}', 'g', 'too    many  spaces'],
  ['Empty line', '^\\s*$', 'gm', 'one\n\ntwo'],
  ['Semantic version', '\\bv?(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-[\\w.-]+)?(?:\\+[\\w.-]+)?\\b', 'g', 'v1.2.3, 2.0.0-beta.1+build.5'],
  ['File extension', '\\.([a-zA-Z0-9]+)$', 'gm', 'report.pdf\nphoto.final.JPG'],
  ['Windows path', '[a-zA-Z]:\\\\(?:[^\\\\/:*?"<>|\\r\\n]+\\\\)*[^\\\\/:*?"<>|\\r\\n]*', 'g', 'C:\\Users\\Nithish\\file.txt'],
  ['YouTube video ID', '(?:youtu\\.be\\/|v=|embed\\/)([\\w-]{11})', 'g', 'https://youtu.be/dQw4w9WgXcQ'],
  ['Markdown link', '\\[([^\\]]+)\\]\\(([^)\\s]+)(?:\\s"[^"]*")?\\)', 'g', 'See [docs](https://example.com) now'],
  ['Quoted string', '"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'', 'g', 'say "hi \\"there\\"" and \'bye\''],
  ['JWT', 'eyJ[\\w-]+\\.eyJ[\\w-]+\\.[\\w-]*', 'g', 'token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc'],
];

export default function mount(root, ctx) {
  if (ctx.cfg.mode === 'library') return library(root, ctx);
  tester(root, ctx);
}

function tester(root, ctx, preset) {
  const saved = preset || store.get('regex', { re: '(\\w+)@(\\w+)\\.com', flags: 'g', text: 'Contact anna@example.com or bob@test.com\nnot-an-email@nowhere', rep: '$1 at $2' });
  const re = input({ value: saved.re, class: 'mono', placeholder: 'Pattern, without slashes' });
  const flagBox = h('div', { class: 'row' });
  const FL = [['g', 'global'], ['i', 'ignore case'], ['m', 'multiline'], ['s', 'dot matches newline'], ['u', 'unicode'], ['y', 'sticky']];
  const flagChecks = FL.map(([f, n]) => { const c = check(`${f} — ${n}`, saved.flags.includes(f), run); flagBox.append(c); return [f, c]; });
  const text = textarea({ value: saved.text }); text.style.minHeight = '160px';
  const rep = input({ value: saved.rep, class: 'mono', placeholder: 'Replacement, e.g. $1 or $<name>' });
  const view = h('div', { class: 'hl-view mono' });
  const info = h('div'); const groups = h('div'); const repOut = h('pre', { class: 'out-pre' });
  const flags = () => flagChecks.filter(([, c]) => c.input.checked).map(([f]) => f).join('');
  function run() {
    store.set('regex', { re: re.value, flags: flags(), text: text.value, rep: rep.value });
    info.replaceChildren(); groups.replaceChildren(); repOut.textContent = '';
    let rx; try { rx = new RegExp(re.value, flags().includes('g') ? flags() : flags() + 'g'); } catch (e) { view.textContent = text.value; info.replaceChildren(err(e)); return; }
    if (!re.value) { view.textContent = text.value; return; }
    const ms = []; let html = '', last = 0, guard = 0;
    for (const m of text.value.matchAll(rx)) { if (guard++ > 5000) break; ms.push(m); html += escapeHTML(text.value.slice(last, m.index)) + `<mark title="Match ${ms.length}">${escapeHTML(m[0]) || '<span class="zero">∅</span>'}</mark>`; last = m.index + m[0].length; if (!flags().includes('g')) break; }
    html += escapeHTML(text.value.slice(last));
    view.innerHTML = html;
    info.replaceChildren(h('div', { class: 'note' }, `${ms.length} match${ms.length === 1 ? '' : 'es'}`));
    if (ms.length) {
      const names = ms[0].groups ? Object.keys(ms[0].groups) : [];
      const n = ms[0].length - 1;
      groups.replaceChildren(table(['#', 'Index', 'Match', ...Array.from({ length: n }, (_, i) => names[i] ? `${i + 1} (${names[i]})` : `Group ${i + 1}`)], ms.slice(0, 500).map((m, i) => [i + 1, m.index, m[0], ...m.slice(1).map(x => x ?? '—')])));
    }
    try { repOut.textContent = text.value.replace(new RegExp(re.value, flags()), rep.value); } catch { }
  }
  const deb = debounce(run, 100);
  [re, text, rep].forEach(x => x.addEventListener('input', deb));
  root.append(
    h('div', { class: 'row' }, field('Pattern', h('div', { class: 'regex-in' }, h('span', null, '/'), re, h('span', null, '/')), null), btn('Copy as /…/flags', () => copy(`/${re.value}/${flags()}`), 'small')),
    flagBox, field('Test text', text), field('Matches highlighted', view), info, groups,
    field('Replace with', rep), field('Result after replace', repOut));
  run();
  return { re, text, run };
}

function library(root, ctx) {
  const q = input({ placeholder: 'Filter patterns…', type: 'search' });
  const list = h('div', { class: 'stack' });
  const testArea = h('div');
  const draw = () => {
    const f = q.value.toLowerCase();
    list.replaceChildren(table(['Pattern', 'Regex', ''], PATTERNS.filter(p => p[0].toLowerCase().includes(f) || p[1].toLowerCase().includes(f)).map(p => [p[0], h('code', { class: 'mono wrap' }, `/${p[1]}/${p[2]}`),
      h('div', { class: 'row nowrap' }, btn('Copy', () => copy(p[1]), 'small'), btn('Test', () => { testArea.replaceChildren(h('h3', null, 'Test: ' + p[0])); tester(testArea, ctx, { re: p[1], flags: p[2], text: p[3], rep: '' }); testArea.scrollIntoView({ behavior: 'smooth' }); }, 'small'))])));
  };
  q.addEventListener('input', draw);
  root.append(h('div', { class: 'note' }, 'Common patterns are starting points. Check them against your own data before relying on them for validation.'), q, list, testArea);
  draw();
}
