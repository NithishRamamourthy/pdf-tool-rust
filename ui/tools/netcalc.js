// IPv4/IPv6 network calculators (cfg.mode: subnet | split | range | v6 | convert).
import { h, field, input, select, kv, table, err, statGrid } from '../assets/js/ui.js';

export const ip2n = s => { const p = s.trim().split('.'); if (p.length !== 4 || p.some(x => !/^\d{1,3}$/.test(x) || +x > 255)) throw new Error(`"${s}" is not a valid IPv4 address.`); return p.reduce((a, x) => a * 256 + +x, 0); };
export const n2ip = n => [24, 16, 8, 0].map(s => Math.floor(n / 2 ** s) % 256).join('.');
const maskN = b => b === 0 ? 0 : (2 ** 32 - 2 ** (32 - b));
function cidr(s) { const [ip, b = '32'] = s.trim().split('/'); const bits = +b; if (!(bits >= 0 && bits <= 32) || !/^\d+$/.test(b)) throw new Error('Prefix must be 0–32.'); const n = ip2n(ip); const size = 2 ** (32 - bits); const net = Math.floor(n / size) * size; return { n, bits, net, size, bc: net + size - 1 }; }
const cls = n => { const a = Math.floor(n / 2 ** 24); return a < 128 ? 'A' : a < 192 ? 'B' : a < 224 ? 'C' : a < 240 ? 'D (multicast)' : 'E (reserved)'; };
const kind = n => { const t = n2ip(n); const a = +t.split('.')[0], b = +t.split('.')[1];
  return a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) ? 'Private (RFC 1918)' : a === 127 ? 'Loopback' : a === 169 && b === 254 ? 'Link-local' : a === 100 && b >= 64 && b < 128 ? 'Carrier-grade NAT' : a >= 224 && a < 240 ? 'Multicast' : a === 0 ? 'This network' : a >= 240 ? 'Reserved' : 'Public'; };
export function rangeToCidrs(a, b) { const out = []; while (a <= b) { let size = 1, bits = 32; while (bits > 0) { const s2 = size * 2; if (a % s2 !== 0 || a + s2 - 1 > b) break; size = s2; bits--; } out.push(`${n2ip(a)}/${bits}`); a += size; } return out; }
// IPv6
export function expand6(s) {
  s = s.trim().split('/')[0].split('%')[0];
  let tail = []; const v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/); if (v4) { const n = ip2n(v4[1]); s = s.slice(0, -v4[1].length) + ((n >>> 16) & 0xffff).toString(16) + ':' + (n & 0xffff).toString(16); }
  if ((s.match(/::/g) || []).length > 1) throw new Error('Only one :: is allowed.');
  const [l, r] = s.includes('::') ? s.split('::') : [s, null];
  const L = l ? l.split(':') : [], R = r ? r.split(':') : [];
  const fill = r === null ? [] : Array(8 - L.length - R.length).fill('0');
  const g = [...L, ...fill, ...R]; if (g.length !== 8 || g.some(x => !/^[0-9a-f]{1,4}$/i.test(x))) throw new Error('Not a valid IPv6 address.');
  return g.map(x => x.toLowerCase().padStart(4, '0'));
}
export function compress6(g) { const s = g.map(x => x.replace(/^0+(?=.)/, '')); let best = [-1, 0], cur = [-1, 0]; s.forEach((x, i) => { if (x === '0') { if (cur[0] < 0) cur = [i, 1]; else cur[1]++; if (cur[1] > best[1]) best = [...cur]; } else cur = [-1, 0]; }); if (best[1] < 2) return s.join(':'); return s.slice(0, best[0]).join(':') + '::' + s.slice(best[0] + best[1]).join(':'); }
const big6 = g => BigInt('0x' + g.join(''));
const from6 = n => n.toString(16).padStart(32, '0').match(/.{4}/g);

