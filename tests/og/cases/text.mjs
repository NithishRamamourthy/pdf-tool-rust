// Text-in, text-out tools: type an input, read the result box, compare.
// io(input, check, setup): check is an exact string, a regex, a list of required pieces, or a function(out, t).
export const io = (input, check, setup) => async t => {
  if (setup) await setup(t);
  if (input != null) await t.type(input);
  await t.wait(200);
  await t.noErrors();
  const o = await t.out();
  if (typeof check === 'function') { await check(o, t); return o; }
  if (check instanceof RegExp || Array.isArray(check)) t.has(o, check); else t.eq(o, check);
  return o;
};
const json = (fn) => (o, t) => { let v; try { v = JSON.parse(o); } catch (e) { t.fail('result is not valid JSON: ' + o.slice(0, 120)); } fn(v, t); };
const deq = (a, b, t, msg) => t.eq(JSON.stringify(a), JSON.stringify(b), msg);
const CSV = 'id,name,city\n1,Ana,Sydney\n2,"Chen, Wei",Perth\n';

export default {
  // ----- Data -----
  'csv-to-json': io(CSV + '3,Dan,true\n', json((v, t) => deq(v, [{ id: 1, name: 'Ana', city: 'Sydney' }, { id: 2, name: 'Chen, Wei', city: 'Perth' }, { id: 3, name: 'Dan', city: true }], t))),
  'json-to-csv': io('[{"id":1,"name":"Ana","address":{"city":"Sydney"}},{"id":2,"name":"Chen, Wei","address":{"city":"Perth"}}]', 'id,name,address.city\n1,Ana,Sydney\n2,"Chen, Wei",Perth'),
  'json-formatter': io('{"a":1,"b":[1,2],"c":{"d":null}}', '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ],\n  "c": {\n    "d": null\n  }\n}'),
  'json-validator': async t => {
    await t.type('{"a": 1, "b": [1, 2]}'); t.has(await t.out(), 'Valid JSON', 'object with 2 keys');
    await t.type('{"a": 1,\n "b": [1, 2,],\n}'); const bad = (await t.text()); t.has(bad, /line 2|position|Unexpected|Expected/i); t.lacks(await t.out(), 'Valid JSON');
  },
  'json-schema-generator': io('[{"id":1,"email":"a@b.com","tags":["x"]}]', json((v, t) => { t.eq(v.type, 'array'); t.eq(v.items.type, 'object'); t.eq(v.items.properties.id.type, 'integer'); t.eq(v.items.properties.email.format, 'email'); t.eq(v.items.properties.tags.type, 'array'); })),
  'tsv-to-csv': io('name\tcity\tnote\nAna\tSydney\tlikes, commas', 'name,city,note\nAna,Sydney,"likes, commas"'),
  'csv-to-tsv': io(CSV, 'id\tname\tcity\n1\tAna\tSydney\n2\tChen, Wei\tPerth'),
  'csv-delimiter-converter': io('a;b;c\n1;2;3', (o, t) => t.eq(o.replace(/\t/g, '<TAB>'), o.includes('\t') ? 'a<TAB>b<TAB>c\n1<TAB>2<TAB>3' : 'a,b,c\n1,2,3'), async t => t.set('to', ',')),
  'csv-validator': async t => {
    await t.type('id,name,city\n1,Ana,Sydney\n2,Ben\n3,"Chen, Wei",Perth');
    t.has(await t.text(), /1 problem found/, /3 Has 2 fields; the header has 3/);
    await t.type(CSV); t.has(await t.text(), /Looks valid/, /2 data rows · 3 columns/); t.lacks(await t.text(), /problem/);
  },
  'csv-formatter': io('id, name ,city\n1,Ana,Sydney', ['| id | name | city |', '| 1  | Ana  | Sydney |'], async t => { await t.set('style', 'markdown'); }),
  'json-minifier': io('{\n  "a": 1,\n  "b": [ 1, 2 ]\n}', '{"a":1,"b":[1,2]}'),
  'json-sort-keys': io('{"b":1,"a":{"d":1,"c":2}}', json((v, t) => t.eq(JSON.stringify(v), '{"a":{"c":2,"d":1},"b":1}'))),
  'json-flatten': io('{"a":{"b":1,"c":[5,6]},"d":"x"}', json((v, t) => deq(v, { 'a.b': 1, 'a.c.0': 5, 'a.c.1': 6, d: 'x' }, t))),
  'json-unflatten': io('{"a.b":1,"a.c":2,"d":"x"}', json((v, t) => deq(v, { a: { b: 1, c: 2 }, d: 'x' }, t))),
  'json-escape': io('He said "hi"\nnext\\line', 'He said \\"hi\\"\\nnext\\\\line'),
  'json-unescape': io('He said \\"hi\\"\\nnext', 'He said "hi"\nnext'),
  'jsonpath-tester': io('{"store":{"books":[{"title":"A","price":10},{"title":"B","price":30},{"title":"C","price":5}]}}', (o, t) => { t.has(o, /^2 matches/, "$['store']['books'][0]['title']", '"A"', "$['store']['books'][2]['title']", '"C"'); t.lacks(o, '"B"'); }),
  'json-to-typescript': io('{"id":1,"name":"Ana","tags":["x"],"address":{"city":"Sydney"}}', ['interface Customer', 'id: number', 'name: string', 'tags: string[]', 'city: string']),
  'csv-to-sql': io(CSV, [/INSERT INTO "?my_table"?/i, "'Chen, Wei'", "'Sydney'"]),
  'json-to-sql': io('[{"id":1,"name":"O\'Brien"}]', [/INSERT INTO "?my_table"?/i, "'O''Brien'"]),
  // ----- Encoding -----
  'base64-encode': io('Hello, Offgrid! ✓', 'SGVsbG8sIE9mZmdyaWQhIOKckw=='),
  'base64-decode': io('SGVsbG8sIE9mZmdyaWQhIOKckw==', 'Hello, Offgrid! ✓'),
  'url-encode': io('a b&c=d/é', 'a%20b%26c%3Dd%2F%C3%A9'),
  'url-decode': io('a%20b%26c%3Dd%2F%C3%A9+x', 'a b&c=d/é x'),
  'html-encode': io('<p class="x">Tom & Jerry\'s</p>', /^&lt;p class=(&quot;|&#34;)x(&quot;|&#34;)&gt;Tom &amp; Jerry(&#39;|&apos;|')s&lt;\/p&gt;$/),
  'html-decode': io('&lt;p&gt;Caf&eacute; &amp; Bar &#8212; &#x1F600;&lt;/p&gt;', '<p>Café & Bar — 😀</p>'),
  'sql-formatter': io('select id,name from users where id=1 and active=true order by name', (o, t) => { t.has(o, /^SELECT/m, /^FROM\s+users/m, /^WHERE/m, /^ORDER BY/m); }),
  'sql-minifier': io('-- top\nSELECT id,\n  name\nFROM users /* x */\nWHERE id = 1;', /^SELECT id, ?name FROM users WHERE id ?= ?1;$/),
  'yaml-formatter': io('b:   1\na:\n    - x\n    - z\n', 'b: 1\na:\n  - x\n  - z'),
  'yaml-json': io('name: Ana\ntags:\n  - a\n  - b\nage: 30\n', json((v, t) => deq(v, { name: 'Ana', tags: ['a', 'b'], age: 30 }, t))),
  'xml-formatter': io('<root><a x="1">t</a><b/></root>', '<root>\n  <a x="1">t</a>\n  <b/>\n</root>'),
  'xml-validator': async t => { await t.type('<root><item>One</item><item>Two</root>'); t.has(await t.text(), /not valid|invalid|error|mismatch/i); await t.type('<root><item>One</item></root>'); t.has(await t.text(), /well-formed/i); t.lacks(await t.out(), /not valid|invalid/i); },
  'hex-encode': io('Hi ✓', '48 69 20 e2 9c 93'),
  'hex-decode': io('4f 66 66 67 72 69 64 20 e2 9c 93', 'Offgrid ✓'),
  'text-binary': async t => { await t.type('Hi'); t.eq(await t.out(), '01001000 01101001'); await t.seg('Binary → Text'); await t.type('01001000 01101001'); t.eq(await t.out(), 'Hi'); },
  'text-ascii': async t => { await t.type('Hi!'); t.eq(await t.out(), '72 105 33'); await t.seg('Codes → Text'); await t.type('72 105 33'); t.eq(await t.out(), 'Hi!'); },
  'text-octal': async t => { await t.type('Hi'); t.eq(await t.out(), '110 151'); await t.seg('Octal → Text'); await t.type('110 151'); t.eq(await t.out(), 'Hi'); },
  'unicode-escape': async t => { await t.type('é😀'); t.eq(await t.out(), '\\u00e9\\ud83d\\ude00'); await t.seg('Unescape'); await t.type('\\u00e9\\ud83d\\ude00'); t.eq(await t.out(), 'é😀'); },
  'code-points': async t => { await t.type('A😀'); t.has(await t.out(), 'U+0041', 'U+1F600'); },
  'base32': async t => { await t.type('foobar'); t.eq(await t.out(), 'MZXW6YTBOI======'); await t.seg('Decode'); await t.type('MZXW6YTBOI======'); t.eq(await t.out(), 'foobar'); },
  'rot13': io('Hello, World!', 'Uryyb, Jbeyq!'),
  'morse-code': async t => { await t.type('SOS hi'); t.eq(await t.out(), '... --- ... / .... ..'); await t.seg('Morse → Text'); await t.type('... --- ... / .... ..'); t.eq((await t.out()).toUpperCase(), 'SOS HI'); },
  // ----- URLs and dev text -----
  'url-parser': io('https://user@shop.example.com:8443/products/item?id=42&color=blue%20sky#reviews', ['shop.example.com', '8443', '/products/item', 'id', '42', 'blue sky', 'reviews', 'user']),
  'url-cleaner': io('https://example.com/p?id=5&utm_source=x&fbclid=abc&gclid=1', 'https://example.com/p?id=5'),
  'utm-cleaner': io('https://example.com/?ref=home&utm_source=x&utm_campaign=spring', 'https://example.com/?ref=home'),
  'query-string-parser': io('?q=local+tools&page=2&tag=pdf&tag=image&empty=', (o, t) => { t.has(o, 'local tools', '2', 'pdf', 'image', 'empty'); }),
  'branch-name': io('Fix login button on Safari!', /^feature\/(APP-123-)?fix-login-button-on-safari$/),
  'github-url-parser': io('https://github.com/octo-org/hello-world/blob/main/src/index.js', ['octo-org', 'hello-world', 'main', 'src/index.js', 'https://raw.githubusercontent.com/octo-org/hello-world/main/src/index.js']),
  'sql-in-clause': io('1\n2\nabc\n2', /^id IN \(1, 2, 'abc'(, 2)?\)/),
  'html-formatter': io('<div><p>Hi <b>there</b></p><ul><li>a</li></ul></div>', (o, t) => { t.ok(o.split('\n').length >= 5, 'expected several lines'); t.has(o, /\n\s{2}<p>/, /\n\s{4}<li>a<\/li>/); }),
  'html-minifier': io('<div>\n  <!-- note -->\n  <p>Hi   there</p>\n</div>', '<div><p>Hi there</p></div>'),
  'css-formatter': io('.a{color:red;margin:0}.b>p{padding:1px 2px}', '.a {\n  color: red;\n  margin: 0\n}\n\n.b>p {\n  padding: 1px 2px\n}'),
  'css-minifier': io('/* c */\n.btn {\n  color: #0066cc;\n  padding: 0.5rem 1rem;\n}\n', /^\.btn\{color:#06c;padding:\.5rem 1rem;?\}$|^\.btn\{color:#0066cc;padding:0?\.5rem 1rem;?\}$/),
  'js-formatter': io('function f(a){if(a){return 1}else{return 2}}', 'function f(a) {\n  if (a) {\n    return 1\n  } else {\n    return 2\n  }\n}'),
  'regex-escape': io('price: $5.00 (approx.) [USD]', 'price: \\$5\\.00 \\(approx\\.\\) \\[USD\\]'),
  'regex-splitter': io('a, b;c|d', 'a\nb\nc\nd'),
  'regex-extractor': io('Fixed #12 and #345, see #12', /^12\n345(\n12)?$/),
  // ----- Lines and cleanup -----
  'text-cleaner': io('  hello    world  \n\n\n\n  second line ', 'hello world\n\nsecond line'),
  'remove-duplicate-lines': io('apple\nbanana\napple \nBanana\ncherry', 'apple\nbanana\nBanana\ncherry'),
  'sort-lines': io('pear\napple\nBanana\ncherry', /^apple\nBanana\ncherry\npear$|^Banana\napple\ncherry\npear$/),
  'reverse-lines': io('one\ntwo\nthree', 'three\ntwo\none'),
  'remove-empty-lines': io('a\n\n   \nb\n\nc', 'a\nb\nc'),
  'shuffle-lines': async t => { await t.type('Alice\nBob\nCarol\nDave\nErin\nFrank\nGina\nHal'); await t.click('Shuffle'); const o = await t.out(); t.eq(o.split('\n').sort().join(','), 'Alice,Bob,Carol,Dave,Erin,Frank,Gina,Hal', 'same lines after shuffle'); },
  'trim-whitespace': io('   a   \n\t b \t', 'a\nb'),
  'remove-extra-spaces': io('  too    many   spaces  \nok  here', 'too many spaces\nok here'),
  'line-numbers': io('a\nb\nc', '1. a\n2. b\n3. c'),
  'extract-urls': io('See https://a.com/x?y=1 and http://b.org, again https://a.com/x?y=1.', 'https://a.com/x?y=1\nhttp://b.org'),
  'extract-emails': io('Mail ana@example.com or BEN.O@test.co.uk; ana@example.com', 'ana@example.com\nBEN.O@test.co.uk'),
  'extract-hashtags': io('Loving #summer and #Beach2026 #summer!', '#summer\n#Beach2026'),
  'extract-mentions': io('Thanks @ana_s and @ben.o, cc @ana_s', /^@ana_s\n@ben\.o$|^@ana_s\n@ben$/),
  'extract-numbers': io('Paid $1,250.50 on 3 items, -4 left, 3 again', /^1,?250\.5(0)?\n3\n-4$/),
  'extract-phone-numbers': io('Call +61 2 9876 5432 or (02) 1234-5678 today, ref 42.', ['+61 2 9876 5432', '(02) 1234-5678']),
  // ----- Case -----
  'case-converter': io('the quick brown fox', ['THE QUICK BROWN FOX', 'The Quick Brown Fox', 'theQuickBrownFox', 'the_quick_brown_fox', 'the-quick-brown-fox']),
  'camel-case': io('user account id', 'userAccountId'),
  'pascal-case': io('user account id', 'UserAccountId'),
  'snake-case': io('User Account ID', 'user_account_id'),
  'kebab-case': io('User Account ID', 'user-account-id'),
  'constant-case': io('max retry count', 'MAX_RETRY_COUNT'),
  'dot-case': io('app settings theme', 'app.settings.theme'),
  'path-case': io('src components button', 'src/components/button'),
  'lowercase': io('MAKE This QUIET', 'make this quiet'),
  'uppercase': io('make this loud', 'MAKE THIS LOUD'),
  'title-case': io('a tale of two cities', 'A Tale of Two Cities'),
  'sentence-case': io('THIS IS SHOUTING. please calm down.', 'This is shouting. Please calm down.'),
  'slug-generator': io('Héllo, World! 2026 — Tips & Tricks', 'hello-world-2026-tips-tricks'),
  'find-replace': io('The cat sat. Catalog cat.', 'The dog sat. Catalog dog.'),
  'whitespace-visualizer': io('a  b\tc ', (o, t) => { t.has(o, /a··b→\s?c·/); }),
  // ----- Markdown and HTML -----
  'markdown-to-html': io('# Title\n\nSome **bold** and [link](https://example.com).\n\n- one\n- two', ['<h1', 'Title</h1>', '<strong>bold</strong>', '<a href="https://example.com">link</a>', '<li>one</li>']),
  'html-to-markdown': io('<h2>Hello</h2><p>This is <strong>bold</strong> and <a href="https://x.com">a link</a>.</p><ul><li>One</li></ul>', ['## Hello', '**bold**', '[a link](https://x.com)', /[-*]\s+One/]),
  'markdown-toc': io('# Doc\n## Getting Started\n### Install it\n## FAQ', ['[Getting Started](#getting-started)', '[Install it](#install-it)', '[FAQ](#faq)']),
  'markdown-link-extractor': io('Read [the docs](https://example.com/docs) and see ![logo](logo.png).', ['https://example.com/docs', 'the docs', 'logo.png']),
  'markdown-formatter': io('#Title\n* one\n+ two\n\n\n\nText', (o, t) => { t.has(o, '# Title', '- one', '- two'); t.lacks(o, '\n\n\n'); }),
  'duplicate-word-finder': io('This is is a test and and done.', ['is is', 'and and']),
  'repeated-phrase-finder': io('the quick fox ran. the quick fox slept. the quick fox ate.', [/the quick fox.*3/]),
  'strip-html-tags': io('<h1>Title</h1><p>Hello <b>world</b></p><script>bad()</script>', 'Title\nHello world'),
  'smart-quotes': io('“Smart” quotes — and ‘single’ ones…', '"Smart" quotes - and \'single\' ones...'),
  // ----- Fancy text -----
  'fancy-text': io('Abc', ['𝐀𝐛𝐜', '𝒜𝒷𝒸', 'Ⓐⓑⓒ']),
  'bold-text': io('Abc 12', '𝐀𝐛𝐜 𝟏𝟐'),
  'italic-text': io('Abc', '𝐴𝑏𝑐'),
  'cursive-text': io('Abc', '𝒜𝒷𝒸'),
  'strikethrough-text': io('ab', 'a̶b̶'),
  'upside-down-text': io('Hello world!', '¡plɹoʍ ollǝH'),
  'small-caps-text': io('quiet', 'ǫᴜɪᴇᴛ'),
  'bubble-text': io('Ab1', 'Ⓐⓑ①'),
  'fancy-to-plain': io('𝐁𝐨𝐥𝐝 𝓼𝓬𝓻𝓲𝓹𝓽 ⓑⓤⓑⓑⓛⓔ', 'Bold script bubble'),
  'text-redactor': io('Mail ana@example.com, call +61 2 9876 5432, card 4111 1111 1111 1111.', (o, t) => { t.lacks(o, 'ana@example.com', '9876 5432', '4111 1111'); t.has(o, 'Mail', 'call', 'card'); }),
};
