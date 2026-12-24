// Interactive image cropper. cfg.round crops to a circle.
import { h, btn, fileZone, makeCanvas, debounce, download, num, select, field, check } from '../assets/js/ui.js';
import { cropBox } from '../assets/js/cropbox.js';
import { fileToCanvas, encode, outName, fmtOf, EXT } from '../assets/js/imgio.js';

export default function mount(root, ctx) {
  const round = !!ctx.cfg.round; let src = null, file = null, cb = null;
  const area = h('div', { class: 'stack' }); const info = h('div', { class: 'note' });
  const ratio = select([['0', 'Free'], ['1', '1:1 Square'], ['1.3333', '4:3'], ['1.5', '3:2'], ['1.7778', '16:9'], ['0.5625', '9:16'], ['0.8', '4:5'], ['0.6667', '2:3'], ['0.75', '3:4'], ['2.3333', '21:9'], ['1.91', '1.91:1'], ['orig', 'Original']], round ? '1' : '0');
  const fx = num(0, { style: 'width:90px' }), fy = num(0, { style: 'width:90px' }), fw = num(0, { style: 'width:90px' }), fh = num(0, { style: 'width:90px' });
  const fmt = select([['keep', 'Same as original'], ['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']], round ? 'png' : 'keep'); const outSize = num('', { placeholder: 'Original', style: 'width:110px' });
  const ring = round ? check('Add a ring', false) : null; const ringColor = h('input', { type: 'color', value: '#ffffff' });
  const crop = () => { const r = cb.get(); const sz = +outSize.value || 0; const k = sz ? sz / Math.max(r.w, r.h) : 1; const [o, x] = makeCanvas(r.w * k, r.h * k); x.imageSmoothingQuality = 'high';
    if (round) { x.beginPath(); x.ellipse(o.width / 2, o.height / 2, o.width / 2, o.height / 2, 0, 0, Math.PI * 2); x.clip(); } x.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, o.width, o.height);
    if (round && ring.input.checked) { const lw = Math.max(2, o.width / 40); x.lineWidth = lw * 2; x.strokeStyle = ringColor.value; x.beginPath(); x.ellipse(o.width / 2, o.height / 2, o.width / 2, o.height / 2, 0, 0, Math.PI * 2); x.stroke(); } return o; };
  const save = async () => { if (!src) return; let f = fmt.value === 'keep' ? fmtOf(file) : fmt.value; if (round && f === 'jpeg') f = 'png'; if (!EXT[f] || ['gif', 'ico', 'bmp'].includes(f)) f = 'png'; download(await encode(crop(), f, .92), outName(file.name, f, round ? '-circle' : '-cropped')); };
  const setRatio = () => { const v = ratio.value === 'orig' ? src.width / src.height : +ratio.value; cb.setRatio(v); };
  const applyNums = () => cb.set({ x: +fx.value, y: +fy.value, w: +fw.value, h: +fh.value });
  [fx, fy, fw, fh].forEach(i => i.addEventListener('change', applyNums)); ratio.addEventListener('change', setRatio);
  const zone = fileZone({ accept: 'image/*', label: 'Choose an image to crop', onFiles: async ([f]) => { file = f; src = await fileToCanvas(f); const k = Math.min(1, 1400 / Math.max(src.width, src.height)); const [view, vx] = makeCanvas(src.width, src.height); vx.drawImage(src, 0, 0);
    cb = cropBox(view, { ratio: 0, round, onchange: r => { fx.value = r.x; fy.value = r.y; fw.value = r.w; fh.value = r.h; info.textContent = `Crop: ${r.w} × ${r.h} px from ${src.width} × ${src.height}`; } });
    area.replaceChildren(h('div', { class: 'row' }, field('Aspect ratio', ratio), field('X', fx), field('Y', fy), field('Width', fw), field('Height', fh), field('Output size (long side)', outSize), field('Save as', fmt), ring, round ? field('Ring colour', ringColor) : null),
      h('div', { class: 'note' }, 'Drag the box or its handles, or draw a new box. Arrow keys work after clicking a number box.'), cb.el, info, h('div', { class: 'row' }, btn(round ? 'Save circle' : 'Crop and save', save, 'primary'), btn('Reset', () => setRatio(), 'small ghost')));
    requestAnimationFrame(setRatio); } });
  root.append(zone, area); if (ctx.files?.length) zone.take(ctx.files);
}
