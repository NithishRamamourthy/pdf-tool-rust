// Business documents: invoice, proforma, quote, receipt, simple bill, credit note, purchase order,
// packing slip, expense report and timesheet-to-invoice. Live A4 preview, print to PDF, HTML/JSON export.
import { h, field, btn, select, check, color, toast, download, readDataURL, escapeHTML as E, readText } from '../assets/js/ui.js';
import { store } from '../assets/js/store.js';
import { printHTML } from '../assets/js/print.js';

const today = () => new Date().toLocaleDateString('en-CA');
const plus = (d, n) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); };
const CURS = ['AUD', 'USD', 'NZD', 'EUR', 'GBP', 'INR', 'CAD', 'SGD', 'JPY', 'AED', 'ZAR', 'CHF', 'HKD', 'MYR', 'PHP'];

// column kinds: desc, qty, price, amount (computed), date, cat, hours, rate, sku, unit, start, end, brk
const TYPES = {
  invoice: { title: 'Invoice', prefix: 'INV-', cols: ['desc', 'qty', 'price'], fields: ['due', 'po'], to: 'Bill to', pay: true, tax: true },
  proforma: { title: 'Proforma invoice', prefix: 'PF-', cols: ['desc', 'qty', 'price'], fields: ['valid'], to: 'Bill to', tax: true, stamp: 'Not a tax invoice', footer: 'This proforma invoice is a quote for the goods or services listed. It is not a demand for payment.' },
  quote: { title: 'Quote', alt: 'Estimate', prefix: 'Q-', cols: ['desc', 'qty', 'price'], fields: ['valid'], to: 'Prepared for', tax: true, accept: true },
  receipt: { title: 'Receipt', prefix: 'R-', cols: ['desc', 'qty', 'price'], fields: ['method', 'ref'], to: 'Received from', tax: true, stamp: 'Paid', paid: true },
  bill: { title: 'Bill', prefix: 'B-', cols: ['desc', 'qty', 'price'], fields: [], to: 'Customer', tax: true, simple: true },
  credit: { title: 'Credit note', prefix: 'CN-', cols: ['desc', 'qty', 'price'], fields: ['against', 'reason'], to: 'Credit to', tax: true, credit: true },
  po: { title: 'Purchase order', prefix: 'PO-', cols: ['sku', 'desc', 'qty', 'price'], fields: ['delivery', 'shipto'], to: 'Vendor', fromLabel: 'Buyer', tax: true },
  packing: { title: 'Packing slip', prefix: 'PS-', cols: ['sku', 'desc', 'qty'], fields: ['order', 'shipto', 'carrier', 'weight'], to: 'Ship to', noMoney: true },
  expense: { title: 'Expense report', prefix: 'EXP-', cols: ['date', 'cat', 'desc', 'amount'], fields: ['period', 'advance', 'approver'], to: 'Submitted to', fromLabel: 'Employee', expense: true },
  timesheet: { title: 'Invoice', sub: 'Timesheet', prefix: 'TS-', cols: ['date', 'desc', 'start', 'end', 'brk', 'hours'], fields: ['due', 'rate'], to: 'Bill to', pay: true, tax: true, timesheet: true },
};
const COL = { desc: ['Description', 'text', '40%'], qty: ['Qty', 'num', '8%'], price: ['Unit price', 'num', '14%'], amount: ['Amount', 'num', '14%'], date: ['Date', 'date', '14%'], cat: ['Category', 'text', '14%'], hours: ['Hours', 'num', '9%'], sku: ['Item code', 'text', '14%'], start: ['Start', 'time', '10%'], end: ['End', 'time', '10%'], brk: ['Break (min)', 'num', '9%'] };
const FIELD = { due: ['Due date', 'date'], po: ['Your PO number', 'text'], valid: ['Valid until', 'date'], method: ['Paid by', 'text'], ref: ['Payment reference', 'text'], against: ['Original invoice', 'text'], reason: ['Reason', 'text'], delivery: ['Deliver by', 'date'], shipto: ['Ship to', 'area'], order: ['Order number', 'text'], carrier: ['Carrier / tracking', 'text'], weight: ['Total weight', 'text'], period: ['Period', 'text'], advance: ['Advance already paid', 'num'], approver: ['Approved by', 'text'], rate: ['Hourly rate', 'num'] };
const SAMPLE = {
  invoice: [{ desc: 'Website design', qty: 1, price: 1800 }, { desc: 'Hosting, 12 months', qty: 12, price: 25 }, { desc: 'Extra revisions (hours)', qty: 3, price: 95 }],
  expense: [{ date: today(), cat: 'Travel', desc: 'Taxi to client office', amount: 38.5 }, { date: today(), cat: 'Meals', desc: 'Lunch with client', amount: 64 }, { date: today(), cat: 'Supplies', desc: 'Printer paper', amount: 12.95 }],
  timesheet: [{ date: plus(today(), -4), desc: 'Planning and setup', start: '09:00', end: '12:30', brk: 0 }, { date: plus(today(), -3), desc: 'Build features', start: '09:00', end: '17:00', brk: 30 }, { date: plus(today(), -2), desc: 'Testing and fixes', start: '10:00', end: '15:00', brk: 30 }],
  packing: [{ sku: 'TS-BLK-M', desc: 'T-shirt, black, medium', qty: 2 }, { sku: 'MUG-01', desc: 'Ceramic mug', qty: 1 }],
  po: [{ sku: 'A4-500', desc: 'A4 paper, 500 sheets', qty: 10, price: 7.5 }, { sku: 'TON-26', desc: 'Toner cartridge', qty: 2, price: 89 }],
};
const tmin = t => { const [a, b] = (t || '').split(':').map(Number); return a * 60 + b; };
const lineHours = l => l.start && l.end ? Math.max(0, ((tmin(l.end) - tmin(l.start) + 1440) % 1440 - (+l.brk || 0)) / 60) : (+l.hours || 0);

