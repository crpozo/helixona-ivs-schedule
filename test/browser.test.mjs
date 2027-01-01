// The site in a real browser. Changing day: the page is not loaded again, the days on either side are fetched
// ahead, and nothing typed in the Treatment log is lost on the way. The Prescriptions list: notes typed in a row,
// a renewal asked for with one click, archiving. And the notice that a newer version was published.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-days-'));
process.env.DATA_FILE = path.join(dir, 'db.json');
process.env.AUTH_DISABLED = '1';
const { handler } = await import('../src/web/index.mjs');
const { getStore } = await import('../src/shared/store.mjs');
const { addDays, fmtLongDate, todayPT } = await import('../src/shared/logic.mjs');

let chromium;
for (const from of [import.meta.url, '/opt/node-tools/']) {
  try { ({ chromium } = createRequire(from)('playwright')); break; } catch { /* not installed here */ }
}

const today = todayPT();
const [yesterday, tomorrow] = [addDays(today, -1), addDays(today, 1)];
const store = await getStore();
const rxOf = (id, patientName, more = {}) => store.put('rx', { id, patientName, ivName: 'Mito Boost', prescribedDate: addDays(today, -150), expDate: addDays(today, -10), quantity: 20, used: 12, prescriber: 'Sam Sample, MD', remarks: '', source: 'manual', ...more });
await rxOf('ended', 'Erin Ended');
await rxOf('lapsed', 'Lana Lapsed', { expDate: addDays(today, -40) });
await rxOf('current', 'Cora Current', { prescribedDate: addDays(today, -20), expDate: addDays(today, 120), used: 2 });
for (const [id, n] of [['c1', -3], ['c2', -12], ['c3', -70]]) await store.put('appt', { id, date: addDays(today, n), time: '11:00', column: 2, patientName: 'Cora Current', ivName: 'Mito Boost', notes: '', status: 'given', source: 'manual' });
for (const [id, date, patientName] of [['y', yesterday, 'Sample Yesterday'], ['t', today, 'Sample Today'], ['w', tomorrow, 'Sample Tomorrow'], ['b', addDays(today, -2), 'Sample Before']]) {
  await store.put('appt', { id, date, time: '09:00', column: 1, patientName, ivName: 'Mito Boost', notes: '', status: 'scheduled', source: 'manual' });
}

/** The site as the browser gets it from AWS (compressed), with a record of the pages asked for. */
const asked = [];
const encodings = new Set();
let savesFail = false;
const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (['/log', '/day'].includes(url.pathname)) asked.push(url.pathname + url.search);
  if (savesFail && url.pathname === '/log/save') { res.writeHead(500, { 'content-type': 'application/json' }); return res.end('{}'); }
  const out = await handler({
    rawPath: url.pathname, rawQueryString: url.search.slice(1), headers: { ...req.headers, 'x-forwarded-proto': 'http' }, body: Buffer.concat(chunks).toString(),
    requestContext: { http: { method: req.method }, domainName: req.headers.host },
  });
  const { 'strict-transport-security': _, ...headers } = out.headers || {};
  if (['/log', '/day'].includes(url.pathname)) encodings.add(headers['content-encoding']);
  res.writeHead(out.statusCode, headers);
  res.end(out.isBase64Encoded ? Buffer.from(out.body, 'base64') : out.body);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

const until = async (what, check) => {
  for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise((ok) => setTimeout(ok, 50)); }
  assert.fail(`never happened: ${what}`);
};
// The Treatment log opens step by step. Most of these tests are about the whole sheet, so they start on it, the way
// a browser does once "Whole sheet" was chosen there; `view: 'steps'` starts as a browser new to the site does.
async function withPage(use, { view = 'sheet' } = {}) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles' });
    context.setDefaultTimeout(5000);
    if (view === 'sheet') await context.addInitScript(() => { if (!window.localStorage.getItem('logView')) window.localStorage.setItem('logView', 'sheet'); });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(page);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
const mark = (page) => page.evaluate(() => { window.neverLoadedAgain = true; });
const marked = (page) => page.evaluate(() => window.neverLoadedAgain === true);
const shows = (page, date) => page.waitForSelector(`table.log[data-date="${date}"]`);
const times = (address) => asked.filter((a) => a === address).length;

test('treatment log: the next day is already there, the page is not loaded again, and what was typed is saved first', { skip: !chromium }, async () => {
  await withPage(async (page) => {
    await page.goto(`${base}/log`);
    await mark(page);
    // The days on either side are fetched ahead, one after the other.
    await until('both neighbours fetched', () => times(`/log?date=${tomorrow}`) === 1 && times(`/log?date=${yesterday}`) === 1);

    await page.click('[data-step="1"]');
    await shows(page, tomorrow);
    assert.equal(times(`/log?date=${tomorrow}`), 1); // shown from the copy fetched ahead: nothing was asked for at the click
    assert.ok(await marked(page));
    assert.equal(new URL(page.url()).search, `?date=${tomorrow}`);
    assert.equal((await page.innerText('.bar h2')).trim(), fmtLongDate(tomorrow));
    assert.match(await page.innerText('table.log'), /Sample Tomorrow/);
    assert.doesNotMatch(await page.innerText('main'), /Sample Today/);
    assert.equal(await page.inputValue('[data-days] input[type=date]'), tomorrow);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-step')), '1'); // the button in use kept the focus
    assert.equal(await page.isVisible('[data-days] [data-day]'), true); // "Today" is offered away from today
    assert.equal(await page.getAttribute('[data-step="1"]', 'href'), `/log?date=${addDays(tomorrow, 1)}`);

    // Typed and left at once: the box is saved before the day changes.
    await page.fill('tr[data-row="w"] [data-log="vitals"]', '13085');
    await page.click('[data-step="-1"]');
    await shows(page, today);
    assert.equal((await store.get('log', 'w')).vitals, '130/85');
    assert.match(await page.innerText('table.log'), /Sample Today/);
    assert.equal(await page.isVisible('[data-days] [data-day]'), false);
    assert.match(await page.innerText('.bar h2'), /Today$/);

    // Back and Forward work as with pages, and show what was saved (the copy fetched before the typing is not used).
    await page.goBack();
    await shows(page, tomorrow);
    assert.equal(await page.inputValue('tr[data-row="w"] [data-log="vitals"]'), '130/85');
    await page.goForward();
    await shows(page, today);
    assert.ok(await marked(page));

    // Two quick clicks go two days, not one; the day in between is never put on screen.
    await page.evaluate(() => { const b = document.querySelector('[data-step="-1"]'); b.click(); b.click(); });
    await shows(page, addDays(today, -2));
    assert.match(await page.innerText('table.log'), /Sample Before/);
    // A date chosen in the box; a year half typed (0002, 0020...) is waited out instead of opened.
    await page.fill('[data-days] input[type=date]', '0020-01-05');
    await page.fill('[data-days] input[type=date]', tomorrow);
    await shows(page, tomorrow);
    assert.equal(asked.some((a) => a.includes('0020')), false);
    await page.click('[data-days] [data-day]');
    await shows(page, today);

    // The log of the new day works: a box saves, and the other days' copies are dropped so they are read again.
    await page.fill('tr[data-row="t"] [data-log="vitals"]', '120/80');
    await page.press('tr[data-row="t"] [data-log="vitals"]', 'Tab');
    await until('saved', async () => (await store.get('log', 't'))?.vitals === '120/80');
    assert.ok(await marked(page));
  });
  assert.equal(encodings.has(undefined), false); // every page went compressed
});

