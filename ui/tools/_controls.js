// Build a row of controls from a small spec, keeping `state` in sync.
// spec item: { key, type: 'select'|'check'|'text'|'num'|'range'|'color'|'seg'|'textarea'|'date'|'datetime'|'time', label, options, value, min, max, step, unit, hint, placeholder, width }
import { h, field, select, check, num, range, seg, color, textarea } from '../assets/js/ui.js';

export function controls(spec = [], state = {}, onchange) {
  const wrap = h('div', { class: 'row' });
  for (const c of spec) {
    if (c.type === 'break') { wrap.append(h('div', { style: { flexBasis: '100%', height: 0 } })); continue; }
    let el, get;
    const v = c.value;
    switch (c.type) {
      case 'select': el = select(c.options, v); get = () => el.value; break;
      case 'check': { const ch = check(c.label, !!v); el = ch; get = () => ch.input.checked; break; }
      case 'num': el = num(v ?? '', { min: c.min, max: c.max, step: c.step ?? 'any', placeholder: c.placeholder || '' }); get = () => el.value === '' ? NaN : +el.value; break;
      case 'range': { const r = range(c.label, { min: c.min, max: c.max, step: c.step, value: v, unit: c.unit || '' }); el = r; get = () => r.value; break; }
      case 'color': el = color(v); get = () => el.value; break;
      case 'seg': { const sg = seg(c.options, v, () => { state[c.key] = sg.value; onchange && onchange(); }); el = sg; get = () => sg.value; break; }
      case 'textarea': el = textarea({ value: v ?? '', placeholder: c.placeholder || '' }); el.style.minHeight = (c.rows || 4) * 20 + 'px'; get = () => el.value; break;
      case 'date': case 'time': el = h('input', { type: c.type, value: v ?? '' }); get = () => el.value; break;
      case 'datetime': el = h('input', { type: 'datetime-local', value: v ?? '', step: 1 }); get = () => el.value; break;
      default: el = h('input', { type: 'text', value: v ?? '', placeholder: c.placeholder || '', spellcheck: false }); get = () => el.value;
    }
    state[c.key] = get();
    const upd = () => { state[c.key] = get(); onchange && onchange(); };
    el.addEventListener('input', upd); el.addEventListener('change', upd);
    const node = (c.type === 'check' || c.type === 'range') ? el : field(c.label, el, c.hint);
    if (c.width) node.style.width = c.width; else if (c.type === 'textarea') node.style.flexBasis = '100%';
    else if (!['check', 'range', 'seg', 'color'].includes(c.type)) node.style.minWidth = c.type === 'num' ? '120px' : '160px';
    if (c.type === 'num' || c.type === 'select' || c.type === 'text') node.style.flex = c.grow ? c.grow : '0 1 auto';
    node.ctrl = el; node.dataset.key = c.key;
    wrap.append(node);
  }
  wrap.state = state;
  return wrap;
}
