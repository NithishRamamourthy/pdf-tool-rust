// Business: documents and money/marketing calculators. Shared tools from other categories list here with `also: ['biz']`.
import { calc, t } from './_helpers.js';
import { N, M, P, CUR } from './util.js';

const C = 'biz';
const ok = (...v) => v.every(x => typeof x === 'number' && isFinite(x));
const need = 'Fill in the numbers above.';
const doc = (id, name, desc, type, kw, extra = {}) => t(C, id, name, desc, 'bizdoc', { type }, { kw, ...extra });

export default [
  doc('invoice-generator', 'Invoice Generator', 'Make a clean invoice with your logo, tax, discounts and payment details, then print it or save it as PDF.', 'invoice', 'invoice bill pdf tax invoice', { prio: 1 }),
  doc('receipt-generator', 'Receipt Generator', 'A paid receipt with items, tax and payment method, ready to print or save as PDF.', 'receipt', 'receipt paid'),
  doc('quote-estimate-generator', 'Quote / Estimate Generator', 'A quote or estimate with line items, an expiry date and a space for the client to accept.', 'quote', 'quotation estimate proposal'),
  doc('simple-bill-generator', 'Simple Bill Generator', 'A quick bill for a shop or service, with items and a total.', 'bill', 'bill cash memo'),
  doc('expense-report', 'Expense Report', 'List expenses with dates and categories, subtract any advance, and print it for approval.', 'expense', 'expenses reimbursement claim'),
  doc('packing-slip', 'Packing Slip', 'A packing list for a parcel, with item codes, quantities and the delivery address.', 'packing', 'packing list shipping'),
  doc('timesheet-to-invoice', 'Timesheet to Invoice', 'Log start and end times with breaks, and turn the hours into an invoice at your rate.', 'timesheet', 'timesheet hours billing'),
  doc('purchase-order-generator', 'Purchase Order Generator', 'A purchase order to a supplier, with item codes, prices, delivery date and ship-to address.', 'po', 'po purchase order supplier'),
  doc('proforma-invoice', 'Proforma Invoice', 'A proforma invoice to send before goods ship or work starts.', 'proforma', 'pro forma advance'),
  doc('credit-note', 'Credit Note', 'A credit note against an earlier invoice, for refunds and returns.', 'credit', 'credit memo refund'),

  calc(C, 'profit-margin-calculator', 'Profit Margin Calculator', 'Gross profit and margin from cost and selling price, or the price for a target margin.', {
    inputs: [CUR, { key: 'c', type: 'num', label: 'Cost', value: 60 }, { key: 'p', type: 'num', label: 'Selling price', value: 100 }, { key: 'm', type: 'num', label: 'or target margin %', value: '' }],
    calc: s => { if (ok(s.c, s.m)) { if (s.m >= 100) return { error: 'A margin must be under 100%.' }; const p = s.c / (1 - s.m / 100); return { big: [['Price for that margin', M(p, s.cur)], ['Profit', M(p - s.c, s.cur)]], rows: [['Markup', P((p - s.c) / s.c * 100)]] }; } if (!ok(s.c, s.p) || !s.p) return { error: need };
      return { big: [['Gross margin', P((s.p - s.c) / s.p * 100)], ['Profit', M(s.p - s.c, s.cur)]], rows: [['Markup', s.c ? P((s.p - s.c) / s.c * 100) : '—']], note: 'Margin is profit as a share of the price. Markup is profit as a share of the cost.' }; } }, { prio: 1, kw: 'gross margin profit' }),
  calc(C, 'markup-calculator', 'Markup Calculator', 'Selling price from cost and markup, and the margin it gives.', {
    inputs: [CUR, { key: 'c', type: 'num', label: 'Cost', value: 40 }, { key: 'k', type: 'num', label: 'Markup %', value: 50 }],
    calc: s => { if (!ok(s.c, s.k)) return { error: need }; const p = s.c * (1 + s.k / 100); return { big: [['Selling price', M(p, s.cur)], ['Profit', M(p - s.c, s.cur)]], rows: [['Margin', P((p - s.c) / p * 100)]] }; } }, { kw: 'markup price' }),
  calc(C, 'break-even-calculator', 'Break-even Calculator', 'How many units you must sell to cover fixed costs, and the revenue that takes.', {
    inputs: [CUR, { key: 'f', type: 'num', label: 'Fixed costs (per period)', value: 12000 }, { key: 'p', type: 'num', label: 'Price per unit', value: 45 }, { key: 'v', type: 'num', label: 'Variable cost per unit', value: 18 }, { key: 'target', type: 'num', label: 'Target profit (optional)', value: 0 }],
    calc: s => { if (!ok(s.f, s.p, s.v)) return { error: need }; const cm = s.p - s.v; if (cm <= 0) return { error: 'The price must be higher than the variable cost per unit.' }; const u = (s.f + (s.target || 0)) / cm;
      return { big: [[s.target ? 'Units for target profit' : 'Break-even units', N(Math.ceil(u), 0)], ['Break-even revenue', M(Math.ceil(u) * s.p, s.cur)]], rows: [['Contribution per unit', M(cm, s.cur)], ['Contribution margin', P(cm / s.p * 100)]] }; } }, { kw: 'breakeven units fixed costs' }),
  calc(C, 'revenue-calculator', 'Revenue Calculator', 'Revenue, cost and profit from units sold, with monthly and yearly views.', {
    inputs: [CUR, { key: 'u', type: 'num', label: 'Units sold', value: 350 }, { key: 'p', type: 'num', label: 'Price per unit', value: 29 }, { key: 'c', type: 'num', label: 'Cost per unit', value: 11 }, { key: 'per', type: 'select', label: 'Period', options: [['d', 'Per day'], ['w', 'Per week'], ['m', 'Per month'], ['y', 'Per year']], value: 'm' }, { key: 'g', type: 'num', label: 'Growth % per period', value: 0 }],
    calc: s => { if (!ok(s.u, s.p)) return { error: need }; const r = s.u * s.p, pr = r - s.u * (s.c || 0); const k = { d: 365, w: 52, m: 12, y: 1 }[s.per];
      return { big: [['Revenue', M(r, s.cur)], ['Profit', M(pr, s.cur)]], rows: [['Revenue per year', M(s.g ? r * (Math.pow(1 + s.g / 100, k) - 1) / (s.g / 100) : r * k, s.cur)], ['Profit margin', P(r ? pr / r * 100 : NaN)]] }; } }, { kw: 'sales income' }),
  calc(C, 'commission-calculator', 'Commission Calculator', 'Commission from a flat rate or tiers, with base pay.', {
    inputs: [CUR, { key: 's', type: 'num', label: 'Sales', value: 85000 }, { key: 'r', type: 'num', label: 'Flat rate %', value: 5 }, { key: 'base', type: 'num', label: 'Base pay', value: 0 }, { key: 'tiers', type: 'textarea', label: 'Or tiers, one per line: "up to amount, rate %" (last line can be "above, rate")', value: '', rows: 3, placeholder: '50000, 3\n100000, 5\nabove, 7' }],
    calc: s => { if (!ok(s.s)) return { error: need }; let com = 0; const tiers = s.tiers.trim() ? s.tiers.trim().split('\n').map(l => l.split(',').map(x => x.trim())) : null; const rows = [];
      if (tiers) { let prev = 0; for (const [cap, rate] of tiers) { const top = /above/i.test(cap) ? Infinity : +cap; const amt = Math.max(0, Math.min(s.s, top) - prev); if (amt > 0) { com += amt * +rate / 100; rows.push([`${M(prev, s.cur)} to ${top === Infinity ? 'above' : M(top, s.cur)} at ${rate}%`, M(amt * +rate / 100, s.cur)]); } prev = top; if (s.s <= top) break; } } else com = s.s * (s.r || 0) / 100;
      return { big: [['Commission', M(com, s.cur)], ['Total pay', M(com + (s.base || 0), s.cur)]], rows: [...rows, ['Effective rate', P(s.s ? com / s.s * 100 : NaN)]] }; } }, { kw: 'sales commission tiers' }),
  calc(C, 'roas-calculator', 'ROAS Calculator', 'Return on ad spend, and the ROAS you need to break even at your margin.', {
    inputs: [CUR, { key: 'r', type: 'num', label: 'Revenue from ads', value: 12500 }, { key: 'a', type: 'num', label: 'Ad spend', value: 3000 }, { key: 'm', type: 'num', label: 'Profit margin % (optional)', value: 40 }],
    calc: s => { if (!ok(s.r, s.a) || !s.a) return { error: need }; const roas = s.r / s.a; return { big: [['ROAS', N(roas, 2) + '×'], ['As a percent', P(roas * 100, 0)]], rows: ok(s.m) && s.m > 0 ? [['Break-even ROAS', N(100 / s.m, 2) + '×'], ['Profit after ad spend', M(s.r * s.m / 100 - s.a, s.cur)]] : [] }; } }, { also: ['social'], kw: 'ads advertising return' }),
  calc(C, 'conversion-rate-calculator', 'Conversion Rate Calculator', 'Conversion rate from visitors and conversions, and what a better rate would bring.', {
    inputs: [CUR, { key: 'v', type: 'num', label: 'Visitors', value: 18000 }, { key: 'c', type: 'num', label: 'Conversions', value: 410 }, { key: 'aov', type: 'num', label: 'Average order value (optional)', value: 65 }],
    calc: s => { if (!ok(s.v, s.c) || !s.v) return { error: need }; const cr = s.c / s.v * 100; return { big: [['Conversion rate', P(cr)]], rows: [['Visitors per conversion', N(s.v / s.c, 1)], ok(s.aov) ? ['Revenue', M(s.c * s.aov, s.cur)] : null, ok(s.aov) ? ['Revenue per visitor', M(s.c * s.aov / s.v, s.cur)] : null, ok(s.aov) ? [`At ${N(cr * 1.2, 2)}% (20% better)`, M(s.v * cr * 1.2 / 100 * s.aov, s.cur)] : null].filter(Boolean) }; } }, { also: ['social'], kw: 'cvr conversion' }),
  calc(C, 'ctr-calculator', 'CTR Calculator', 'Click-through rate from impressions and clicks.', {
    inputs: [{ key: 'i', type: 'num', label: 'Impressions', value: 52000 }, { key: 'c', type: 'num', label: 'Clicks', value: 940 }],
    calc: s => { if (!ok(s.i, s.c) || !s.i) return { error: need }; return { big: [['CTR', P(s.c / s.i * 100)]], rows: [['Impressions per click', N(s.i / s.c, 1)]] }; } }, { also: ['social'], kw: 'click through rate' }),
  calc(C, 'cpm-calculator', 'CPM Calculator', 'Cost per thousand impressions, or the cost or impressions for a given CPM.', {
    inputs: [CUR, { key: 'cost', type: 'num', label: 'Cost', value: 1500 }, { key: 'i', type: 'num', label: 'Impressions', value: 250000 }],
    calc: s => { if (!ok(s.cost, s.i) || !s.i) return { error: need }; return { big: [['CPM', M(s.cost / s.i * 1000, s.cur)]], rows: [['Cost per impression', M(s.cost / s.i, s.cur)], ['Impressions per ' + (s.cur || '') + '1', N(s.i / s.cost, 1)]] }; } }, { also: ['social'], kw: 'cost per mille thousand' }),
  calc(C, 'cpc-calculator', 'CPC Calculator', 'Cost per click, and cost per conversion if you add conversions.', {
    inputs: [CUR, { key: 'cost', type: 'num', label: 'Cost', value: 1500 }, { key: 'c', type: 'num', label: 'Clicks', value: 2100 }, { key: 'conv', type: 'num', label: 'Conversions (optional)', value: 64 }],
    calc: s => { if (!ok(s.cost, s.c) || !s.c) return { error: need }; return { big: [['CPC', M(s.cost / s.c, s.cur)]], rows: ok(s.conv) && s.conv ? [['Cost per conversion', M(s.cost / s.conv, s.cur)], ['Clicks per conversion', N(s.c / s.conv, 1)]] : [] }; } }, { also: ['social'], kw: 'cost per click ppc' }),
  t(C, 'image-signature-extractor', 'Image Signature Extractor', 'Lift a handwritten signature off a photo or scan into a transparent PNG, with the paper and shadows removed.', 'sigextract', {}, { also: ['image'], accepts: 'image/*', kw: 'signature transparent png scan' }),
];
