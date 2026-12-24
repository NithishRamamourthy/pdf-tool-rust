// Combine ignore rule templates.
import { h, check, outBox, btn, download, field, textarea } from '../assets/js/ui.js';

const T = {
  'Node': 'node_modules/\nnpm-debug.log*\nyarn-debug.log*\nyarn-error.log*\npnpm-debug.log*\n.npm/\n.pnpm-store/\n.yarn/cache\n.eslintcache\n*.tsbuildinfo',
  'Python': '__pycache__/\n*.py[cod]\n*$py.class\n.venv/\nvenv/\nenv/\n.Python\n*.egg-info/\n.eggs/\n.pytest_cache/\n.mypy_cache/\n.ruff_cache/\n.coverage\nhtmlcov/\n.ipynb_checkpoints/',
  'Java': '*.class\n*.jar\n*.war\n*.ear\ntarget/\nbuild/\n.gradle/\nout/\nhs_err_pid*',
  'C# / .NET': 'bin/\nobj/\n*.user\n*.suo\n.vs/\n*.nupkg\nTestResults/\npackages/',
  'Go': '*.exe\n*.test\n*.out\nvendor/\ngo.work.sum',
  'Rust': 'target/\n**/*.rs.bk',
  'PHP / Composer': 'vendor/\ncomposer.phar\n.phpunit.result.cache',
  'Ruby / Rails': '*.gem\n.bundle/\nvendor/bundle\nlog/*\ntmp/*\n!log/.keep\n!tmp/.keep\nstorage/*\n.byebug_history',
  'C / C++': '*.o\n*.obj\n*.so\n*.dll\n*.dylib\n*.a\n*.lib\n*.exe\nbuild/\ncmake-build-*/\nCMakeFiles/\nCMakeCache.txt',
  'React / Vite': 'dist/\ndist-ssr/\n*.local\n.vite/',
  'Next.js': '.next/\nout/\nnext-env.d.ts\n.vercel',
  'Angular': '.angular/\ndist/\n/tmp\n/out-tsc',
  'Flutter / Dart': '.dart_tool/\n.packages\nbuild/\n.flutter-plugins\n.flutter-plugins-dependencies',
  'Android': '*.apk\n*.aab\n.gradle/\nlocal.properties\n/build\ncaptures/\n.externalNativeBuild\n.cxx/',
  'iOS / Xcode': 'xcuserdata/\n*.xcscmblueprint\nDerivedData/\nPods/\n*.ipa\n*.dSYM.zip',
  'Unity': '/[Ll]ibrary/\n/[Tt]emp/\n/[Oo]bj/\n/[Bb]uild/\n/[Bb]uilds/\n/[Ll]ogs/\n/[Uu]ser[Ss]ettings/\n*.csproj\n*.sln',
  'Terraform': '.terraform/\n*.tfstate\n*.tfstate.*\ncrash.log\n*.tfvars\n.terraform.lock.hcl',
  'Docker': '.docker/\ndocker-compose.override.yml',
  'Jupyter': '.ipynb_checkpoints/\n*/.ipynb_checkpoints/*',
  'LaTeX': '*.aux\n*.log\n*.out\n*.toc\n*.synctex.gz\n*.fdb_latexmk\n*.fls\n*.bbl\n*.blg',
  'Environment & secrets': '.env\n.env.*\n!.env.example\n*.pem\n*.key\nsecrets.json\ncredentials.json',
  'Logs & temp': '*.log\nlogs/\n*.tmp\n*.temp\n*.swp\n*.bak\ntmp/\ncoverage/',
  'VS Code': '.vscode/*\n!.vscode/settings.json\n!.vscode/tasks.json\n!.vscode/launch.json\n!.vscode/extensions.json\n*.code-workspace',
  'JetBrains': '.idea/\n*.iml\n*.iws\nout/',
  'Vim / Emacs': '*.swp\n*.swo\n*~\n\\#*\\#\n.\\#*',
  'macOS': '.DS_Store\n.AppleDouble\n.LSOverride\n._*\n.Spotlight-V100\n.Trashes',
  'Windows': 'Thumbs.db\nehthumbs.db\nDesktop.ini\n$RECYCLE.BIN/\n*.lnk',
  'Linux': '*~\n.fuse_hidden*\n.directory\n.Trash-*\n.nfs*',
};
export default function mount(root) {
  const picks = new Set(['Node', 'Environment & secrets', 'Logs & temp', 'VS Code', 'macOS', 'Windows']);
  const extra = textarea({ placeholder: 'Your own extra rules, one per line' }); extra.style.minHeight = '60px';
  const out = outBox('');
  const run = () => out.set([...Object.keys(T).filter(k => picks.has(k)).map(k => `# ${k}\n${T[k]}`), extra.value.trim() && `# Custom\n${extra.value.trim()}`].filter(Boolean).join('\n\n') + '\n');
  const boxes = h('div', { class: 'chips' }, Object.keys(T).map(k => { const c = check(k, picks.has(k), () => { c.input.checked ? picks.add(k) : picks.delete(k); run(); }); return c; }));
  extra.addEventListener('input', run);
  root.append(boxes, field('Extra rules', extra), h('div', { class: 'row' }, btn('Download .gitignore', () => download(out.text, '.gitignore', 'text/plain'), 'primary')), out);
  run();
}
