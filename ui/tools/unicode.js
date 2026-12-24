// Inspect every character: code point, UTF-8/UTF-16 bytes, escapes.
import { h, field, textarea, table, debounce, utf8 } from '../assets/js/ui.js';

const CAT = [[/\p{Lu}/u, 'Uppercase letter'], [/\p{Ll}/u, 'Lowercase letter'], [/\p{L}/u, 'Letter'], [/\p{Nd}/u, 'Digit'], [/\p{N}/u, 'Number'], [/\p{Extended_Pictographic}/u, 'Emoji / pictograph'], [/\p{Zs}/u, 'Space'], [/\p{P}/u, 'Punctuation'], [/\p{Sm}/u, 'Math symbol'], [/\p{Sc}/u, 'Currency symbol'], [/\p{S}/u, 'Symbol'], [/\p{M}/u, 'Combining mark'], [/\p{Cf}/u, 'Format (invisible)'], [/\p{Cc}/u, 'Control character']];
const cat = c => (CAT.find(([re]) => re.test(c)) || [, 'Other'])[1];
const SPECIAL = { 0x200B: 'Zero width space', 0x200C: 'Zero width non-joiner', 0x200D: 'Zero width joiner', 0xFEFF: 'Byte order mark', 0x00A0: 'No-break space', 0x2028: 'Line separator', 0x2029: 'Paragraph separator', 0x202E: 'Right-to-left override', 0x09: 'Tab', 0x0A: 'Line feed', 0x0D: 'Carriage return', 0x20: 'Space', 0xFE0F: 'Variation selector-16 (emoji style)' };
export default function mount(root, ctx) {
  const ta = textarea({ value: 'Café ☕ 👍🏽 x​y' }); ta.style.minHeight = '80px';
  const out = h('div'); const sum = h('div', { class: 'note' });
  const run = () => {
    const chars = [...ta.value].slice(0, 2000);
    const seg = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter().segment(ta.value)].length : chars.length;
    sum.textContent = `${chars.length} code points · ${ta.value.length} UTF-16 units · ${utf8.enc(ta.value).length} UTF-8 bytes · ${seg} visible characters (graphemes)`;
    out.replaceChildren(table(['Char', 'Code point', 'Type', 'UTF-8 bytes', 'UTF-16', 'JS escape', 'HTML'], chars.map(c => { const cp = c.codePointAt(0);
      return [h('span', { style: { fontSize: '20px' } }, /\s|\p{Cf}|\p{Cc}/u.test(c) ? '·' : c), 'U+' + cp.toString(16).toUpperCase().padStart(4, '0'), SPECIAL[cp] || cat(c), [...utf8.enc(c)].map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' '), [...c].map(() => '').length && c.split('').map(u => u.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' '), cp > 0xffff ? `\\u{${cp.toString(16)}}` : `\\u${cp.toString(16).padStart(4, '0')}`, `&#x${cp.toString(16)};`]; })));
  };
  ta.addEventListener('input', debounce(run, 120));
  root.append(field('Text', ta), sum, out); run();
}
