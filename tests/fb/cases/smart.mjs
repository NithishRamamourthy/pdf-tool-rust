// Chat, summary and read-aloud on the article sample.
const ask = async (t, q) => { await t.page.locator('.tool-body textarea').fill(q); await t.click('Ask', 500); return t.page.locator('.chat .msg.bot').last().innerText(); };
export default {
  'chat-with-pdf': async t => { await t.upload('article.pdf'); await t.waitText(/I've read 1 page/); t.ok(await t.page.locator('.tool-body .row .btn.small.ghost', { hasText: 'Budget' }).count(), 'suggested question from a heading');
    const a1 = await ask(t, 'What is the total budget?'); t.has(a1, '18,400 dollars', 'Page 1');
    const a2 = await ask(t, 'When does building start?'); t.has(a2, 'September');
    const a3 = await ask(t, 'who wrote it'); t.has(a3, 'Mill Street Garden Group');
    const a4 = await ask(t, 'how will vandalism be handled'); t.has(a4, 'fence');
    const a5 = await ask(t, 'xylophone quantum'); t.has(a5, 'could not find'); await t.noErrors(); return [a1, a2, a4].map(s => s.replace(/\s+/g, ' ').slice(0, 70)).join(' | '); },
  'summarize-pdf': async t => { await t.upload('article.pdf'); await t.waitText(/Reading time/i); let txt = await t.text(); t.has(txt, 'Words', 'Main topics'); const bullets = await t.page.locator('.node-out li').count(); t.ok(bullets >= 5 && bullets <= 7, 'bullets: ' + bullets);
    await t.set('style', 'Detailed'); await t.waitText(/Timeline/i); t.ok(await t.page.locator('.node-out h3').count() >= 4, 'section headings'); await t.set('style', 'Quick'); await t.wait(600); txt = await t.page.locator('.node-out p').first().innerText(); t.ok(txt.split(/[.!?]/).filter(x => x.trim()).length <= 3, 'quick paragraph');
    const r = await t.download(t.button('Download PDF')); t.eq(r.ext, 'pdf', 'pdf'); t.has(r.pageText[0], 'Summary of Community Garden Plan'); return txt.slice(0, 200); },
  'pdf-to-audio': async t => { await t.upload('article.pdf'); await t.waitText(/sentences\. Press Play/); const n = await t.page.locator('.read-view span').count(); t.ok(n >= 12, 'sentences: ' + n); await t.page.locator('.read-view span').nth(3).click(); await t.wait(400); await t.noErrors(); return n + ' sentences ready'; },
};