test('treatment log: "Other…" in a list is typed in the cell itself, and the folded part says whose it is', { skip: !chromium }, async () => {
  await withPage(async (page) => {
    let windows = 0;
    page.on('dialog', (d) => { windows++; d.dismiss(); });
    await page.goto(`${base}/log`);
    const list = page.locator('tr[data-row="t"] [data-log="glutGrams"]');
    const typed = page.locator('tr[data-row="t"] .other input');
    await list.selectOption('__other');
    await typed.waitFor();
    assert.equal(await list.isVisible(), false);
    assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest('.other'))), true); // ready to type
    await page.keyboard.type('2.4');
    await page.keyboard.press('Enter');
    await until('saved', async () => (await store.get('log', 't'))?.glutGrams === '2.4');
    assert.deepEqual([await list.inputValue(), await list.isVisible(), await typed.count()], ['2.4', true, 0]); // it joined the list, and the list is back
    // Escape, "Back to list", or leaving the box with nothing typed: the list is back as it was.
    await list.selectOption('__other');
    await page.keyboard.type('9');
    await page.keyboard.press('Escape');
    assert.deepEqual([await list.inputValue(), await typed.count()], ['2.4', 0]);
    await list.selectOption('__other');
    await page.click('tr[data-row="t"] .other button');
    assert.deepEqual([await list.inputValue(), await typed.count()], ['2.4', 0]);
    await list.selectOption('__other');
    await page.click('.bar h2');
    assert.deepEqual([await list.inputValue(), await typed.count()], ['2.4', 0]);
    // Typed and left without Enter: kept, as every other box is.
    await list.selectOption('__other');
    await page.keyboard.type('1.5');
    await page.click('.bar h2');
    await until('saved', async () => (await store.get('log', 't'))?.glutGrams === '1.5');
    assert.equal(windows, 0); // never a window on top of the page

    // "Note details" opens under its row, says whose it is, and closes from its own corner.
    await page.click('tr[data-row="t"] [data-more]');
    assert.match(await page.innerText('#more-t .panel-head'), /^Sample Today/);
    assert.equal(await page.evaluate(() => document.querySelector('tr[data-row="t"]').classList.contains('open')), true);
    await page.click('#more-t [data-close]');
    assert.deepEqual([await page.isVisible('#more-t'), await page.getAttribute('tr[data-row="t"] [data-more]', 'aria-expanded')], [false, 'false']);
  });
});

test('treatment log: where someone else is shows in their colour, and what they save shows within seconds', { skip: !chromium }, async () => {
  const { createHash } = await import('node:crypto');
  const myId = createHash('sha256').update('here local-dev').digest('hex').slice(0, 24);
  // Another person with today's log open, as her own page would keep saying every few seconds.
  let hers = { row: 't', field: 'ivLocation', gone: false };
  const say = () => store.put('here', { id: 'dana', by: 'dana@example.org', date: today, color: 0, at: new Date().toISOString(), ...hers });
  await say();
  const saying = setInterval(say, 1000);
  try {
    await withPage(async (page) => {
      await page.goto(`${base}/log`);
      // Her name is at the top, and the box she is in has a frame in her colour with her name on it.
      const tag = page.locator('tr[data-row="t"] td.f-ivLocation .who');
      await tag.waitFor();
      assert.equal(await tag.innerText(), 'dana');
      assert.equal(await page.innerText('#log-people .person'), 'dana');
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('tr[data-row="t"] td.f-ivLocation .who')).backgroundColor), 'rgb(26, 115, 232)');
      assert.equal(await page.locator('table.log .held').count(), 1);
      // She moves to a box that is folded away on this screen: the mark goes to that row's name.
      hers = { row: 't', field: 'oxygenStart', gone: false };
      await page.locator('tr[data-row="t"] td.patient .who').waitFor();
      assert.equal(await tag.count(), 0);
      // Unfolded, it is on the box itself at the next round.
      await page.click('tr[data-row="t"] [data-more]');
      await page.locator('#more-t .fld.held .who').waitFor();

      // This page says where it is, as soon as it changes.
      await page.focus('tr[data-row="t"] [data-log="vitals"]');
      await until('my place is known', async () => { const me = await store.get('here', myId); return me?.row === 't' && me?.field === 'vitals' && me?.color === 1; });
      await page.click('.bar h2');
      await until('and that I left the box', async () => (await store.get('here', myId))?.field === '');

      // What she saves shows here within a round, not at the next slow refresh. (As her page's save does it.)
      await store.patch('log', 't', { date: today, nadMg: '150' });
      await store.put('here', { id: `day|${today}`, v: 'saved by her' });
      await page.waitForFunction(() => document.querySelector('tr[data-row="t"] [data-log="nadMg"]').value === '150', null, { timeout: 8000 });

      // She leaves: her marks go.
      hers = { row: '', field: '', gone: true };
      await page.waitForFunction(() => !document.querySelector('table.log .who') && !document.querySelector('#log-people .person'), null, { timeout: 8000 });
      assert.equal(await page.locator('table.log .held').count(), 0);
    });
  } finally { clearInterval(saying); await store.remove('here', 'dana'); }
});

