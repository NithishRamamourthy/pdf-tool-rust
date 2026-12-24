// Calculators: set known inputs, then check the figures against values worked out by hand
// (or with Python) for those inputs. Every case uses inputs that differ from the tool's own defaults.
const cx = (sets, ...expect) => async t => {
  for (const [k, v] of Object.entries(sets)) await t.set(k, v);
  await t.wait(350);
  await t.noErrors();
  const s = await t.text();
  const fns = expect.filter(e => typeof e === 'function');
  t.has(s, expect.filter(e => typeof e !== 'function'));
  for (const f of fns) await f(s, t);
};
const pad = n => String(n).padStart(2, '0');
const local = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export default {
  'percentage-calculator': async t => {
    await cx({ x: 20, y: 150 }, '20% of 150 30', 'Y plus X% 180', 'Y minus X% 120')(t);
    await cx({ mode: 'is', x: 30, y: 120 }, /30 is 25% of 120|25%/)(t);
    await cx({ mode: 'whole', x: 45, y: 15 }, /300/)(t);
  },
  'percentage-change': cx({ a: 50, b: 40 }, /Decrease 20%/, /Difference -?10/),
  'ratio-calculator': cx({ a: 1280, b: 1024 }, 'Simplest form 5 : 4', 'Share of A 55.56%', 'Share of B 44.44%'),
  'proportion-calculator': cx({ a: 2, b: 5, c: 8 }, 'X 20', '2 / 5 = 8 / 20'),
  'aspect-ratio-calculator': cx({ w: 1024, h: 768, nw: 800, nh: '' }, 'Ratio 4:3', 'New size 800 × 600'),
  'discount-calculator': cx({ p: 200, d: 10, d2: 10, tax: 10 }, 'You pay $178.20', 'Total discount 19%', 'Tax $16.20'),
  'tip-calculator': cx({ b: 100, t: 15, n: 3 }, 'Tip $15.00', 'Total $115.00', 'Each person $38.33'),
  'split-bill-calculator': async t => {
    await cx({ b: 100, n: 4, tip: 10, tax: 0 }, 'Each person pays $27.50', 'Total with extras $110.00')(t);
    await t.seg('By what each had'); await cx({ tip: 0, tax: 0, items: 'Ana: 10, 5\nBen: 20' }, /Ana\D*15\.00/, /Ben\D*20\.00/)(t);
  },
  'vat-gst-sales-tax': async t => { await t.seg('Remove tax'); await cx({ a: 115, r: 15 }, 'Before tax $100.00', 'Tax $15.00')(t); },
  'unit-price-comparison': cx({ list: 'Pack A, 2, 100\nPack B, 3, 200', per: 100 }, 'Best value Pack B', /Pack A \$2\.00 100 \$2\.00 \+33\.3%/),
  'simple-interest': cx({ p: 2000, r: 4, y: 5 }, 'Interest $400.00', 'Total $2,400.00'),
  'compound-interest': cx({ p: 1000, r: 12, y: 1, n: '12', c: 0 }, 'Final balance $1,126.83', 'Interest earned $126.83', 'Effective yearly rate 12.683%'),
  'cagr-calculator': cx({ a: 100, b: 200, y: 10 }, 'CAGR 7.18%', 'Total growth 100%', 'Multiple 2×'),
  'loan-calculator': cx({ p: 10000, r: 6, y: 2, freq: '12', x: 0 }, 'Repayment per month $443.21', 'Total interest $636.95', 'Total paid $10,636.95'),
  'emi-calculator': cx({ p: 100000, r: 12, m: 12, fee: 0 }, 'EMI ₹8,884.88', 'Total interest ₹6,618.55'),
  'mortgage-calculator': cx({ price: 500000, dep: 100000, r: 5, y: 25, freq: '12', x: 0 }, 'Repayment per month $2,338.36', 'Loan amount $400,000.00', 'Loan to value ratio 80%', 'Total interest $301,508.05'),
  'sip-calculator': cx({ a: 1000, r: 12, y: 1, step: 0 }, 'Future value ₹12,809.33', 'Invested ₹12,000.00'),
  'inflation-calculator': cx({ a: 1000, r: 5, y: 2 }, '$1,102.50', '$907.03', 'Total price rise 10.25%'),
  'savings-goal-calculator': cx({ g: 12000, c: 0, m: 12, r: 0 }, 'Save each month $1,000.00'),
  'rule-of-72': cx({ r: 6, y: '' }, 'Years to double (rule of 72) 12', 'Exact 11.9', 'Years to triple 18.85'),
  'roi-calculator': cx({ a: 1000, b: 1500, y: 1 }, 'ROI 50%', 'Gain $500.00', 'Yearly rate (annualised) 50%'),
  'hourly-annual-salary': cx({ a: 52000, per: 'y', hpw: 40, dpw: 5, wpy: 52 }, 'Per hour $25.00', 'Per week $1,000.00', 'Per day $200.00'),
  'freelance-rate-calculator': cx({ inc: 70000, exp: 0, tax: 30, h: 20, off: 2, buf: 0 }, 'Hourly rate $100.00', 'Revenue needed per year $100,000.00', 'Billable hours per year 1,000'),
  'date-difference': cx({ a: '2024-02-01', b: '2024-03-01' }, 'Total days 29', 'Weeks 4 weeks and 1 day'),
  'add-subtract-days': async t => {
    await cx({ d: '2024-01-31', n: 1, u: 'm' }, 'ISO date 2024-02-29')(t);
    await cx({ d: '2027-01-08', n: 3, u: 'b' }, 'ISO date 2027-01-13')(t);
    await t.set('op', 'Subtract'); await cx({ d: '2024-03-01', n: 1, u: 'd' }, 'ISO date 2024-02-29')(t);
  },
  'working-days-calculator': cx({ a: '2027-01-04', b: '2027-01-15', inc: true, hol: '2027-01-26' }, 'Working days 10', 'Calendar days 12', 'Weekend days 2'),
  'age-calculator': cx({ b: '1990-01-15', on: '2020-03-20' }, 'Age 30 years, 2 months, 5 days', 'Born on a Monday'),
  'time-calculator': async t => {
    await cx({ a: '08:00', b: '12:30', brk: 15 }, 'Time between 4 h 15 min', 'In decimal hours 4.25', 'Minutes 255')(t);
    await t.seg('Add up times'); await cx({ list: '1:30\n2:45\n-0:15' }, /4 h 0 min|4:00/)(t);
  },
  'duration-calculator': cx({ a: '2026-01-01T00:00', b: '2026-01-02T06:30' }, 'Duration 1d 6h 30m 0s', 'Hours 30.5'),
  'week-number': cx({ d: '2021-01-03' }, 'ISO week 53', 'ISO week-year 2020', 'ISO week date 2020-W53-7'),
  'iso-8601-formatter': cx({ tz: 'utc', s: '2024-03-05T14:30:00Z' }, '2024-03-05T14:30:00.000Z', 'Week date 2024-W10-2', 'Ordinal date 2024-065', 'Unix seconds 1709649000'),
  'relative-time': async t => { const d = new Date(Date.now() - 2 * 86400e3 - 60e3); await cx({ d: local(d), lang: 'en', num: 'auto' }, /Relative 2 days ago/)(t); },
  'countdown': async t => { const d = new Date(Date.now() + 3 * 86400e3 + 2 * 3600e3 + 5 * 60e3); await cx({ name: 'Test', d: local(d) }, /Days 3 Hours 0?2 Minutes 0?[3-5]/)(t); },
  'average-calculator': cx({ v: '1, 2, 3, 4, 100' }, 'Mean 22', 'Median 3', 'Sum 110', 'Range 99'),
  'weighted-average': cx({ v: '90, 1\n60, 2' }, 'Weighted average 70', 'Plain average 75', 'Total weight 3'),
  'prime-number-checker': async t => {
    await cx({ n: '1000000007' }, /Yes, it is prime/)(t);
    await cx({ n: '91' }, /No/, /7 × 13/)(t);
  },
  'gcd-lcm-calculator': cx({ v: '12, 18' }, 'GCD (HCF) 6', 'LCM 36', '12 in prime factors 2^2 × 3'),
  'factorial-calculator': cx({ n: 20 }, '2432902008176640000', 'Digits 19', 'Trailing zeros 4'),
  'exponent-root-calculator': cx({ x: 3, n: 4 }, '3^4 81', /4th root of 3 1\.31607401/),
  'logarithm-calculator': cx({ x: 8, b: 2 }, 'log base 2 of 8 3', /Natural log \(ln\) 2\.0794415416/),
  'modulo-calculator': cx({ a: '17', n: '5' }, 'a mod n (always positive) 2', 'Quotient (rounded down) 3'),
  'quadratic-equation-solver': async t => {
    await cx({ a: 1, b: 2, c: 5 }, /-1 \+ 2i/, /-1 − 2i|-1 - 2i/, 'Discriminant b² − 4ac -16')(t);
    await cx({ a: 2, b: -4, c: 2 }, /One repeated real root/, 'x (double root) 1')(t);
  },
  'fraction-calculator': async t => {
    await cx({ a: '1/3', op: '+', b: '1/6' }, 'Result 1/2', 'Decimal 0.5')(t);
    await cx({ a: '2/3', op: '/', b: '4/9' }, 'Result 3/2', 'Mixed number 1 1/2')(t);
  },
  'dpi-print-size': cx({ w: 2400, h: 1800, dpi: 300, pw: '', ph: '' }, 'Print size 20.3 × 15.2 cm', 'In inches 8 × 6 in'),
  'resolution-calculator': cx({ w: 1920, h: 1080, d: 24 }, 'Pixel density 91.8 PPI', 'Megapixels 2.07', 'Aspect ratio 16:9'),
  'px-rem-em-converter': async t => { await t.set('u', 'rem'); await cx({ v: 2, base: 16 }, 'px 32px')(t); },
  'viewport-unit-calculator': async t => { await t.set('u', 'vw'); await cx({ v: 50, w: 1200, h: 800 }, 'px 600px', 'vh 75vh')(t); },
  '8px-grid-calculator': cx({ v: 50, g: '8' }, 'Nearest 48px', 'Round down 48px', 'Round up 56px'),
  'golden-ratio-calculator': cx({ v: 100 }, 'Longer part 61.803', 'Shorter part 38.197'),
  'bmi-calculator': async t => {
    await cx({ hc: 180, w: 81 }, 'BMI 25', 'Above the healthy range', 'Healthy weight range for this height 59.9 to 80.7 kg')(t);
    await t.set('sys', 'Imperial'); await cx({ hc: 70, w: 154 }, 'BMI 22.1')(t);
  },
  'calorie-calculator-tdee': async t => { await t.set('sex', 'Female'); await cx({ age: 40, h: 165, w: 60, act: '1.2' }, 'Resting (BMR) 1,270 kcal', 'Daily energy use (TDEE) 1,524 kcal')(t); },
  'fuel-cost-calculator': cx({ d: 100, eff: 10, p: 2, n: 2 }, 'Fuel cost $20.00', 'Fuel needed 10 L', 'Per person $10.00'),
  'electricity-cost-calculator': cx({ w: 100, h: 10, p: 0.25, n: 1 }, 'Per day $0.25', 'Per year $91.25', 'Energy per day 1 kWh'),
  'running-pace-calculator': cx({ d: 5, t: '25:00' }, 'Pace per km 5:00', 'Speed 12 km/h'),
  'number-base-converter': async t => {
    await cx({ b: '16', v: 'ff' }, 'Decimal 255', 'Binary 11111111')(t);
    await cx({ b: '2', v: '1010' }, 'Decimal 10', 'Hexadecimal A')(t);
  },
  'roman-numeral-converter': async t => {
    await cx({ v: 'MCMXCIV' }, /1994/)(t);
    await cx({ v: '3999' }, 'MMMCMXCIX')(t);
  },
  'number-to-words': async t => {
    await cx({ v: '1005', sys: 'intl' }, /In words one thousand (and )?five/)(t);
    await cx({ v: '150000', sys: 'indian' }, /one lakh fifty thousand/)(t);
  },
  'amount-in-words-cheque-writer': cx({ v: '101.05', cur: 'USD', caps: 'sentence', only: true }, /One hundred (and )?one dollars and five cents only/),
  'profit-margin-calculator': async t => {
    await cx({ c: 75, p: 100, m: '' }, 'Gross margin 25%', 'Profit $25.00', 'Markup 33.33%')(t);
    await cx({ c: 30, p: '', m: 50 }, /\$60\.00/)(t);
  },
  'markup-calculator': cx({ c: 100, k: 25 }, 'Selling price $125.00', 'Profit $25.00', 'Margin 20%'),
  'break-even-calculator': cx({ f: 1000, p: 10, v: 6, target: 0 }, 'Break-even units 250', 'Break-even revenue $2,500.00', 'Contribution margin 40%'),
  'revenue-calculator': cx({ u: 100, p: 10, c: 4, per: 'm', g: 0 }, 'Revenue $1,000.00', 'Profit $600.00', 'Revenue per year $12,000.00', 'Profit margin 60%'),
  'commission-calculator': async t => {
    await cx({ s: 10000, r: 10, base: 500, tiers: '' }, 'Commission $1,000.00', 'Total pay $1,500.00')(t);
    await cx({ base: 0, tiers: '5000, 5\nabove, 10' }, 'Commission $750.00', 'Effective rate 7.5%')(t);
  },
  'roas-calculator': cx({ r: 5000, a: 1000, m: 50 }, 'ROAS 5×', 'Break-even ROAS 2×', 'Profit after ad spend $1,500.00'),
  'conversion-rate-calculator': cx({ v: 1000, c: 50, aov: 20 }, 'Conversion rate 5%', 'Visitors per conversion 20', 'Revenue $1,000.00', 'Revenue per visitor $1.00'),
  'ctr-calculator': cx({ i: 1000, c: 25 }, 'CTR 2.5%', 'Impressions per click 40'),
  'cpm-calculator': cx({ cost: 50, i: 10000 }, 'CPM $5.00'),
  'cpc-calculator': cx({ cost: 100, c: 50, conv: 5 }, 'CPC $2.00', 'Cost per conversion $20.00', 'Clicks per conversion 10'),
};
