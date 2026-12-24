// Unit converter (cfg.kind: all | length | weight | temperature | speed | area | volume | bytes | time | energy | pressure | power | data-rate | angle | fuel)
import { h, field, input, select, seg, table, fmtNum, debounce, copy, btn } from '../assets/js/ui.js';

export const UNITS = {
  length: { base: 'm', u: { mm: ['Millimetre', .001], cm: ['Centimetre', .01], m: ['Metre', 1], km: ['Kilometre', 1000], in: ['Inch', .0254], ft: ['Foot', .3048], yd: ['Yard', .9144], mi: ['Mile', 1609.344], nmi: ['Nautical mile', 1852], um: ['Micrometre', 1e-6], nm: ['Nanometre', 1e-9], ly: ['Light year', 9.4607304725808e15] } },
  weight: { base: 'kg', u: { mg: ['Milligram', 1e-6], g: ['Gram', .001], kg: ['Kilogram', 1], t: ['Tonne', 1000], oz: ['Ounce', .028349523125], lb: ['Pound', .45359237], st: ['Stone', 6.35029318], ust: ['US short ton', 907.18474], ukt: ['UK long ton', 1016.0469088], ct: ['Carat', .0002] } },
  temperature: { base: 'C', u: { C: ['Celsius'], F: ['Fahrenheit'], K: ['Kelvin'], R: ['Rankine'] } },
  speed: { base: 'm/s', u: { 'm/s': ['Metres per second', 1], 'km/h': ['Kilometres per hour', 1 / 3.6], mph: ['Miles per hour', .44704], kn: ['Knots', 1852 / 3600], 'ft/s': ['Feet per second', .3048], mach: ['Mach (sea level)', 340.29], c: ['Speed of light', 299792458] } },
  area: { base: 'm²', u: { 'mm²': ['Square millimetre', 1e-6], 'cm²': ['Square centimetre', 1e-4], 'm²': ['Square metre', 1], ha: ['Hectare', 1e4], 'km²': ['Square kilometre', 1e6], 'in²': ['Square inch', .00064516], 'ft²': ['Square foot', .09290304], 'yd²': ['Square yard', .83612736], ac: ['Acre', 4046.8564224], 'mi²': ['Square mile', 2589988.110336] } },
  volume: { base: 'L', u: { ml: ['Millilitre', .001], L: ['Litre', 1], 'm³': ['Cubic metre', 1000], 'cm³': ['Cubic centimetre', .001], tsp: ['Teaspoon (metric)', .005], tbsp: ['Tablespoon (AU, 20 ml)', .02], cup: ['Cup (metric)', .25], 'usfloz': ['US fluid ounce', .0295735295625], uscup: ['US cup', .2365882365], uspt: ['US pint', .473176473], usgal: ['US gallon', 3.785411784], 'ukfloz': ['UK fluid ounce', .0284130625], ukpt: ['UK pint', .56826125], ukgal: ['UK gallon', 4.54609], 'in³': ['Cubic inch', .016387064], 'ft³': ['Cubic foot', 28.316846592], bbl: ['Oil barrel', 158.987294928] } },
  bytes: { base: 'B', u: { bit: ['Bit', .125], B: ['Byte', 1], KB: ['Kilobyte (1000)', 1e3], MB: ['Megabyte (1000²)', 1e6], GB: ['Gigabyte (1000³)', 1e9], TB: ['Terabyte (1000⁴)', 1e12], PB: ['Petabyte', 1e15], KiB: ['Kibibyte (1024)', 1024], MiB: ['Mebibyte (1024²)', 1024 ** 2], GiB: ['Gibibyte (1024³)', 1024 ** 3], TiB: ['Tebibyte (1024⁴)', 1024 ** 4], Kbit: ['Kilobit', 125], Mbit: ['Megabit', 125000], Gbit: ['Gigabit', 1.25e8] } },
  time: { base: 's', u: { ns: ['Nanosecond', 1e-9], us: ['Microsecond', 1e-6], ms: ['Millisecond', .001], s: ['Second', 1], min: ['Minute', 60], h: ['Hour', 3600], d: ['Day', 86400], wk: ['Week', 604800], mo: ['Month (average)', 2629746], yr: ['Year (365.2425 d)', 31556952] } },
  energy: { base: 'J', u: { J: ['Joule', 1], kJ: ['Kilojoule', 1e3], cal: ['Calorie', 4.184], kcal: ['Kilocalorie (food Calorie)', 4184], Wh: ['Watt-hour', 3600], kWh: ['Kilowatt-hour', 3.6e6], BTU: ['BTU', 1055.05585262], eV: ['Electronvolt', 1.602176634e-19] } },
  pressure: { base: 'Pa', u: { Pa: ['Pascal', 1], kPa: ['Kilopascal', 1e3], bar: ['Bar', 1e5], atm: ['Atmosphere', 101325], psi: ['PSI', 6894.757293168], mmHg: ['mmHg (torr)', 133.322387415], inHg: ['Inch of mercury', 3386.389] } },
  power: { base: 'W', u: { W: ['Watt', 1], kW: ['Kilowatt', 1e3], MW: ['Megawatt', 1e6], hp: ['Horsepower (mechanical)', 745.69987158227], PS: ['Metric horsepower', 735.49875], 'BTU/h': ['BTU per hour', .29307107] } },
  angle: { base: 'deg', u: { deg: ['Degree', 1], rad: ['Radian', 180 / Math.PI], grad: ['Gradian', .9], arcmin: ['Arcminute', 1 / 60], arcsec: ['Arcsecond', 1 / 3600], turn: ['Turn', 360] } },
  fuel: { base: 'km/L', u: { 'km/L': ['Kilometres per litre'], 'L/100km': ['Litres per 100 km'], mpg: ['Miles per US gallon'], mpgUK: ['Miles per UK gallon'] } },
};
const NAMES = { length: 'Length', weight: 'Weight & mass', temperature: 'Temperature', speed: 'Speed', area: 'Area', volume: 'Volume', bytes: 'Data size', time: 'Time', energy: 'Energy', pressure: 'Pressure', power: 'Power', angle: 'Angle', fuel: 'Fuel economy' };
const toC = { C: v => v, F: v => (v - 32) * 5 / 9, K: v => v - 273.15, R: v => (v - 491.67) * 5 / 9 }, fromC = { C: v => v, F: v => v * 9 / 5 + 32, K: v => v + 273.15, R: v => (v + 273.15) * 9 / 5 };
const toKmL = { 'km/L': v => v, 'L/100km': v => 100 / v, mpg: v => v * 1.609344 / 3.785411784, mpgUK: v => v * 1.609344 / 4.54609 };
const fromKmL = { 'km/L': v => v, 'L/100km': v => 100 / v, mpg: v => v / 1.609344 * 3.785411784, mpgUK: v => v / 1.609344 * 4.54609 };
export function convert(kind, v, from, to) {
  if (kind === 'temperature') return fromC[to](toC[from](v));
  if (kind === 'fuel') return fromKmL[to](toKmL[from](v));
  const U = UNITS[kind].u; return v * U[from][1] / U[to][1];
}
const fmt = x => !isFinite(x) ? '—' : Math.abs(x) >= 1e15 || (Math.abs(x) < 1e-6 && x !== 0) ? x.toExponential(6) : (+x.toPrecision(12)).toLocaleString(undefined, { maximumFractionDigits: 10 });
export default function mount(root, ctx) {
  let kind = ctx.cfg.kind === 'all' ? 'length' : ctx.cfg.kind;
  const kindSel = select(Object.entries(NAMES), kind);
  const v = input({ value: '1', type: 'text', inputmode: 'decimal', style: { width: '160px' } });
  const from = select([], ''), to = select([], '');
  const big = h('div', { class: 'big-out' }); const all = h('div');
  const DEF = { length: ['m', 'ft'], weight: ['kg', 'lb'], temperature: ['C', 'F'], speed: ['km/h', 'mph'], area: ['m²', 'ft²'], volume: ['L', 'usgal'], bytes: ['GB', 'GiB'], time: ['h', 'min'], energy: ['kcal', 'kJ'], pressure: ['bar', 'psi'], power: ['kW', 'hp'], angle: ['deg', 'rad'], fuel: ['L/100km', 'mpg'] };
  function setKind(k) { kind = k; const opts = Object.entries(UNITS[k].u).map(([id, [n]]) => [id, `${n} (${id})`]); [from, to].forEach(s => s.replaceChildren(...opts.map(([a, b]) => h('option', { value: a }, b)))); [from.value, to.value] = DEF[k]; if (k === 'temperature') v.value = '25'; run(); }
  function run() {
    const n = +v.value.replace(/,/g, ''); if (v.value.trim() === '' || isNaN(n)) { big.textContent = 'Enter a number'; all.replaceChildren(); return; }
    const r = convert(kind, n, from.value, to.value); big.textContent = `${fmt(n)} ${from.value} = ${fmt(r)} ${to.value}`;
    all.replaceChildren(table(['Unit', 'Value'], Object.entries(UNITS[kind].u).map(([id, [nm]]) => [`${nm} (${id})`, fmt(convert(kind, n, from.value, id))]), { numeric: [1] }));
  }
  v.addEventListener('input', debounce(run, 60)); [from, to].forEach(s => s.addEventListener('change', run)); kindSel.addEventListener('change', () => setKind(kindSel.value));
  root.append(ctx.cfg.kind === 'all' ? field('Measure', kindSel) : null, h('div', { class: 'row' }, field('Value', v), field('From', from), btn('⇄', () => { [from.value, to.value] = [to.value, from.value]; run(); }, 'small'), field('To', to)), big, h('h3', null, 'In every unit'), all);
  setKind(kind);
}