test('treatment log: pushes, piggybacks and add-ons are ticked in the cell, a change of hydration is asked only when there is one', { skip: !chromium }, async () => {
  await store.put('appt', { id: 'm', date: today, time: '10:00', column: 2, patientName: 'Sample Mito', ivName: 'Mito Boost', notes: '', status: 'scheduled', source: 'manual' });
  try {
    await withPage(async (page) => {
      let windows = 0;
      page.on('dialog', (d) => { windows++; d.dismiss(); });
      await page.goto(`${base}/log`);
      const row = page.locator('tr[data-row="m"]');
      const saved = async (field) => (await store.get('log', 'm'))?.[field];
      // Untouched, the pushes are those of the IV's own recipe, and the box says so. Nothing is saved yet.
      const pushes = row.locator('td.f-pushes');
      const piggybacks = row.locator('td.f-piggybacks');
      assert.deepEqual([await pushes.locator('.chosen').innerText(), await piggybacks.locator('.chosen').innerText()], ['Methylcobalamin, Pyridoxine, Leucovorin', 'Magnesium Sulfate, Levocarnitine']);
      assert.deepEqual([await pushes.locator('details').getAttribute('class'), await piggybacks.locator('details').getAttribute('class')], ['multi usual', 'multi usual']);
      assert.deepEqual([await saved('pushes'), await saved('piggybacks')], [undefined, undefined]);
      // One that was not given is unticked: what is left is kept, and the number follows.
      await pushes.locator('summary').click();
      await pushes.locator('.choices label', { hasText: 'Leucovorin' }).click();
      await until('saved', async () => (await saved('pushes')) === 'Methylcobalamin, Pyridoxine' && (await saved('pushCount')) === '2');
      assert.deepEqual([await pushes.locator('.chosen').innerText(), await pushes.locator('details').getAttribute('class'), await row.locator('[data-log=pushCount]').inputValue()],
        ['Methylcobalamin, Pyridoxine', 'multi', '2']);
      await pushes.locator('[data-multi-done]').click();
      assert.equal(await pushes.locator('.choices').isVisible(), false);
      // Piggybacks have a box and a number of their own; the pushes' are not touched by them.
      await piggybacks.locator('summary').click();
      assert.deepEqual(await piggybacks.locator('.choices label').allInnerTexts(), ['Magnesium Sulfate', 'Magnesium Chloride', 'Levocarnitine']);
      await piggybacks.locator('.choices label', { hasText: 'Levocarnitine' }).click();
      await until('saved', async () => (await saved('piggybacks')) === 'Magnesium Sulfate' && (await saved('piggyCount')) === '1');
      assert.deepEqual([await row.locator('[data-log=piggyCount]').inputValue(), await row.locator('[data-log=pushCount]').inputValue(), await saved('pushes')], ['1', '2', 'Methylcobalamin, Pyridoxine']);
      await piggybacks.locator('[data-multi-done]').click();
      // Add-ons, by group. Rocephin is the one with a time of its own: its boxes show once it is ticked.
      const addOns = row.locator('td.f-addOns');
      assert.equal(await addOns.locator('.with').isVisible(), false);
      await addOns.locator('summary').click();
      assert.deepEqual(await addOns.locator('.choices .grp').allInnerTexts(), ['PUSHES', 'PIGGY BACKS']);
      await addOns.locator('.choices label', { hasText: 'Rocephin' }).click();
      await addOns.locator('.choices label', { hasText: 'Toradol' }).click();
      await until('saved', async () => (await saved('addOns')) === 'Toradol 30 mg, Rocephin');
      assert.equal(await addOns.locator('.with').isVisible(), true);
      await page.keyboard.press('Escape'); // closes the list, nothing else
      assert.equal(await addOns.locator('.choices').isVisible(), false);
      await addOns.locator('[data-log=rocephinDose]').selectOption('1 gram');
      await addOns.locator('[data-now]').click();
      await until('saved', async () => (await saved('rocephinDose')) === '1 gram' && /^\d\d:\d\d$/.test(await saved('rocephinTime') ?? ''));
      // Everything unticked says that none was given, which is not the same as untouched.
      await addOns.locator('summary').click();
      await addOns.locator('.choices label', { hasText: 'Rocephin' }).click();
      await addOns.locator('.choices label', { hasText: 'Toradol' }).click();
      await until('saved', async () => (await saved('addOns')) === 'None');
      assert.deepEqual([await addOns.locator('.chosen').innerText(), await addOns.locator('.with').isVisible()], ['None', false]);
      await page.click('.bar h2'); // a click elsewhere closes the list
      assert.equal(await addOns.locator('.choices').isVisible(), false);

      // A change of hydration: the tick opens the list of bags, and taking the tick away clears what was chosen.
      await row.locator('[data-more]').click();
      const bag = page.locator('#more-m [data-log=bag]');
      assert.equal(await bag.isVisible(), false);
      await page.locator('#more-m [data-toggle]').check();
      assert.equal(await bag.isVisible(), true);
      await bag.selectOption('No hydration');
      await until('saved', async () => (await saved('bag')) === 'No hydration');
      await page.locator('#more-m [data-toggle]').uncheck();
      await until('cleared', async () => (await saved('bag')) === '');
      assert.equal(await bag.isVisible(), false);
      // With another IV, the pushes that go without saying are that IV's, once untouched again. Notes that list what
      // was given (as staff wrote them before these boxes) say it instead, as soon as they are typed.
      await store.patch('log', 'm', { pushes: '', piggybacks: '' });
      await page.waitForFunction(() => document.getElementById('log-status').textContent === 'All saved'); // or leaving the page asks first
      await page.reload();
      await page.locator('tr[data-row="m"] [data-log=visitType]').selectOption('__other');
      await page.keyboard.type('Flow 10');
      await page.keyboard.press('Enter');
      await until('saved', async () => (await saved('visitType')) === 'Flow 10');
      await page.waitForFunction(() => document.querySelector('tr[data-row="m"] td.f-pushes .chosen').textContent === 'Methylcobalamin, B Complex 100, Dexpanthenol');
      assert.equal(await page.locator('tr[data-row="m"] td.f-piggybacks .chosen').innerText(), 'Choose…');
      await page.locator('tr[data-row="m"] [data-log=pushNotes]').fill('Mag, B12, Bcomp');
      await page.keyboard.press('Tab');
      await page.waitForFunction(() => document.querySelector('tr[data-row="m"] td.f-piggybacks .chosen').textContent === 'Magnesium Sulfate');
      assert.deepEqual([await page.locator('tr[data-row="m"] td.f-pushes .chosen').innerText(), await page.locator('tr[data-row="m"] td.f-pushes details').getAttribute('class'), await saved('pushes')],
        ['Methylcobalamin, B Complex 100', 'multi usual noted', '']);
      assert.equal(windows, 0);
    });
  } finally { await store.remove('appt', 'm'); await store.remove('log', 'm'); }
});