// Money is rounded to cents at each step, half away from zero, so the printed lines always add up.
// Working in tenths of a cent first stops float noise (2285.75 × 10% = 228.57499…) from rounding the wrong way.
export const cents = v => { const m = Math.round(v * 1e5) / 1e3; return Math.sign(m) * Math.round(Math.abs(m)) / 100; };
export function totals(doc, T) {
  const lines = doc.lines.map(l => T.timesheet ? { ...l, hours: lineHours(l), amount: cents(lineHours(l) * (+doc.f.rate || 0)) } : T.expense ? { ...l, amount: cents(+l.amount || 0) } : { ...l, amount: cents((+l.qty || 0) * (+l.price || 0)) });
  const sub = cents(lines.reduce((a, l) => a + l.amount, 0));
  const disc = cents(doc.discType === '%' ? sub * (+doc.disc || 0) / 100 : +doc.disc || 0);
  const ship = cents(+doc.ship || 0); const base = cents(sub - disc + ship); const rate = T.tax ? (+doc.taxRate || 0) : 0;
  let tax, total; if (doc.taxIncl) { total = base; tax = cents(base - base / (1 + rate / 100)); } else { tax = cents(base * rate / 100); total = cents(base + tax); }
  const paid = T.paid ? total : cents(+doc.paid || 0); const adv = cents(+doc.f.advance || 0);
  return { lines, sub, disc, ship, tax, total, paid, due: cents(T.expense ? total - adv : total - paid), hours: lines.reduce((a, l) => a + (l.hours || 0), 0) };
}

