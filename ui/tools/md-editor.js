// Markdown editor and preview with toolbar, autosave and export.
import { h, textarea, btn, lib, download, fileZone, debounce, swapExt } from '../assets/js/ui.js';
import { store } from '../assets/js/store.js';
import { printHTML, htmlDoc } from '../assets/js/print.js';

const SAMPLE = `# Welcome to the Markdown editor

Write on the left and see the result on the right. Your text is **saved on this computer** as you type.

## What works
- Headings, *italic*, **bold**, ~~strikethrough~~ and \`inline code\`
- [Links](https://example.com) and images
- [x] Task lists
- Tables:

| Tool | Runs where |
|------|------------|
| Offgrid | This computer |

\`\`\`js
console.log('Code blocks too');
\`\`\`

> Quotes look like this.
`;

export default async function mount(root, ctx) {
  const preview = ctx.cfg.mode === 'preview';
  const key = preview ? 'mdpreview' : 'mdeditor';
  const [marked, purify] = await Promise.all([lib.marked(), lib.purify()]);
  const ed = textarea({ value: store.get(key, SAMPLE), spellcheck: true });
  ed.style.minHeight = '460px'; ed.style.fontSize = '14px';
  const pv = h('div', { class: 'md-body', style: { minHeight: '460px', padding: '4px 14px', border: '1px solid var(--line)', borderRadius: '8px', background: 'var(--bg2)', overflow: 'auto', maxHeight: '75vh' } });
  const render = () => { pv.innerHTML = purify.sanitize(marked.parse(ed.value, { gfm: true })); pv.querySelectorAll('a').forEach(a => a.target = '_blank'); };
  const save = debounce(() => store.set(key, ed.value), 400);
  ed.addEventListener('input', () => { render(); save(); });
  const wrapSel = (before, after = before, ph = 'text') => {
    const { selectionStart: a, selectionEnd: b, value: v } = ed; const sel = v.slice(a, b) || ph;
    ed.setRangeText(before + sel + after, a, b, 'select'); ed.setSelectionRange(a + before.length, a + before.length + sel.length); ed.focus(); render(); save();
  };
  const prefix = p => { const { selectionStart: a, selectionEnd: b, value: v } = ed; const ls = v.lastIndexOf('\n', a - 1) + 1; const block = v.slice(ls, b); ed.setRangeText(block.split('\n').map(l => p + l).join('\n'), ls, b, 'end'); ed.focus(); render(); save(); };
  ed.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'b') { e.preventDefault(); wrapSel('**'); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'i') { e.preventDefault(); wrapSel('*'); }
    if (e.key === 'Tab') { e.preventDefault(); ed.setRangeText('  ', ed.selectionStart, ed.selectionEnd, 'end'); }
  });
  const fz = fileZone({ accept: '.md,.markdown,.txt', onFiles: async ([f]) => { ed.value = await f.text(); render(); save(); } }); fz.style.display = 'none';
  const tb = h('div', { class: 'row no-print' },
    !preview && h('div', { class: 'seg' }, [['B', () => wrapSel('**')], ['I', () => wrapSel('*')], ['S', () => wrapSel('~~')], ['H', () => prefix('## ')], ['Link', () => wrapSel('[', '](https://)')], ['• List', () => prefix('- ')], ['1. List', () => prefix('1. ')], ['☐ Task', () => prefix('- [ ] ')], ['Quote', () => prefix('> ')], ['Code', () => wrapSel('`')], ['Table', () => wrapSel('\n| Column | Column |\n|---|---|\n| ', ' | |\n', 'cell')]]
      .map(([l, f]) => h('button', { type: 'button', onclick: f }, l))),
    btn('Open', () => fz.open(), 'small'),
    btn('Save .md', () => download(ed.value, 'document.md', 'text/markdown'), 'small'),
    btn('Save .html', () => download(htmlDoc(pv.innerHTML, 'Document'), 'document.html', 'text/html'), 'small'),
    btn('Print / PDF', () => printHTML(pv.innerHTML, { title: (ed.value.match(/^#\s+(.+)/m) || [, 'document'])[1] }), 'small primary'),
    h('span', { class: 'note' }, ed.value.split(/\s+/).filter(Boolean).length + ' words'));
  ed.addEventListener('input', debounce(() => tb.lastChild.textContent = ed.value.split(/\s+/).filter(Boolean).length + ' words', 200));
  root.append(tb, h('div', { class: 'cols' }, ed, pv), fz);
  if (ctx.files?.[0]) { ed.value = await ctx.files[0].text(); }
  render();
}