test('treatment log: from the sheet, a name opens that patient alone, and a no-show leaves the list', { skip: !chromium }, async () => {
  await store.put('appt', { id: 'u', date: today, time: '11:00', column: 3, patientName: 'Sample Later', ivName: 'Mito Boost', notes: '', status: 'scheduled', source: 'manual' });
  await store.remove('log', 't');
  try { await withPage(async (page) => {
    await page.goto(`${base}/log`);
    const names = await page.locator('tr[data-row] [data-open]').allInnerTexts();
    assert.deepEqual(names, ['Sample Today', 'Sample Later']);
    // The name opens that patient alone, step by step: the rest of the day is out of the way.
    await page.locator('tr[data-row="t"] [data-open]').click();
    assert.equal(await page.locator('.one-bar h2').innerText(), 'Sample Today');
    assert.equal(await page.locator('.one-bar .avatar').innerText(), 'ST'); // the initials
    assert.equal(await page.locator('tr[data-row]:visible').count(), 1);
    assert.equal(await page.isVisible('table.log thead'), false);
    assert.deepEqual([await page.isVisible('.bar'), await page.isVisible('.masthead')], [false, true]); // the day's own bar makes room; the site's bar at the top stays
    assert.equal(await page.innerText('.step-head h3'), 'Vital signs');
    // Blood pressure is two boxes there, ready for the first number; three digits go on to the second by themselves.
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('placeholder')), 'Systolic');
    await page.keyboard.type('11872');
    await page.keyboard.press('Tab');
    // It is kept in the sheet's own box, as "118/72": it saves by itself.
    await until('saved', async () => (await store.get('log', 't'))?.vitals === '118/72');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-log')), 'hr'); // Tab goes on to the next box
    // The buttons at the top go through the day's patients; "All patients", or Escape, goes back to the sheet at that patient.
    const at = names.indexOf('Sample Today');
    if (at < names.length - 1) {
      await page.locator('.one-bar button[aria-label="Next patient"]').click();
      assert.equal(await page.locator('.one-bar h2').innerText(), names[at + 1]);
      await page.locator('.one-bar button[aria-label="Previous patient"]').click();
    }
    assert.equal(await page.locator('.one-bar h2').innerText(), 'Sample Today');
    await page.keyboard.press('Escape');
    assert.deepEqual([await page.locator('.one-bar').count(), await page.isVisible('table.log thead'), await page.isVisible('#more-t'), await page.locator('tr[data-row]:visible').count()], [0, true, false, names.length]);
    assert.equal(await page.isVisible('.masthead'), true); // the site's top bar is back
    assert.equal(await page.inputValue('tr[data-row="t"] [data-log="vitals"]'), '118/72');
    assert.equal(await page.locator('.off-step, .ask, .bp2, .opt-head').count(), 0); // every box of the sheet is back, and nothing of the step screens is left in it
    assert.deepEqual([await page.isVisible('.bar #log-status'), await page.isVisible('tr[data-row="t"] [data-log="vitals"]')], [true, true]);
    await page.locator('tr[data-row="t"] [data-open]').click();
    await page.locator('.one-bar button', { hasText: 'All patients' }).click();
    assert.equal(await page.locator('.one-bar').count(), 0);

    // "No-show or cancelled", from the patient's details: the visit goes to its own place at the end, and can be put back.
    await page.click('tr[data-row="t"] [data-more]');
    // It asks first, in a box over the page (not a window of the browser's): "Cancel" leaves the visit where it is.
    await page.click('#more-t [data-noshow]');
    assert.match(await page.innerText('dialog.askbox'), /Are you sure\?[^]*Sample Today will be marked as a no-show or cancelled visit/);
    await page.locator('dialog.askbox button', { hasText: 'Cancel' }).click();
    await page.waitForSelector('dialog.askbox', { state: 'detached' });
    assert.equal(await page.locator('tr[data-row="t"]').count(), 1);
    await page.click('#more-t [data-noshow]');
    await Promise.all([page.waitForNavigation(), page.locator('dialog.askbox button', { hasText: 'Yes, mark it' }).click()]);
    assert.equal(await page.locator('tr[data-row="t"]').count(), 0);
    assert.match(await page.innerText('tbody.away'), /No-show or cancelled[^]*Sample Today[^]*Put back/);
    assert.equal((await store.get('log', 't')).vitals, '118/72'); // what was typed is kept
    // A visit set aside stays out of another patient's step screens.
    await page.locator('tr[data-row="u"] [data-open]').click();
    assert.deepEqual([await page.isVisible('tr[data-gone="t"]'), await page.locator('tr[data-row]:visible').count()], [false, 1]);
    await page.keyboard.press('Escape');
    await Promise.all([page.waitForNavigation(), page.click('tr[data-gone="t"] [data-noshow]')]);
    assert.equal(await page.locator('tr[data-row="t"]').count(), 1);
    assert.equal(await page.locator('tbody.away').count(), 0);
    assert.equal(await page.inputValue('tr[data-row="t"] [data-log="vitals"]'), '118/72');
  }); } finally { await store.remove('appt', 'u'); }
});

test('treatment log: a time is typed loosely and written out with AM and PM as two tabs, never as military time', { skip: !chromium }, async () => {
  await store.remove('log', 't');
  await withPage(async (page) => {
    await page.goto(`${base}/log`);
    // How what is typed is read. Without "a" or "p", it is the half of the day that falls in the clinic's day; where both
    // do (6 to 9 o'clock), the one nearest the visit's own time (given here in minutes) or, without one, the morning from 7.
    assert.deepEqual(await page.evaluate(() => [['805', 480], ['230', 480], ['1', 480], ['7', 960], ['1030', 960], ['11', 810], ['12', null], ['6', null], ['7', null], ['0805', 960],
      ['1415', null], ['16', null], ['8:05 pm', null], ['8a', 960], ['12a', null], ['10p', null], ['8:5', null], ['2530', null], ['', null]].map(([t, n]) => readTime(t, n))),
      ['08:05', '14:30', '13:00', '19:00', '10:30', '11:00', '12:00', '18:00', '07:00', '20:05', '14:15', '16:00', '20:05', '08:00', '00:00', '22:00', null, null, '']);
    const cell = page.locator('tr[data-row="t"] td.f-ivStart');
    const typed = cell.locator('.clock-in');
    const saved = async () => (await store.get('log', 't'))?.ivStart;
    const tabs = () => cell.locator('.half').evaluateAll((bs) => bs.map((b) => `${b.textContent}${b.classList.contains('on') ? '*' : ''}`).join(' '));
    // The browser's own time box is out of sight; the one that is typed in says how, and "Now" stays while it is empty.
    assert.deepEqual([await cell.locator('[data-log=ivStart]').isVisible(), await typed.getAttribute('placeholder'), await cell.locator('.halves').isVisible()], [false, 'e.g. 805', false]);
    await typed.click();
    assert.equal(await cell.locator('[data-now]').isVisible(), true);
    await page.keyboard.type('805');
    await until('it saves by itself', async () => (await saved()) === '08:05');
    await page.keyboard.press('Tab');
    // It is written out as on a clock, with the two tabs beside it: the one in force is marked.
    assert.deepEqual([await typed.inputValue(), await tabs(), await cell.locator('[data-now]').isVisible()], ['8:05', 'AM* PM', false]);
    // A press on the other tab switches; a press on the one in force changes nothing.
    await cell.locator('.half', { hasText: 'PM' }).click();
    await until('PM', async () => (await saved()) === '20:05');
    assert.deepEqual([await typed.inputValue(), await tabs()], ['8:05', 'AM PM*']);
    await cell.locator('.half', { hasText: 'PM' }).click();
    await cell.locator('.half', { hasText: 'AM' }).click();
    await until('AM again', async () => (await saved()) === '08:05');
    // Military time may be typed, but it is never shown.
    await typed.fill('1415');
    await until('as typed', async () => (await saved()) === '14:15');
    await page.keyboard.press('Tab');
    assert.deepEqual([await typed.inputValue(), await tabs()], ['2:15', 'AM PM*']);
    // The arrow keys move it a minute.
    await typed.focus();
    await page.keyboard.press('ArrowUp');
    await until('a minute later', async () => (await saved()) === '14:16');
    assert.equal(await typed.inputValue(), '2:16');
    // What is not a time is not kept: the box goes back to what it held, and the page says so.
    await typed.fill('99x');
    await page.keyboard.press('Tab');
    assert.deepEqual([await typed.inputValue(), await saved()], ['2:16', '14:16']);
    assert.match(await page.innerText('#log-status'), /not a time/);
    // Emptied, nothing is recorded, and "Now" is back.
    await typed.fill('');
    await page.keyboard.press('Tab');
    await until('emptied', async () => (await saved()) === '');
    assert.deepEqual([await cell.locator('[data-now]').isVisible(), await cell.locator('.halves').isVisible()], [true, false]);
    // "Now" writes the time out the same way.
    await cell.locator('[data-now]').click();
    await until('now', async () => /^\d\d:\d\d$/.test(await saved() ?? ''));
    assert.match(await typed.inputValue(), /^\d{1,2}:\d\d$/);
    assert.match(await tabs(), /^(AM\* PM|AM PM\*)$/);
    // The form that adds an appointment takes its time the same way.
    await page.locator('details.card summary').click();
    await page.locator('#time').fill('230');
    await page.keyboard.press('Tab');
    assert.deepEqual([await page.locator('form input[name=time]').inputValue(), await page.inputValue('#time')], ['14:30', '2:30']);
  });
  await store.remove('log', 't');
});

