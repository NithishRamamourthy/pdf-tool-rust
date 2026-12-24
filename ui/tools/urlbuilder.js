// Query-string builder and UTM link builder.
import { h, field, input, btn, outBox, copy, select } from '../assets/js/ui.js';

export default function mount(root, ctx) {
  const utm = ctx.cfg.mode === 'utm';
  const base = input({ value: utm ? 'https://example.com/landing' : 'https://api.example.com/search', placeholder: 'https://…' });
  const rows = h('div', { class: 'stack' }); const out = outBox(''); const qsOut = outBox('');
  const list = [];
  const UTM = [['utm_source', 'Source', 'newsletter, google, facebook', true], ['utm_medium', 'Medium', 'email, cpc, social', true], ['utm_campaign', 'Campaign', 'summer_sale', true], ['utm_term', 'Term', 'paid keyword (optional)'], ['utm_content', 'Content', 'banner_a (optional)'], ['utm_id', 'Campaign ID', 'optional']];
  function addRow(k = '', v = '', label, ph) {
    const kk = input({ value: k, placeholder: 'name', class: 'mono' }); const vv = input({ value: v, placeholder: ph || 'value' });
    const r = h('div', { class: 'row' }, label ? h('div', { style: { minWidth: '150px' } }, h('b', null, label), h('div', { class: 'note mono' }, k)) : field('Name', kk), field(label ? '' : 'Value', vv), label ? null : btn('Remove', () => { list.splice(list.indexOf(item), 1); r.remove(); run(); }, 'small ghost'));
    const item = { kk, vv, label }; list.push(item); rows.append(r);
    [kk, vv].forEach(x => x.addEventListener('input', run));
  }
  const lower = utm ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, onchange: () => run() }), ' Lowercase and use _ for spaces') : null;
  function run() {
    let u; try { u = new URL(base.value.trim()); } catch { out.set('Enter a full URL starting with https://'); return; }
    for (const { kk, vv } of list) { let v = vv.value.trim(); if (!kk.value.trim() || (utm && !v)) continue; if (lower?.firstChild.checked) v = v.toLowerCase().replace(/\s+/g, '_'); u.searchParams.set(kk.value.trim(), v); }
    out.set(u.toString()); qsOut.set(u.search);
  }
  base.addEventListener('input', run);
  if (utm) UTM.forEach(([k, l, ph]) => addRow(k, k === 'utm_source' ? 'newsletter' : k === 'utm_medium' ? 'email' : k === 'utm_campaign' ? 'december_launch' : '', l, ph));
  else { addRow('q', 'offline tools'); addRow('page', '2'); addRow('sort', 'newest'); }
  root.append(field(utm ? 'Website URL' : 'Base URL', base), rows, utm ? lower : btn('+ Add parameter', () => { addRow(); }, 'small'),
    field('Full link', out), utm ? null : field('Query string only', qsOut), btn('Copy link', () => copy(out.text), 'primary'),
    utm ? h('div', { class: 'note' }, 'Source, medium and campaign are the three tags most analytics tools need.') : null);
  run();
}
