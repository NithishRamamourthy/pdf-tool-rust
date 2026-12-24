// Device-to-device sharing: two tabs pair with codes and send a PDF and a message both ways.
import fs from 'node:fs';
export default {
  'p2p-share': Object.assign(async t => { const a = t.page; const b = await a.context().newPage(); await b.goto(t.base + '#/t/p2p-share'); await b.waitForSelector('.tool-body');
    await a.locator('.tool-body button', { hasText: 'Start a connection' }).click(); const offer = a.locator('.tool-body textarea[readonly]').first(); await offer.waitFor({ timeout: 20000 }); const code = await offer.inputValue(); t.ok(code.startsWith('FB1.'), 'offer code'); t.ok(code.length < 1500, 'short code: ' + code.length);
    await b.locator('.tool-body button', { hasText: 'Join with a code' }).click(); await b.locator('.tool-body textarea').first().fill(code); await b.locator('.tool-body button', { hasText: /^Connect$/ }).click();
    const replyBox = b.locator('.tool-body textarea[readonly]').first(); await replyBox.waitFor({ timeout: 20000 }); const reply = await replyBox.inputValue();
    await a.locator('.tool-body textarea:not([readonly])').first().fill(reply); await a.locator('.tool-body button', { hasText: /^Connect$/ }).click();
    await a.waitForFunction(() => /Connected\. Nothing goes through/.test(document.querySelector('.tool-body').innerText), null, { timeout: 30000 }); await b.waitForFunction(() => /Connected\./.test(document.querySelector('.tool-body').innerText), null, { timeout: 30000 });
    await a.locator('.tool-body input[type=text]').fill('Here is the report'); await a.keyboard.press('Enter'); await b.waitForFunction(() => /Here is the report/.test(document.querySelector('.tool-body').innerText), null, { timeout: 10000 });
    const src = t.FX('photo-heavy.pdf'); const d = await t.saved(b, () => a.locator('.tool-body .fz input[type=file]').setInputFiles(src), 60000);
    const same = Buffer.compare(fs.readFileSync(d.path), fs.readFileSync(src)) === 0; t.ok(same, 'file arrived byte for byte');
    const d2 = await t.saved(a, () => b.locator('.tool-body .fz input[type=file]').setInputFiles(t.FX('a.txt')), 30000); t.eq(d2.asked, 'a.txt', 'back the other way');
    await b.close(); return `code ${code.length} chars, ${fs.statSync(src).size} bytes sent`; }, { timeout: 180 }),
};
