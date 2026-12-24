// Whiteboard: draw shapes and text, stay in step with another tab, pair with another browser, save PNG and PDF.
import { execFileSync } from 'node:child_process';
const count = p => p.locator('.tool-body canvas').first().getAttribute('data-shapes').then(Number);
async function drag(p, tool, from, to) { await p.locator('.tool-body button', { hasText: new RegExp('^' + tool + '$') }).click(); const c = p.locator('.tool-body canvas').first(); await c.scrollIntoViewIfNeeded(); const b = await c.boundingBox();
  await p.mouse.move(b.x + b.width * from[0], b.y + b.height * from[1]); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(b.x + b.width * (from[0] + (to[0] - from[0]) * i / 8), b.y + b.height * (from[1] + (to[1] - from[1]) * i / 8 + Math.sin(i) * .01)); await p.mouse.up(); }
export default {
  'collab-whiteboard': Object.assign(async t => { const a = t.page; globalThis.PROMPT_ANSWER = 'Plan for Monday';
    await drag(a, 'Box', [.1, .1], [.4, .4]); await drag(a, 'Pen', [.5, .2], [.8, .5]); await a.locator('.tool-body button', { hasText: /^Text$/ }).click(); const c = await a.locator('.tool-body canvas').first().boundingBox(); await a.mouse.click(c.x + c.width * .1, c.y + c.height * .7); await t.wait(300);
    t.eq(await count(a), 3, 'shapes on A');
    const b = await a.context().newPage(); await b.goto(t.base + '#/t/collab-whiteboard'); await b.waitForSelector('.tool-body canvas'); await t.wait(500); t.eq(await count(b), 3, 'second tab opens the same board');
    await drag(b, 'Circle', [.6, .6], [.9, .9]); await t.wait(500); t.eq(await count(a), 4, 'tab A sees tab B drawing'); await b.close();
    await a.locator('.tool-body button', { hasText: 'Undo' }).click(); t.eq(await count(a), 3, 'undo'); await a.locator('.tool-body button', { hasText: 'Redo' }).click(); t.eq(await count(a), 4, 'redo');
    const png = await t.download(t.button('Save as PNG')); t.eq(png.ext, 'png', 'png');
    const dark = execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', `from PIL import Image;im=Image.open(${JSON.stringify(png.file)}).convert('L');print(sum(1 for v in im.getdata() if v<128))`]).toString(); t.ok(+dark > 3000, 'ink on the board: ' + dark);
    const pdf = await t.download(t.button('Save as PDF')); t.eq(pdf.pages, 1, 'pdf');
    // another browser (no shared storage): pair and receive the whole board
    const ctx2 = await a.context().browser().newContext(); const d = await ctx2.newPage(); await d.goto(t.base + '#/t/collab-whiteboard'); await d.waitForSelector('.tool-body canvas'); t.eq(await count(d), 0, 'fresh board');
    await a.locator('summary', { hasText: 'Draw together' }).click(); await d.locator('summary', { hasText: 'Draw together' }).click();
    await a.locator('.tool-body button', { hasText: 'Start a connection' }).click(); const offer = a.locator('.tool-body textarea[readonly]').first(); await offer.waitFor({ timeout: 20000 });
    await d.locator('.tool-body button', { hasText: 'Join with a code' }).click(); await d.locator('.tool-body textarea').first().fill(await offer.inputValue()); await d.locator('.tool-body button', { hasText: /^Connect$/ }).click();
    const rep = d.locator('.tool-body textarea[readonly]').first(); await rep.waitFor({ timeout: 20000 }); await a.locator('.tool-body textarea:not([readonly])').first().fill(await rep.inputValue()); await a.locator('.tool-body button', { hasText: /^Connect$/ }).click();
    await d.waitForFunction(() => +document.querySelector('.tool-body canvas').dataset.shapes === 4, null, { timeout: 30000 });
    await drag(d, 'Arrow', [.2, .8], [.5, .9]); await a.waitForFunction(() => +document.querySelector('.tool-body canvas').dataset.shapes === 5, null, { timeout: 10000 }); await ctx2.close(); await t.noErrors(); return 'boards in step: 5 items'; }, { timeout: 180 }),
};