export default function mount(root, ctx) {
  const m = ctx.cfg.mode; const out = h('div', { class: 'stack' });
  const go = (fn) => () => { try { out.replaceChildren(fn()); } catch (e) { out.replaceChildren(err(e)); } };
  if (m === 'subnet') {
    const v = input({ value: '192.168.10.37/26', class: 'mono' });
    const run = go(() => { const c = cidr(v.value); const usable = c.bits >= 31 ? c.size : c.size - 2;
      return h('div', { class: 'stack' }, statGrid([['Network', `${n2ip(c.net)}/${c.bits}`, 1], ['Usable hosts', usable.toLocaleString()], ['Total addresses', c.size.toLocaleString()]]),
        kv([['Address', n2ip(c.n)], ['Network address', n2ip(c.net)], ['Broadcast address', c.bits >= 31 ? 'n/a' : n2ip(c.bc)], ['First usable', n2ip(c.bits >= 31 ? c.net : c.net + 1)], ['Last usable', n2ip(c.bits >= 31 ? c.bc : c.bc - 1)], ['Subnet mask', n2ip(maskN(c.bits))], ['Wildcard mask', n2ip(2 ** 32 - 1 - maskN(c.bits))], ['Mask in binary', n2ip(maskN(c.bits)).split('.').map(x => (+x).toString(2).padStart(8, '0')).join('.')], ['IP class', cls(c.n)], ['Address type', kind(c.n)], ['Address as integer', c.n], ['Reverse DNS zone', n2ip(c.net).split('.').reverse().slice(4 - Math.ceil(c.bits / 8) || 0).join('.') + '.in-addr.arpa']])); });
    v.addEventListener('input', run); root.append(field('IPv4 address with prefix (CIDR)', v), out); return run();
  }
  if (m === 'split') {
    const v = input({ value: '10.0.0.0/22', class: 'mono' }); const to = select(Array.from({ length: 32 }, (_, i) => [i + 1, '/' + (i + 1)]), 24);
    const run = go(() => { const c = cidr(v.value); const nb = +to.value; if (nb <= c.bits) throw new Error('Pick a longer prefix than the network you are splitting.'); const count = 2 ** (nb - c.bits); if (count > 4096) throw new Error(`That makes ${count.toLocaleString()} subnets; pick a shorter prefix (up to 4096).`); const sz = 2 ** (32 - nb);
      return h('div', { class: 'stack' }, h('div', { class: 'note' }, `${count} subnets of ${sz.toLocaleString()} addresses each.`), table(['#', 'Subnet', 'First usable', 'Last usable', 'Broadcast'], Array.from({ length: count }, (_, i) => { const n = c.net + i * sz; return [i + 1, `${n2ip(n)}/${nb}`, n2ip(nb >= 31 ? n : n + 1), n2ip(nb >= 31 ? n + sz - 1 : n + sz - 2), nb >= 31 ? 'n/a' : n2ip(n + sz - 1)]; }))); });
    v.addEventListener('input', run); to.addEventListener('change', run); root.append(h('div', { class: 'row' }, field('Network', v), field('Split into', to)), out); return run();
  }
  if (m === 'range') {
    const a = input({ value: '192.168.1.10', class: 'mono' }), b = input({ value: '192.168.1.200', class: 'mono' });
    const run = go(() => { const x = ip2n(a.value), y = ip2n(b.value); if (x > y) throw new Error('Start must not be after end.'); const r = rangeToCidrs(x, y); return h('div', { class: 'stack' }, h('div', { class: 'note' }, `${(y - x + 1).toLocaleString()} addresses in ${r.length} CIDR block${r.length > 1 ? 's' : ''}.`), h('pre', { class: 'out-pre' }, r.join('\n'))); });
    [a, b].forEach(x => x.addEventListener('input', run)); root.append(h('div', { class: 'row' }, field('Start IP', a), field('End IP', b)), out); return run();
  }
  if (m === 'v6') {
    const v = input({ value: '2001:db8:85a3::8a2e:370:7334/64', class: 'mono' });
    const run = go(() => { const [addr, p] = v.value.trim().split('/'); const g = expand6(addr); const bits = p == null ? 128 : +p; if (!(bits >= 0 && bits <= 128)) throw new Error('Prefix must be 0–128.');
      const n = big6(g); const hostBits = BigInt(128 - bits); const net = (n >> hostBits) << hostBits; const last = net + (1n << hostBits) - 1n;
      const first = g[0]; const type = /^fe[89ab]/.test(first) ? 'Link-local' : /^f[cd]/.test(first) ? 'Unique local (private)' : /^ff/.test(first) ? 'Multicast' : g.join('') === '0'.repeat(31) + '1' ? 'Loopback' : /^2001:0db8/.test(g.join(':')) ? 'Documentation' : /^[23]/.test(first) ? 'Global unicast' : 'Other';
      return kv([['Expanded', g.join(':')], ['Compressed', compress6(g)], ['Prefix', `/${bits}`], ['Network', compress6(from6(net)) + '/' + bits], ['First address', compress6(from6(net))], ['Last address', compress6(from6(last))], ['Addresses in prefix', bits >= 64 ? (2n ** hostBits).toLocaleString() : `2^${128 - bits}`], ['Type', type], ['Reverse DNS (ip6.arpa)', g.join('').split('').reverse().join('.') + '.ip6.arpa'], ['Binary', g.map(x => parseInt(x, 16).toString(2).padStart(16, '0')).join(':')]]); });
    v.addEventListener('input', run); root.append(field('IPv6 address (optional /prefix)', v), out); return run();
  }
  const v = input({ value: '192.168.1.1', class: 'mono' });
  const run = go(() => { const s = v.value.trim(); let n;
    if (/^\d+$/.test(s)) n = +s; else if (/^0x[0-9a-f]+$/i.test(s)) n = parseInt(s, 16); else if (/^[01]{32}$/.test(s.replace(/\./g, ''))) n = parseInt(s.replace(/\./g, ''), 2); else n = ip2n(s);
    if (n > 2 ** 32 - 1) throw new Error('Too large for IPv4.');
    const d = n2ip(n);
    return kv([['Dotted decimal', d], ['Decimal (integer)', n], ['Hexadecimal', '0x' + n.toString(16).toUpperCase().padStart(8, '0')], ['Dotted hex', d.split('.').map(x => (+x).toString(16).padStart(2, '0')).join('.')], ['Binary', d.split('.').map(x => (+x).toString(2).padStart(8, '0')).join('.')], ['Octal (dotted)', d.split('.').map(x => '0' + (+x).toString(8)).join('.')], ['IPv6-mapped', '::ffff:' + d], ['IPv6-mapped (hex)', '::ffff:' + ((n >>> 16) & 0xffff).toString(16) + ':' + (n & 0xffff).toString(16)], ['Type', kind(n)], ['Class', cls(n)]]); });
  v.addEventListener('input', run); root.append(field('IPv4 address, integer, hex (0x…) or 32-bit binary', v), out); run();
}
