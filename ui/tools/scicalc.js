// Scientific calculator with keypad, history, memory and degree/radian modes. cfg.pro adds variables and a function table.
import { h, input, btn, seg, table, err, copy } from '../assets/js/ui.js';
import { evaluate, fmtResult } from '../assets/js/expr.js';
import { store } from '../assets/js/store.js';

export default function mount(root, ctx) {
  const pro = ctx.cfg.pro;
  const disp = input({ class: 'mono calc-disp', placeholder: '0', autocomplete: 'off' });
  const res = h('div', { class: 'calc-res mono' }, '0'); const msg = h('div');
  const angle = seg([['deg', 'DEG'], ['rad', 'RAD']], store.get('calc.angle', 'deg'), () => { store.set('calc.angle', angle.value); live(); });
  let ans = 0, mem = 0; const hist = store.get('calc.hist', []); const histBox = h('div');
  const vars = store.get('calc.vars', { x: 2, y: 3 });
  const varsBox = h('div');
  function calc(s) { return evaluate(s, { deg: angle.value === 'deg', vars: { ans, Ans: ans, mem, ...(pro ? vars : {}) } }); }
  function live() { msg.replaceChildren(); if (!disp.value.trim()) { res.textContent = '0'; return; } try { res.textContent = '= ' + fmtResult(calc(disp.value)); res.classList.remove('dim'); } catch { res.classList.add('dim'); } }
  function equals() {
    const s = disp.value.trim(); if (!s) return;
    if (pro) { const m = s.match(/^([a-zA-Z_]\w*)\s*=\s*(.+)$/); if (m && m[1] !== 'ans') { try { vars[m[1]] = calc(m[2]); store.set('calc.vars', vars); drawVars(); disp.value = ''; res.textContent = `${m[1]} = ${fmtResult(vars[m[1]])}`; } catch (e) { msg.replaceChildren(err(e)); } return; } }
    try { const v = calc(s); ans = v; hist.unshift([s, fmtResult(v)]); hist.length = Math.min(hist.length, 30); store.set('calc.hist', hist); drawHist(); disp.value = fmtResult(v); res.textContent = '= ' + fmtResult(v); }
    catch (e) { msg.replaceChildren(err(e)); }
  }
  const ins = t => { const a = disp.selectionStart ?? disp.value.length, b = disp.selectionEnd ?? a; disp.setRangeText(t, a, b, 'end'); disp.focus(); live(); };
  const K = (label, act, cls = '') => h('button', { type: 'button', class: 'ck ' + cls, onclick: act }, label);
  const fnk = (l, t = l + '(') => K(l, () => ins(t), 'fn');
  const pad = h('div', { class: 'calc-pad' },
    fnk('sin'), fnk('cos'), fnk('tan'), fnk('ln'), fnk('log'), K('(', () => ins('(')), K(')', () => ins(')')), K('AC', () => { disp.value = ''; live(); }, 'op'), K('⌫', () => { disp.value = disp.value.slice(0, -1); live(); }, 'op'),
    fnk('sin⁻¹', 'asin('), fnk('cos⁻¹', 'acos('), fnk('tan⁻¹', 'atan('), fnk('eˣ', 'exp('), fnk('10ˣ', '10^'), K('7', () => ins('7')), K('8', () => ins('8')), K('9', () => ins('9')), K('÷', () => ins('/'), 'op'),
    fnk('√', 'sqrt('), fnk('∛', 'cbrt('), fnk('x²', '^2'), fnk('xʸ', '^'), fnk('x!', '!'), K('4', () => ins('4')), K('5', () => ins('5')), K('6', () => ins('6')), K('×', () => ins('*'), 'op'),
    fnk('π', 'pi'), fnk('e', 'e'), fnk('|x|', 'abs('), fnk('1/x', '1/'), fnk('%', '%'), K('1', () => ins('1')), K('2', () => ins('2')), K('3', () => ins('3')), K('−', () => ins('-'), 'op'),
    K('M+', () => { try { mem += calc(disp.value || '0'); toastM(); } catch { } }, 'fn'), K('M−', () => { try { mem -= calc(disp.value || '0'); toastM(); } catch { } }, 'fn'), K('MR', () => ins('mem'), 'fn'), K('MC', () => { mem = 0; toastM(); }, 'fn'), fnk('Ans', 'ans'), K('0', () => ins('0')), K('.', () => ins('.')), K('=', equals, 'eq'), K('+', () => ins('+'), 'op'));
  const memInfo = h('span', { class: 'note' }); const toastM = () => { memInfo.textContent = mem ? `Memory: ${fmtResult(mem)}` : ''; };
  function drawHist() { histBox.replaceChildren(hist.length ? table(['Expression', 'Result'], hist.map(([e, r]) => [h('a', { href: '#', onclick: ev => { ev.preventDefault(); disp.value = e; live(); } }, e), h('a', { href: '#', onclick: ev => { ev.preventDefault(); ins(r); } }, r)])) : h('div', { class: 'note' }, 'No calculations yet.')); }
  function drawVars() { varsBox.replaceChildren(table(['Variable', 'Value', ''], Object.entries(vars).map(([k, v]) => [k, fmtResult(v), btn('Delete', () => { delete vars[k]; store.set('calc.vars', vars); drawVars(); }, 'small ghost')]))); }
  disp.addEventListener('input', live);
  disp.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); equals(); } if (e.key === 'Escape') { disp.value = ''; live(); } });
  root.append(h('div', { class: 'calc' }, h('div', { class: 'row' }, angle, memInfo, btn('Copy result', () => copy(res.textContent.replace(/^= /, '')), 'small')), disp, res, msg, pad),
    h('div', { class: 'note' }, 'Type with the keyboard too. Enter calculates. Supports sin cos tan asin acos atan sinh cosh tanh ln log log2 logb(x,b) sqrt cbrt root(x,n) abs exp floor ceil round fact nCr(n,r) nPr(n,r) gcd lcm mod min max avg sum hypot, and constants pi, e, phi.'));
  if (pro) {
    const fx = input({ value: 'x^2 - 3*x + 1', class: 'mono' }); const a = input({ value: '-2', style: { width: '80px' } }), b = input({ value: '5', style: { width: '80px' } }), st = input({ value: '1', style: { width: '80px' } }); const tbl = h('div');
    const runT = () => { try { const rows = []; for (let x = +a.value, i = 0; x <= +b.value + 1e-9 && i < 500; x += +st.value || 1, i++) rows.push([fmtResult(+x.toFixed(10)), fmtResult(evaluate(fx.value, { deg: angle.value === 'deg', vars: { ...vars, x } }))]); tbl.replaceChildren(table(['x', 'f(x)'], rows, { numeric: [0, 1] })); } catch (e) { tbl.replaceChildren(err(e)); } };
    [fx, a, b, st].forEach(x => x.addEventListener('input', runT));
    root.append(h('h3', null, 'Variables'), h('div', { class: 'note' }, 'Store a value by typing, for example, rate = 0.065 and pressing Enter. Then use rate in any expression.'), varsBox,
      h('h3', null, 'Function table'), h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'f(x) ='), fx), h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'from'), a), h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'to'), b), h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'step'), st)), tbl);
    drawVars(); runT();
  }
  root.append(h('h3', null, 'History'), histBox, btn('Clear history', () => { hist.length = 0; store.set('calc.hist', hist); drawHist(); }, 'small ghost'));
  drawHist(); disp.focus();
}
