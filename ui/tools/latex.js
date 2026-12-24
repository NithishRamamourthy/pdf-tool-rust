// LaTeX math and light document editor, typeset with KaTeX (no TeX engine).
import { h, textarea, btn, lib, download, debounce, escapeHTML, fileZone } from '../assets/js/ui.js';
import { store } from '../assets/js/store.js';
import { printHTML, htmlDoc } from '../assets/js/print.js';

const SAMPLE = String.raw`\title{Notes on Quadratics}
\author{Offgrid}
\maketitle

\section{The formula}
For $ax^2 + bx + c = 0$ with $a \neq 0$, the roots are
\[ x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}. \]

\subsection{The discriminant}
Let $\Delta = b^2 - 4ac$. Then:
\begin{itemize}
  \item $\Delta > 0$: two real roots,
  \item $\Delta = 0$: one repeated root,
  \item $\Delta < 0$: two \textbf{complex} roots.
\end{itemize}

\begin{align}
  (a+b)^2 &= a^2 + 2ab + b^2 \\
  \sum_{k=1}^{n} k &= \frac{n(n+1)}{2}
\end{align}

\begin{tabular}{l|r}
Symbol & Meaning \\ \hline
$\pi$ & 3.14159 \\
$e$ & 2.71828
\end{tabular}
`;

