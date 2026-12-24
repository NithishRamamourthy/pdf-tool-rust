// Edit PDF Text: change a line, add a text box and a drawn signature, then check the saved file.
import { execFileSync } from 'node:child_process';
export default {
  'edit-pdf-text': async t => { await t.upload('report.pdf'); await t.waitText(/Page 1 of 3/); const p = t.page; const line = p.locator('.tbox', { hasText: 'Quarterly Report' }).first(); await line.click();
    await p.keyboard.press('Control+A'); await p.keyboard.type('Annual Report 2026'); await p.keyboard.press('Enter'); await t.wait(200);
    await t.click('Add text'); const stg = p.locator('.edit-stage'); const st = await stg.boundingBox(); await stg.click({ position: { x: st.width * .55, y: st.height * .9 } }); await p.keyboard.type('Approved by Sam'); await t.wait(200);
    await t.click('Add signature'); const pad = p.locator('.tool-body canvas').first(); await pad.scrollIntoViewIfNeeded(); const c = await pad.boundingBox(); await p.mouse.move(c.x + 40, c.y + 120); await p.mouse.down(); for (let i = 0; i < 30; i++) await p.mouse.move(c.x + 40 + i * 12, c.y + 120 - Math.sin(i / 3) * 50); await p.mouse.up(); await t.click('Use signature');
    t.has(await t.text(), 'Save PDF (3 changes)'); const r = await t.download(t.button(/^Save PDF/)); t.eq(r.pages, 3, 'pages');
    const txt = execFileSync('pdftotext', ['-f', '1', '-l', '1', '-layout', r.file, '-']).toString(); t.has(txt, 'Annual Report 2026', 'Approved by Sam', 'Sales by region');
    const imgs = execFileSync('pdfimages', ['-f', '1', '-l', '1', '-list', r.file]).toString().trim().split('\n').length - 2; t.ok(imgs >= 2, 'signature picture: ' + imgs);
    // the new title sits where the old one was
    const bb = execFileSync('pdftotext', ['-bbox', '-f', '1', '-l', '1', r.file, '-']).toString(); const a = bb.match(/yMax="([\d.]+)"[^>]*>Annual</), q = bb.match(/yMax="([\d.]+)"[^>]*>Quarterly</); t.ok(a && q, 'boxes'); t.near(+a[1], +q[1], 3, 'same line');
    await t.noErrors(); return txt.trim().split('\n').slice(0, 2).join(' | '); },
};
