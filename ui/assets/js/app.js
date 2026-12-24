import { h, BASE, toast, matchAccept, fmtBytes } from './ui.js';
import { TOOLS, CATS, GROUPS, byId, toolsIn } from './registry.js';
import { store } from './store.js';
import { mountSettings } from './settings.js';

const app = document.getElementById('app');
const STAR = '<svg viewBox="0 0 20 20"><path d="M10 1.8l2.5 5.3 5.8.7-4.3 4 1.1 5.7L10 14.7l-5.1 2.8 1.1-5.7-4.3-4 5.8-.7z"/></svg>';
let pendingFiles = null; // files handed from the home drop zone to a tool

/* ---------- small renderers ---------- */
const catOf = id => CATS.find(c => c.id === id);
function symEl(t, big) {
  const c = catOf(t.cat);
  return h('span', { class: 'sym', style: { '--cc': `var(--c-${t.cat})` }, 'data-n': big ? '' : (t.n ?? ''), 'aria-hidden': 'true' }, t.sym);
}
function starBtn(t) {
  const b = h('button', { type: 'button', class: 'star' + (store.isFav(t.id) ? ' on' : ''), title: 'Pin to favorites', 'aria-label': 'Pin ' + t.name, html: STAR });
  b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); const on = store.toggleFav(t.id); b.classList.toggle('on', on); toast(on ? `Pinned ${t.name}` : `Unpinned ${t.name}`); });
  return b;
}
function card(t) {
  return h('a', { class: 'card', href: '#/t/' + t.id }, symEl(t), h('div', { class: 'meta' }, h('div', { class: 'name' }, t.name), h('div', { class: 'desc' }, t.desc)), starBtn(t));
}
function grid(list) { return list.length ? h('div', { class: 'grid' }, list.map(card)) : h('div', { class: 'empty' }, 'Nothing here yet.'); }
function section(title, list, link) {
  return h('section', { class: 'section' }, h('div', { class: 'section-head' }, h('h3', null, title), link || null), grid(list));
}

/* ---------- nav ---------- */
function renderNav(active) {
  const nav = document.getElementById('topnav');
  nav.replaceChildren(...CATS.map(c => h('a', { href: '#/c/' + c.id, class: c.id === active ? 'on' : '' }, c.name)), h('a', { href: '#/all', class: active === 'all' ? 'on' : '' }, 'All'));
}

/* ---------- home ---------- */
function home() {
  renderNav(null);
  document.title = 'Offgrid';
  const dz = h('div', { class: 'dropzone', tabindex: 0, role: 'button' },
    h('div', { class: 'dz-icon', html: '<svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>' }),
    h('strong', null, 'Drop any file here'),
    h('small', null, 'Images, PDFs, audio, video, CSV, JSON, ZIP and more. Offgrid suggests the tools that fit.'));
  const picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { suggest([...picker.files]); picker.value = ''; } });
  dz.append(picker);
  dz.addEventListener('click', () => picker.click());
  dz.addEventListener('keydown', e => { if (e.key === 'Enter') picker.click(); });
  dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); dz.classList.remove('over'); suggest([...e.dataTransfer.files]); });
  const suggestBox = h('div', { id: 'suggest' });

  const favs = store.favs().map(byId).filter(Boolean);
  const recent = store.recent().map(byId).filter(Boolean);
  const most = store.most(8).map(byId).filter(Boolean);
  const chips = h('div', { class: 'chips' }, CATS.map(c => h('a', { class: 'chip', href: '#/c/' + c.id }, h('span', { class: 'dot', style: { background: `var(--c-${c.id})` } }), c.name, h('span', { class: 'n' }, toolsIn(c.id).length))));

  app.replaceChildren(...[
    h('div', { class: 'hero' },
      h('div', null,
        h('h1', null, 'Your toolbox, ', h('em', null, 'off the grid'), '.'),
        h('p', { class: 'lede' }, 'Convert, compress, edit and inspect files with tools that run on this computer. No uploads, no accounts, and no internet connection needed.'),
        h('div', { class: 'hero-stats' },
          h('div', null, h('b', null, TOOLS.length), 'tools'),
          h('div', null, h('b', null, CATS.length), 'categories'),
          h('div', null, h('b', null, '0'), 'bytes uploaded'))),
      dz),
    suggestBox,
    h('section', { class: 'section' }, h('div', { class: 'section-head' }, h('h3', null, 'Browse by category')), chips),
    favs.length ? section('Pinned', favs) : null,
    recent.length ? section('Recently opened', recent.slice(0, 8), h('a', { href: '#', onclick: e => { e.preventDefault(); store.clearRecent(); home(); } }, 'Clear')) : null,
    most.length ? section('Most used', most) : null,
    ...CATS.map(c => section(c.name, toolsIn(c.id).slice(0, 8), h('a', { href: '#/c/' + c.id }, `All ${toolsIn(c.id).length} →`)))
  ].filter(Boolean));
  if (pendingFiles) { suggest(pendingFiles); pendingFiles = null; }
}

