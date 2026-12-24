// Calculator family. cfg = { inputs: controls spec, calc(state) => { big: [[k, v]], rows: [[k, v]], note, node, error } , note }
import { h, statGrid, kv, err, debounce } from '../assets/js/ui.js';
import { controls } from './_controls.js';

export default function mount(root, ctx) {
  const c = ctx.cfg; const state = {};
  const out = h('div', { class: 'stack' });
  const run = () => {
    let r; try { r = c.calc(state) || {}; } catch (e) { out.replaceChildren(err(e)); return; }
    if (r.error) return out.replaceChildren(h('div', { class: 'note' }, r.error));
    out.replaceChildren(...[r.big?.length ? statGrid(r.big.map(([k, v, small]) => [k, v, small ?? String(v).length > 14])) : null, r.rows?.length ? kv(r.rows) : null, r.node || null, r.note ? h('div', { class: 'note' }, r.note) : null].filter(Boolean));
  };
  const deb = debounce(run, 60);
  const ctl = controls(c.inputs || [], state, deb);
  root.append(ctl, out);
  if (c.note) root.append(h('div', { class: 'note' }, c.note));
  if (c.init) c.init(ctl, state, run);
  run();
}
