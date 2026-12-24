// Print an HTML document through the print window, which offers "Save as PDF".
export function printHTML(bodyHTML, { title = 'document', css = '' } = {}) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.append(f);
  const d = f.contentDocument;
  d.open();
  d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title><style>
    body{font-family:Georgia,'Times New Roman',serif;font-size:12pt;line-height:1.55;color:#111;margin:0;padding:0}
    h1,h2,h3,h4{font-family:system-ui,-apple-system,'Segoe UI',Arial,sans-serif;line-height:1.25}
    pre,code{font-family:Consolas,Menlo,monospace;font-size:10pt}pre{background:#f4f4f4;padding:8px;white-space:pre-wrap}
    table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px 8px}img{max-width:100%}
    blockquote{border-left:3px solid #ccc;margin:0;padding-left:12px;color:#444}@page{margin:18mm}${css}</style></head><body>${bodyHTML}</body></html>`);
  d.close();
  const go = () => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); };
  const imgs = [...d.images].filter(i => !i.complete);
  if (imgs.length) Promise.all(imgs.map(i => new Promise(r => { i.onload = i.onerror = r; }))).then(() => setTimeout(go, 50)); else setTimeout(go, 150);
}
export const htmlDoc = (body, title = 'document', css = '') => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{max-width:780px;margin:40px auto;padding:0 20px;font-family:system-ui,sans-serif;line-height:1.6;color:#1b1b1b}pre{background:#f4f4f4;padding:10px;overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}img{max-width:100%}${css}</style></head><body>${body}</body></html>`;
