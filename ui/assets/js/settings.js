// The Settings page: where saved files go.
import { h, btn, seg, toast, err } from './ui.js';
import { settings, pickFolder } from './native.js';
export async function mountSettings(app) {
  const box = h('div', { class: 'tool-body stack' }); app.replaceChildren(h('div', { class: 'crumbs' }, h('a', { href: '#/' }, 'Home'), h('span', null, '/'), h('span', null, 'Settings')), h('h1', { style: { marginBottom: '14px' } }, 'Settings'), box);
  try {
    let s = await settings.get(); const where = h('span', { class: 'mono' });
    const draw = () => { where.textContent = s.saveDir || s.defaultDir || 'Downloads'; };
    const put = async v => { s = await settings.set(v); draw(); toast('Saved'); };
    box.append(h('h3', null, 'Saving files'), h('div', { class: 'row', style: { alignItems: 'center' } }, 'When a tool finishes:', seg([['folder', 'Save straight to the folder'], ['ask', 'Ask me each time']], s.saveMode || 'folder', v => put({ saveMode: v }))),
      h('div', { class: 'row' }, 'Folder:', where, btn('Change…', async () => { const p = await pickFolder(); if (p) put({ saveDir: p }); }, 'small'), btn('Use Downloads', () => put({ saveDir: null }), 'small ghost')),
      h('div', { class: 'note' }, `Offgrid ${s.version || ''} · ${s.ffmpeg ? 'video engine ready' : 'video engine not found, so video tools will not run'}`)); draw();
  } catch (e) { box.append(err(e)); }
}