function render(doc, T) {
  const t = totals(doc, T); const fm = v => new Intl.NumberFormat('en-AU', { style: 'currency', currency: doc.cur }).format(T.credit ? -Math.abs(v) : v); const fmP = v => new Intl.NumberFormat('en-AU', { style: 'currency', currency: doc.cur }).format(v);
  const nl = s => E(s || '').replace(/\n/g, '<br>'); const ac = doc.accent;
  const cols = T.timesheet ? ['date', 'desc', 'start', 'end', 'hours', 'amount'] : T.noMoney ? T.cols : T.expense ? T.cols : [...T.cols, 'amount'];
  const head = { ...Object.fromEntries(Object.entries(COL).map(([k, v]) => [k, v[0]])), amount: 'Amount' };
  const cell = (l, c) => c === 'amount' ? fmP(l.amount) : c === 'price' ? fmP(+l.price || 0) : c === 'hours' ? (l.hours || 0).toFixed(2) : c === 'date' && l.date ? new Date(l.date + 'T00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : E(String(l[c] ?? ''));
  const num = c => ['qty', 'price', 'amount', 'hours', 'brk'].includes(c);
  const fl = T.fields.filter(k => k !== 'shipto' && k !== 'rate' && k !== 'advance' && doc.f[k]).map(k => [FIELD[k][0], FIELD[k][1] === 'date' ? new Date(doc.f[k] + 'T00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : doc.f[k]]);
  const trow = (k, v, strong) => `<tr class="${strong ? 'strong' : ''}"><td>${k}</td><td>${v}</td></tr>`;
  const title = doc.title || T.title;
  return `<div class="doc" style="--ac:${ac}">
  <header><div class="from">${doc.logo ? `<img class="logo" src="${doc.logo}" alt="">` : ''}<div class="me"><b>${E(doc.me.name || 'Your business')}</b><br>${nl(doc.me.details)}</div></div>
  <div class="ttl"><h1>${E(title)}</h1>${T.sub ? `<div class="sub">${T.sub}</div>` : ''}<table class="meta"><tr><td>Number</td><td>${E(doc.num)}</td></tr><tr><td>Date</td><td>${new Date(doc.date + 'T00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}</td></tr>${fl.map(([k, v]) => `<tr><td>${E(k)}</td><td>${E(v)}</td></tr>`).join('')}</table></div></header>
  ${T.stamp ? `<div class="stamp">${T.stamp}</div>` : ''}
  <section class="parties"><div><div class="lbl">${T.fromLabel ? E(T.fromLabel) : 'From'}</div><b>${E(doc.me.name)}</b>${doc.me.tax ? `<br>${E(doc.me.tax)}` : ''}${doc.me.email ? `<br>${E(doc.me.email)}` : ''}</div>
  ${doc.to.name || doc.to.details ? `<div><div class="lbl">${E(T.to)}</div><b>${E(doc.to.name)}</b><br>${nl(doc.to.details)}</div>` : ''}
  ${doc.f.shipto ? `<div><div class="lbl">Ship to</div>${nl(doc.f.shipto)}</div>` : ''}</section>
  <table class="items"><thead><tr>${cols.map(c => `<th class="${num(c) ? 'n' : ''}">${head[c]}</th>`).join('')}</tr></thead>
  <tbody>${t.lines.filter(l => Object.values(l).some(v => v !== '' && v != null && v !== 0)).map(l => `<tr>${cols.map(c => `<td class="${num(c) ? 'n' : ''}">${cell(l, c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
  ${T.noMoney ? `<div class="pk">Total items: <b>${t.lines.reduce((a, l) => a + (+l.qty || 0), 0)}</b></div>` : `<table class="tot">
   ${T.timesheet ? trow('Total hours', t.hours.toFixed(2)) + trow('Rate', fmP(+doc.f.rate || 0) + ' per hour') : ''}
   ${trow('Subtotal', fm(t.sub))}${t.disc ? trow('Discount' + (doc.discType === '%' ? ` (${doc.disc}%)` : ''), '−' + fmP(t.disc)) : ''}${t.ship ? trow('Shipping', fm(t.ship)) : ''}
   ${T.tax && +doc.taxRate ? trow(`${E(doc.taxName || 'Tax')} ${doc.taxRate}%${doc.taxIncl ? ' (included)' : ''}`, fm(t.tax)) : ''}
   ${trow(T.credit ? 'Total credit' : T.expense ? 'Total expenses' : 'Total', fm(t.total), true)}
   ${T.paid ? trow('Amount paid', fmP(t.total)) : (+doc.paid ? trow('Paid', '−' + fmP(+doc.paid)) + trow('Balance due', fmP(t.due), true) : '')}
   ${T.expense && +doc.f.advance ? trow('Less advance', '−' + fmP(+doc.f.advance)) + trow(t.due >= 0 ? 'To reimburse' : 'To return', fmP(Math.abs(t.due)), true) : ''}</table>`}
  ${T.expense ? (() => { const byCat = {}; t.lines.forEach(l => { if (l.amount) byCat[l.cat || 'Other'] = (byCat[l.cat || 'Other'] || 0) + l.amount; }); return `<div class="lbl">By category</div><table class="cats">${Object.entries(byCat).map(([k, v]) => trow(E(k), fmP(v))).join('')}</table>`; })() : ''}
  ${T.pay && doc.payInfo ? `<section class="notes"><div class="lbl">How to pay</div>${nl(doc.payInfo)}</section>` : ''}
  ${doc.notes ? `<section class="notes"><div class="lbl">Notes</div>${nl(doc.notes)}</section>` : ''}
  ${doc.terms ? `<section class="notes"><div class="lbl">Terms</div>${nl(doc.terms)}</section>` : ''}
  ${T.accept ? `<section class="sign"><div>Accepted by (name)</div><div>Signature</div><div>Date</div></section>` : ''}
  ${T.expense ? `<section class="sign"><div>Employee signature</div><div>Approver signature</div><div>Date</div></section>` : ''}
  ${T.footer ? `<footer>${T.footer}</footer>` : ''}
 </div>`;
}
export const DOC_CSS = `.doc{font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#1d1d1f;font-size:10.5pt;line-height:1.45;background:#fff;position:relative}
.doc header{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;border-bottom:3px solid var(--ac);padding-bottom:14px;margin-bottom:16px}
.doc .from{display:flex;gap:12px;align-items:flex-start}.doc .logo{max-width:120px;max-height:70px;object-fit:contain}
.doc h1{margin:0;font-size:24pt;letter-spacing:-.02em;color:var(--ac);text-align:right;font-weight:700}.doc .sub{text-align:right;color:#666;font-size:9pt;text-transform:uppercase;letter-spacing:.1em}
.doc table{border-collapse:collapse;width:100%}.doc td,.doc th{border:0;padding:5px 6px;text-align:left;vertical-align:top}
.doc .meta{width:auto;margin-left:auto;margin-top:6px}.doc .meta td:first-child{color:#666;padding-right:14px}.doc .meta td{padding:1px 0 1px 10px;text-align:right}
.doc .parties{display:flex;gap:28px;margin:6px 0 18px}.doc .parties>div{flex:1}.doc .lbl{font-size:8pt;text-transform:uppercase;letter-spacing:.1em;color:#777;margin-bottom:3px;font-weight:600}
.doc .items th{background:var(--ac);color:#fff;font-size:8.5pt;text-transform:uppercase;letter-spacing:.06em}.doc .items td{border-bottom:1px solid #e4e4e4}.doc .n{text-align:right;white-space:nowrap}
.doc .tot{width:46%;margin:12px 0 0 auto}.doc .tot td:last-child{text-align:right;white-space:nowrap}.doc .tot tr.strong td{font-weight:700;font-size:12pt;border-top:2px solid var(--ac);padding-top:8px}
.doc .cats{width:46%;margin-top:4px}.doc .cats td:last-child{text-align:right}.doc .pk{text-align:right;margin-top:10px}
.doc .notes{margin-top:18px;padding-top:10px;border-top:1px solid #e4e4e4}.doc footer{margin-top:24px;color:#666;font-size:8.5pt;text-align:center}
.doc .stamp{position:absolute;top:110px;right:24px;transform:rotate(-12deg);border:3px solid var(--ac);color:var(--ac);padding:4px 14px;font-weight:800;font-size:16pt;text-transform:uppercase;letter-spacing:.08em;opacity:.8;border-radius:6px}
.doc .sign{display:flex;gap:20px;margin-top:40px}.doc .sign>div{flex:1;border-top:1px solid #999;padding-top:4px;font-size:8.5pt;color:#555}`;

export default function mount(root, ctx) {
  const type = ctx.cfg.type || 'invoice'; const T = TYPES[type];
  const me = store.get('biz.me', { name: 'Your Business Pty Ltd', details: '12 Example Street\nSydney NSW 2000', tax: 'ABN 12 345 678 901', email: 'hello@example.com' });
  const prefs = store.get('biz.prefs', { cur: 'AUD', taxName: 'GST', taxRate: 10, accent: '#2f6f5e', logo: '', payInfo: 'Bank transfer\nAccount name: Your Business Pty Ltd\nBSB: 000-000  Account: 00000000\nPlease use the invoice number as the reference.' });
  const nextNum = () => { const n = store.get('biz.num.' + type, 1); return T.prefix + String(n).padStart(4, '0'); };
  const fresh = () => ({ type, me: { ...me }, to: { name: type === 'expense' ? 'Finance team' : 'Client Company', details: type === 'expense' ? '' : '45 Sample Road\nMelbourne VIC 3000' }, num: nextNum(), date: today(), cur: prefs.cur, taxName: prefs.taxName, taxRate: T.tax ? prefs.taxRate : 0, taxIncl: false, disc: 0, discType: '%', ship: 0, paid: 0, accent: prefs.accent, logo: prefs.logo, payInfo: T.pay ? prefs.payInfo : '', notes: type === 'quote' ? 'Thank you for the opportunity to quote.' : type === 'invoice' || type === 'timesheet' ? 'Thank you for your business.' : '', terms: type === 'invoice' || type === 'timesheet' ? 'Payment due within 14 days.' : type === 'quote' ? 'Prices are valid for 30 days.' : '', title: '',
    f: { due: plus(today(), 14), valid: plus(today(), 30), delivery: plus(today(), 7), method: 'Card', rate: 85, period: new Date().toLocaleDateString('en-AU', { month: 'long', year: 'numeric' }), shipto: type === 'packing' || type === 'po' ? '45 Sample Road\nMelbourne VIC 3000' : '', order: 'ORD-1042', against: 'INV-0007', reason: 'Returned goods' },
    lines: JSON.parse(JSON.stringify(SAMPLE[type] || SAMPLE.invoice)) });
  let doc = store.get('biz.draft.' + type, null) || fresh();
  const save = () => store.set('biz.draft.' + type, doc);

  const preview = h('div', { class: 'bizdoc-paper' }); const shadow = preview.attachShadow({ mode: 'open' });
  const draw = () => { shadow.innerHTML = `<style>:host{display:block}${DOC_CSS}.doc{padding:34px 38px;min-height:1000px}</style>` + render(doc, T); save(); };

  const inp = (obj, key, type = 'text', props = {}) => { const el = type === 'area' ? h('textarea', { rows: 3, ...props }) : h('input', { type: type === 'num' ? 'number' : type, step: 'any', ...props }); el.value = obj[key] ?? ''; el.addEventListener('input', () => { obj[key] = type === 'num' ? (el.value === '' ? '' : +el.value) : el.value; if (obj === doc.me) store.set('biz.me', doc.me); if (obj === doc && key === 'payInfo') { prefs.payInfo = el.value; store.set('biz.prefs', prefs); } draw(); if (type === 'num' || key === 'start' || key === 'end' || key === 'brk') drawLines(true); }); return el; };
  const linesBox = h('div');
  function drawLines(totalsOnly) {
    const t = totals(doc, T);
    if (totalsOnly) { linesBox.querySelectorAll('[data-amt]').forEach((el, i) => el.textContent = T.noMoney ? '' : (t.lines[i]?.[T.timesheet ? 'hours' : 'amount'] ?? 0).toFixed(2)); return; }
    const cols = T.cols.filter(c => c !== 'hours');
    linesBox.replaceChildren(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl bizlines' }, h('thead', null, h('tr', null, cols.map(c => h('th', { style: { width: COL[c][2] } }, c === 'price' && T.timesheet ? 'Rate' : COL[c][0])), T.noMoney ? null : h('th', null, T.timesheet ? 'Hours' : 'Amount'), h('th'))),
      h('tbody', null, doc.lines.map((l, i) => h('tr', null, cols.map(c => h('td', null, inp(l, c, COL[c][1] === 'num' ? 'num' : COL[c][1], { class: 'cell' }))), T.noMoney ? null : h('td', { class: 'num', 'data-amt': 1 }, ''), h('td', null, btn('×', () => { doc.lines.splice(i, 1); drawLines(); draw(); }, 'small ghost')))))), ),
      h('div', { class: 'row' }, btn('+ Add line', () => { doc.lines.push(Object.fromEntries(T.cols.map(c => [c, c === 'qty' ? 1 : c === 'date' ? today() : '']))); drawLines(); draw(); }, 'small'), btn('Clear lines', () => { doc.lines = [Object.fromEntries(T.cols.map(c => [c, '']))]; drawLines(); draw(); }, 'small ghost')));
    drawLines(true);
  }
  const fieldsBox = () => h('div', { class: 'row' }, T.fields.map(k => field(FIELD[k][0], inp(doc.f, k, FIELD[k][1]))));
  const curSel = select(CURS, doc.cur); curSel.addEventListener('change', () => { doc.cur = curSel.value; prefs.cur = doc.cur; store.set('biz.prefs', prefs); draw(); });
  const acc = color(doc.accent, v => { doc.accent = v; prefs.accent = v; store.set('biz.prefs', prefs); draw(); });
  const logoIn = h('input', { type: 'file', accept: 'image/*' }); logoIn.addEventListener('change', async () => { const f = logoIn.files[0]; if (!f) return; doc.logo = await readDataURL(f); prefs.logo = doc.logo; store.set('biz.prefs', prefs); draw(); });
  const taxIncl = check('Prices include tax', doc.taxIncl, () => { doc.taxIncl = taxIncl.input.checked; draw(); });
  const discType = select([['%', '%'], ['amt', 'Amount']], doc.discType); discType.addEventListener('change', () => { doc.discType = discType.value; draw(); });

  const form = h('div', { class: 'stack bizform' },
    h('details', { open: true }, h('summary', null, T.fromLabel ? `${T.fromLabel} (saved for next time)` : 'Your business (saved for next time)'), h('div', { class: 'row' }, field('Name', inp(doc.me, 'name')), field('Tax or business number', inp(doc.me, 'tax')), field('Email or phone', inp(doc.me, 'email'))), field('Address and details', inp(doc.me, 'details', 'area')), h('div', { class: 'row' }, field('Logo', logoIn), doc.logo || prefs.logo ? btn('Remove logo', () => { doc.logo = ''; prefs.logo = ''; store.set('biz.prefs', prefs); draw(); }, 'small ghost') : null, field('Accent colour', acc))),
    h('details', { open: true }, h('summary', null, T.to), h('div', { class: 'row' }, field('Name', inp(doc.to, 'name'))), field('Address and details', inp(doc.to, 'details', 'area'))),
    h('details', { open: true }, h('summary', null, 'Document'), h('div', { class: 'row' }, field('Title', inp(doc, 'title', 'text', { placeholder: T.title + (T.alt ? ' or ' + T.alt : '') })), field('Number', inp(doc, 'num')), field('Date', inp(doc, 'date', 'date')), field('Currency', curSel)), fieldsBox()),
    h('details', { open: true }, h('summary', null, T.timesheet ? 'Time worked' : T.expense ? 'Expenses' : 'Items'), linesBox),
    T.noMoney ? null : h('details', { open: true }, h('summary', null, 'Tax, discount and payment'), h('div', { class: 'row' }, T.tax ? field('Tax name', inp(doc, 'taxName')) : null, T.tax ? field('Tax %', inp(doc, 'taxRate', 'num')) : null, T.tax ? taxIncl : null, T.expense ? null : field('Discount', inp(doc, 'disc', 'num')), T.expense ? null : field('as', discType), T.expense || T.timesheet ? null : field('Shipping', inp(doc, 'ship', 'num')), T.paid || T.expense || T.credit ? null : field('Already paid', inp(doc, 'paid', 'num'))), T.pay ? field('How to pay (saved for next time)', inp(doc, 'payInfo', 'area')) : null),
    h('details', { open: !!(doc.notes || doc.terms) }, h('summary', null, 'Notes and terms'), field('Notes', inp(doc, 'notes', 'area')), field('Terms', inp(doc, 'terms', 'area'))));

  const fname = () => `${(doc.title || T.title).replace(/\s+/g, '-')}-${doc.num}`.replace(/[^\w.-]/g, '');
  const actions = h('div', { class: 'row bizactions' },
    btn('Print or save as PDF', () => { printHTML(render(doc, T), { title: fname(), css: DOC_CSS + '@page{size:A4;margin:14mm}body{margin:0}' }); }, 'primary'),
    btn('Download HTML', () => download(`<!doctype html><html><head><meta charset="utf-8"><title>${E(fname())}</title><style>body{margin:0;background:#eee}.doc{max-width:800px;margin:20px auto;padding:40px;box-shadow:0 2px 12px #0002}${DOC_CSS}@media print{body{background:#fff}.doc{box-shadow:none;margin:0;max-width:none}}</style></head><body>${render(doc, T)}</body></html>`, fname() + '.html', 'text/html')),
    btn('Export data (.json)', () => download(JSON.stringify(doc, null, 2), fname() + '.json', 'application/json'), 'small'),
    btn('Import .json', () => { const i = h('input', { type: 'file', accept: '.json,application/json' }); i.onchange = async () => { try { const d = JSON.parse(await readText(i.files[0])); if (!Array.isArray(d.lines)) throw 0; doc = { ...fresh(), ...d, type }; save(); location.reload(); } catch { toast('That file is not a document exported from here.', 'bad'); } }; i.click(); }, 'small'),
    btn('New document', () => { if (!confirm('Start a new document? Your business details stay.')) return; const used = parseInt(String(doc.num).match(/(\d+)\D*$/)?.[1] || '0', 10); store.set('biz.num.' + type, Math.max(store.get('biz.num.' + type, 1), used + 1)); store.set('biz.draft.' + type, null); doc = fresh(); save(); location.reload(); }, 'small ghost'));

  root.append(h('div', { class: 'note' }, 'Everything stays on this computer. Your business details and the current draft are saved here automatically.'), actions, h('div', { class: 'biz-grid' }, form, h('div', { class: 'biz-prev' }, preview)));
  drawLines(); draw();
}
