import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-'));
process.env.DATA_FILE = path.join(dir, 'db.json');
process.env.AUTH_DISABLED = '1';
process.env.NOTES_DIR = dir;

const { handle } = await import('../src/web/app.mjs');
const { getStore, fileStore } = await import('../src/shared/store.mjs');
const { todayPT } = await import('../src/shared/logic.mjs');
const auth = await import('../src/web/auth.mjs');
const { SignInError } = await import('../src/web/cognito.mjs');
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

// A stand-in for the shared Helixona login: one staff member with an authenticator, one outsider.
function fakeBackend() {
  const calls = [];
  return {
    calls,
    async signIn(email, password) {
      calls.push(['signIn', email]);
      if (password !== 'right-password') throw new SignInError('invalid_credentials', 'Incorrect email or password.');
      if (email === 'new@helixona.test') return { challenge: 'new-password', session: 'S-NEW' };
      if (email === 'enroll@helixona.test') return { challenge: 'mfa-setup', session: 'S-SETUP', secret: 'ABCDEFGHIJKLMNOP' };
      return { challenge: 'mfa', session: 'S-MFA' };
    },
    async respond(email, session, challenge, { code, newPassword }) {
      calls.push(['respond', email, session, challenge]);
      if (challenge === 'new-password') return { challenge: 'mfa-setup', session: 'S-SETUP', secret: 'ABCDEFGHIJKLMNOP' };
      if (code !== '123456') throw new SignInError('invalid_code', 'The code is incorrect or has expired.');
      return { ok: true, user: { email, groups: email.startsWith('outsider') ? ['finance'] : ['staff'] } };
    },
    async groups(email) { return email.startsWith('outsider') ? ['finance'] : ['staff']; },
    async forgotPassword(email) { calls.push(['forgot', email]); },
    async resetPassword(email, code) { calls.push(['reset', email, code]); },
  };
}

