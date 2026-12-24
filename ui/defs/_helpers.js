// Small helpers to keep tool definitions short.
// tx: a text-transform tool (module textx).
export const tx = (cat, id, name, desc, fn, cfg = {}, meta = {}) => ({ id, name, desc, cat, mod: 'textx', accepts: meta.accepts ?? '.txt,.md,text/plain', ...meta, cfg: { fn, ...cfg } });
// calc: a calculator tool (module calc).
export const calc = (cat, id, name, desc, cfg, meta = {}) => ({ id, name, desc, cat, mod: 'calc', ...meta, cfg });
// gen: a generator tool (module gen).
export const gen = (cat, id, name, desc, cfg, meta = {}) => ({ id, name, desc, cat, mod: 'gen', ...meta, cfg });
// t: any other module.
export const t = (cat, id, name, desc, mod, cfg = {}, meta = {}) => ({ id, name, desc, cat, mod, cfg, ...meta });
export const lines = s => s.split(/\r?\n/);
export const uniq = arr => [...new Set(arr)];
export const listOut = (arr, empty = 'Nothing found.') => arr.length ? arr.join('\n') : empty;
