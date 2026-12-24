// Scientific calculators, time zones and timers.
// Calculator answers are checked against Python's math module, zone times against Python's zoneinfo,
// and timers run on a fake clock so seconds can be skipped exactly.
import { execFileSync } from 'node:child_process';

const py = (code, ...args) => execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-I', '-X', 'utf8', '-c', code, ...args]).toString().trim();
const pyMath = exprs => JSON.parse(py(`import math,json,sys
print(json.dumps([eval(e,{'__builtins__':{}},vars(math)) for e in json.loads(sys.argv[1])]))`, JSON.stringify(exprs)));
// Local time and offset of a UTC instant in each zone, from Python.
const zoneInfo = (iso, zones) => JSON.parse(py(`import json,sys
from datetime import datetime
from zoneinfo import ZoneInfo
t=datetime.fromisoformat(sys.argv[1])
out={}
for z in json.loads(sys.argv[2]):
  l=t.astimezone(ZoneInfo(z)); o=int(l.utcoffset().total_seconds()//60)
  out[z]={'hm':l.strftime('${process.platform === 'win32' ? '%#' : '%-'}I:%M'),'ampm':l.strftime('%p').lower(),'day':l.strftime('%a ${process.platform === 'win32' ? '%#' : '%-'}d %b'),'off':'UTC%s%02d:%02d'%('+' if o>=0 else '−',abs(o)//60,abs(o)%60)}
print(json.dumps(out))`, iso, JSON.stringify(zones)));
const localToUtc = (date, time, zone) => py(`import sys
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
print(datetime.fromisoformat(sys.argv[1]+'T'+sys.argv[2]).replace(tzinfo=ZoneInfo(sys.argv[3])).astimezone(timezone.utc).strftime('%Y-%m-%d %H:%M'))`, date, time, zone);