test('sign-in uses the shared Helixona login: password, authenticator code, group check', async () => {
  process.env.AUTH_DISABLED = '0';
  const backend = fakeBackend();
  auth.setAuthConfigForTests({ sessionSecret: 's3cret', backend, allowedGroups: ['admin', 'staff', 'iv-schedule'] });
  try {
    let r = await req('GET', '/');
    assert.equal(r.statusCode, 303);
    assert.equal(r.headers.location, '/login');
    r = await req('GET', '/login');
    assert.equal(r.statusCode, 200);
    assert.match(r.body, /Work email/);
    assert.match(r.body, /IV Schedule/);
    assert.equal((await req('POST', '/rx/delete', { id: 'x' })).headers.location, '/login'); // not signed in
    assert.equal((await req('POST', '/login', { email: 'a@helixona.test', password: 'x' }, { origin: 'https://evil.example' })).statusCode, 403);

    r = await req('POST', '/login', { email: ' Staff@Helixona.test ', password: 'wrong' });
    assert.equal(r.statusCode, 401);
    assert.match(r.body, /Incorrect email or password/);
    assert.doesNotMatch(r.body, /wrong/); // the password is never echoed back

    r = await req('POST', '/login', { email: 'staff@helixona.test', password: 'right-password' });
    assert.match(r.body, /Authenticator code/);
    assert.match(r.body, /name="session" value="S-MFA"/);
    assert.equal(r.cookies, undefined); // not signed in until the code is checked

    r = await req('POST', '/login/challenge', { email: 'staff@helixona.test', session: 'S-MFA', challenge: 'mfa', code: '000000' });
    assert.equal(r.statusCode, 401);
    assert.match(r.body, /code is incorrect/);
    r = await req('POST', '/login/challenge', { email: 'staff@helixona.test', session: 'S-MFA', challenge: 'mfa', code: '123456' });
    assert.equal(r.statusCode, 303);
    assert.equal(r.headers.location, '/day');
    const session = r.cookies[0].split(';')[0];
    assert.match(r.cookies[0], /HttpOnly; Secure; SameSite=Lax/);
    assert.equal((await req('GET', '/', null, { cookie: session })).statusCode, 200);

    // The code is asked once per browser: next time the password is enough, for that person only.
    const remember = r.cookies[1].split(';')[0];
    assert.match(r.cookies[1], /^remember=.*HttpOnly; Secure/);
    const again = (email, password, c = remember) => req('POST', '/login', { email, password }, { cookie: c });
    r = await again('staff@helixona.test', 'right-password');
    assert.equal(r.headers.location, '/day');
    assert.equal(r.cookies.length, 1);
    assert.equal((await again('staff@helixona.test', 'wrong')).statusCode, 401);
    assert.match((await again('other@helixona.test', 'right-password')).body, /Authenticator code/);
    assert.match((await again('staff@helixona.test', 'right-password', 'remember=made-up')).body, /Authenticator code/);
    assert.equal(await auth.isRemembered(await getStore(), 'staff@helixona.test', remember.split('=')[1], Date.now() + 366 * 86400e3), false);

    // Right password and code, but not in a group that may open this system.
    r = await req('POST', '/login/challenge', { email: 'outsider@helixona.test', session: 'S-MFA', challenge: 'mfa', code: '123456' });
    assert.equal(r.statusCode, 403);
    assert.match(r.body, /No access to IV Schedule/);
    assert.equal(r.cookies, undefined);

    // First sign-in: temporary password -> new password -> authenticator enrollment.
    r = await req('POST', '/login', { email: 'new@helixona.test', password: 'right-password' });
    assert.match(r.body, /Choose a new password/);
    r = await req('POST', '/login/challenge', { email: 'new@helixona.test', session: 'S-NEW', challenge: 'new-password', newPassword: 'a', confirm: 'b' });
    assert.match(r.body, /passwords do not match/);
    r = await req('POST', '/login/challenge', { email: 'new@helixona.test', session: 'S-NEW', challenge: 'new-password', newPassword: 'Long-enough-1!', confirm: 'Long-enough-1!' });
    assert.match(r.body, /Set up your authenticator/);
    assert.match(r.body, /ABCD EFGH IJKL MNOP/);

    r = await req('POST', '/login/forgot', { email: 'staff@helixona.test' });
    assert.match(r.body, /Enter your code/);
    r = await req('POST', '/login/reset', { email: 'staff@helixona.test', code: '9', newPassword: 'Long-enough-1!', confirm: 'Long-enough-1!' });
    assert.match(r.body, /Password updated/);
    assert.deepEqual(backend.calls.at(-1), ['reset', 'staff@helixona.test', '9']);

    assert.match((await again('staff@helixona.test', 'right-password')).body, /Authenticator code/); // reset forgets browsers

    r = await req('GET', '/logout', null, { cookie: session });
    assert.equal(r.headers.location, '/login');
    assert.match(r.cookies[0], /^session=; .*Max-Age=0/);

    const forged = auth.makeSession({ email: 'a@b.c' }, 'wrong');
    assert.equal((await req('GET', '/', null, { cookie: `session=${forged}` })).statusCode, 303);
    const old = auth.makeSession({ email: 'a@b.c' }, 's3cret', Date.now() - 9 * 3600e3);
    assert.equal(auth.readSession(old, 's3cret'), null);
    for (const f of ['/login.css', '/brand/helixona-logo.png', '/fonts/playfair-display-400.woff2', '/fonts/inter.woff2', '/favicon-32.png', '/favicon.ico', '/apple-touch-icon.png']) {
      assert.equal((await req('GET', f)).statusCode, 200);
    }
  } finally {
    process.env.AUTH_DISABLED = '1';
    auth.setAuthConfigForTests(undefined);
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

test('per-column sync only replaces its own column, and saved eCW notes open as PDF', async () => {
  const store = fileStore(path.join(dir, 'cols.json'));
  const a = (ecwId, column) => ({ ecwId, date: '2026-03-02', time: '10:00', column, patientName: 'Pat', ivName: 'Mito Boost' });
  await applySync(store, { appointments: [a('A', 1), a('B', 2)] });
  await applySync(store, { appointments: [], covered: { date: '2026-03-02', columns: [1] } });
  assert.deepEqual((await store.list('appt')).map((x) => x.ecwId), ['B']);

  const { putNote } = await import('../src/shared/notes.mjs');
  await putNote('notes/x/2026-03-02.pdf', Buffer.from('%PDF-1.4 test'));
  const site = await getStore();
  await site.put('rx', { id: 'ecw-x', patientName: 'Pat', ivName: 'Mito Boost', prescribedDate: '2026-01-01', expDate: '2026-05-01', prescriber: '', notes: [{ key: 'notes/x/2026-03-02.pdf', date: '2026-03-02' }] });
  assert.match((await req('GET', '/')).body, /rx\/note\?id=ecw-x&amp;k=notes%2Fx%2F2026-03-02\.pdf"/);
  const r = await req('GET', '/rx/note?id=ecw-x&k=notes%2Fx%2F2026-03-02.pdf');
  assert.equal(r.headers['content-type'], 'application/pdf');
  assert.match(Buffer.from(r.body, 'base64').toString(), /^%PDF/);
  assert.match(Buffer.from((await req('GET', '/rx/note?id=ecw-x&n=0')).body, 'base64').toString(), /^%PDF/); // a link from a page opened earlier
  assert.equal((await req('GET', '/rx/note?id=ecw-x&n=5')).statusCode, 404);
  assert.equal((await req('GET', '/rx/note?id=nope')).statusCode, 404);
  // Only a note of that prescription is served, whatever key is asked for.
  await putNote('notes/other/2026-03-09.pdf', Buffer.from('%PDF-1.4 someone else'));
  assert.equal((await req('GET', '/rx/note?id=ecw-x&k=notes%2Fother%2F2026-03-09.pdf')).statusCode, 404);

  // One row that stands for several stored records (the doses given under one vitamin C prescription, and the
  // doctor's order) lists the notes of all of them, and every one of its links opens its own note.
  const dose = (id, ivName, date, more) => {
    const key = `notes/${id}/${date}.pdf`;
    return putNote(key, Buffer.from(`%PDF-1.4 note of ${id}`)).then(() => site.put('rx', { id, ecwId: id, source: 'ecw', nameFrom: '', patientName: 'Nora Notes', ivName,
      prescribedDate: '2026-02-01', expDate: '2026-06-21', quantity: 60, used: 0, usedUnknown: false, usedAsOf: '', prescriber: '', notes: [{ key, date, ...more?.note }], ...more?.rx }));
  };
  await dose('t-order', 'Flow 5-25', '2026-02-01', { note: { kind: 'fu' }, rx: { nameFrom: 'note', usedUnknown: true, visitCount: 3 } });
  await dose('t-5', 'Flow 5', '2026-02-03', { rx: { used: 1, usedAsOf: '2026-02-03' } });
  await dose('t-10', 'Flow 10', '2026-02-10', { rx: { used: 3, usedAsOf: '2026-02-10' } });
  const row = /<tr[^>]*>(?:(?!<\/tr>)[\s\S])*Nora Notes(?:(?!<\/tr>)[\s\S])*<\/tr>/.exec((await req('GET', '/')).body)[0];
  // Each note is shown as a file: its name opens the PDF in a new tab, the arrow beside it downloads the same PDF.
  const all = [...row.matchAll(/href="(\/rx\/note\?[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const links = all.filter((h) => !h.endsWith('&dl=1'));
  assert.deepEqual(all.filter((h) => h.endsWith('&dl=1')), links.map((h) => `${h}&dl=1`));
  assert.equal(links.length, 3);
  assert.match(row, /<span class="file"><a class="open"[^>]*target="_blank"[^>]*><svg class="pdf"[^>]*><use href="#pdf-file"\/><\/svg><span>F\/U note 2\/1\/2026/);
  assert.match(row, /IV note 2\/3\/2026[\s\S]*IV note 2\/10\/2026/);
  assert.match((await req('GET', links[0])).headers['content-disposition'], /^inline; filename="ecw-note-\d{4}-\d\d-\d\d\.pdf"$/);
  const saved = await req('GET', `${links[0]}&dl=1`);
  assert.match(saved.headers['content-disposition'], /^attachment; filename="ecw-note-/);
  assert.match(Buffer.from(saved.body, 'base64').toString(), /^%PDF-1.4 note of t-/);
  const opened = [];
  for (const href of links) opened.push(Buffer.from((await req('GET', href)).body, 'base64').toString());
  assert.deepEqual(opened.sort(), ['%PDF-1.4 note of t-10', '%PDF-1.4 note of t-5', '%PDF-1.4 note of t-order']);
  // The same on the Daily schedule, whose card links the note of the prescription the visit is checked against.
  await site.put('appt', { id: 'tt', date: '2026-02-12', time: '09:00', column: 1, patientName: 'Nora Notes', ivName: 'Flow 10', notes: '', status: 'scheduled', source: 'manual' });
  const card = /href="(\/rx\/note\?[^"]+)"/.exec((await req('GET', '/day?date=2026-02-12')).body)[1].replace(/&amp;/g, '&');
  assert.match(Buffer.from((await req('GET', card)).body, 'base64').toString(), /^%PDF-1.4 note of t-/);
  // A link by position from a page opened before this change now finds the note too.
  assert.match(Buffer.from((await req('GET', '/rx/note?id=t-order&n=2')).body, 'base64').toString(), /^%PDF-1.4 note of t-/);
});

test('the page status combines the three column runs', async () => {
  const { combineSyncs } = await import('../src/shared/logic.mjs');
  const m = (id, at, ok = true, unreadPatients = 0) => ({ id, at, ok, result: { unreadPatients }, error: ok ? undefined : 'x' });
  assert.equal(combineSyncs([]), null);
  const c = combineSyncs([m('lastSync', '1'), m('lastSync-1', '3', true, 1), m('lastSync-2', '2', true, 2), m('lastSync-3', '4')]);
  assert.deepEqual([c.at, c.ok, c.result.unreadPatients], ['2', true, 3]);
  assert.match(combineSyncs([m('lastSync-1', '3'), m('lastSync-2', '3', false)]).error, /IV 2/);
  assert.equal(combineSyncs([m('lastSync', '9'), m('lastSync-1', '3')]).at, '9');
});

test('treatment log: rows come from the schedule, each box saves by itself, nothing typed is lost', async () => {
  const store = await getStore();
  const date = '2031-05-06';
  for (const [id, column, time] of [['l1', 2, '08:00'], ['l2', 1, '09:00'], ['l3', 1, '08:30']]) {
    await store.put('appt', { id, date, column, time, patientName: `Log ${id}`, ivName: 'Flow 25', status: 'scheduled' });
  }
  const save = (id, field, value) => req('POST', '/log/save', { id, field, value });
  assert.equal((await save('l1', 'ivStart', '08:05')).statusCode, 200);
  await Promise.all([save('l1', 'vitals', '<120/80>'), save('l1', 'ivInitials', ' Pat Sample, RN ')]); // different boxes do not overwrite each other
  assert.equal((await save('l1', 'ivStart', '25:99')).statusCode, 400);
  for (const fixed of ['id', 'patientName', 'time']) assert.equal((await save('l1', fixed, 'x')).statusCode, 400); // from eCW, not editable
  assert.equal((await save('nobody', 'notes', 'x')).statusCode, 404);
  let r = await req('GET', `/log?date=${date}`);
  assert.match(r.headers['content-security-policy'], /connect-src 'self'/); // or the browser blocks saving
  assert.match(r.body, /&lt;120\/80&gt;/);
  assert.deepEqual([...r.body.matchAll(/data-row="(\w+)"/g)].map((m) => m[1]), ['l3', 'l2', 'l1']); // IV 1 by time, then IV 2
  const values = async () => JSON.parse((await req('GET', `/log/values?date=${date}`)).body).rows;
  assert.deepEqual([(await values()).l1.ivStart, (await values()).l1.ivInitials], ['08:05', 'Pat Sample, RN']);
  await store.put('meta', { id: 'staff', names: ['Lee Demo, RN'] });
  r = await req('GET', `/log?date=${date}`); // the saved staff list, plus names entered by hand, in every row's dropdown
  assert.match(r.body, /<option>Lee Demo, RN<\/option><option>Pat Sample, RN<\/option>/);
  // The IV can be changed to one the patient has a valid prescription for, but never left blank.
  assert.equal((await save('l1', 'visitType', ' ')).statusCode, 400);
  assert.equal((await values()).l1.light.level, 'red');
  await store.put('rx', { id: 'lrx', patientName: 'Log l1', ivName: 'Chelation', prescribedDate: '2031-04-01', expDate: '2031-08-01', quantity: 20, used: 2 });
  await store.put('rx', { id: 'lold', patientName: 'Log l1', ivName: 'MegaC', prescribedDate: '2030-04-01', expDate: '2030-08-01', quantity: 20, used: 2 });
  r = await req('GET', `/log?date=${date}`);
  assert.match(r.body, /<option selected>Flow 25<\/option><optgroup label="Valid prescriptions"><option>Chelation<\/option><\/optgroup>/);
  const changed = JSON.parse((await save('l1', 'visitType', 'Chelation')).body);
  assert.equal(changed.light.level, 'green');
  assert.match(changed.light.html, /Yes[\s\S]*eCW says Flow 25/);
  assert.match((await req('GET', `/day?date=${date}`)).body, /Chelation <span class="muted small">\(eCW: Flow 25\)/);
  await req('POST', '/appt/given', { id: 'l1' }); // counted against the IV that was really given
  assert.equal((await store.get('rx', 'lrx')).used, 3);
  assert.equal((await store.get('appt', 'l1')).ivName, 'Flow 25'); // what eCW says is kept
  // Someone can be added from the log itself, and it comes back to the log.
  const add = { from: 'log', date, time: '10:15', column: '3', patientName: 'Walk In', ivName: 'Mito Boost' };
  const bad = await req('POST', '/appt', { ...add, patientName: '' });
  assert.equal(bad.statusCode, 400);
  assert.match(bad.body, /<table class="log"[\s\S]*value="Mito Boost"/);
  const added = await req('POST', '/appt', add);
  assert.equal(added.headers.location, `/log?date=${date}`);
  assert.match((await req('GET', `/log?date=${date}`)).body, /<td class="patient">Walk In</);
  await store.remove('appt', 'l1'); // e.g. moved in eCW after the entries were made
  r = await req('GET', `/log?date=${date}`);
  assert.match(r.body, /No longer on the schedule[\s\S]*data-row="l1"/);
  assert.equal((await save('l1', 'notes', 'still editable')).statusCode, 200);
});

test('treatment log: the rest of the eCW note is kept under each row and checked', async () => {
  const store = await getStore();
  const date = '2031-06-07';
  await store.put('appt', { id: 'n1', date, column: 1, time: '08:00', patientName: 'Note One', ivName: 'Mito Boost', status: 'scheduled' });
  await store.put('appt', { id: 'n2', date, column: 1, time: '09:00', patientName: 'Note Two', ivName: 'MastC', status: 'scheduled' });
  const save = (field, value) => req('POST', '/log/save', { id: 'n1', field, value });
  const good = { hr: '75', rr: '18', temp: '98.9', o2: '99', portFlushed: 'Yes', ivStop: '10:00', glutStop: '10:20', pushMethylB12: '08:02', pushMagSulfate: '08:10', rocephinDose: '1 gram', zofran2: '09:00', oxygenStart: '08:30', mastToradolStop: '09:15' };
  for (const [k, v] of Object.entries(good)) assert.equal((await save(k, v)).statusCode, 200, k);
  for (const [k, v] of [['hr', '750'], ['temp', '37'], ['o2', 'ok'], ['rr', '1/2'], ['portFlushed', 'maybe'], ['rocephinDose', '3 grams'], ['pushMethylB12', '8:2']]) {
    const r = await save(k, v);
    assert.equal(r.statusCode, 400, k);
  }
  assert.equal(JSON.parse((await save('hr', '750')).body).error, 'Heart rate (/min): Enter a number from 20 to 250.');
  const { n1 } = JSON.parse((await req('GET', `/log/values?date=${date}`)).body).rows;
  for (const [k, v] of Object.entries(good)) assert.equal(n1[k], v);
  assert.equal((await save('hr', '')).statusCode, 200); // a mistake can be taken out
  const { body } = await req('GET', `/log?date=${date}`);
  const keys = (html) => [...html.matchAll(/data-log="(\w+)"/g)].map((m) => m[1]);
  const [first, second] = body.split('data-row="').slice(1);
  assert.equal(new Set(keys(first)).size, keys(first).length); // no box twice in a row
  assert.deepEqual(keys(first), keys(second));
  assert.match(first, /<tr class="more no-print" id="more-n1" data-of="n1" hidden>/); // folded until asked for
  assert.match(second, /<details class="g-glut" open>/); // a mast cell IV shows its medicines
});

test('treatment log: "Send to eCW" checks the row, starts the robot once and shows how it went', async () => {
  const { setRobotForTests } = await import('../src/web/app.mjs');
  const { runWrite } = await import('../src/sync/index.mjs');
  const store = await getStore();
  const date = '2031-07-08';
  const filled = { vitals: '124/75', hr: '75', rr: '18', temp: '98.9', o2: '99', ivLocation: 'L forearm', ivStart: '08:00', ivStop: '10:00', ivInitials: 'Lee Demo RN', nadMg: '250', pushMethylB12: '08:02' };
  const visit = async (id, patientName, fill = true) => {
    await store.put('appt', { id, date, column: 1, time: '08:00', patientName, ivName: 'Mito Boost', status: 'scheduled' });
    await store.put('rx', { id: `rx-${id}`, patientName, ivName: 'Mito Boost', prescribedDate: '2031-05-01', expDate: '2031-10-01', quantity: 20, used: 2, prescriber: 'Sample, Sam', diagnoses: [{ code: 'E88.40', name: 'Mito' }] });
    if (fill) for (const [field, value] of Object.entries(filled)) await req('POST', '/log/save', { id, field, value });
  };
  const send = async (id) => { const r = await req('POST', '/log/send', { id }); return { status: r.statusCode, ...JSON.parse(r.body) }; };
  const note = async (id) => JSON.parse((await req('GET', `/log/values?date=${date}`)).body).rows[id].note;
  const started = [];
  setRobotForTests(async (payload) => { started.push(payload); });
  const robot = (write, event = started.at(-1).write) => runWrite(event, { store, write, credentials: {}, today: date });

  await visit('s1', 'Test, Sam', false);
  await visit('s2', 'Real, Rita');
  // Only eCW's test patients can be sent for now: no button for anyone else, and the site refuses.
  const rowsOf = async () => Object.fromEntries((await req('GET', `/log?date=${date}`)).body.split('data-row="').slice(1).map((h) => [h.slice(0, h.indexOf('"')), h]));
  const { s1: sam, s2: rita } = await rowsOf();
  assert.match(sam, /<button type="button" class="primary" data-send>Send to eCW<\/button>/);
  new Function((await req('GET', '/app.js')).body); // the page's script must at least parse, or no box saves
  assert.doesNotMatch(rita, /data-send/);
  assert.equal((await send('s2')).status, 403);
  assert.equal((await send('nobody')).status, 404);
  // What is missing is said at once, and the robot is not started.
  let r = await send('s1');
  assert.equal(r.status, 400);
  assert.ok(r.problems.includes('Heart rate is missing.') && r.problems.includes('NAD mg is missing.'));
  assert.equal(started.length, 0);

  for (const [field, value] of Object.entries(filled)) await req('POST', '/log/save', { id: 's1', field, value });
  r = await send('s1');
  assert.equal(r.status, 200);
  assert.match(r.note.html, /Sending to eCW/);
  assert.deepEqual(Object.keys(started[0].write), ['id', 'token']); // nothing about the patient leaves in the request
  assert.equal((await send('s1')).status, 409); // not twice
  // The robot acts only on the request the site recorded, and only once.
  const writes = [];
  const write = async ({ plan, realPatients }) => { writes.push([plan.patientName, plan.primary, plan.diagnoses.length, realPatients]); return { form: 'IV Infusion - OVC/ONVC', cptCodes: 9 }; };
  assert.deepEqual(await robot(write, { id: 's1', token: 'made-up' }), { ok: false, skipped: true });
  assert.deepEqual(await robot(write), { ok: true });
  assert.deepEqual(await robot(write), { ok: false, skipped: true }); // the same event delivered again
  assert.deepEqual(writes, [['Test, Sam', 'Mito Boost', 1, false]]);
  assert.match((await note('s1')).html, /class="ecw-sent">In eCW since .*, sent by .*\. Review it there and lock it\./);
  assert.equal((await note('s1')).canSend, false);
  assert.equal((await send('s1')).status, 409);
  assert.match((await rowsOf()).s1, /data-send hidden/);
  assert.equal((await store.get('log', 's1')).ecwNote.token, undefined); // spent

  // Stopped before anything was saved: said in red, and it can be sent again.
  const stop = (message, saved) => async () => { throw Object.assign(new Error(message), { name: 'NoteStop', safe: true, saved }); };
  await visit('s3', 'Test, Tess');
  await send('s3');
  assert.deepEqual(await robot(stop('The eCW form has no "LFA" for IV site.', false)), { ok: false, saved: false });
  assert.match((await note('s3')).html, /class="reason red">NOT sent\. The eCW form has no &quot;LFA&quot; for IV site\./);
  assert.equal((await send('s3')).status, 200);
  // Stopped part-way: a person must look in eCW, and it is not sent again.
  assert.deepEqual(await robot(stop('The IV form is saved: add the vitals in eCW by hand.', true)), { ok: false, saved: true });
  assert.match((await note('s3')).html, /class="reason red">The IV form is saved: add the vitals in eCW by hand\./);
  assert.equal((await send('s3')).status, 409);
  // What a broken step says is never shown; the row changed since it was asked for is checked again.
  await visit('s4', 'Test, Tom');
  await send('s4');
  assert.deepEqual(await robot(async () => { throw new Error('locator.click: <td>Tom, Test 01/02/1990</td> intercepts'); }), { ok: false, saved: false });
  assert.match((await note('s4')).html, /NOT sent\. The robot could not get into eCW\. Nothing was written\./);
  await send('s4');
  await req('POST', '/log/save', { id: 's4', field: 'hr', value: '' });
  assert.deepEqual(await robot(write), { ok: false, saved: false });
  assert.match((await note('s4')).html, /NOT sent\. Heart rate is missing\./);
  assert.equal(writes.length, 1);
  // The robot cannot be started: said, and nothing stays "sending".
  setRobotForTests(async () => { throw new Error('no'); });
  await req('POST', '/log/save', { id: 's4', field: 'hr', value: '70' });
  r = await send('s4');
  assert.equal(r.status, 502);
  assert.match((await note('s4')).html, /NOT sent\. The robot could not be started/);
  // A run that never answers can be sent again after 20 minutes, with a warning to look first.
  setRobotForTests(async () => {});
  await send('s4');
  const { noteState } = await import('../src/shared/ecw-note.mjs');
  const asked = (await store.get('log', 's4')).ecwNote;
  assert.deepEqual([noteState(asked).kind, noteState(asked, Date.now() + 21 * 60e3).canSend], ['busy', true]);
  assert.match(noteState(asked, Date.now() + 21 * 60e3).text, /did not answer\. Look at the note in eCW/);
});

test('prescriptions page: a titrate is one row, and a prescription that was renewed says so instead of "Expired"', async () => {
  const { addDays, fmtDate } = await import('../src/shared/logic.mjs');
  const store = await getStore();
  const day = (n) => addDays(today, n);
  const rx = (id, ivName, more = {}) => store.put('rx', { id, patientName: 'Tess Titrate', ivName, prescribedDate: day(-140), expDate: day(-4), quantity: 60, used: 0, usedUnknown: false, usedAsOf: '', usedSince: 0, visitCount: 0,
    prescriber: 'Sam Sample, MD', remarks: '', source: 'ecw', ecwId: id, nameFrom: '', notes: [], ...more });
  await rx('t5', 'Flow 5', { used: 2, usedAsOf: day(-130) });
  await rx('t25', 'Flow 25', { used: 17, usedAsOf: day(-40) });
  await rx('torder', 'Flow 5-25', { usedUnknown: true, visitCount: 16, nameFrom: 'note' });
  await rx('tmega', 'MegaC', { prescribedDate: day(-45), expDate: day(95), usedUnknown: true, visitCount: 3, nameFrom: 'contents' }); // written since, as a Mega C titrate
  await rx('lapsed', 'Mito Boost', { patientName: 'Lena Lapsed', used: 5, usedAsOf: day(-30) });
  const rowsOf = async (who) => (await req('GET', '/')).body.split('<tr data-search="').slice(1).filter((r) => r.startsWith(who));
  let tess = await rowsOf('tess titrate');
  assert.equal(tess.length, 2); // not four
  const [flow, mega] = tess[0].includes('Flow 5-25') ? tess : [tess[1], tess[0]];
  assert.match(flow, /<span>Flow 5-25 <span class="muted small">titrate, 5 g to 25 g; given so far: 5, 25 g<\/span>/);
  assert.match(flow, new RegExp(`data-status="renewed"[^]*17 of 60[^]*<span class="tag renewed">Renewed ${fmtDate(day(-45)).replaceAll('/', '\\/')}</span>`));
  assert.doesNotMatch(flow, /class="num exp expired"/); // the end date is not in red
  assert.match(flow, /rx\/edit\?id=torder/);            // the doctor's order is the record kept
  assert.match(mega, /data-status="active"[^]*<span>MegaC <span class="muted small">titrate, 25 g to 100 g · name blank in the order; taken from its contents<\/span>[^]*3 of 60/);
  // Nobody renewed this one: it stays "Expired", in red, and the status filter tells the two apart.
  const [lapsed] = await rowsOf('lena lapsed');
  assert.match(lapsed, /data-status="expired"[^]*class="num exp expired"[^]*<span class="tag expired">Expired<\/span>/);
  const page = (await req('GET', '/')).body;
  assert.match(page, /<option value="expired">Expired<\/option><option value="renewed">Renewed<\/option>/);
  assert.doesNotMatch(page, /Expired, not renewed/);

  // A Flow 25 visit is given under the Mega C titrate, and counted there.
  await store.put('appt', { id: 'tv', date: today, time: '09:00', column: 1, patientName: 'Tess Titrate', ivName: 'Flow 25', status: 'scheduled' });
  const card = async () => (await req('GET', `/day?date=${today}`)).body.split('<div class="appt').find((c) => c.includes('Tess Titrate'));
  assert.match(await card(), /is-green[^]*Flow 25 · IV 4 of 60[^]*Rx MegaC /);
  await req('POST', '/appt/given', { id: 'tv' });
  assert.equal((await store.get('rx', 'tmega')).used, 1);
  assert.match((await rowsOf('tess titrate')).find((r) => r.includes('MegaC')), /4 of 60/);
  // A lower dose, while the Flow titrate was current, goes on the one prescription: the kept record carries the count.
  await store.put('appt', { id: 'tw', date: day(-10), time: '09:00', column: 1, patientName: 'Tess Titrate', ivName: 'Flow 10', status: 'scheduled' });
  await req('POST', '/appt/given', { id: 'tw' });
  assert.deepEqual([(await store.get('appt', 'tw')).countedRxId, (await store.get('rx', 'torder')).used, (await store.get('rx', 't25')).used], ['torder', 2, 17]);
  assert.match((await rowsOf('tess titrate')).find((r) => r.includes('Flow 5-25')), /18 of 60/);
  await req('POST', '/appt/ungiven', { id: 'tw' });
  assert.match((await rowsOf('tess titrate')).find((r) => r.includes('Flow 5-25')), /17 of 60/);
});
