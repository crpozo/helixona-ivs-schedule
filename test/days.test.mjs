// Changing day in a real browser: the page is not loaded again, the days on either side are fetched ahead,
// and nothing typed in the Treatment log is lost on the way.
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
