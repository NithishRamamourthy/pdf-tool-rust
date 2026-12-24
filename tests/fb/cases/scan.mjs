// Scan to PDF: a photo of a receipt lying at an angle on a desk must come out as a straight, clean page.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path';
const py = code => execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', code]).toString();
export default {
  'scan-to-pdf': Object.assign(async t => { await t.upload('desk-photo.jpg'); await t.waitText(/Save 1 page as PDF/);
    // the corners found must be close to where the paper is in the photo
    const pts = await t.page.locator('.tool-body svg polygon').first().getAttribute('points'); const c = pts.split(' ').map(p => p.split(',').map(Number)); const want = [[380, 140], [1180, 190], [1230, 1090], [330, 1050]];
    c.forEach((p, i) => t.ok(Math.hypot(p[0] - want[i][0], p[1] - want[i][1]) < 25, `corner ${i}: ${p} vs ${want[i]}`));
    const r = await t.download(t.button(/^Save 1 page/)); t.eq(r.pages, 1, 'pages');
    const dir = path.dirname(r.file); execFileSync('pdfimages', ['-j', r.file, path.join(dir, 'scan')]); const img = fs.readdirSync(dir).find(f => f.startsWith('scan') && f.endsWith('.jpg'));
    const stats = py(`from PIL import Image;im=Image.open(${JSON.stringify(path.join(dir, img))}).convert('L');w,h=im.size;print(w,h,sum(im.getdata())/(w*h));top=im.crop((0,0,w,int(h*.04)));print(sum(top.getdata())/top.size[0]/top.size[1]);bar=im.crop((int(w*.08),int(h*.07),int(w*.45),int(h*.13)));print(min(bar.getdata()))`).split(/\s+/).map(Number);
    t.near(stats[1] / stats[0], 842 / 595, .03, 'A4 page shape'); t.ok(stats[2] > 200, 'clean white paper: ' + stats[2]); t.ok(stats[3] > 220, 'no desk at the top edge: ' + stats[3]); t.ok(stats[4] < 80, 'title ink found');
    await t.set('mode', 'Black & white'); const r2 = await t.download(t.button(/^Save 1 page/)); t.eq(r2.pages, 1); await t.noErrors(); return `page ${stats[0]}x${stats[1]}, brightness ${Math.round(stats[2])}`; }, { timeout: 200 }),
};
