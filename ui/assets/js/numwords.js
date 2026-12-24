// Numbers to English words (international or Indian grouping) and Roman numerals.
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = ' ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function below1000(n) { const hh = Math.floor(n / 100), r = n % 100; const p = []; if (hh) p.push(ONES[hh] + ' hundred'); if (r) p.push((hh ? 'and ' : '') + (r < 20 ? ONES[r] : TENS[Math.floor(r / 10)] + (r % 10 ? '-' + ONES[r % 10] : ''))); return p.join(' '); }
export function intWords(n, system = 'intl') {
  n = BigInt(n); if (n === 0n) return 'zero'; if (n < 0n) return 'minus ' + intWords(-n, system);
  const parts = [];
  if (system === 'indian') {
    const crore = n / 10000000n; let rest = n % 10000000n;
    if (crore) parts.push(intWords(crore, crore >= 10000000n ? 'indian' : 'intl') + ' crore');
    const lakh = rest / 100000n; rest %= 100000n; if (lakh) parts.push(below1000(Number(lakh)) + ' lakh');
    const th = rest / 1000n; rest %= 1000n; if (th) parts.push(below1000(Number(th)) + ' thousand');
    if (rest) parts.push((parts.length && rest < 100n ? 'and ' : '') + below1000(Number(rest)));
    return parts.join(' ');
  }
  const SC = ['', ' thousand', ' million', ' billion', ' trillion', ' quadrillion', ' quintillion', ' sextillion', ' septillion'];
  let i = 0; while (n > 0n) { const chunk = Number(n % 1000n); if (chunk) parts.unshift((i === 0 && parts.length === 0 && n >= 1000n && chunk < 100 ? 'and ' : '') + below1000(chunk) + SC[i]); n /= 1000n; i++; if (i >= SC.length && n > 0n) throw new Error('That number is too large.'); }
  return parts.join(' ').replace(/^and /, '');
}
export function numberWords(str, system) {
  const s = String(str).trim().replace(/[, _]/g, ''); if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error('Enter a number like 1234.56');
  const [i, d] = s.split('.'); let w = intWords(i, system);
  if (d) w += ' point ' + [...d].map(x => ONES[+x]).join(' ');
  return w;
}
export const CURRENCIES = { AUD: ['dollar', 'dollars', 'cent', 'cents'], USD: ['dollar', 'dollars', 'cent', 'cents'], NZD: ['dollar', 'dollars', 'cent', 'cents'], CAD: ['dollar', 'dollars', 'cent', 'cents'], SGD: ['dollar', 'dollars', 'cent', 'cents'], EUR: ['euro', 'euros', 'cent', 'cents'], GBP: ['pound', 'pounds', 'penny', 'pence'], INR: ['rupee', 'rupees', 'paisa', 'paise'], JPY: ['yen', 'yen', '', ''], ZAR: ['rand', 'rand', 'cent', 'cents'], AED: ['dirham', 'dirhams', 'fils', 'fils'] };
export function amountWords(str, cur = 'AUD', { only = true, caps = 'sentence', system } = {}) {
  const s = String(str).trim().replace(/[, _$€£₹¥]/g, ''); if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('Enter an amount like 1250.75');
  const [i, d = ''] = s.split('.'); const cents = +(d + '00').slice(0, 2); const [one, many, sub, subs] = CURRENCIES[cur] || CURRENCIES.AUD;
  let w = `${intWords(i, system || (cur === 'INR' ? 'indian' : 'intl'))} ${BigInt(i) === 1n ? one : many}`;
  if (cents && sub) w += ` and ${intWords(cents)} ${cents === 1 ? sub : subs}`;
  if (only) w += ' only';
  return caps === 'upper' ? w.toUpperCase() : caps === 'title' ? w.replace(/\b[a-z]/g, c => c.toUpperCase()) : w[0].toUpperCase() + w.slice(1);
}
const ROM = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export function toRoman(n) { n = Math.floor(+n); if (!(n > 0 && n < 4000)) throw new Error('Roman numerals cover 1 to 3999.'); let r = ''; for (const [v, s] of ROM) while (n >= v) { r += s; n -= v; } return r; }
export function fromRoman(s) { s = s.toUpperCase().trim(); if (!/^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(s) || !s) throw new Error('Not a valid Roman numeral.'); let n = 0, i = 0; for (const [v, r] of ROM) while (s.startsWith(r, i)) { n += v; i += r.length; } return n; }