test('treatment log: at the review, sending to eCW is the one blue button, and leaving says that it does not send', { skip: !chromium }, async () => {
  await store.put('appt', { id: 's', date: today, time: '10:00', column: 2, patientName: 'Test, Sam', ivName: 'Mito Boost', notes: '', status: 'scheduled', source: 'manual' });
  try { await withPage(async (page) => {
    await page.goto(`${base}/log`);
    await page.locator('[data-visit="s"]').click();
    await page.locator('.stepper .pill').nth(5).click();
    const send = page.locator('tr.on [data-send]'), next = page.locator('.step-foot .next');
    assert.match(await send.innerText(), /^send to ecw$/i);
    assert.equal(await send.evaluate((b) => getComputedStyle(b).backgroundColor), 'rgb(26, 111, 184)'); // eCW's blue, like no other button
    assert.match(await page.locator('tr.on .ecw-state').evaluate((x) => getComputedStyle(x, '::after').content), /writes this visit’s note into the patient’s chart in eCW/);
    assert.match(await next.innerText(), /^close without sending$/i);
    assert.equal(await next.evaluate((b) => b.classList.contains('primary')), false);
    // It asks first, in the page; the answer that sends is blue too.
    await send.click();
    assert.match(await page.innerText('tr.on .ecw-ask'), /Send this note to eCW now\?/);
    assert.equal(await page.locator('tr.on .ecw-ask button', { hasText: 'Yes, send it' }).evaluate((b) => b.classList.contains('ecw-go')), true);
    await page.locator('tr.on .ecw-ask button', { hasText: 'Not yet' }).click();
    assert.equal(await send.isVisible(), true);
    // On the other steps, going on is the site's usual button.
    await page.locator('.stepper .pill').nth(0).click();
    assert.equal(await next.evaluate((b) => b.classList.contains('primary')), true);
  }, { view: 'steps' }); } finally { await store.remove('appt', 's'); await store.remove('log', 's'); }
});

