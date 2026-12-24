// Pull a handwritten signature off a photo or scan: remove the paper, recolour the ink, crop, export a transparent PNG.
import { h, fileZone, range, check, select, btn, download, baseName, err } from '../assets/js/ui.js';
import { Pic, latest, ncall } from '../assets/js/imgnative.js';

export default function mount(root, ctx) {
  let pic, file; const out = h('div', { class: 'cols' }); const before = h('div'), after = h('div', { class: 'sig-out' });
  const th = range('Paper removal', { min: 60, max: 250, value: 0, unit: '' }); const autoC = check('Automatic', true); const soft = range('Edge softness', { min: 1, max: 60, value: 18 });
  const ink = select([['keep', 'Keep ink colour'], ['black', 'Black'], ['blue', 'Blue'], ['navy', 'Navy']], 'keep'); const crop = check('Crop to the signature', true);
  let res;
  const shown = b => { const u = URL.createObjectURL(b); return h('img', { class: 'preview', src: u, onload: () => URL.revokeObjectURL(u) }); };
  const run = latest(async () => { if (!pic) return; try { const { files, meta } = await ncall('img.signature', { id: pic.id, thresh: autoC.input.checked ? null : th.value, soft: soft.value, ink: ink.value, crop: crop.input.checked }); res = files[0].blob; if (autoC.input.checked) th.value = Math.round(meta.th); after.replaceChildren(shown(res), h('div', { class: 'note' }, `${meta.w} × ${meta.h} px, transparent background`)); } catch (e) { after.replaceChildren(err(e)); } });
  const load = async f => { try { const p = await Pic.open(f, { max: 2400, view: 1200 }); pic?.close(); pic = p; file = f; p.view.className = 'preview'; before.replaceChildren(p.view); run(); } catch (e) { before.replaceChildren(err(e)); } };
  th.input.addEventListener('input', () => { autoC.input.checked = false; run(); }); [soft.input].forEach(e => e.addEventListener('input', run)); [ink, autoC.input, crop.input].forEach(e => e.addEventListener('change', run));
  root.append(fileZone({ accept: 'image/*', label: 'Choose a photo or scan of a signature', sub: 'Dark ink on light paper works best. Nothing leaves this computer.', onFiles: fs => load(fs[0]) }),
    h('div', { class: 'row' }, autoC, th, soft), h('div', { class: 'row' }, ink, crop, btn('Download PNG', () => res && download(res, baseName(file.name) + '-signature.png'), 'primary')), h('div', { class: 'cols' }, before, after));
  if (ctx.files?.[0]) load(ctx.files[0]);
}
