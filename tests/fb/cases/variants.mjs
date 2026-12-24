// Tools that reuse another tool's module with a different file type or default: CSV to PDF, PNG to PDF, Crop & Resize.
import { execFileSync } from 'node:child_process';
const text = f => execFileSync('pdftotext', ['-layout', f, '-']).toString();
export default {
  'csv-to-pdf': async t => { await t.upload('data.csv'); await t.wait(500); const r = await t.download(t.button(/^Make PDF|^Convert/)); await t.noErrors(); const tx = text(r.file); t.has(tx, 'Ana Silva', 'Sydney', '92.5', 'joined'); return tx.split('\n').filter(Boolean).slice(0, 2).join(' | '); },
  'png-to-pdf': async t => { await t.upload(['photo.png', 'photo2.png']); await t.wait(500); const r = await t.download(t.button(/^Make PDF/)); await t.noErrors(); t.eq(r.pages, 2, 'pages'); return JSON.stringify(r.sizes); },
  'crop-resize-pdf': async t => { await t.upload('doc.pdf'); await t.set('top', 20); await t.set('hard', true); await t.wait(300); let r = await t.download(t.button('Make PDF')); await t.noErrors(); t.eq(r.pages, 4, 'pages');
    const h1 = r.sizes[0][1]; t.near(h1, 841.89 - 20 * 72 / 25.4 - 10 * 72 / 25.4, 2, 'cropped height');
    await t.set('what', 'Change page size'); await t.set('size', 'Letter'); await t.wait(300); r = await t.download(t.button('Make PDF')); await t.noErrors(); t.near(r.sizes[0][0], 612, 1, 'letter width'); t.near(r.sizes[0][1], 792, 1, 'letter height'); t.has(text(r.file), 'Page'); return JSON.stringify(r.sizes[0]); },
};