test('treatment log: step by step, a patient is opened from the list and each step shows only its own boxes', { skip: !chromium }, async () => {
  await store.put('appt', { id: 'u', date: today, time: '11:00', column: 3, patientName: 'Sample Later', ivName: 'Mito Boost', notes: '', status: 'scheduled', source: 'manual' });
  await store.remove('log', 't');
  try { await withPage(async (page) => {
    let windows = 0;
    page.on('dialog', (d) => { windows++; d.dismiss(); });
    await page.goto(`${base}/log`);
    // The day opens as the list of its patients; the sheet is out of the way until it is asked for.
    assert.deepEqual(await page.locator('.visit .vname').allInnerTexts(), ['Sample Today', 'Sample Later']);
    assert.equal(await page.isVisible('table.log'), false);
    const card = page.locator('[data-visit="t"]');
    assert.equal(await card.locator('.vstate').innerText(), 'Not started');
    // Whether a box is on screen: its cell is (the box itself may be kept out of sight behind the one that is typed in).
    const seen = (key) => page.locator(`tr[data-row="t"] [data-log="${key}"], #more-t [data-log="${key}"]`).first().locator('xpath=..').isVisible();
    const pill = (n) => page.locator('.stepper .pill').nth(n - 1);
    const next = () => page.locator('.step-foot .next').click();
    const box = (key) => page.locator(`tr[data-row="t"] [data-log="${key}"]`);
    // A step is all in sight at once: on a laptop's window nothing has to be scrolled, and the site's top bar makes room.
    // And the step takes the whole window: its card reaches the foot, and nothing sticks out at the side.
    const inOneWindow = () => page.evaluate(() => { const foot = document.querySelector('.one-info').getBoundingClientRect().bottom, boxes = document.querySelector('table.log.one');
      const top = document.querySelector('.masthead').getBoundingClientRect(), card = document.querySelector('.one-bar').getBoundingClientRect();
      return document.documentElement.scrollHeight <= window.innerHeight && document.documentElement.scrollWidth <= window.innerWidth && foot <= window.innerHeight && window.innerHeight - foot < 24
        && boxes.scrollHeight <= boxes.clientHeight && top.top === 0 && top.height > 30 && card.right <= window.innerWidth - 8; }); // with the site's bar at the top, and nothing cut at the side

    // 1. Vital signs: only those boxes, under what they ask in plain words.
    await card.click();
    assert.equal(await page.innerText('.step-head h3'), 'Vital signs');
    assert.equal(await inOneWindow(), true);
    assert.deepEqual([await seen('hr'), await seen('temp'), await seen('ivLocation'), await seen('pullTime'), await page.isVisible('.visits')], [true, true, false, false, false]);
    assert.deepEqual(await page.locator('tr.on > td:not(.off-step) .ask:visible').allInnerTexts(), ['IV for this visit', 'Blood pressure', 'Heart rate', 'Respirations', 'Temperature', 'Oxygen saturation']);
    assert.equal(await page.locator('tr.on td.f-hr').evaluate((td) => getComputedStyle(td, '::after').content), '"bpm"'); // the unit is in the box
    assert.match(await page.innerText('.one-bar'), /All patients\s+ST\s+Sample Today[^]*9:00 AM[^]*Mito Boost\s+Patient 1 of 2/);
    await page.locator('.bp2 input').first().fill('118'); await page.locator('.bp2 input').last().fill('72'); await page.keyboard.press('Tab');
    await box('hr').fill('72'); await page.keyboard.press('Tab');
    await box('rr').fill('16'); await page.keyboard.press('Tab');
    await until('the step is ticked off', async () => (await pill(1).getAttribute('class')).includes('done'));
    assert.match(await page.locator('.step-foot .next').innerText(), /^continue to iv start ›$/i);
    // The page's parts are the site's own: the title in its heading type, the site's buttons and tags.
    assert.deepEqual(await page.evaluate(() => [getComputedStyle(document.querySelector('.one-bar h2')).fontFamily === getComputedStyle(document.querySelector('.step-head h3')).fontFamily,
      /Playfair/.test(getComputedStyle(document.querySelector('.step-head h3')).fontFamily), document.querySelector('.step-foot .next').classList.contains('primary'), document.querySelector('.one-bar .rx').classList.contains('tag')]), [true, true, true, true]);

    // 2. Start the IV. What is asked only when it applies is under the step's own boxes.
    await next();
    assert.equal(await page.innerText('.step-head h3'), 'IV start');
    assert.deepEqual([await seen('vitals'), await page.isVisible('tr.on .sites'), await seen('ivStart'), await seen('nadMg'), await seen('portFlushed'), await seen('oxygenStart')], [false, true, true, true, true, false]);
    // Where the IV went in is pressed on a drawing of the patient: each place of both arms has its name there, and the
    // port is on the chest. Every value of the sheet's own list can be chosen, and that list keeps the value.
    assert.deepEqual(await page.evaluate(() => { const offered = new Set([...document.querySelectorAll('tr.on .sites [data-site]')].map((x) => x.getAttribute('data-site')));
      return [...document.querySelector('tr.on [data-log="ivLocation"]').options].map((o) => o.value).filter(Boolean).every((v) => offered.has(v)); }), true);
    // The drawing grows with the window, up to a set size: its box takes the width up to what is beside it and the height the step's other boxes leave.
    const drawing = await page.evaluate(() => { const f = document.querySelector('tr.on .sites .figure').getBoundingClientRect(), m = document.querySelector('tr.on .sites .more').getBoundingClientRect(), a = document.querySelector('tr.on .sites svg [data-site="R hand"] .shape').getBoundingClientRect(), b = document.querySelector('tr.on .sites svg [data-site="L hand"] .shape').getBoundingClientRect(); return { beside: m.left - f.right, tall: f.height, span: b.right - a.left }; });
    assert.ok(drawing.beside < 40 && drawing.tall >= 120 && drawing.span > 560 && drawing.span < 830, JSON.stringify(drawing));
    assert.deepEqual(await page.locator('tr.on .sites svg .zone').evaluateAll((zones) => [zones.length, zones.filter((z) => /^R /.test(z.getAttribute('data-site'))).map((z) => z.querySelector('text').textContent).join('|'), zones.every((z) => z.getBoundingClientRect().width >= 20)]), [11, 'Upper arm|AC|Forearm|Wrist|Hand', true]);
    assert.match(await page.innerText('tr.on .sites .site-now'), /Selected site\s+None yet/);
    await page.locator('tr.on .sites svg [data-site="R AC"]').click();
    await until('the place is saved', async () => (await store.get('log', 't'))?.ivLocation === 'R AC');
    assert.deepEqual([await page.locator('tr.on .sites svg .zone.on').getAttribute('data-site'), await box('ivLocation').inputValue(), (await page.innerText('tr.on .sites .site-now')).replace(/\s+/g, ' ')], ['R AC', 'R AC', 'Selected site Right AC']);
    await page.locator('tr[data-row="t"] td.f-ivStart [data-now]').click();
    await until('the start time is saved', async () => /^\d\d:\d\d$/.test((await store.get('log', 't'))?.ivStart ?? ''));
    assert.match(await pill(2).getAttribute('class'), /part/); // begun: who started it is still missing

    // 3. What was given: the ticks are on the screen, as the IV's own recipe; one more push is ticked.
    await next();
    assert.equal(await page.innerText('.step-head h3'), 'What was given');
    const pushes = page.locator('tr[data-row="t"] td.f-pushes');
    assert.equal(await pushes.locator('label', { hasText: 'Thiamine' }).isVisible(), true); // no list to unfold
    assert.deepEqual(await pushes.locator('input:checked').evaluateAll((list) => list.map((c) => c.value)), ['Methylcobalamin', 'Pyridoxine', 'Leucovorin']);
    await pushes.locator('label', { hasText: 'Thiamine' }).click();
    await until('the pushes are saved with their number', async () => { const l = await store.get('log', 't'); return l?.pushes === 'Methylcobalamin, Pyridoxine, Leucovorin, Thiamine' && l?.pushCount === '4'; });
    await page.locator('.step-head p').click(); // a press elsewhere does not fold the choices away
    assert.equal(await pushes.locator('label', { hasText: 'Thiamine' }).isVisible(), true);
    assert.equal(await inOneWindow(), true);

    // The steps can be reached in any order from the top; the last one reads everything back.
    await pill(6).click();
    assert.equal(await page.innerText('.step-head h3'), 'Review & send');
    // The page put the focus on the step's title, for a screen reader: no frame is drawn around it.
    assert.equal(await page.locator('.step-head h3').evaluate((h) => (h === document.activeElement ? getComputedStyle(h).outlineStyle : 'not focused')), 'none');
    const review = await page.innerText('.review');
    assert.match(review, /4 boxes are still empty/);
    assert.match(review, /Blood pressure\s+118\/72[^]*Started by\s+Not filled in[^]*Pushes given\s+Methylcobalamin, Pyridoxine, Leucovorin, Thiamine[^]*Piggybacks given\s+Magnesium Sulfate, Levocarnitine · as in the recipe[^]*Pull time\s+Not filled in/);
    assert.match(review, /nothing is sent from here/); // not a chart the robot may write in
    assert.match(await page.locator('.step-foot .next').innerText(), /^done · all patients ›$/i); // so leaving is the marked button
    assert.equal(await page.locator('.step-foot .next').evaluate((b) => b.classList.contains('primary')), true);
    assert.equal(await inOneWindow(), true);
    await page.locator('.review section', { hasText: 'Final pull' }).locator('button', { hasText: 'Change' }).click();
    assert.equal(await page.innerText('.step-head h3'), 'Final pull');
    assert.deepEqual([await seen('pullTime'), await seen('notes'), await seen('oxygenStart'), await seen('glutGrams')], [true, true, true, false]);

    // Back in the list, the card says how far the visit is. A visit is picked up where it was left.
    await page.locator('.one-bar button', { hasText: 'All patients' }).click();
    assert.equal(await page.isVisible('.visits'), true);
    assert.equal(await card.locator('.vstate').innerText(), 'In progress');
    assert.deepEqual(await card.locator('.vsteps i').evaluateAll((list) => list.map((c) => c.className)), ['done', 'part', 'done', '', '']);
    await card.click();
    assert.equal(await page.innerText('.step-head h3'), 'IV start');
    await page.keyboard.press('Escape');

    // The whole sheet holds the same boxes; the choice is kept for the next visit to the page.
    await page.locator('#log-view [data-view="sheet"]').click();
    assert.deepEqual([await page.isVisible('table.log thead'), await page.isVisible('.visits')], [true, false]);
    assert.equal(await page.inputValue('tr[data-row="t"] [data-log="vitals"]'), '118/72');
    await page.reload();
    assert.deepEqual([await page.isVisible('table.log thead'), await page.isVisible('.visits')], [true, false]);
    await page.locator('#log-view [data-view="steps"]').click();
    assert.deepEqual([await page.isVisible('table.log'), await page.isVisible('.visits')], [false, true]);
    assert.equal(windows, 0);
  }, { view: 'steps' }); } finally { await store.remove('appt', 'u'); await store.remove('log', 't'); }
});

