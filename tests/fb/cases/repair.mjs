// Repair: a PDF with a broken cross-reference table and one cut short must come back readable.
import { execFileSync } from 'node:child_process';
export default {
  'repair-pdf': Object.assign(async t => { await t.upload('broken.pdf'); await t.waitText(/Pages recovered/i, 90000); let txt = await t.text(); t.has(txt, '3 of 3', 'Would not open');
    let r = await t.download(t.button('Download repaired PDF')); t.eq(r.pages, 3, 'pages'); t.has(r.pageText[0], 'Quarterly Report'); t.has(execFileSync('pdfinfo', [r.file]).toString(), 'Pages:');
    await t.upload('cut.pdf'); await t.waitText(/Rebuilt the file structure/i, 90000); txt = await t.text(); t.has(txt, '3 of 3');
    r = await t.download(t.button('Download repaired PDF')); t.eq(r.pages, 3, 'pages'); t.has(r.pageText[0], 'Quarterly Report'); execFileSync('pdfinfo', [r.file]); return txt.slice(0, 160); }, { timeout: 240 }),
};