const calc = async (t, expr) => {
  const d = t.page.locator('.tool-body .calc-disp'); await d.fill(expr); await d.press('Enter'); await t.wait(120);
  return (await t.page.locator('.tool-body .calc-res').innerText()).replace(/^= /, '').trim();
};
const key = (t, k) => t.page.locator('.tool-body .ck', { hasText: k }).filter({ hasText: new RegExp('^' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }).first().click();
const angle = async (t, m) => { await t.page.locator('.tool-body .seg button', { hasText: m }).first().click(); await t.wait(100); };
// A fake clock that only moves when the test says so.
const freeze = async t => { const t0 = Date.now(); await t.page.clock.install({ time: t0 }); await t.page.reload(); await t.page.waitForSelector('.tool-body'); await t.page.clock.pauseAt(t0 + 2000); };
const toNum = s => s === '∞' ? Infinity : Number(s);
// Expressions in the calculator's syntax and the same maths in Python.
const CASES = [
  ['2+3*4', '2+3*4'], ['(2+3)*4', '(2+3)*4'], ['2^10', '2**10'], ['2^3^2', '2**3**2'], ['-3^2', '-3**2'], ['7/2', '7/2'],
  ['sqrt(2)', 'sqrt(2)'], ['cbrt(27)', '27**(1/3)'], ['root(32,5)', '2'], ['5!', 'factorial(5)'], ['fact(10)', 'factorial(10)'],
  ['nCr(10,3)', 'comb(10,3)'], ['nPr(5,2)', 'perm(5,2)'], ['ln(e^2)', 'log(e**2)'], ['log(1000)', 'log10(1000)'], ['log2(1024)', 'log2(1024)'],
  ['logb(81,3)', 'log(81,3)'], ['exp(1.5)', 'exp(1.5)'], ['abs(-7.25)', '7.25'], ['hypot(3,4)', 'hypot(3,4)'], ['gcd(84,36)', 'gcd(84,36)'], ['lcm(4,6)', 'lcm(4,6)'],
  ['mod(-7,3)', '-7%3'], ['floor(-2.5)', 'floor(-2.5)'], ['ceil(2.1)', 'ceil(2.1)'], ['round(2.567*100)/100', '2.57'], ['50%', '0.5'], ['200*15%', '30'],
  ['1e3+0.5', '1000.5'], ['2pi', '2*pi'], ['phi', '(1+sqrt(5))/2'], ['sinh(1)', 'sinh(1)'], ['max(3,9,2)', '9'], ['avg(1,2,3,4)', '2.5'], ['sum(1,2,3,4)', '10'],
];
const DEG = [['sin(30)', 'sin(radians(30))'], ['cos(60)', 'cos(radians(60))'], ['tan(45)', 'tan(radians(45))'], ['asin(0.5)', 'degrees(asin(0.5))'], ['atan(1)', 'degrees(atan(1))']];
const RAD = [['sin(pi/6)', 'sin(pi/6)'], ['cos(pi)', 'cos(pi)'], ['atan(1)', 'atan(1)'], ['acos(-1)', 'acos(-1)']];
const checkAll = async (t, list) => {
  const want = pyMath(list.map(x => x[1]));
  for (let i = 0; i < list.length; i++) { const got = toNum(await calc(t, list[i][0])); t.ok(Math.abs(got - want[i]) <= 1e-9 * Math.max(1, Math.abs(want[i])), `${list[i][0]} = ${got}, expected ${want[i]}`); }
};

const sciBasics = async t => {
  await angle(t, 'DEG'); await checkAll(t, CASES); await checkAll(t, DEG);
  await angle(t, 'RAD'); await checkAll(t, RAD);
  await angle(t, 'DEG');
  // The keypad builds the same expressions as typing.
  await t.page.locator('.tool-body .ck', { hasText: 'AC' }).click();
  for (const k of ['sin', '3', '0', ')', '+', '√', '1', '6', ')']) await key(t, k);
  t.eq(await t.page.locator('.tool-body .calc-disp').inputValue(), 'sin(30)+sqrt(16)'); await key(t, '=');
  t.eq(await t.page.locator('.tool-body .calc-disp').inputValue(), '4.5');
  // Ans, memory and history.
  t.eq(await calc(t, 'ans*2'), '9');
  await t.page.locator('.tool-body .calc-disp').fill('10'); await key(t, 'M+'); await t.page.locator('.tool-body .calc-disp').fill('3'); await key(t, 'M−');
  t.has(await t.text(), 'Memory: 7'); t.eq(await calc(t, 'mem*mem'), '49');
  const hist = await t.page.locator('.tool-body table').last().innerText(); t.has(hist, 'mem*mem', '49', 'ans*2');
  // Mistakes are reported, not shown as answers.
  await calc(t, '2*(3+'); t.has(await t.page.locator('.tool-body .calc .err').innerText(), /ends too early/i); t.eq(await t.page.locator('.tool-body .calc-disp').inputValue(), '2*(3+', 'bad input kept for fixing');
  t.eq(await calc(t, '1/0'), '∞'); t.eq(await calc(t, 'sqrt(-1)'), 'Not a number');
  t.eq(await calc(t, '0.1+0.2'), '0.3');
};

export default {
  'scientific-calculator': sciBasics,
  'scientific-calculator-pro': async t => {
    await sciBasics(t);
    // Variables, used in later sums.
    t.has(await calc(t, 'rate = 0.065'), 'rate = 0.065'); t.has(await calc(t, 'years = 10'), 'years = 10');
    const want = pyMath(['1000*(1+0.065)**10'])[0]; t.near(toNum(await calc(t, '1000*(1+rate)^years')), want, 1e-9 * want);
    t.has(await t.page.locator('.tool-body table').first().innerText(), 'rate', '0.065', 'years');
    // Function table, from -2 to 5 in steps of 0.5.
    const fx = t.page.locator('.tool-body label.field', { hasText: 'f(x) =' }).locator('input'); await fx.fill('x^3 - 2*x + rate*100');
    const st = t.page.locator('.tool-body label.field', { hasText: 'step' }).locator('input'); await st.fill('0.5'); await t.wait(300);
    const rows = await t.page.locator('.tool-body table').nth(1).locator('tbody tr').allInnerTexts();
    const xs = Array.from({ length: 15 }, (_, i) => -2 + i * 0.5); const ys = pyMath(xs.map(x => `${x}**3-2*${x}+6.5`));
    t.eq(rows.length, xs.length, 'table rows');
    rows.forEach((r, i) => { const [x, y] = r.split('\t').map(Number); t.near(x, xs[i], 1e-9); t.near(y, ys[i], 1e-9); });
    // Variables survive a reload.
    await t.page.reload(); await t.page.waitForSelector('.tool-body .calc-disp'); await t.wait(400); t.near(toNum(await calc(t, 'rate*years')), 0.65, 1e-12);
  },
  'time-zone-converter': async t => {
    // Today's names are offered, not the old ones some browsers still list.
    const opts = await t.field('Add a city or zone').evaluate(e => [...e.options].map(o => o.value));
    for (const z of ['Asia/Kolkata', 'Asia/Kathmandu', 'Europe/Kyiv', 'Asia/Ho_Chi_Minh', 'Australia/Sydney', 'UTC']) t.ok(opts.includes(z), 'offers ' + z);
    for (const z of ['Asia/Calcutta', 'Europe/Kiev', 'Asia/Saigon']) t.ok(!opts.includes(z), 'old name ' + z);
    await t.fill('Add a city or zone', 'Australia/Sydney'); await t.click('Add'); await t.fill('Add a city or zone', 'Asia/Kathmandu'); await t.click('Add');
    for (const [zone, date, time] of [['America/New_York', '2026-07-15', '09:00'], ['America/New_York', '2026-01-15', '09:00'], ['Australia/Sydney', '2026-04-05', '02:30'], ['Asia/Kolkata', '2026-12-31', '23:45'], ['Europe/London', '2026-03-29', '01:30']]) {
      await t.fill('Time zone', zone); await t.fill('Date', date); await t.page.locator('.tool-body input[type=time]').fill(time); await t.wait(250);
      const lead = await t.page.locator('.tool-body .lead-out').innerText(); const utc = localToUtc(date, time, zone);
      // Sydney's 02:30 on 5 April happens twice; London's 01:30 on 29 March does not exist. Either reading is fine for those.
      const ok = lead.includes(utc + ' UTC') || (/02:30|01:30/.test(time) && /\d{4}-\d\d-\d\d \d\d:\d\d UTC/.test(lead));
      t.ok(ok, `${time} ${date} ${zone}: "${lead}", Python says ${utc}`);
      const inst = lead.match(/(\d{4}-\d\d-\d\d \d\d:\d\d) UTC/)[1].replace(' ', 'T') + '+00:00';
      const rows = await t.page.locator('.tool-body table').first().locator('tbody tr').allInnerTexts();
      const zones = rows.map(r => r.split('\t')[0].replace(/ \/ /g, '/').replace(/ /g, '_'));
      const info = zoneInfo(inst, zones);
      rows.forEach((r, i) => { const [, local, offs] = r.split('\t'); const z = info[zones[i]]; t.has(local, z.hm, z.ampm, z.day.split(' ')[0]); t.eq(offs.trim(), z.off, zones[i] + ' offset'); });
    }
    // The planner has one row per hour for every listed place.
    const planner = t.page.locator('.tool-body table').nth(1); t.eq(await planner.locator('tbody tr').count(), 24);
    t.has(await t.text(), 'Kathmandu', 'UTC+05:45');
    // The list of places is kept after a reload.
    await t.page.reload(); await t.page.waitForSelector('.tool-body table'); t.has(await t.text(), 'Australia / Sydney', 'Kathmandu');
  },
  'world-clock': async t => {
    const cards = async () => t.page.locator('.tool-body .clock-card').allInnerTexts();
    let cs = await cards(); t.ok(cs.length >= 6, 'cards ' + cs.length);
    const nowIso = new Date().toISOString(); const names = ['UTC', 'Europe/London', 'America/New_York', 'Asia/Kolkata', 'Asia/Tokyo'];
    const info = zoneInfo(nowIso, names);
    for (const z of names) {
      const c = cs.find(x => x.split('\n')[0].replace(/ ?×$/, '').trim() === z.split('/').pop().replace(/_/g, ' ')); t.ok(c, 'card for ' + z);
      t.has(c, info[z].off); const m = c.match(/(\d\d?):(\d\d)\s*([ap]m)/i); t.ok(m, 'time on ' + z + ': ' + c);
      const hh = (+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0); const pyH = (+info[z].hm.split(':')[0] % 12) + (info[z].ampm === 'pm' ? 12 : 0);
      t.ok(hh === pyH || (hh + 1) % 24 === pyH, `${z} shows ${m[0]}, Python ${info[z].hm} ${info[z].ampm}`); t.has(c, info[z].day.split(' ')[1]);
    }
    await t.fill('Add a city or zone', 'Pacific/Chatham'); await t.click('Add'); cs = await cards(); t.ok(cs.some(c => c.startsWith('Chatham') && /UTC\+1[23]:45/.test(c)), 'Chatham card');
    await t.page.locator('.tool-body .clock-card', { hasText: 'Chatham' }).getByRole('button', { name: '×' }).click(); await t.wait(200);
    t.ok(!(await cards()).some(c => c.startsWith('Chatham')), 'removed');
  },
  'stopwatch': async t => {
    await freeze(t); await t.page.waitForSelector('.tool-body .timer-disp');
    const disp = () => t.page.locator('.tool-body .timer-disp').innerText();
    const secs = s => s.split(':').reduce((a, x) => a * 60 + +x, 0);
    // While running, the display updates once a frame, so allow one frame.
    const near = async want => t.near(secs(await disp()), want, 0.04);
    t.eq(await disp(), '00:00.00');
    await t.click('Start', 0); await t.page.clock.runFor(1500); await near(1.5);
    await t.click('Lap', 0); await t.page.clock.runFor(2250); await t.click('Lap', 0); await t.page.clock.runFor(1000); await t.click('Lap', 0);
    await t.click('Pause', 0); const paused = await disp(); t.eq(paused, '00:04.75'); await t.page.clock.runFor(5000); t.eq(await disp(), paused, 'paused time holds');
    const laps = await t.page.locator('.tool-body table tbody tr').allInnerTexts();
    t.eq(laps.map(r => r.split('\t').join(' ')).join(' | '), '3 00:01.00 00:04.75 | 2 00:02.25 00:03.75 | 1 00:01.50 00:01.50');
    t.ok(await t.page.locator('.tool-body table .good', { hasText: '00:01.00' }).count() === 1, 'fastest lap marked'); t.ok(await t.page.locator('.tool-body table .bad-t', { hasText: '00:02.25' }).count() === 1, 'slowest lap marked');
    await t.click('Resume', 0); await t.page.clock.fastForward(61150); await t.page.clock.runFor(100); await near(66);
    // Long runs show hours.
    await t.page.clock.fastForward(3599900); await t.page.clock.runFor(100); t.ok(/^1:01:0[56]\.\d\d$/.test(await disp()), 'hours shown: ' + await disp()); await near(3666);
    await t.page.keyboard.press('r'); t.eq(await disp(), '00:00.00'); t.eq(await t.page.locator('.tool-body table').count(), 0);
    await t.page.keyboard.press('Space'); await t.page.clock.runFor(800); await t.page.keyboard.press('Space'); t.eq(await disp(), '00:00.80', 'space key');
  },
  'countdown-timer': async t => {
    await freeze(t); await t.page.waitForSelector('.tool-body .timer-disp');
    const disp = () => t.page.locator('.tool-body .timer-disp').innerText();
    await t.fill('Hours', '0'); await t.fill('Minutes', '1'); await t.fill('Seconds', '30'); t.eq(await disp(), '01:30');
    await t.click('Start', 0); await t.page.clock.runFor(10000); t.eq(await disp(), '01:20');
    await t.click('Pause', 0); await t.page.clock.runFor(30000); t.eq(await disp(), '01:20', 'paused');
    const width = async () => parseFloat(await t.page.locator('.tool-body .progress > div').evaluate(e => e.style.width)); t.near(await width(), 100 * 10 / 90, 0.5);
    await t.click('Resume', 0); await t.page.clock.runFor(79000); t.eq(await disp(), '00:01');
    await t.page.clock.runFor(1500); t.eq(await disp(), '00:00'); t.has(await t.page.locator('body').innerText(), 'Time is up');
    t.ok(await t.page.locator('.tool-body .timer-disp.done').count() === 1, 'finished style'); t.eq(await t.button('Start').count(), 1);
    await t.click('25 min', 0); t.eq(await disp(), '25:00'); await t.click('60 min', 0); t.eq(await disp(), '1:00:00');
    await t.click('Start', 0); await t.page.clock.fastForward(3598000); await t.page.clock.runFor(1000); t.eq(await disp(), '00:01'); await t.click('Reset', 0); t.eq(await disp(), '1:00:00');
  },
  'pomodoro-timer': async t => {
    await freeze(t); await t.page.evaluate(() => { localStorage.removeItem('og.pomo.cfg'); localStorage.removeItem('og.pomo.done'); Object.keys(localStorage).filter(k => /pomo/.test(k)).forEach(k => localStorage.removeItem(k)); });
    await t.page.reload(); await t.page.waitForSelector('.tool-body .timer-disp');
    const disp = () => t.page.locator('.tool-body .timer-disp').innerText(); const phase = () => t.page.locator('.tool-body .pomo-phase').evaluate(e => e.textContent);
    await t.fill('Focus (min)', '2'); await t.fill('Short break (min)', '1'); await t.fill('Long break (min)', '3'); await t.fill('Long break every', '2');
    t.eq(await phase(), 'Focus'); t.eq(await disp(), '02:00');
    await t.click('Start', 0); await t.page.clock.runFor(60000); t.eq(await disp(), '01:00');
    // With auto-start on, rounds roll on by themselves: focus, short break, focus, then a long break.
    await t.page.clock.runFor(61000); t.eq(await phase(), 'Short break'); t.has(await t.text(), 'Focus rounds today: 1');
    await t.page.clock.runFor(60000); t.eq(await phase(), 'Focus');
    await t.page.clock.runFor(120000); t.eq(await phase(), 'Long break'); t.ok(/^(02:59|03:00)$/.test(await disp()), 'long break length ' + await disp()); t.has(await t.text(), 'Focus rounds today: 2');
    // Paused, Skip moves to the next round but leaves the timer stopped.
    await t.click('Pause', 0); await t.click('Skip', 0); t.eq(await phase(), 'Focus'); const d0 = await disp(); await t.page.clock.runFor(5000); t.eq(await disp(), d0, 'still paused after skip'); t.eq(await t.button('Start').count(), 1);
    // With auto-start off, the timer stops at the end of a round.
    await t.checkbox('Start the next round by itself', false); await t.click('Start', 0); await t.page.clock.runFor(121000); t.eq(await phase(), 'Short break'); const d1 = await disp(); await t.page.clock.runFor(5000); t.eq(await disp(), d1, 'stopped after round');
    await t.click('Reset', 0); t.eq(await phase(), 'Focus'); t.eq(await disp(), '02:00');
    // Settings and today's count are kept.
    await t.page.reload(); await t.page.waitForSelector('.tool-body .timer-disp'); t.eq(await disp(), '02:00'); t.has(await t.text(), 'Focus rounds today: 3');
  },
};
