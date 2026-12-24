// Conventional Commits message builder.
import { h, field, input, select, textarea, check, outBox, btn, copy } from '../assets/js/ui.js';

const TYPES = [['feat', 'feat: a new feature'], ['fix', 'fix: a bug fix'], ['docs', 'docs: documentation only'], ['style', 'style: formatting, no code change'], ['refactor', 'refactor: neither fixes nor adds'], ['perf', 'perf: performance'], ['test', 'test: tests'], ['build', 'build: build system or deps'], ['ci', 'ci: CI config'], ['chore', 'chore: maintenance'], ['revert', 'revert: undo a commit']];
export default function mount(root) {
  const type = select(TYPES, 'feat'); const scope = input({ placeholder: 'optional, e.g. auth' }); const subj = input({ value: 'add password strength meter', style: { minWidth: '320px' } });
  const body = textarea({ placeholder: 'Why the change was made (optional)' }); body.style.minHeight = '80px';
  const brk = check('Breaking change'); const brkNote = input({ placeholder: 'What breaks and how to migrate' });
  const issue = input({ placeholder: 'e.g. #42 or JIRA-12' }); const issueKind = select(['Closes', 'Fixes', 'Refs'], 'Closes');
  const co = input({ placeholder: 'Name <email> (optional)' });
  const out = outBox(''); const warn = h('div', { class: 'note' });
  function run() {
    const head = `${type.value}${scope.value.trim() ? `(${scope.value.trim()})` : ''}${brk.input.checked ? '!' : ''}: ${subj.value.trim().replace(/\.$/, '')}`;
    const foot = [brk.input.checked && brkNote.value.trim() && `BREAKING CHANGE: ${brkNote.value.trim()}`, issue.value.trim() && `${issueKind.value} ${issue.value.trim()}`, co.value.trim() && `Co-authored-by: ${co.value.trim()}`].filter(Boolean);
    out.set([head, body.value.trim(), foot.join('\n')].filter(Boolean).join('\n\n'));
    warn.textContent = head.length > 72 ? `The first line is ${head.length} characters; aim for 72 or fewer.` : `First line: ${head.length}/72 characters.`;
  }
  [type, scope, subj, body, brkNote, issue, issueKind, co].forEach(x => { x.addEventListener('input', run); x.addEventListener('change', run); }); brk.input.addEventListener('change', run);
  root.append(h('div', { class: 'row' }, field('Type', type), field('Scope', scope), field('Summary', subj)), field('Body', body), h('div', { class: 'row' }, brk, field('Breaking change note', brkNote)),
    h('div', { class: 'row' }, field('Issue link', issueKind), field('Issue', issue), field('Co-author', co)), warn, out,
    h('div', { class: 'row' }, btn('Copy message', () => copy(out.text), 'primary'), btn('Copy as git command', () => copy(`git commit ${out.text.split('\n\n').map(p => `-m ${JSON.stringify(p)}`).join(' ')}`), 'small')));
  run();
}