test('treatment log: a box that cannot be saved keeps its day on screen, and so does a lost connection', { skip: !chromium }, async () => {
  await withPage(async (page) => {
    await page.goto(`${base}/log`);
    await mark(page);
    savesFail = true;
    await page.fill('tr[data-row="t"] [data-log="vitals"]', '11070');
    await page.click('[data-step="1"]');
    await page.waitForFunction(() => /NOT saved/.test(document.getElementById('log-status').textContent));
    await page.waitForFunction(() => !document.querySelector('main').classList.contains('changing'));
    assert.equal(await page.getAttribute('table.log', 'data-date'), today);
    assert.equal(await page.inputValue('[data-days] input[type=date]'), today);
    assert.equal(await page.inputValue('tr[data-row="t"] [data-log="vitals"]'), '110/70'); // still there to be saved
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, '/log');
    // Once it can be saved, asking again saves it and goes.
    savesFail = false;
    await page.click('[data-step="1"]');
    await shows(page, tomorrow);
    assert.equal((await store.get('log', 't')).vitals, '110/70');

    // No connection: the day stays, and the page says so.
    await page.route('**/log?date=*', (route) => route.abort());
    await page.evaluate(() => days.forget());
    await page.click('[data-step="1"]');
    await page.waitForFunction(() => /No connection/.test(document.querySelector('[data-days-note]').textContent));
    assert.equal(await page.getAttribute('table.log', 'data-date'), tomorrow);
    assert.equal(await page.inputValue('[data-days] input[type=date]'), tomorrow);
    assert.equal(await page.evaluate(() => document.querySelector('main').classList.contains('changing')), false);
    await page.unroute('**/log?date=*');
    await page.click('[data-step="-1"]');
    await shows(page, today);
    assert.equal(await page.innerText('[data-days-note]'), '');
    assert.ok(await marked(page));
  });
});

test('daily schedule: days change the same way, and a visit marked as given still shows after coming back', { skip: !chromium }, async () => {
  await withPage(async (page) => {
    await page.goto(`${base}/day`);
    await mark(page);
    await page.click('[data-step="1"]');
    await page.waitForFunction((d) => document.querySelector('[data-days]').getAttribute('data-days') === d, tomorrow);
    assert.equal((await page.innerText('.bar h2')).trim(), fmtLongDate(tomorrow));
    assert.match(await page.innerText('main'), /Sample Tomorrow/);
    assert.doesNotMatch(await page.innerText('main'), /Sample Today/);
    assert.ok(await marked(page));
    // A form on the day that arrived this way works as on a page loaded whole.
    await page.click('[data-days] [data-day]');
    await page.waitForFunction((d) => document.querySelector('[data-days]').getAttribute('data-days') === d, today);
    assert.equal(await page.isVisible('[data-days] [data-day]'), false);
    await Promise.all([page.waitForNavigation(), page.click('form[action="/appt/given"] button')]);
    assert.equal((await store.get('appt', 't')).status, 'given');
    await page.click('[data-step="1"]');
    await page.waitForFunction((d) => document.querySelector('[data-days]').getAttribute('data-days') === d, tomorrow);
    await page.click('[data-step="-1"]');
    await page.waitForFunction((d) => document.querySelector('[data-days]').getAttribute('data-days') === d, today);
    assert.equal(await page.locator('form[action="/appt/ungiven"]').count(), 1);
    // Ctrl-click is still the browser's "open in a new tab": the link is a real one.
    assert.equal(await page.getAttribute('[data-step="1"]', 'href'), `/day?date=${tomorrow}`);
  });
});

