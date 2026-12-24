// POS billing: add products, ring up a sale with a discount, take cash, check the receipt and the day's totals.
import { execFileSync } from 'node:child_process';
export default {
  'pos-billing': Object.assign(async t => { const p = t.page; await t.click('Shop details'); await t.textIn('Shop name', 'Corner Cafe'); await t.click(/^Products/);
    for (const [n, pr, tx, cd] of [['Coffee', 120, 5, 'C1'], ['Sandwich', 180, 5, ''], ['Water', 20, 0, 'W1']]) { await t.textIn('Name', n); await t.textIn('Price', pr); await t.textIn('Tax %', tx); await t.textIn('Code', cd); await t.click('Add product'); }
    t.has(await t.text(), 'Products (3)'); await t.click(/^Sell$/);
    const tap = n => p.locator('.tool-body button', { hasText: n }).first().click(); await tap('Coffee'); await tap('Coffee'); await tap('Sandwich'); const s = p.locator('.tool-body input[type=search]'); await s.fill('W1'); await s.press('Enter');
    let txt = await t.text(); t.has(txt, 'Subtotal ₹440.00', 'Tax ₹21.00', 'Total ₹461.00');
    const disc = p.locator('.tool-body label', { hasText: 'Discount %' }).locator('input'); await disc.fill('10'); await disc.dispatchEvent('input'); txt = await t.text(); t.has(txt, 'Discount 10% −₹44.00', 'Total ₹414.90');
    await p.locator('.tool-body input[placeholder="Amount given"]').fill('500'); await p.locator('.tool-body input[placeholder="Amount given"]').dispatchEvent('input'); t.has(await t.text(), 'Change: ₹85.10');
    const r = await t.download(t.button('Complete sale')); t.eq(r.pages, 1, 'receipt'); const rt = execFileSync('pdftotext', ['-layout', r.file, '-']).toString(); t.has(rt, 'Corner Cafe', 'Bill 0001', 'Coffee', '2 x ₹120.00', 'Water', 'TOTAL', '₹414.90', 'Change', '₹85.10');
    t.has(await t.text(), 'Sale 0001 saved: ₹414.90, change ₹85.10');
    await t.click('Sales'); txt = await t.text(); t.has(txt, 'Sales today 1', 'Takings today ₹414.90', 'Cash ₹414.90'); const csv = await t.download(t.button('Export all sales (.csv)')); t.has(csv.text, '0001', '414.9');
    await t.noErrors(); return rt.split('\n').filter(Boolean).slice(0, 3).join(' | '); }, { timeout: 120 }),
};