export default async function mount(root, ctx) {
  const katex = await lib.katex();
  const ed = textarea({ value: store.get('latex', SAMPLE) }); ed.style.minHeight = '460px';
  const pv = h('div', { class: 'md-body', style: { minHeight: '460px', padding: '6px 18px', border: '1px solid var(--line)', borderRadius: '8px', background: 'var(--bg2)', overflow: 'auto', maxHeight: '75vh' } });
  const msg = h('div', { class: 'note' });
  let mathOut = 'htmlAndMathml';
  const math = (tex, display) => { try { return katex.renderToString(tex, { output: mathOut, displayMode: display, throwOnError: false, strict: 'ignore' }); } catch (e) { return `<span class="err">${escapeHTML(e.message)}</span>`; } };
  function inline(s) {
    // protect math first
    const store = []; const keep = x => `\u0000${store.push(x) - 1}\u0000`;
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => keep(math(m, true))).replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => keep(math(m, true)))
      .replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => keep(math(m, false))).replace(/(^|[^\\])\$([^$]+?)\$/g, (_, p, m) => p + keep(math(m, false)));
    s = escapeHTML(s);
    const cmd = (name, tag) => { s = s.replace(new RegExp(`\\\\${name}\\{([^{}]*)\\}`, 'g'), tag); };
    for (let i = 0; i < 3; i++) { cmd('textbf', '<b>$1</b>'); cmd('textit', '<i>$1</i>'); cmd('emph', '<em>$1</em>'); cmd('underline', '<u>$1</u>'); cmd('texttt', '<code>$1</code>'); cmd('textsc', '<span style="font-variant:small-caps">$1</span>'); cmd('url', '<a href="$1">$1</a>'); }
    s = s.replace(/\\href\{([^}]*)\}\{([^}]*)\}/g, '<a href="$1">$2</a>').replace(/\\\\(\[[^\]]*\])?/g, '<br>').replace(/\\newline/g, '<br>')
      .replace(/---/g, '—').replace(/--/g, '–').replace(/``/g, '“').replace(/''/g, '”').replace(/~/g, '&nbsp;').replace(/\\([%$&#_{}])/g, '$1').replace(/\\(LaTeX|TeX)\b/g, '$1');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => store[i]);
  }
  function render() {
    let src = ed.value.replace(/(^|[^\\])%.*$/gm, '$1');
    const meta = {}; src = src.replace(/\\(title|author|date)\{([^}]*)\}/g, (_, k, v) => { meta[k] = v; return ''; });
    src = src.replace(/\\documentclass(\[[^\]]*\])?\{[^}]*\}|\\usepackage(\[[^\]]*\])?\{[^}]*\}|\\(begin|end)\{document\}/g, '');
    const out = []; let warn = new Set();
    const blocks = src.split(/(\\begin\{(itemize|enumerate|align\*?|equation\*?|gather\*?|tabular|center|quote|verbatim)\}(?:\{[^}]*\})?[\s\S]*?\\end\{\2\})/g);
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]; if (b == null || i % 3 === 2) continue;
      if (i % 3 === 1) {
        const name = b.match(/^\\begin\{([^}]+)\}/)[1];
        const body = b.replace(/^\\begin\{[^}]+\}(\{[^}]*\})?/, '').replace(/\\end\{[^}]+\}$/, '');
        if (name === 'itemize' || name === 'enumerate') {
          const items = body.split(/\\item\b/).slice(1).map(x => `<li>${inline(x.trim())}</li>`).join('');
          out.push(name === 'itemize' ? `<ul>${items}</ul>` : `<ol>${items}</ol>`);
        } else if (/^(align|gather)/.test(name)) out.push(math(`\\begin{${name.startsWith('align') ? 'aligned' : 'gathered'}}${body}\\end{${name.startsWith('align') ? 'aligned' : 'gathered'}}`, true));
        else if (name.startsWith('equation')) out.push(math(body, true));
        else if (name === 'tabular') {
          const rows = body.split(/\\\\/).map(r => r.replace(/\\hline/g, '').trim()).filter(Boolean);
          out.push('<table>' + rows.map(r => '<tr>' + r.split(/(?<!\\)&/).map(c => `<td>${inline(c.trim())}</td>`).join('') + '</tr>').join('') + '</table>');
        } else if (name === 'center') out.push(`<div style="text-align:center">${inline(body)}</div>`);
        else if (name === 'quote') out.push(`<blockquote>${inline(body)}</blockquote>`);
        else if (name === 'verbatim') out.push(`<pre>${escapeHTML(body)}</pre>`);
        continue;
      }
      for (const para of b.split(/\n\s*\n/)) {
        let p = para.trim(); if (!p) continue;
        p = p.replace(/\\maketitle/, () => `<header style="text-align:center;margin:10px 0 24px"><h1 style="margin:0">${inline(meta.title || '')}</h1>${meta.author ? `<div>${inline(meta.author)}</div>` : ''}<div style="color:var(--muted)">${inline(meta.date ?? new Date().toLocaleDateString())}</div></header>`);
        p = p.replace(/\\(section|subsection|subsubsection)\*?\{([^}]*)\}/g, (_, l, tt) => `\u0001${l}\u0002${tt}\u0003`);
        const parts = p.split(/(\u0001\w+\u0002[^\u0003]*\u0003)/);
        for (const part of parts) {
          const hm = part.match(/^\u0001(\w+)\u0002([^\u0003]*)\u0003$/);
          if (hm) out.push(`<${{ section: 'h2', subsection: 'h3', subsubsection: 'h4' }[hm[1]]}>${inline(hm[2])}</${{ section: 'h2', subsection: 'h3', subsubsection: 'h4' }[hm[1]]}>`);
          else if (part.trim()) { if (part.startsWith('<header')) { out.push(part); continue; } const unknown = part.match(/\\[a-zA-Z]+/g)?.filter(c => !/^\\(frac|sqrt|sum|int|alpha|beta|pi|left|right|cdot|times|le|ge|neq|infty|pm|Delta|mathbb|mathrm|text)/.test(c)); unknown?.forEach(u => { if (!part.includes('$')) warn.add(u); }); out.push(`<p>${inline(part.trim())}</p>`); }
        }
      }
    }
    pv.innerHTML = out.join('\n');
    msg.textContent = warn.size ? 'Commands shown as plain text (not supported here): ' + [...warn].slice(0, 8).join(' ') : '';
    store.set('latex', ed.value);
  }
  ed.addEventListener('input', debounce(render, 150));
  const fz = fileZone({ accept: '.tex,.txt', onFiles: async ([f]) => { ed.value = await f.text(); render(); } }); fz.style.display = 'none';
  const katexCSS = () => [...document.styleSheets].filter(s => s.href?.includes('katex')).map(s => { try { return [...s.cssRules].map(r => r.cssText).join('\n'); } catch { return ''; } }).join('\n').replace(/url\(["']?(?:\.\/)?fonts\//g, 'url("' + new URL('../vendor/katex/fonts/', import.meta.url).href);
  root.append(h('div', { class: 'row' },
    btn('Open .tex', () => fz.open(), 'small'), btn('Save .tex', () => download(ed.value, 'document.tex', 'text/x-tex'), 'small'),
    // The saved page uses MathML, which web browsers draw on their own, so it needs no stylesheet, fonts or internet.
    btn('Save HTML', () => { mathOut = 'mathml'; render(); const html = pv.innerHTML; mathOut = 'htmlAndMathml'; render(); download(htmlDoc(html, 'Document', 'math[display=block]{display:block;margin:1em 0}'), 'document.html', 'text/html'); }, 'small'),
    btn('Print / PDF', () => printHTML(pv.innerHTML, { title: 'document', css: katexCSS() }), 'small primary')),
    h('div', { class: 'cols' }, ed, pv), msg, fz);
  if (ctx.files?.[0]) ed.value = await ctx.files[0].text();
  render();
}
