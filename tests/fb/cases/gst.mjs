// GST invoice: GSTIN check, CGST + SGST inside one state, IGST across states, amount in words, and an Australian tax invoice.
import { execFileSync } from 'node:child_process';
export default {
  'gst-invoice': Object.assign(async t => { const p = t.page; const sel = (label, nth = 0) => p.locator('.tool-body label.field').filter({ has: p.locator('.lbl', { hasText: new RegExp('^' + label + '$') }) }).nth(nth).locator('select');
    await t.textIn('Name', 'Kaveri Traders', 0); await t.textIn('Address', '12 Gandhi Road\nChennai 600001', 0); await t.textIn('GSTIN', '33ABCDE1234F1Z5'); t.has(await t.text(), 'The last character should be 7');
    await t.textIn('GSTIN', '33ABCDE1234F1Z7'); t.has(await t.text(), 'Valid. Tamil Nadu');
    await t.textIn('Name', 'Ravi Stores', 1); await t.textIn('GSTIN (if registered)', '33AAACR5055K1ZE'); t.has(await t.text(), 'Same state: CGST and SGST apply');
    await t.textIn('Item', 'Steel bucket 20 L', 0); await t.textIn('HSN/SAC', '7323', 0); await t.textIn('Qty', '2', 0); await t.textIn('Rate (₹)', '1500', 0); await t.textIn('Disc %', '10', 0);
    await t.click('Add item'); await t.textIn('Item', 'Cotton towels', 1); await t.textIn('Qty', '1', 1); await t.textIn('Rate (₹)', '2000', 1); await sel('GST %', 1).selectOption('5');
    let txt = await t.text(); t.has(txt, 'Taxable value ₹4,700.00', 'CGST ₹293.00', 'SGST ₹293.00', 'Total ₹5,286.00', 'Five thousand two hundred and eighty-six rupees only');
    let r = await t.download(t.button('Download PDF')); t.eq(r.pages, 1, 'pages'); const pt = execFileSync('pdftotext', ['-layout', r.file, '-']).toString();
    t.has(pt, 'Tax Invoice', 'Kaveri Traders', 'GSTIN: 33ABCDE1234F1Z7', 'Steel bucket 20 L', '7323', '1,500.00', '2,000.00', 'CGST', 'SGST', '5,286.00', 'Five thousand two hundred and eighty-six rupees only', 'Place of supply: Tamil Nadu');
    await sel('Place of supply').selectOption('29'); txt = await t.text(); t.has(txt, 'IGST ₹586.00', 'Different states: IGST applies'); r = await t.download(t.button('Download PDF')); t.has(execFileSync('pdftotext', ['-layout', r.file, '-']).toString(), 'IGST');
    // Australia
    await sel('Country').selectOption('AU'); await t.textIn('ABN', '51 824 753 556'); t.has(await t.text(), 'Valid ABN'); txt = await t.text(); t.has(txt, 'GST $470.00', 'Total $5,170.00');
    r = await t.download(t.button('Download PDF')); const au = execFileSync('pdftotext', ['-layout', r.file, '-']).toString(); t.has(au, 'Tax invoice', 'ABN: 51 824 753 556', 'Total (incl. GST)', '$5,170.00'); t.lacks(au, 'rupees');
    await t.noErrors(); return 'India 5,286.00 and Australia 5,170.00'; }, { timeout: 120 }),
};