/** Suggest tools for dropped files. */
function suggest(files) {
  if (!files.length) return;
  const box = document.getElementById('suggest');
  if (!box) { pendingFiles = files; location.hash = '#/'; return; }
  const fits = TOOLS.filter(t => t.accepts && files.every(f => matchAccept(f, t.accepts)) && (files.length === 1 || t.multi));
  fits.sort((a, b) => (b.prio || 0) - (a.prio || 0) || store.uses(b.id) - store.uses(a.id));
  const label = files.length === 1 ? `${files[0].name} · ${fmtBytes(files[0].size)}` : `${files.length} files`;
  box.replaceChildren(h('div', { class: 'suggest' },
    h('div', { class: 'suggest-head' }, h('div', null, h('h3', null, 'Tools for your file'), h('div', { class: 'note' }, label)),
      h('button', { class: 'btn small ghost', onclick: () => box.replaceChildren() }, 'Dismiss')),
    fits.length ? h('div', { class: 'grid' }, fits.slice(0, 24).map(t => {
      const c = card(t); c.addEventListener('click', () => { pendingFiles = files; }); return c;
    })) : h('div', { class: 'empty' }, 'No tool takes this file type yet. Try the File Inspector or the Hash tool from the Files category.')));
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------- category & all ---------- */
function grouped(id, list) {
  const known = new Set(GROUPS[id].map(g => g[0])); const rest = list.filter(t => t.cat !== id || !known.has(t.group));
  return [...GROUPS[id].map(([k, name]) => section(name, list.filter(t => t.cat === id && t.group === k))), rest.length ? section('From other categories', rest) : null].filter(Boolean);
}
function category(id) {
  const c = catOf(id); if (!c) return notFound();
  renderNav(id);
  document.title = c.name + ' tools · Offgrid';
  const list = toolsIn(id);
  const filter = h('input', { type: 'search', placeholder: `Filter ${list.length} ${c.name.toLowerCase()} tools…`, style: { maxWidth: '360px' } });
  const g = h('div');
  const draw = () => { const q = filter.value.trim().toLowerCase(); g.replaceChildren(...(q || !GROUPS[id] ? [grid(q ? list.filter(t => match(t, q) > 0) : list)] : grouped(id, list))); };
  filter.addEventListener('input', draw);
  app.replaceChildren(
    h('div', { class: 'crumbs' }, h('a', { href: '#/' }, 'Home'), h('span', null, '/'), h('span', null, c.name)),
    h('div', { class: 'tool-head' }, h('span', { class: 'sym', style: { '--cc': `var(--c-${id})` } }, c.sym), h('div', null, h('h1', null, c.name), h('p', null, c.desc))),
    h('div', { class: 'row', style: { marginBottom: '16px' } }, filter), g);
  draw();
}
function all() {
  renderNav('all');
  document.title = 'All tools · Offgrid';
  const filter = h('input', { type: 'search', placeholder: `Filter all ${TOOLS.length} tools…`, style: { maxWidth: '360px' } });
  const wrap = h('div');
  const draw = () => {
    const q = filter.value.trim().toLowerCase();
    wrap.replaceChildren(...CATS.map(c => { const l = toolsIn(c.id).filter(t => !q || match(t, q) > 0); return l.length ? section(`${c.name} (${l.length})`, l) : null; }).filter(Boolean));
  };
  filter.addEventListener('input', draw);
  app.replaceChildren(h('div', { class: 'crumbs' }, h('a', { href: '#/' }, 'Home'), h('span', null, '/'), h('span', null, 'All tools')), h('h1', { style: { marginBottom: '14px' } }, 'Every tool'), h('div', { class: 'row', style: { marginBottom: '8px' } }, filter), wrap);
  draw();
}

/* ---------- tool page ---------- */
let mountToken = 0;
async function tool(id) {
  const t = byId(id); if (!t) return notFound();
  renderNav(t.cat);
  document.title = t.name + ' · Offgrid';
  store.used(id);
  const token = ++mountToken;
  const body = h('div', { class: 'tool-body' }, h('div', { class: 'row center note' }, h('span', { class: 'spin' }), 'Loading tool…'));
  const head = h('div', { class: 'tool-head' }, symEl(t, true), h('div', null, h('h1', null, t.name), h('p', null, t.desc)), starBtn(t));
  const related = TOOLS.filter(x => x.id !== t.id && x.mod === t.mod && x.cat === t.cat).slice(0, 8);
  const rel = (related.length < 4 ? related.concat(toolsIn(t.cat).filter(x => x.id !== t.id && !related.includes(x)).slice(0, 8 - related.length)) : related);
  app.replaceChildren(...[
    h('div', { class: 'crumbs' }, h('a', { href: '#/' }, 'Home'), h('span', null, '/'), h('a', { href: '#/c/' + t.cat }, catOf(t.cat).name), h('span', null, '/'), h('span', null, t.name)),
    head, body,
    t.net ? h('p', { class: 'note net-note', style: { marginTop: '12px' } }, h('b', null, 'Needs a network. '), 'Everything else in the app works offline; this tool connects to another computer by nature.') : null,
    t.note ? h('p', { class: 'note warn-note', style: { marginTop: '12px' } }, t.note) : null,
    h('section', { class: 'section related' }, h('div', { class: 'section-head' }, h('h3', null, 'Related tools')), grid(rel))].filter(Boolean));
  const files = pendingFiles; pendingFiles = null;
  try {
    const mod = await import(BASE + 'tools/' + t.mod + '.js');
    if (token !== mountToken) return;
    body.replaceChildren();
    // Tools may pass null for optional parts; skip those instead of printing "null".
    body.append = (...k) => Element.prototype.append.apply(body, k.filter(x => x != null && x !== false));
    await (mod.default || mod.mount)(body, { tool: t, cfg: t.cfg || {}, files });
  } catch (e) {
    console.error(e);
    if (token === mountToken) body.replaceChildren(h('div', { class: 'err' }, 'This tool failed to load: ' + e.message));
  }
  app.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function notFound() { app.replaceChildren(h('h1', null, 'Not found'), h('p', null, h('a', { href: '#/' }, 'Back to all tools'))); }

/* ---------- search ---------- */
function match(t, q) {
  const n = t.name.toLowerCase(); const hay = t._hay || (t._hay = (t.name + ' ' + t.desc + ' ' + (t.kw || '') + ' ' + catOf(t.cat).name).toLowerCase());
  if (n === q) return 100; if (n.startsWith(q)) return 80;
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.every(w => hay.includes(w))) return 0;
  let s = 20; for (const w of words) { if (n.includes(w)) s += 15; if (new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(n)) s += 10; }
  return s;
}
const pal = document.getElementById('palette'), pin = document.getElementById('paletteInput'), plist = document.getElementById('paletteList');
let palSel = 0, palItems = [];
function openPalette() { pal.hidden = false; pin.value = ''; drawPalette(); pin.focus(); }
function closePalette() { pal.hidden = true; }
function drawPalette() {
  const q = pin.value.trim().toLowerCase();
  palItems = q ? TOOLS.map(t => [t, match(t, q) + Math.min(store.uses(t.id), 10)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 40).map(x => x[0])
    : [...new Set([...store.favs(), ...store.recent()])].map(byId).filter(Boolean).concat(TOOLS.filter(t => t.prio > 1)).filter((t, i, a) => a.indexOf(t) === i).slice(0, 20);
  palSel = 0;
  plist.replaceChildren(...palItems.map((t, i) => h('li', { class: i === 0 ? 'on' : '', role: 'option', onclick: () => go(t), onmousemove: () => setSel(i) },
    symEl(t, true), h('div', null, h('div', { class: 't' }, t.name), h('div', { class: 'd' }, t.desc)), h('span', { class: 'c' }, catOf(t.cat).name))));
  if (!palItems.length) plist.replaceChildren(h('li', null, h('span', { class: 'd' }, 'No tool matches. Try other words.')));
}
function setSel(i) { palSel = i; [...plist.children].forEach((li, j) => li.classList.toggle('on', j === i)); plist.children[i]?.scrollIntoView({ block: 'nearest' }); }
function go(t) { closePalette(); location.hash = '#/t/' + t.id; }
pin.addEventListener('input', drawPalette);
pin.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); setSel(Math.min(palSel + 1, palItems.length - 1)); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(Math.max(palSel - 1, 0)); }
  else if (e.key === 'Enter' && palItems[palSel]) go(palItems[palSel]);
  else if (e.key === 'Escape') closePalette();
});
pal.addEventListener('click', e => { if (e.target === pal) closePalette(); });
document.getElementById('searchBtn').addEventListener('click', openPalette);
document.getElementById('kbdHint').textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); pal.hidden ? openPalette() : closePalette(); }
  else if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) { e.preventDefault(); openPalette(); }
  else if (e.key === 'Escape' && !pal.hidden) closePalette();
});

/* ---------- theme ---------- */
document.getElementById('themeBtn').addEventListener('click', () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t; try { localStorage.setItem('og.theme', t); } catch {}
});

/* ---------- global drop: dropping files anywhere outside a tool's own drop area ---------- */
const gd = document.getElementById('globalDrop'); let dragDepth = 0;
addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files') && !location.hash.startsWith('#/t/')) { dragDepth++; gd.hidden = false; } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; gd.hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); dragDepth = 0; gd.hidden = true; if (!location.hash.startsWith('#/t/') && e.dataTransfer.files.length) suggest([...e.dataTransfer.files]); });

/* ---------- router ---------- */
function route() {
  const [, kind, id] = (location.hash || '#/').match(/^#\/?([^/]*)\/?(.*)$/) || [];
  if (kind === 't') tool(byId(decodeURIComponent(id))?.id ?? id);
  else if (kind === 'c') category(id);
  else if (kind === 'all') all();
  else if (kind === 'settings') { renderNav(null); document.title = 'Settings · Offgrid'; mountSettings(app); }
  else home();
}
addEventListener('hashchange', route);
document.getElementById('footCount').textContent = `${TOOLS.length} tools`;
route();

