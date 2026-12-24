// Family: text in, text out. The tool's cfg supplies fn(input, state) and an optional controls spec.
import { textTool } from '../assets/js/ui.js';
import { controls } from './_controls.js';

export default async function mount(root, ctx) {
  const c = ctx.cfg;
  if (c.init) await c.init();
  const state = {};
  const ctl = c.controls?.length ? controls(c.controls, state) : null;
  textTool(root, ctx, {
    controls: ctl, state, sample: c.sample ?? '', placeholder: c.placeholder, live: c.live !== false,
    run: (t, st) => c.fn(t, st), inputLabel: c.inputLabel, outputLabel: c.outputLabel, layout: c.layout,
    downloadName: c.download, fileAccept: c.accept, rows: c.rows, runLabel: c.runLabel,
  });
}
