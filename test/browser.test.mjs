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
async function withPage(use) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles' });
    context.setDefaultTimeout(5000);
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
  const say = () => store.put('here', { id: 'kathy', by: 'kathy@example.org', date: today, color: 0, at: new Date().toISOString(), ...hers });
  await say();
  const saying = setInterval(say, 1000);
  try {
    await withPage(async (page) => {
      await page.goto(`${base}/log`);
      // Her name is at the top, and the box she is in has a frame in her colour with her name on it.
      const tag = page.locator('tr[data-row="t"] td.f-ivLocation .who');
      await tag.waitFor();
      assert.equal(await tag.innerText(), 'kathy');
      assert.equal(await page.innerText('#log-people .person'), 'kathy');
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('tr[data-row="t"] td.f-ivLocation .who')).backgroundColor), 'rgb(26, 115, 232)');
      assert.equal(await page.locator('table.log .held').count(), 1);
      // She moves to a box that is folded away on this screen: the mark goes to that row's name.
      hers = { row: 't', field: 'hr', gone: false };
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
  } finally { clearInterval(saying); await store.remove('here', 'kathy'); }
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
    // The bar of pages stays in view while the page scrolls, with the notice above it. Not on a small screen.
    await page.setViewportSize({ width: 1280, height: 800 });
    const tops = () => page.evaluate(() => { const u = document.querySelector('.update').getBoundingClientRect(), h = document.querySelector('header.top').getBoundingClientRect(); return [Math.round(u.top), Math.round(h.top - u.bottom)]; });
    await page.evaluate(() => { document.body.style.minHeight = '3000px'; window.scrollTo(0, 900); });
    assert.deepEqual(await tops(), [0, 0]);
    await page.setViewportSize({ width: 600, height: 800 });
    await page.evaluate(() => window.scrollTo(0, 900));
    assert.ok((await tops())[0] < 0);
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
