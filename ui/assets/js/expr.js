// Safe math expression evaluator (no eval). Supports + - * / ^ % !, parentheses, functions and constants.
const FN = {
  sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round, trunc: Math.trunc, sign: Math.sign,
  max: Math.max, min: Math.min, hypot: Math.hypot, pow: Math.pow, atan2: Math.atan2, logb: (x, b) => Math.log(x) / Math.log(b), root: (x, n) => x < 0 && n % 2 ? -Math.pow(-x, 1 / n) : Math.pow(x, 1 / n),
  fact: x => factorial(x), nCr: (n, r) => factorial(n) / (factorial(r) * factorial(n - r)), nPr: (n, r) => factorial(n) / factorial(n - r), mod: (a, b) => ((a % b) + b) % b, gcd: (a, b) => gcd(a, b), lcm: (a, b) => a / gcd(a, b) * b,
  avg: (...a) => a.reduce((x, y) => x + y, 0) / a.length, sum: (...a) => a.reduce((x, y) => x + y, 0), rand: () => Math.random(), deg: x => x * 180 / Math.PI, rad: x => x * Math.PI / 180,
};
const TRIG = new Set(['sin', 'cos', 'tan', 'asin', 'acos', 'atan']);
const CONST = { pi: Math.PI, π: Math.PI, e: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2, inf: Infinity };
export function gcd(a, b) { a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b)); while (b) [a, b] = [b, a % b]; return a; }
export function factorial(n) { if (n < 0 || !Number.isInteger(n)) { return Math.exp(lgamma(n + 1)); } if (n > 170) return Infinity; let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }
function lgamma(z) { const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61503916999185, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]; if (z < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * z))) - lgamma(1 - z); z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i); const t = z + g + 0.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x); }
export function evaluate(src, { deg = false, vars = {} } = {}) {
  const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/√/g, 'sqrt').replace(/\*\*/g, '^').replace(/,(?=\d{3}\b)(?![^(]*\))/g, '');
  const toks = []; const re = /\s*(\d+\.?\d*(?:e[-+]?\d+)?|\.\d+(?:e[-+]?\d+)?|[a-zA-Zπ_][\w]*|\*\*|[-+*/^%!(),])/gy; let m, i = 0;
  re.lastIndex = 0; while (re.lastIndex < s.length) { const start = re.lastIndex; m = re.exec(s); if (!m) { if (/^\s*$/.test(s.slice(start))) break; throw new Error(`Unexpected "${s.slice(start).trim()[0]}"`); } toks.push(m[1]); }
  let p = 0; const peek = () => toks[p], next = () => toks[p++];
  const expect = t => { if (next() !== t) throw new Error(`Expected "${t}"`); };
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const o = next(); const r = term(); v = o === '+' ? v + r : v - r; } return v; }
  function term() { let v = unary(); while (peek() === '*' || peek() === '/' || peek() === '%' || (peek() && /^[\d.(a-zA-Zπ]/.test(peek()))) { let o = peek(); if (o === '*' || o === '/' || o === '%') next(); else o = '*'; const r = unary(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; }
  function unary() { if (peek() === '-') { next(); return -unary(); } if (peek() === '+') { next(); return unary(); } return power(); }
  function power() { let b = postfix(); if (peek() === '^') { next(); const e = unary(); b = Math.pow(b, e); } return b; }
  function postfix() { let v = atom(); while (peek() === '!' || peek() === '%' && (toks[p + 1] == null || /[)+\-*/^]/.test(toks[p + 1]))) { const o = next(); v = o === '!' ? factorial(v) : v / 100; } return v; }
  function atom() {
    const t = next(); if (t == null) throw new Error('The expression ends too early.');
    if (t === '(') { const v = expr(); expect(')'); return v; }
    if (/^[\d.]/.test(t)) return parseFloat(t);
    if (t in CONST) return CONST[t]; if (t in vars) return vars[t];
    if (t in FN) { expect('('); const args = []; if (peek() !== ')') { args.push(expr()); while (peek() === ',') { next(); args.push(expr()); } } expect(')');
      if (TRIG.has(t)) { const f = Math[t]; if (t.startsWith('a')) { const r = f(args[0]); return deg ? r * 180 / Math.PI : r; } const x = deg ? args[0] * Math.PI / 180 : args[0]; const r = f(x); return Math.abs(r) < 1e-15 ? 0 : Math.abs(r) > 1e15 ? (t === 'tan' ? Infinity : r) : r; }
      return FN[t](...args); }
    throw new Error(`Unknown name "${t}"`);
  }
  const v = expr(); if (p < toks.length) throw new Error(`Unexpected "${toks[p]}"`); return v;
}
export const fmtResult = v => typeof v !== 'number' ? String(v) : !isFinite(v) ? (isNaN(v) ? 'Not a number' : v > 0 ? '∞' : '-∞') : Math.abs(v) >= 1e16 || (Math.abs(v) < 1e-9 && v !== 0) ? v.toExponential(10).replace(/\.?0+e/, 'e') : String(+v.toPrecision(14));