test('prescriptions: a note typed in the row is saved, a renewal is asked for with one click, and an archived one leaves the list', { skip: !chromium }, async () => {
  await withPage(async (page) => {
    await page.goto(`${base}/`);
    const row = (name) => page.locator('#rx-table tbody tr', { hasText: name });
    const visible = async () => (await page.locator('#rx-table tbody tr:visible td.patient').allInnerTexts()).sort();
    assert.deepEqual(await visible(), ['Cora Current', 'Erin Ended', 'Lana Lapsed']);

    // Staff notes: typed where the prescription is, saved by itself, searched with the rest.
    await row('Erin Ended').locator('[data-remark]').fill('Patient on hold until March');
    await page.waitForFunction(() => document.getElementById('rx-status').textContent === 'Notes saved');
    assert.equal((await store.get('rx', 'ended')).remarks, 'Patient on hold until March');
    await page.fill('#filter', 'on hold');
    assert.deepEqual(await visible(), ['Erin Ended']);
    await page.fill('#filter', '');

    // "Request renewal": offered where one is due, and afterwards the row says when and who.
    assert.equal(await row('Cora Current').locator('[data-renewal]').count(), 0);
    await row('Lana Lapsed').locator('[data-renewal="1"]').click();
    await page.waitForFunction(() => /Requested \d+\/\d+\/\d{4}\s*by local-dev/.test(document.querySelector('tr[data-asked] td.ask-cell')?.innerText ?? ''));
    assert.equal((await store.get('rx', 'lapsed')).renewalRequest.by, 'local-dev');
    await page.selectOption('#f-asked', 'yes');
    assert.deepEqual(await visible(), ['Lana Lapsed']);
    await page.selectOption('#f-asked', 'no');
    assert.deepEqual(await visible(), ['Cora Current', 'Erin Ended']);
    // Sorted by the request: those asked for first, the rest after.
    await page.selectOption('#f-asked', '');
    await page.click('th button.sort:has-text("Renewal request")');
    assert.equal((await page.locator('#rx-table tbody tr:visible td.patient').allInnerTexts())[0], 'Lana Lapsed');
    // Taken back with Undo.
    await row('Lana Lapsed').locator('[data-renewal="0"]').click();
    await page.waitForFunction(() => !document.querySelector('tr[data-asked]'));
    assert.equal((await store.get('rx', 'lapsed')).renewalRequest, null);

    // "Archive" in the row asks first. Answered no, nothing happens.
    await row('Lana Lapsed').locator('[data-archive="1"]').click(); // the question is dismissed when nobody answers it
    await page.waitForTimeout(200);
    assert.deepEqual(await visible(), ['Cora Current', 'Erin Ended', 'Lana Lapsed']);
    assert.equal((await store.get('rx', 'lapsed')).archived ?? null, null);
    // Answered yes: the row leaves the list, and Status: Archived shows it with "Put back".
    let asked = '';
    page.once('dialog', (d) => { asked = d.message(); d.accept(); });
    await row('Lana Lapsed').locator('[data-archive="1"]').click();
    await page.waitForFunction(() => /Archived/.test(document.getElementById('rx-status').textContent));
    assert.match(asked, /^Are you sure you want to archive this prescription\?/);
    assert.deepEqual(await visible(), ['Cora Current', 'Erin Ended']);
    assert.equal(await page.innerText('#f-count'), 'Showing 2 of 2');
    await page.selectOption('#f-status', 'archived');
    assert.deepEqual(await visible(), ['Lana Lapsed']);
    assert.equal(await row('Lana Lapsed').locator('td.status').innerText(), 'Archived');
    await row('Lana Lapsed').locator('[data-archive="0"]').click(); // putting back needs no question
    await page.waitForFunction(() => /Put back/.test(document.getElementById('rx-status').textContent));
    assert.deepEqual(await visible(), []);
    await page.selectOption('#f-status', '');
    assert.deepEqual(await visible(), ['Cora Current', 'Erin Ended', 'Lana Lapsed']);
    assert.equal(await row('Lana Lapsed').locator('td.status').innerText(), 'Expired');
    assert.equal((await store.get('rx', 'lapsed')).archived, null);

    // "IVs last 60 days": the visits checked against each prescription. It filters, and sorts as a number.
    assert.equal(await row('Cora Current').locator('td.recent').innerText(), '2');
    await page.selectOption('#f-recent', '1');
    assert.deepEqual(await visible(), ['Cora Current']);
    await page.selectOption('#f-recent', '0');
    assert.deepEqual(await visible(), ['Erin Ended', 'Lana Lapsed']);
    await page.selectOption('#f-recent', '');

    // Archive, from the Edit page: back on the list it is gone, the count says so, and Status: Archived shows it.
    await Promise.all([page.waitForNavigation(), row('Erin Ended').locator('a', { hasText: 'Edit' }).click()]);
    assert.equal(await page.inputValue('#remarks'), 'Patient on hold until March');
    await Promise.all([page.waitForNavigation(), page.click('form[action="/rx/archive"] button')]);
    assert.match(await page.innerText('.note.ok'), /^Archived\./);
    await page.selectOption('#f-status', '');
    assert.deepEqual(await visible(), ['Cora Current', 'Lana Lapsed']);
    assert.equal(await page.innerText('#f-count'), 'Showing 2 of 2');
    await page.selectOption('#f-status', 'archived');
    assert.deepEqual(await visible(), ['Erin Ended']);
    // Put back from its Edit page.
    await Promise.all([page.waitForNavigation(), row('Erin Ended').locator('a', { hasText: 'Edit' }).click()]);
    await Promise.all([page.waitForNavigation(), page.click('form[action="/rx/archive"] button')]);
    assert.equal(await page.innerText('form[action="/rx/archive"] button'), 'Archive');
    assert.equal((await store.get('rx', 'ended')).archived, null);
  });
});

test('prescriptions: a request that nobody signed is history, left out of the list unless past ones are asked for', { skip: !chromium }, async () => {
  await store.put('rx', { id: 'never', ecwId: 'never', source: 'ecw', patientName: 'Nora Never', ivName: 'Mito Boost', prescribedDate: addDays(today, -200), expDate: addDays(today, -60), quantity: 60, used: 0, prescriber: 'Sam Sample, MD', remarks: '', requested: true, requestedOn: addDays(today, -200) });
  try {
    await withPage(async (page) => {
      await page.goto(`${base}/`);
      const hers = page.locator('#rx-table tbody tr:visible', { hasText: 'Nora Never' });
      assert.equal(await hers.count(), 0);
      await page.check('#f-past');
      assert.equal(await hers.locator('.tag').innerText(), 'Never signed');
      await page.uncheck('#f-past');
      assert.equal(await hers.count(), 0);
    });
  } finally { await store.remove('rx', 'never'); }
});

test('a page left open says when a newer version was published, and a day from a newer version is loaded whole', { skip: !chromium }, async () => {
  await withPage(async (page) => {
    await page.goto(`${base}/log`);
    await mark(page);
    assert.equal(await page.locator('.update').count(), 0);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.update').count(), 0); // the same version: nothing is said
    // The site is published again.
    await page.route('**/version', (route) => route.fulfill({ contentType: 'application/json', body: '{"v":"newer0000000"}' }));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForSelector('.update');
    assert.match(await page.innerText('.update'), /IV Schedule was updated\. Reload the page to get the new version\.\s*Reload/);
    await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.update').count(), 1); // said once
    // The site's black bar stays in view while the page scrolls, with the notice above it: on a small screen too.
    await page.setViewportSize({ width: 1280, height: 800 });
    const tops = () => page.evaluate(() => { const u = document.querySelector('.update').getBoundingClientRect(), h = document.querySelector('header.top').getBoundingClientRect(); return [Math.round(u.top), Math.round(h.top - u.bottom)]; });
    await page.evaluate(() => { document.body.style.minHeight = '3000px'; window.scrollTo(0, 900); });
    assert.deepEqual(await tops(), [0, 0]);
    assert.deepEqual([await page.isVisible('header.top .menu-btn'), await page.isVisible('header.top nav')], [false, true]);
    await page.setViewportSize({ width: 600, height: 800 });
    await page.evaluate(() => window.scrollTo(0, 900));
    assert.deepEqual(await tops(), [0, 0]);
    // There the bar is one line: the pages and the account are behind a menu button.
    assert.deepEqual([await page.isVisible('header.top .menu-btn'), await page.isVisible('header.top nav')], [true, false]);
    assert.ok(await page.locator('header.top').evaluate((h) => h.getBoundingClientRect().height) < 70);
    await page.click('header.top .menu-btn');
    assert.deepEqual([await page.locator('header.top nav a:visible').count(), await page.isVisible('header.top .who'), await page.getAttribute('header.top .menu-btn', 'aria-expanded')], [4, true, 'true']);
    await page.keyboard.press('Escape');
    assert.deepEqual([await page.isVisible('header.top nav'), await page.getAttribute('header.top .menu-btn', 'aria-expanded')], [false, 'false']);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.unroute('**/version');
    await Promise.all([page.waitForNavigation(), page.click('.update button')]);
    assert.equal(await page.locator('.update').count(), 0);

    // A day fetched from a newer version does not go into this page: the browser loads it whole.
    await mark(page);
    await page.evaluate(() => { document.documentElement.setAttribute('data-version', 'older0000000'); days.forget(); });
    await Promise.all([page.waitForNavigation(), page.click('[data-step="1"]')]);
    await shows(page, tomorrow);
    assert.equal(await marked(page), false);
  });
});
