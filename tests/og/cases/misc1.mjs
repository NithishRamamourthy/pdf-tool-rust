// Unit converters, text statistics, network calculators, colour tools and reference tables.
const conv = (value, from, to, expect, measure) => async t => {
  if (measure) await t.fill('Measure', measure);
  await t.textIn('Value', value); await t.fill('From', from); await t.fill('To', to);
  await t.noErrors(); t.has(await t.text(), expect);
};
const STATS_TEXT = 'Hello world. This is a test!\n\nSecond paragraph here.';
const stats = (expect) => async t => { await t.textIn('Text', STATS_TEXT); await t.wait(300); const s = await t.stats(); for (const [k, v] of Object.entries(expect)) t.eq(s[k], v, k); };
const net = (label, value, ...expect) => async t => { await t.textIn(label, value); await t.noErrors(); t.has(await t.text(), expect); };

export default {
  'unit-converter': conv('32', 'Fahrenheit (F)', 'Celsius (C)', /32 F = 0 C/, 'Temperature'),
  'length-converter': conv('1', 'Mile (mi)', 'Kilometre (km)', /1 mi = 1\.609344 km/),
  'weight-converter': conv('1', 'Pound (lb)', 'Gram (g)', /1 lb = 453\.59237 g/),
  'temperature-converter': async t => { await conv('-40', 'Celsius (C)', 'Fahrenheit (F)', /-40 C = -40 F/)(t); await conv('100', 'Celsius (C)', 'Kelvin (K)', /100 C = 373\.15 K/)(t); },
  'speed-converter': conv('100', 'Kilometres per hour (km/h)', 'Miles per hour (mph)', /100 km\/h = 62\.137119\d* mph/),
  'area-converter': conv('1', 'Acre (ac)', 'Square metre (m²)', /1 ac = 4,?046\.856422\d* m²/),
  'volume-converter': conv('1', 'US gallon (usgal)', 'Litre (L)', /1 usgal = 3\.785411784 L/),
  'bytes-converter': conv('1', 'Gibibyte (1024³) (GiB)', 'Megabyte (1000²) (MB)', /1 GiB = 1,?073\.741824 MB/),

  'text-analyzer': stats({ Words: '9', Sentences: '3', Paragraphs: '2', 'Unique words': '9' }),
  'word-counter': stats({ Words: '9', Sentences: '3' }),
  'character-counter': stats({ Characters: '52', 'Bytes (UTF-8)': '52', Words: '9', Lines: '3' }),
  'reading-time': stats({ Words: '9' }),
  'sentence-counter': stats({ Sentences: '3', 'Avg words per sentence': '3', Words: '9' }),
  'paragraph-counter': stats({ Paragraphs: '2', 'Avg words per paragraph': '4.5', Sentences: '3' }),
  'line-counter': stats({ Lines: '3', 'Non-empty lines': '2', 'Empty lines': '1', 'Longest line': '28 chars' }),

  'subnet-calculator': net('CIDR', '10.1.2.3/20', 'Network address 10.1.0.0', 'Broadcast address 10.1.15.255', 'Usable hosts 4,094', 'Subnet mask 255.255.240.0', 'Last usable 10.1.15.254'),
  'subnet-splitter': async t => { await t.textIn('Network', '192.168.0.0/24'); await t.fill('Split into', '26'); await t.noErrors(); t.has(await t.text(), '4 subnets of 64 addresses each', '192.168.0.192/26 192.168.0.193 192.168.0.254 192.168.0.255'); },
  'ip-range-cidr': async t => { await t.textIn('Start IP', '10.0.0.0'); await t.textIn('End IP', '10.0.0.255'); await t.noErrors(); t.has(await t.text(), /256 addresses in 1 CIDR block/, '10.0.0.0/24'); },
  'ipv6-calculator': net('IPv6', 'fe80::1/10', 'Expanded fe80:0000:0000:0000:0000:0000:0000:0001', 'Compressed fe80::1', /Link-local/i),
  'ip-converter': async t => { await net('IPv4 address', '3232235777', 'Dotted decimal 192.168.1.1', 'Hexadecimal 0xC0A80101')(t); await net('IPv4 address', '0x08080808', 'Dotted decimal 8.8.8.8', /Public/i)(t); },

  'color-picker': async t => { await t.textIn('Colour', 'rgb(255, 0, 0)'); await t.noErrors(); t.has(await t.text(), 'HEX #ff0000', 'HSL hsl(0, 100%, 50%)', 'CMYK cmyk(0%, 100%, 100%, 0%)', 'Integer 16711680'); },
  'contrast-checker': async t => {
    await t.textIn('Text colour', '#000000'); await t.textIn('Background', '#ffffff'); t.has(await t.text(), '21.00 : 1', 'Pass · AAA normal text (7)');
    await t.textIn('Text colour', '#777777'); t.has(await t.text(), /4\.4\d : 1/, 'Fail · AA normal text (4.5)', 'Pass · AA large text (3)');
  },
  'palette-generator': async t => { await t.textIn('Base colour', '#ff0000'); await t.fill('Harmony', 'Complementary'); await t.noErrors(); t.has(await t.text(), /#FF0000/i, /#00FFFF/i); },

  'http-status-codes': async t => { t.has(await t.text(), '404 Not Found', '418', '503 Service Unavailable', '301 Moved Permanently'); },
  'mime-lookup': async t => { await t.placeholder('Search', 'pdf'); const s = await t.text(); t.has(s, '.pdf application/pdf'); t.lacks(s, '.html text/html'); },
  'http-headers': async t => { t.has(await t.text(), 'Content-Type', 'Cache-Control', 'Authorization'); },
  'git-reference': async t => { t.has(await t.text(), 'git init', 'git rebase', 'git stash'); },
  'ascii-table': async t => { t.has(await t.text(), '65 0x41 101 01000001 A &#65;', '97 0x61 141 01100001 a'); },
};
