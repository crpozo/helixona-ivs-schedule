import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-'));
process.env.DATA_FILE = path.join(dir, 'db.json');
process.env.AUTH_DISABLED = '1';

const { handle } = await import('../src/web/app.mjs');
const { getStore, fileStore } = await import('../src/shared/store.mjs');
const { todayPT } = await import('../src/shared/logic.mjs');
const auth = await import('../src/web/auth.mjs');
const { applySync } = await import('../src/sync/apply.mjs');
const { runSync } = await import('../src/sync/index.mjs');

const HOST = 'app.test';
const req = (method, url, form, headers = {}) => {
  const u = new URL(url, `https://${HOST}`);
  return handle({
    rawPath: u.pathname, rawQueryString: u.search.slice(1),
    headers: { host: HOST, ...(method === 'POST' ? { origin: `https://${HOST}` } : {}), ...headers },
    body: form ? new URLSearchParams(form).toString() : '',
    requestContext: { http: { method }, domainName: HOST },
  });
};
const today = todayPT();

test('create a prescription and an appointment, mark given, undo', async () => {
  const store = await getStore();
  let r = await req('POST', '/rx', { patientName: 'Test <b>Person</b>', ivName: 'Vitamin C', prescribedDate: '2020-01-01', expDate: '2099-01-01', quantity: '5', used: '1', prescriber: 'Dr. T' });
  assert.equal(r.statusCode, 303);
  r = await req('GET', '/');
  assert.equal(r.statusCode, 200);
  assert.match(r.body, /Test &lt;b&gt;Person&lt;\/b&gt;/); // escaped
  assert.match(r.body, /1 of 5/);

  r = await req('POST', '/appt', { date: today, time: '09:15', column: '2', patientName: 'Test <b>Person</b>', ivName: 'vitamin c' });
  assert.equal(r.statusCode, 303);
  r = await req('GET', '/day');
  assert.match(r.body, /9:15 AM/);
  assert.match(r.body, /IV 2 of 5/);

  const [appt] = await store.list('appt');
  await req('POST', '/appt/given', { id: appt.id });
  await req('POST', '/appt/given', { id: appt.id }); // double click must not double count
  assert.equal((await store.list('rx'))[0].used, 2);
  await req('POST', '/appt/ungiven', { id: appt.id });
  assert.equal((await store.list('rx'))[0].used, 1);
});

test('invalid input is rejected with a message', async () => {
  const r = await req('POST', '/rx', { patientName: '', ivName: 'X' });
  assert.equal(r.statusCode, 400);
  assert.match(r.body, /Patient name is required/);
});

test('posts from another site are refused', async () => {
  const r = await req('POST', '/rx/delete', { id: 'x' }, { origin: 'https://evil.example' });
  assert.equal(r.statusCode, 403);
});

test('with sign-in on, pages redirect to login and sessions are verified', async () => {
  process.env.AUTH_DISABLED = '0';
  process.env.AUTH_TEST_CONFIG = JSON.stringify({ clientId: 'cid', sessionSecret: 's3cret', cognitoBase: 'https://login.test', allowedGroups: ['admin', 'iv-schedule'] });
  try {
    let r = await req('GET', '/');
    assert.equal(r.statusCode, 303);
    assert.equal(r.headers.location, '/login');
    r = await req('GET', '/login');
    assert.match(r.headers.location, /^https:\/\/login\.test\/oauth2\/authorize\?.*code_challenge=/);
    r = await req('POST', '/rx/delete', { id: 'x' });
    assert.equal(r.statusCode, 401);

    const good = auth.makeSession({ email: 'a@b.c' }, 's3cret');
    assert.equal((await req('GET', '/', null, { cookie: `session=${good}` })).statusCode, 200);
    const forged = auth.makeSession({ email: 'a@b.c' }, 'wrong');
    assert.equal((await req('GET', '/', null, { cookie: `session=${forged}` })).statusCode, 303);
    const cfg = await auth.getAuthConfig();
    assert.equal(auth.isAllowed(cfg, { email: 'a@b.c', groups: ['staff', 'iv-schedule'] }), true);
    assert.equal(auth.isAllowed(cfg, { email: 'a@b.c', groups: ['staff'] }), false);
    assert.equal(auth.isAllowed(cfg, { email: 'a@b.c', groups: [] }), false);
    const old = auth.makeSession({ email: 'a@b.c' }, 's3cret', Date.now() - 9 * 3600e3);
    assert.equal(auth.readSession(old, 's3cret'), null);
  } finally {
    process.env.AUTH_DISABLED = '1';
    delete process.env.AUTH_TEST_CONFIG;
  }
});

test('eCW sync upserts, keeps staff remarks, leaves manual records alone', async () => {
  const store = fileStore(path.join(dir, 'sync.json'));
  await store.put('rx', { id: 'manual-1', patientName: 'M', ivName: 'X', source: 'manual' });
  const p = { ecwId: '77', patientName: 'Pat', ivName: 'Mito Boost', prescribedDate: '2026-01-09', expDate: '2026-05-29', quantity: 10, used: 2, prescriber: 'Dr. Q' };
  const a = { ecwId: 'A1', date: '2026-03-02', time: '10:00', column: 1, patientName: 'Pat', ivName: 'Mito Boost' };
  await applySync(store, { prescriptions: [p], appointments: [a] });
  await store.put('rx', { ...(await store.get('rx', 'ecw-77')), remarks: 'call patient' });

  const res = await applySync(store, { prescriptions: [{ ...p, used: 3 }], appointments: [] });
  const saved = await store.get('rx', 'ecw-77');
  assert.equal(saved.used, 3);
  assert.equal(saved.remarks, 'call patient');
  assert.equal(res.rxUpserted, 1);
  assert.ok(await store.get('rx', 'manual-1'));
  assert.ok(await store.get('appt', 'ecw-A1')); // date not covered by second pull -> kept

  await applySync(store, { prescriptions: [], appointments: [{ ...a, ecwId: 'A2' }] });
  assert.ok(await store.get('rx', 'ecw-77'));              // not in this pull (patient not seen today) -> kept
  assert.equal(await store.get('appt', 'ecw-A1'), null);   // replaced on a covered date
});

test('sync records a clear status while eCW is not connected', async () => {
  const store = fileStore(path.join(dir, 'sync2.json'));
  await assert.rejects(runSync({ store, credentials: {} }), /not been saved/);
  const meta = await store.get('meta', 'lastSync');
  assert.equal(meta.ok, false);
  assert.equal(meta.notConfigured, true);
});
