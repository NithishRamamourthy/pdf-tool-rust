// Invoices, quotes, receipts and the other business documents.
// Every total is worked out again in Python with Decimal (cents rounded half up) and compared with
// the live preview, the downloaded HTML and the printed PDF (read back with pdftotext).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const py = (code, ...args) => execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-I', '-X', 'utf8', '-c', code, ...args]).toString().trim();
// Python's sums for one document. kind: qp (qty × price), exp (amounts), ts (timesheet).
const expected = spec => JSON.parse(py(`import json,sys
from decimal import Decimal as D, ROUND_HALF_UP
s=json.loads(sys.argv[1]); q=lambda v: D(v).quantize(D('0.01'),rounding=ROUND_HALF_UP)
def hrs(a,b,brk):
  m=lambda t:int(t[:2])*60+int(t[3:]); return D((m(b)-m(a)+1440)%1440-brk)/60
if s['kind']=='ts': lines=[q(hrs(*l)*D(str(s['rate']))) for l in s['lines']]; hours=sum(hrs(*l) for l in s['lines'])
elif s['kind']=='exp': lines=[q(D(str(a))) for a in s['lines']]; hours=0
else: lines=[q(D(str(a))*D(str(b))) for a,b in s['lines']]; hours=0
sub=q(sum(lines,D(0)))
disc=q(sub*D(str(s.get('disc',0)))/100) if s.get('discType','%')=='%' else q(D(str(s.get('disc',0))))
base=q(sub-disc+q(D(str(s.get('ship',0))))); r=D(str(s.get('tax',0)))
if s.get('incl'): tax=q(base-base/(1+r/100)); total=base
else: tax=q(base*r/100); total=q(base+tax)
f=lambda v:('-' if v<0 else '')+'\$'+'{:,.2f}'.format(abs(v))
print(json.dumps({'lines':[f(x) for x in lines],'sub':f(sub),'disc':f(disc),'tax':f(tax),'total':f(total),'due':f(total-q(D(str(s.get('paid',0))))),'reimb':f(total-q(D(str(s.get('adv',0))))),'hours':'%.2f'%hours,'raw':str(total)}))`, JSON.stringify(spec)));

const paper = t => t.page.locator('.tool-body .bizdoc-paper');
const totRows = async t => Object.fromEntries((await paper(t).locator('.tot tr').allInnerTexts()).map(r => r.split('\t').map(s => s.trim())));
const items = async t => (await paper(t).locator('.items tbody tr').allInnerTexts()).map(r => r.split('\t').map(s => s.trim()));
const fresh = async t => { await t.page.evaluate(() => Object.keys(localStorage).filter(k => /biz/.test(k)).forEach(k => localStorage.removeItem(k))); await t.page.reload(); await t.page.waitForSelector('.tool-body .bizlines'); };
// Replace the line items. Each row lists the editable cells in order.
const setLines = async (t, rows) => {
  await t.click('Clear lines', 150);
  for (let i = 0; i < rows.length; i++) {
    if (i) await t.click('+ Add line', 150);
    const cells = t.page.locator('.tool-body .bizlines tbody tr').nth(i).locator('input');
    for (let j = 0; j < rows[i].length; j++) { const c = cells.nth(j); const v = String(rows[i][j]); if (await c.getAttribute('type') === 'date' || await c.getAttribute('type') === 'time') await c.fill(v); else await c.fill(v); }
  }
  await t.wait(200);
};
const set = async (t, label, v, nth = 0) => { await t.fill(label, String(v), nth); await t.wait(80); };
// Catch the print call and keep the page that would have been printed.
const printed = async t => {
  await t.page.evaluate(() => { window.__printed = null; new MutationObserver((ms, o) => { for (const m of ms) for (const n of m.addedNodes) if (n.tagName === 'IFRAME') { o.disconnect(); n.contentWindow.print = () => { window.__printed = n.contentDocument.documentElement.outerHTML; }; } }).observe(document.body, { childList: true }); });
  await t.click('Print or save as PDF', 0); await t.page.waitForFunction(() => window.__printed, null, { timeout: 10000 });
  const html = await t.page.evaluate(() => window.__printed);
  const p = await t.newPage(); await p.setContent(html); const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'og-')), 'doc.pdf'); await p.pdf({ path: file, preferCSSPageSize: true }); await p.close();
  const text = execFileSync('pdftotext', ['-layout', file, '-']).toString();
  const info = JSON.parse(py(`import sys,json
from pypdf import PdfReader
r=PdfReader(sys.argv[1]); b=r.pages[0].mediabox
print(json.dumps({'pages':len(r.pages),'w':round(float(b.width)),'h':round(float(b.height))}))`, file));
  return { text, ...info };
};
// The same figures must appear in the preview, the HTML download and the PDF.
const everywhere = async (t, strings) => {
  const pv = await paper(t).locator('.doc').innerText(); const html = await t.download('Download HTML'); const pdf = await printed(t);
  t.eq(pdf.pages, 1, 'one page'); t.near(pdf.w, 595, 2); t.near(pdf.h, 842, 2);
  // Labels are drawn in capitals by the page's style, so compare without case.
  const plain = html.text.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').toLowerCase();
  const lo = x => x.replace(/\s+/g, ' ').toLowerCase();
  // A string starting with ~ is the rotated stamp, which PDF text extraction breaks up, so it is checked in the preview and HTML only.
  for (let s of strings) { const stamp = s.startsWith('~'); s = s.replace(/^~/, ''); t.has(lo(pv), s.toLowerCase()); t.has(plain, s.toLowerCase()); if (!stamp) t.has(lo(pdf.text).replace(/ /g, ''), s.toLowerCase().replace(/\s/g, '')); } // spaced-out labels come back from a PDF with gaps in odd places
  t.lacks(html.text, /https?:\/\//, 'no online links in the saved page');
  return { pv, html, pdf };
};

const INV_LINES = [['Website design', 1, 1800], ['Hosting, 12 months', 12, 25], ['Extra revisions (hours)', 3, 95]];
const qpDoc = async (t, opts = {}) => {
  const lines = opts.lines || INV_LINES; await setLines(t, lines.map(l => opts.sku ? [l[3] || 'SKU-' + l[1], ...l.slice(0, 3)] : l));
  if (opts.tax != null) await set(t, 'Tax %', opts.tax); if (opts.disc != null) await set(t, 'Discount', opts.disc);
  if (opts.discType) { await t.fill('as', opts.discType); await t.wait(100); }
  if (opts.ship != null) await set(t, 'Shipping', opts.ship); if (opts.paid != null) await set(t, 'Already paid', opts.paid);
  if (opts.incl) { await t.checkbox('Prices include tax', true); await t.wait(100); }
  return expected({ kind: 'qp', lines: lines.map(l => [l[1], l[2]]), tax: opts.tax ?? 10, disc: opts.disc || 0, discType: opts.discType === 'amt' ? 'amt' : '%', ship: opts.ship || 0, paid: opts.paid || 0, incl: !!opts.incl });
};

export default {
  'invoice-generator': async t => {
    await fresh(t);
    // 5% off and $20 shipping make the tax land on a half cent (228.575), which must round up.
    const e = await qpDoc(t, { tax: 10, disc: 5, ship: 20, paid: 500 });
    const tot = await totRows(t);
    t.eq(tot.Subtotal, e.sub); t.eq(tot['Discount (5%)'], '−' + e.disc); t.eq(tot.Shipping, '$20.00'); t.eq(tot['GST 10%'], e.tax); t.eq(tot.Total, e.total); t.eq(tot['Balance due'], e.due); t.eq(e.tax, '$228.58');
    t.eq((await items(t)).map(r => r.at(-1)).join('|'), e.lines.join('|'));
    // The editor's amount column agrees with the paper.
    t.eq((await t.page.locator('.tool-body .bizlines [data-amt]').allInnerTexts()).join('|'), e.lines.map(x => x.replace(/[$,]/g, '')).join('|'));
    await set(t, 'Name', 'Acme Widgets & Co', 1); await set(t, 'Your PO number', 'PO-7781');
    const { html } = await everywhere(t, [e.total, e.due, 'Acme Widgets & Co', 'PO-7781', 'INV-0001', 'Payment due within 14 days', 'How to pay']);
    t.eq(html.name, 'Invoice-INV-0001.html');
    // Prices that already include tax: the total stays, tax is the part inside it.
    const e2 = await qpDoc(t, { tax: 10, disc: 0, ship: 0, paid: 0, incl: true }); const t2 = await totRows(t);
    t.eq(t2['GST 10% (included)'], e2.tax); t.eq(t2.Total, e2.total); t.eq(e2.total, e2.sub);
    // A fixed discount amount, and another currency.
    await t.checkbox('Prices include tax', false); await t.fill('as', 'amt'); await set(t, 'Discount', 100); await t.fill('Currency', 'EUR'); await t.wait(150);
    const e3 = expected({ kind: 'qp', lines: INV_LINES.map(l => [l[1], l[2]]), tax: 10, disc: 100, discType: 'amt' }); t.eq((await totRows(t)).Total, e3.total.replace('$', 'EUR '));
    // Export, change, import: the saved data comes back.
    const json = await t.download('Export data (.json)'); const data = JSON.parse(fs.readFileSync(json.file, 'utf8')); t.eq(data.to.name, 'Acme Widgets & Co'); t.eq(data.lines.length, 3);
    await set(t, 'Name', 'Someone Else', 1);
    const [fc] = await Promise.all([t.page.waitForEvent('filechooser'), t.click('Import .json', 0)]); await Promise.all([t.page.waitForEvent('load'), fc.setFiles(json.file)]);
    await t.page.waitForSelector('.tool-body .bizlines'); t.has(await paper(t).locator('.doc').innerText(), 'Acme Widgets & Co'); t.eq((await totRows(t)).Total, e3.total.replace('$', 'EUR '));
    // The draft survives a reload, and the next document gets the next number.
    await t.page.reload(); await t.page.waitForSelector('.tool-body .bizlines'); t.has(await paper(t).locator('.doc').innerText(), 'Acme Widgets & Co');
    await Promise.all([t.page.waitForEvent('load'), t.click('New document', 0)]); await t.page.waitForSelector('.tool-body .bizlines');
    t.has(await paper(t).locator('.doc').innerText(), 'INV-0002'); t.has(await paper(t).locator('.doc').innerText(), 'Your Business Pty Ltd');
    // A bad import file is refused with a message.
    const bad = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'og-')), 'x.json'); fs.writeFileSync(bad, '{"hello":1}');
    const [fc2] = await Promise.all([t.page.waitForEvent('filechooser'), t.click('Import .json', 0)]); await fc2.setFiles(bad); await t.wait(400); t.has(await t.page.locator('body').innerText(), 'not a document exported from here');
  },
  'proforma-invoice': async t => {
    await fresh(t); const e = await qpDoc(t, { tax: 15, disc: 0, ship: 0 });
    const tot = await totRows(t); t.eq(tot['GST 15%'], e.tax); t.eq(tot.Total, e.total);
    await everywhere(t, [e.total, '~Not a tax invoice', 'not a demand for payment', 'PF-0001', 'Valid until']);
  },
  'quote-estimate-generator': async t => {
    await fresh(t); const e = await qpDoc(t, { lines: [['Kitchen tiling', 14.5, 62.4], ['Grout and adhesive', 3, 38.99]], tax: 10, disc: 2.5 });
    t.eq((await totRows(t)).Total, e.total);
    await set(t, 'Title', 'Estimate');
    const { pv } = await everywhere(t, [e.total, 'Estimate', 'Accepted by (name)', 'Signature', 'Prices are valid for 30 days', 'Q-0001']);
    t.eq(await paper(t).locator('h1').innerText(), 'Estimate');
  },
  'receipt-generator': async t => {
    await fresh(t); const e = await qpDoc(t, { lines: [['Coffee beans 1kg', 2, 34.95], ['Grinder service', 1, 49]], tax: 10 });
    const tot = await totRows(t); t.eq(tot.Total, e.total); t.eq(tot['Amount paid'], e.total);
    await set(t, 'Payment reference', 'TXN-55120');
    await everywhere(t, [e.total, '~Paid', 'Card', 'TXN-55120', 'R-0001', 'Received from']);
  },
  'simple-bill-generator': async t => {
    await fresh(t); const e = await qpDoc(t, { lines: [['Lawn mowing', 1, 60], ['Hedge trim', 1.5, 45]], tax: 0, ship: 0 });
    const tot = await totRows(t); t.eq(tot.Total, e.total); t.ok(!Object.keys(tot).some(k => /GST/.test(k)), 'no tax row at 0%');
    await everywhere(t, [e.total, 'Bill', 'B-0001', 'Customer']);
  },
  'credit-note': async t => {
    await fresh(t); const e = await qpDoc(t, { lines: [['Returned chair', 2, 149.5]], tax: 10 });
    const tot = await totRows(t); t.eq(tot['Total credit'], '-' + e.total); t.eq(tot.Subtotal, '-' + e.sub); t.eq(tot['GST 10%'], '-' + e.tax);
    await everywhere(t, ['-' + e.total, 'Credit note', 'INV-0007', 'Returned goods', 'CN-0001']);
  },
  'purchase-order-generator': async t => {
    await fresh(t);
    await setLines(t, [['A4-500', 'A4 paper, 500 sheets', 10, 7.5], ['TON-26', 'Toner cartridge', 2, 89], ['PEN-B', 'Pens, box of 50', 3, 12.35]]);
    await set(t, 'Tax %', 10); await set(t, 'Shipping', 15);
    const e = expected({ kind: 'qp', lines: [[10, 7.5], [2, 89], [3, 12.35]], tax: 10, ship: 15 });
    t.eq((await totRows(t)).Total, e.total); t.eq((await items(t)).map(r => r[0]).join(','), 'A4-500,TON-26,PEN-B');
    await set(t, 'Ship to', 'Warehouse 3\nPort Botany NSW');
    await everywhere(t, [e.total, 'Purchase order', 'Buyer', 'Vendor', 'Warehouse 3', 'PO-0001', 'TON-26']);
  },
  'packing-slip': async t => {
    await fresh(t);
    await setLines(t, [['TS-BLK-M', 'T-shirt, black, medium', 2], ['MUG-01', 'Ceramic mug', 1], ['CAP-RED', 'Cap, red', 4]]);
    await set(t, 'Carrier / tracking', 'AusPost 33XYZ'); await set(t, 'Total weight', '2.4 kg');
    t.has(await paper(t).locator('.pk').innerText(), 'Total items: 7'); t.eq(await paper(t).locator('.tot').count(), 0, 'no money on a packing slip');
    const { pv } = await everywhere(t, ['Total items: 7', 'Packing slip', 'AusPost 33XYZ', '2.4 kg', 'ORD-1042', 'CAP-RED']); t.lacks(pv, '$');
  },
  'expense-report': async t => {
    await fresh(t);
    await setLines(t, [['2026-12-01', 'Travel', 'Taxi to client', 38.5], ['2026-12-02', 'Meals', 'Lunch with client', 64.1], ['2026-12-03', 'Travel', 'Train', 9.85], ['2026-12-04', 'Supplies', 'Paper', 12.95]]);
    await set(t, 'Advance already paid', 50);
    const e = expected({ kind: 'exp', lines: [38.5, 64.1, 9.85, 12.95], adv: 50 });
    const tot = await totRows(t); t.eq(tot['Total expenses'], e.total); t.eq(tot['Less advance'], '−$50.00'); t.eq(tot['To reimburse'], e.reimb);
    const cats = Object.fromEntries((await paper(t).locator('.cats tr').allInnerTexts()).map(r => r.split('\t')));
    t.eq(cats.Travel, '$48.35'); t.eq(cats.Meals, '$64.10'); t.eq(cats.Supplies, '$12.95');
    await everywhere(t, [e.total, e.reimb, 'Expense report', 'Employee', 'Approver signature', '1 Dec 2026']);
    // An advance bigger than the spend shows money to return.
    await set(t, 'Advance already paid', 200); t.eq((await totRows(t))['To return'], '$74.60');
  },
  'timesheet-to-invoice': async t => {
    await fresh(t);
    // The last shift runs past midnight.
    const rows = [['2026-12-07', 'Planning', '09:00', '12:30', 0], ['2026-12-08', 'Build', '08:45', '17:10', 35], ['2026-12-09', 'Go-live support', '22:00', '01:15', 15]];
    await setLines(t, rows); await set(t, 'Hourly rate', 92.5); await set(t, 'Tax %', 10);
    const e = expected({ kind: 'ts', lines: rows.map(r => [r[2], r[3], r[4]]), rate: 92.5, tax: 10 });
    const tot = await totRows(t); t.eq(tot['Total hours'], e.hours); t.eq(tot.Total, e.total); t.eq(tot.Rate, '$92.50 per hour');
    t.eq((await items(t)).map(r => r.at(-1)).join('|'), e.lines.join('|'));
    t.eq((await items(t)).map(r => r[4]).join(','), '3.50,7.83,3.00');
    await everywhere(t, [e.total, e.hours, 'Timesheet', 'TS-0001', 'Go-live support']);
  },
};
