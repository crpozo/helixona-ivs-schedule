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

test('the style sheet is sent with every length times the scale, hairlines and screen sizes as written', async () => {
  const { drawn } = await import('../src/web/assets.mjs');
  assert.equal(drawn('a{font:16px/1.5 x;margin:-6px 0 18px;border:1px solid}'), 'a{font:calc(16px*var(--z))/1.5 x;margin:calc(-6px*var(--z)) 0 calc(18px*var(--z));border:1px solid}');
  assert.equal(drawn('@media screen and (max-width:860px){b{height:calc(100vh - 205px);padding:0px .5px}}'), '@media screen and (max-width:860px){b{height:calc(100vh - calc(205px*var(--z)));padding:0px calc(.5px*var(--z))}}');
  const css = (await req('GET', '/app.css')).body;
  assert.match(css, /:root\{--z:1\}\n@media screen and \(min-width:861px\)\{:root\{--z:\.875\}\}/); // smaller on a computer screen; full size on a phone and on paper
  assert.doesNotMatch(css, /zoom:/);
});

test('posts from another site are refused', async () => {
  const r = await req('POST', '/rx/delete', { id: 'x' }, { origin: 'https://evil.example' });
  assert.equal(r.statusCode, 403);
});

test('under its own address, the site takes forms sent from that address, and from no other', async () => {
  process.env.SITE_DOMAIN = 'iv.clinic.example';
  try {
    assert.equal((await req('POST', '/rx', { patientName: '', ivName: 'X' }, { origin: 'https://iv.clinic.example' })).statusCode, 400);
    assert.equal((await req('POST', '/rx', { patientName: '', ivName: 'X' })).statusCode, 400);
    assert.equal((await req('POST', '/rx/delete', { id: 'x' }, { origin: 'https://evil.example' })).statusCode, 403);
  } finally { delete process.env.SITE_DOMAIN; }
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
  // doctor's order) has the notes of all of them. With the order's file there, the IV notes are not listed: an IV
  // note is not where a prescription is written, and its start date is sometimes left as it was after a renewal.
  const dose = (id, ivName, date, more) => {
    const key = `notes/${id}/${date}.pdf`;
    return putNote(key, Buffer.from(`%PDF-1.4 note of ${id}`)).then(() => site.put('rx', { id, ecwId: id, source: 'ecw', nameFrom: '', patientName: 'Nora Notes', ivName,
      prescribedDate: '2026-02-01', expDate: '2026-06-21', quantity: 60, used: 0, usedUnknown: false, usedAsOf: '', prescriber: '', notes: [{ key, date, ...more?.note }], ...more?.rx }));
  };
  await dose('t-order', 'Flow 5-25', '2026-02-01', { note: { kind: 'fu' }, rx: { nameFrom: 'note', usedUnknown: true, visitCount: 3 } });
  await dose('t-5', 'Flow 5', '2026-02-03', { rx: { used: 1, usedAsOf: '2026-02-03' } });
  await dose('t-10', 'Flow 10', '2026-02-10', { rx: { used: 3, usedAsOf: '2026-02-10' } });
  const row = /<tr[^>]*>(?:(?!<\/tr>)[\s\S])*Nora Notes(?:(?!<\/tr>)[\s\S])*<\/tr>/.exec((await req('GET', '/')).body)[0];
  // Each note is shown as a file with the "open" sign: one link that opens the PDF in a new tab (the browser's viewer saves it from there).
  const links = [...row.matchAll(/href="(\/rx\/note\?[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  assert.equal(links.length, 1);
  assert.equal(links.some((h) => h.includes('dl=')), false);
  assert.match(row, /<a class="file" href="[^"]+" target="_blank" rel="noopener" title="Open the F\/U note 2\/1\/2026 from eCW \(PDF\) in a new tab\. It can be downloaded from there\."><svg class="pdf"[^>]*><use href="#pdf-file"\/><\/svg><span><span class="wide">F\/U 2\/1\/2026<\/span><span class="narrow">F\/U 2\/1\/26<\/span><span class="sr"> \(PDF, opens in a new tab\)<\/span><\/span><svg class="go"[^>]*><use href="#open-new"\/><\/svg><\/a>/);
  assert.doesNotMatch(row, />IV 2\/|from IV notes only/);
  assert.match((await req('GET', '/')).body, /<symbol id="open-new" /);
  assert.match((await req('GET', links[0])).headers['content-disposition'], /^inline; filename="ecw-note-\d{4}-\d\d-\d\d\.pdf"$/);
  const saved = await req('GET', `${links[0]}&dl=1`); // still answered, for a link kept from before
  assert.match(saved.headers['content-disposition'], /^attachment; filename="ecw-note-/);
  assert.match(Buffer.from(saved.body, 'base64').toString(), /^%PDF-1.4 note of t-/);
  const opened = [];
  for (const href of links) opened.push(Buffer.from((await req('GET', href)).body, 'base64').toString());
  assert.deepEqual(opened.sort(), ['%PDF-1.4 note of t-order']);
  // The IV notes are still the row's: a link to one, kept from before, opens it.
  assert.match(Buffer.from((await req('GET', '/rx/note?id=t-order&k=notes%2Ft-10%2F2026-02-10.pdf')).body, 'base64').toString(), /^%PDF-1.4 note of t-10/);

  // When IV notes are all there is, they are listed, as IV notes (the one of the first day too), and the row says so.
  const iv = (id, patientName, more = {}) => {
    const notes = [{ key: `notes/${id}/2026-03-02-rx.pdf`, date: '2026-03-02', kind: 'rx' }, { key: `notes/${id}/2026-04-20.pdf`, date: '2026-04-20' }];
    return Promise.all(notes.map((n) => putNote(n.key, Buffer.from(`%PDF-1.4 note of ${id}`)))).then(() => site.put('rx', { id, ecwId: id, source: 'ecw', nameFrom: '', patientName, ivName: 'Mito Boost',
      prescribedDate: '2026-03-02', expDate: '2026-07-20', quantity: 20, used: 4, usedUnknown: false, usedAsOf: '2026-04-20', prescriber: '', notes, ...more }));
  };
  await iv('t-iv', 'Ivy Only');
  await iv('t-prn', 'Pru Needed', { asNeeded: true });
  const listed = (await req('GET', '/')).body;
  const rowOf = (name) => new RegExp(`<tr[^>]*>(?:(?!<\\/tr>)[\\s\\S])*${name}(?:(?!<\\/tr>)[\\s\\S])*<\\/tr>`).exec(listed)[0];
  const labels = (r) => [...r.matchAll(/<span class="wide">([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(labels(rowOf('Ivy Only')), ['IV 3/2/2026', 'IV 4/20/2026']);
  assert.match(rowOf('Ivy Only'), /title="No order from the provider was found for this prescription\.[^"]*">from IV notes only<\/span>/);
  // A prescription given as needed is renewed in the IV visit itself: its IV notes are its source, the "Rx" one first.
  assert.deepEqual(labels(rowOf('Pru Needed')), ['Rx 3/2/2026', 'IV 4/20/2026']);
  assert.doesNotMatch(rowOf('Pru Needed'), /from IV notes only/);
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
  // With another IV, the pushes and piggybacks that go without saying are that IV's (none known for this one).
  assert.deepEqual(changed.usual, { from: 'recipe', pushes: '', piggybacks: '', addOns: '' });
  assert.deepEqual(JSON.parse((await save('l2', 'visitType', 'Mito Boost')).body).usual, { from: 'recipe', pushes: 'Methylcobalamin, Pyridoxine, Leucovorin', piggybacks: 'Magnesium Sulfate, Levocarnitine', addOns: '' });
  // Notes that list what was given say it instead (as staff wrote them before the boxes of ticks); other notes do not.
  assert.deepEqual(JSON.parse((await save('l2', 'pushNotes', 'B12, Bcomp')).body).usual, { from: 'notes', pushes: 'Methylcobalamin, B Complex 100', piggybacks: 'None', addOns: '' });
  assert.deepEqual(JSON.parse((await save('l2', 'pushNotes', 'Zofran, Mag, Carni, Vit12, Pyro')).body).usual, { from: 'notes', pushes: 'Methylcobalamin, Pyridoxine', piggybacks: 'Magnesium Sulfate, Levocarnitine', addOns: 'Zofran 4 mg' });
  assert.deepEqual(JSON.parse((await save('l2', 'pushNotes', 'refused B complex')).body).usual.from, 'recipe');
  assert.equal((await save('l2', 'pushNotes', '')).statusCode, 200);
  assert.equal((await save('l2', 'visitType', 'Flow 25')).statusCode, 200);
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
  r = await req('GET', `/log?date=${date}`);
  assert.match(r.body, /<td class="patient"><button type="button" class="pt" data-open title="[^"]+">Walk In<\/button>/); // the name opens that patient alone
  // Every IV on the schedule can be chosen as the visit's type, not only those with a valid prescription.
  assert.match(r.body.split('data-row="l3"')[1].split('</tr>')[0], /<optgroup label="All IVs">(?:<option>[^<]+<\/option>)*<option>Mito Boost<\/option>(?:<option>[^<]+<\/option>)*<\/optgroup><option value="__other">Other…<\/option>/);
  // A no-show or cancelled visit leaves the list for a place of its own at the end, keeps what was typed, and can be put back.
  assert.equal((await req('POST', '/log/noshow', { id: 'nobody', on: '1' })).statusCode, 404);
  assert.equal((await req('POST', '/log/noshow', { id: 'l3', on: '1' })).statusCode, 200);
  r = await req('GET', `/log?date=${date}`);
  assert.doesNotMatch(r.body, /data-row="l3"/);
  assert.match(r.body, /<tbody class="away no-print"><tr class="sec"><th colspan="\d+"><span>No-show or cancelled<\/span><\/th><\/tr><tr data-gone="l3">[^]*?Log l3[^]*?marked \d+\/\d+\/\d{4} by local-dev<\/span> <button type="button" class="link small" data-noshow="0">Put back<\/button>/);
  assert.deepEqual([...r.body.matchAll(/<td class="n">(\d*)<\/td>/g)].map((m) => m[1]).filter(Boolean), ['1', '2', '3']); // the others are numbered without it
  assert.equal((await req('POST', '/log/noshow', { id: 'l3', on: '0' })).statusCode, 200);
  assert.match((await req('GET', `/log?date=${date}`)).body, /data-row="l3"/);
  await store.remove('appt', 'l1'); // e.g. moved in eCW after the entries were made
  r = await req('GET', `/log?date=${date}`);
  assert.match(r.body, /No longer on the schedule[\s\S]*data-row="l1"/);
  assert.equal((await save('l1', 'notes', 'still editable')).statusCode, 200);
});

test('treatment log: each open page says which box it is in and hears where the others are, and that something was saved', async () => {
  const store = await getStore();
  const date = '2031-06-02';
  await store.put('appt', { id: 'h1', date, column: 1, time: '08:00', patientName: 'Here One', ivName: 'Flow 25', status: 'scheduled' });
  const here = async (fields) => { const r = await req('POST', '/log/here', { date, ...fields }); return { status: r.statusCode, ...JSON.parse(r.body) }; };
  // Alone on the day: nobody else, and the place is kept under an id that does not say who it is.
  let r = await here({ row: 'h1', field: 'vitals' });
  assert.deepEqual([r.status, r.others, r.v], [200, [], '']);
  const mine = (await store.list('here')).find((x) => x.by === 'local-dev');
  assert.deepEqual([mine.date, mine.row, mine.field, mine.color, mine.gone, /^[0-9a-f]{24}$/.test(mine.id)], [date, 'h1', 'vitals', 0, false, true]);
  // Someone else on the same day shows with a name and a colour; someone on another day, or long gone, does not.
  const at = new Date().toISOString();
  await store.put('here', { id: 'k', by: 'dana@example.org', date, row: 'h1', field: 'ivStart', color: 0, at });
  await store.put('here', { id: 'n', by: 'pat@example.org', date: '2031-06-01', row: 'x', field: 'notes', color: 1, at });
  await store.put('here', { id: 'o', by: 'old@example.org', date, row: 'h1', field: 'notes', color: 2, at: new Date(Date.now() - 60_000).toISOString() });
  r = await here({ row: 'h1', field: 'vitals' });
  assert.deepEqual(r.others, [{ name: 'dana', color: '#1a73e8', row: 'h1', field: 'ivStart' }]);
  assert.equal((await store.list('here')).find((x) => x.by === 'local-dev').color, 1); // hers was taken: another one
  // A box that does not exist is no place; a missing day is refused.
  await here({ row: 'h1', field: 'patientName<script>' });
  assert.equal((await store.list('here')).find((x) => x.by === 'local-dev').field, '');
  assert.equal((await req('POST', '/log/here', { row: 'h1' })).statusCode, 400);
  // A save on that day moves its mark, so the other pages show it at once; another day's mark stays.
  assert.equal((await here({})).v, '');
  await req('POST', '/log/save', { id: 'h1', field: 'vitals', value: '118/76' });
  const v1 = (await here({})).v;
  assert.match(v1, / h1 vitals$/);
  await req('POST', '/log/save', { id: 'h1', field: 'nadMg', value: '100' });
  assert.notEqual((await here({})).v, v1);
  assert.equal(JSON.parse((await req('POST', '/log/here', { date: '2031-06-01' })).body).v, '');
  // Leaving is said, and kept.
  await here({ gone: '1' });
  assert.equal((await store.list('here')).find((x) => x.by === 'local-dev').gone, true);
  assert.match((await req('GET', `/log?date=${date}`)).body, /<span id="log-people" class="people no-print" aria-label="Who else has this day open"><\/span>/);
});

test('treatment log: the rest of the eCW note is kept under each row and checked', async () => {
  const store = await getStore();
  const date = '2031-06-07';
  await store.put('appt', { id: 'n1', date, column: 1, time: '08:00', patientName: 'Note One', ivName: 'Mito Boost', status: 'scheduled' });
  await store.put('appt', { id: 'n2', date, column: 1, time: '09:00', patientName: 'Note Two', ivName: 'MastC', status: 'scheduled' });
  const save = (field, value) => req('POST', '/log/save', { id: 'n1', field, value });
  const good = { hr: '75', rr: '18', temp: '98.9', o2: '99', portFlushed: 'Yes', ivStop: '10:00', glutStop: '10:20', pushes: 'Methylcobalamin, Thiamine', piggybacks: 'Magnesium Sulfate', addOns: 'Zofran 4 mg, Rocephin', rocephinDose: '1 gram', rocephinTime: '07:50',
    bag: 'Normal Saline 1000 mL', nadMg: '500', glutGrams: '3.0', oxygenStart: '08:30', mastToradolStop: '09:15' };
  for (const [k, v] of Object.entries(good)) assert.equal((await save(k, v)).statusCode, 200, k);
  // Out of range, not on the list, not in the list's wording, twice the same, or sterile water (which is never recorded).
  for (const [k, v] of [['hr', '750'], ['temp', '37'], ['o2', 'ok'], ['rr', '1/2'], ['portFlushed', 'maybe'], ['rocephinDose', '3 grams'], ['rocephinTime', '8:2'], ['pushes', 'Zofran 4 mg'], ['pushes', 'Thiamine, Thiamine'], ['pushes', 'Magnesium Sulfate'], ['piggybacks', 'Methylcobalamin'],
    ['addOns', 'Rocephin 1g'], ['bag', 'Sterile Water 500 mL'], ['pushMethylB12', '08:02']]) {
    const r = await save(k, v);
    assert.equal(r.statusCode, 400, `${k} ${v}`);
  }
  assert.equal(JSON.parse((await save('hr', '750')).body).error, 'HR: Enter a number from 20 to 250.');
  assert.equal((await save('pushes', 'None')).statusCode, 200); // none was given
  assert.equal((await save('pushes', good.pushes)).statusCode, 200);
  const { n1 } = JSON.parse((await req('GET', `/log/values?date=${date}`)).body).rows;
  for (const [k, v] of Object.entries(good)) assert.equal(n1[k], v);
  assert.equal((await save('hr', '')).statusCode, 200); // a mistake can be taken out
  const { body } = await req('GET', `/log?date=${date}`);
  const keys = (html) => [...html.matchAll(/data-log="(\w+)"/g)].map((m) => m[1]);
  const [first, second] = body.split('data-row="').slice(1);
  assert.equal(new Set(keys(first)).size, keys(first).length); // no box twice in a row
  assert.deepEqual(keys(first), keys(second));
  assert.match(first, /<tr class="more no-print" id="more-n1" data-of="n1" hidden>/); // folded until asked for
  // The folded part says whose it is and closes from its own corner; a list's "Other…" is typed in the cell, with no window on top.
  assert.match(first, /<div class="panel-head"><strong>[^<]+<\/strong><span class="muted">Note details: [^<]+<\/span>\n<button type="button" class="link small" data-noshow="1" title="[^"]+">No-show or cancelled<\/button><button type="button" class="link small" data-close>Close<\/button><\/div>/);
  assert.doesNotMatch((await req('GET', '/app.js')).body, /window\.prompt/);
  // What the note cannot go without is in the row itself, in this order; the five vital signs are side by side.
  const row = first.slice(0, first.indexOf('<tr class="more'));
  assert.deepEqual(keys(row), ['visitType', 'vitals', 'hr', 'rr', 'temp', 'o2', 'ivLocation', 'ivStart', 'ivInitials', 'nadMg', 'pushCount', 'pushes', 'piggyCount', 'piggybacks', 'pushNotes', 'addOns', 'rocephinDose', 'rocephinTime', 'glutGrams', 'glutStart', 'pullTime', 'pullInitials', 'notes']);
  assert.match(body, /<th colspan="5" class="start g-vit">Vitals<\/th><th colspan="3" class="start g-iv">IV<\/th><th colspan="1" class="start g-nad">NAD<\/th><th colspan="2" class="start g-push">Pushes<\/th><th colspan="2" class="start g-pig">Piggybacks<\/th><th colspan="1" class="start g-pig">Pushes &amp; Piggybacks<\/th><th colspan="1" class="start g-add">Add-Ons<\/th>/);
  assert.match(body, /<th class="g-vit start">BP<\/th><th class="g-vit" title="Heart rate \(\/min\)">HR<\/th><th class="g-vit" title="Respirations \(\/min\)">Resp<\/th><th class="g-vit" title="Temperature \(F\)">Temp<\/th><th class="g-vit" title="Oxygen \(%\)">O2<\/th>/);
  // Pushes and piggybacks: which ones, as a list of ticks in the cell, each with its number. No time is asked for any.
  const ticks = (cell) => [...row.split(`f-${cell}"`)[1].split('</details>')[0].matchAll(/<label><input type="checkbox" value="([^"]+)"( checked)?>/g)].map((m) => `${m[1]}${m[2] ? '*' : ''}`);
  assert.match(row, /<td class="g-push f-pushes" data-label="Pushes: Which"[^>]*><details class="multi" data-multi><summary aria-label="Pushes: Which, Note One"><span class="chosen">Methylcobalamin, Thiamine<\/span><\/summary>/);
  assert.deepEqual(ticks('pushes'), ['Methylcobalamin*', 'B Complex 100', 'Dexpanthenol', 'Pyridoxine', 'Leucovorin', 'Thiamine*']);
  assert.match(row, /<td class="g-pig f-piggybacks" data-label="Piggybacks: Which"[^>]*><details class="multi" data-multi><summary aria-label="Piggybacks: Which, Note One"><span class="chosen">Magnesium Sulfate<\/span><\/summary>/);
  assert.deepEqual(ticks('piggybacks'), ['Magnesium Sulfate*', 'Magnesium Chloride', 'Levocarnitine']);
  assert.match(row, /<td class="g-pig start f-piggyCount" data-label="Piggybacks: #"[^>]*><select data-log="piggyCount"/);
  assert.doesNotMatch(body, /Pushes: time given|pushMethylB12/);
  // Left untouched, they are those of the IV's own recipe, and the box says so (the second row is a mast cell IV: none known).
  assert.match(second, /<details class="multi" data-multi><summary aria-label="Pushes: Which, Note Two"><span class="chosen"><span class="muted">Choose…<\/span><\/span>/);
  await store.put('appt', { id: 'n3', date, column: 2, time: '10:00', patientName: 'Note Three', ivName: 'Mito Boost', status: 'scheduled' });
  let third = (await req('GET', `/log?date=${date}`)).body.split('data-row="n3"')[1].split('</tr>')[0];
  assert.match(third, /<details class="multi usual" data-multi><summary[^>]*><span class="chosen">Methylcobalamin, Pyridoxine, Leucovorin<\/span>[^]*?<input type="hidden" data-log="pushes" data-saved="" value="" data-usual="Methylcobalamin, Pyridoxine, Leucovorin" data-from="recipe"/);
  assert.match(third, /<details class="multi usual" data-multi><summary[^>]*><span class="chosen">Magnesium Sulfate, Levocarnitine<\/span>[^]*?<input type="hidden" data-log="piggybacks" data-saved="" value="" data-usual="Magnesium Sulfate, Levocarnitine" data-from="recipe"/);
  // The clinic's recipe book, kept as a private record, says what each IV gives: the page shows it as soon as it is there.
  await store.put('meta', { id: 'recipeGiven', ivs: { 'Mito Boost': { pushes: ['Methylcobalamin', 'Thiamine'], piggybacks: ['Magnesium Chloride'] } } });
  third = (await req('GET', `/log?date=${date}`)).body.split('data-row="n3"')[1].split('</tr>')[0];
  assert.match(third, /data-log="pushes" data-saved="" value="" data-usual="Methylcobalamin, Thiamine" data-from="recipe"[^]*data-log="piggybacks" data-saved="" value="" data-usual="Magnesium Chloride" data-from="recipe"/);
  await store.remove('meta', 'recipeGiven');
  assert.match((await req('GET', `/log?date=${date}`)).body.split('data-row="n3"')[1].split('</tr>')[0], /data-usual="Methylcobalamin, Pyridoxine, Leucovorin" data-from="recipe"/);
  // A row from before the boxes of ticks, with the names in its notes: the boxes show what the notes say, and say so.
  await store.patch('log', 'n3', { date, pushCount: '2', pushNotes: 'B12, Bcomp' });
  third = (await req('GET', `/log?date=${date}`)).body.split('data-row="n3"')[1].split('</tr>')[0];
  assert.match(third, /<details class="multi usual noted" data-multi><summary[^>]*><span class="chosen">Methylcobalamin, B Complex 100<\/span>[^]*?data-log="pushes" data-saved="" value="" data-usual="Methylcobalamin, B Complex 100" data-from="notes"/);
  assert.match(third, /<details class="multi usual noted" data-multi><summary aria-label="Piggybacks: Which, Note Three"><span class="chosen">None<\/span>[^]*?data-log="piggybacks" data-saved="" value="" data-usual="None" data-from="notes"/);
  await store.remove('log', 'n3');
  // Add-ons are grouped as the nurses name them: what is pushed, then what is piggybacked. Rocephin alone has a time: its
  // boxes are in the same cell, shown once it is chosen.
  const addOns = row.split('f-addOns')[1];
  assert.deepEqual([...addOns.split('</details>')[0].matchAll(/<span class="grp">([^<]+)<\/span>|<label><input type="checkbox" value="([^"]+)"( checked)?>/g)].map((m) => m[1] ?? `${m[2]}${m[3] ? '*' : ''}`),
    ['Pushes', 'Zofran 4 mg*', 'Zofran 4 mg (second dose)', 'Toradol 30 mg', 'Piggy Backs', 'Rocephin*', 'Benadryl 25 mg']);
  assert.match(addOns, /<div class="with" data-with="Rocephin"><div class="fld"[^>]*><span>Rocephin dose<\/span><select data-log="rocephinDose"[^]*?<span>Rocephin time<\/span><input type="time" value="07:50" data-log="rocephinTime"/);
  assert.match(second.split('f-addOns')[1], /<div class="with" data-with="Rocephin" hidden>/);
  // The lists have what was asked for: NAD 25 and 500, glutathione 3.0, and no sterile water anywhere.
  assert.match(row, /data-log="nadMg"[^>]*><option value=""><\/option><option>25<\/option><option>50<\/option>[^]*?<option>250<\/option><option selected>500<\/option><option value="__other">/);
  assert.match(row, /data-log="glutGrams"[^>]*>[^]*?<option>2\.0<\/option><option selected>3\.0<\/option><option value="__other">/);
  assert.doesNotMatch(body, /Sterile Water/);
  // A change of hydration is asked only when there is one: a tick opens the list of bags.
  assert.match(first, /<div class="fld tog"[^>]*><label class="tick"><input type="checkbox" data-toggle checked> Hydration change<\/label><select data-log="bag"[^>]*><option value=""><\/option><option>No hydration<\/option><option>Normal Saline 250 mL<\/option><option>Normal Saline 500 mL<\/option><option selected>Normal Saline 1000 mL<\/option><option>Lactated Ringers 250 mL<\/option><option>Lactated Ringers 500 mL<\/option><option>Lactated Ringers 1000 mL<\/option><\/select>/);
  assert.match(second, /<label class="tick"><input type="checkbox" data-toggle> Hydration change<\/label><select data-log="bag"[^>]* hidden>/);
  assert.match(first, /<section class="g-vit"><h4>Oxygen<\/h4><div class="flds"><div class="fld"[^>]*><span>Started<\/span>[^]*?<span>Stopped<\/span>/);
  assert.doesNotMatch(first, /Extra medicines/);
  assert.match(second, /<details class="g-glut" data-mast open>/); // a mast cell IV shows its medicines
});

test('treatment log: the day opens as a list of patients that says how far each visit is, and every box belongs to one step', async () => {
  const store = await getStore();
  const { LOG_FIELDS, LOG_STEPS, stepOf, stepStates } = await import('../src/shared/log.mjs');
  const { visitState } = await import('../src/web/views.mjs');
  const date = '2031-09-09';
  await store.put('appt', { id: 'st1', date, column: 1, time: '09:00', patientName: 'Step One', ivName: 'Mito Boost', status: 'scheduled' });
  await store.put('appt', { id: 'st2', date, column: 2, time: '09:30', patientName: 'Step Two', ivName: 'Mito Boost', status: 'scheduled' });
  for (const [field, value] of Object.entries({ vitals: '120/80', hr: '70', rr: '16', ivStart: '09:05' })) await req('POST', '/log/save', { id: 'st1', field, value });
  let { body } = await req('GET', `/log?date=${date}`);
  const cards = (html) => Object.fromEntries(html.split('data-visit="').slice(1).map((h) => [h.slice(0, h.indexOf('"')), h.slice(0, h.indexOf('</button>'))]));
  assert.deepEqual(Object.keys(cards(body)), ['st1', 'st2']);
  assert.match(body, /<div class="cols"><section class="card col vcol"><h3>IV 1 <span class="muted small">\(1\)<\/span><\/h3>[^]*<section class="card col vcol"><h3>IV 2 <span class="muted small">\(1\)<\/span><\/h3>/); // under its IV column, as on the Daily schedule
  // The vital signs are done, the IV is begun (a start time, no site or initials yet), the rest is untouched.
  assert.match(cards(body).st1, /<span class="vname">Step One<\/span>[^]*<span class="vsteps"><i class="done">Vitals<\/i><i class="part">IV start<\/i><i class="">Given<\/i><i class="">Glut<\/i><i class="">Pull<\/i><\/span>\n<span class="tag vstate going">In progress<\/span>/);
  assert.match(cards(body).st2, /<span class="tag vstate ">Not started<\/span>/);
  // The whole sheet is one press away, and each of its boxes says which step asks for it and whether a visit always has it.
  assert.match(body, /<span class="seg no-print" id="log-view"[^>]*><button type="button" data-view="steps" aria-pressed="true">Step by step<\/button><button type="button" data-view="sheet" aria-pressed="false">Whole sheet<\/button><\/span>/);
  assert.match(body, /<td class="g-vit start f-vitals" data-label="Vitals: BP" data-ask="Blood pressure" data-phase="0"><input type="text" value="120\/80"[^>]* data-need /);
  assert.match(body, /<td class="g-vit f-temp" data-label="Vitals: Temp" data-ask="[^"]+" data-unit="°F" data-phase="0"><input type="text" value="" (?![^>]*data-need)/); // asked, never demanded
  assert.match(body, /<div class="fld tog" data-ask="Hydration change" data-phase="1">/);
  assert.match(body, /data-steps="\[\{&quot;name&quot;:&quot;Vitals&quot;,&quot;title&quot;:&quot;Vital signs&quot;/);
  for (const f of LOG_FIELDS) assert.ok(stepOf(f.key) >= 0, `${f.key} is on no step`);
  assert.deepEqual(LOG_STEPS.map((st) => st.name), ['Vitals', 'IV start', 'Given', 'Glutathione', 'Final pull']);

  // How a visit stands: nothing typed, on its way, everything a visit always has, its note in eCW.
  const all = { vitals: '120/80', hr: '70', rr: '16', ivLocation: 'R AC', ivStart: '09:05', ivInitials: 'Dana Demo', glutGrams: 'No GSH', pullTime: '10:40', pullInitials: 'Dana Demo' };
  assert.deepEqual(stepStates({ visitType: 'Mito Boost' }), ['', '', '', '', '']); // the IV's own name is not something typed
  assert.equal(visitState({}).text, 'Not started');
  assert.equal(visitState({ ...all, pullInitials: '' }).text, 'In progress');
  assert.deepEqual(visitState(all), { states: ['done', 'done', '', 'done', 'done'], text: 'Finished', cls: 'fin' }); // the pushes of the IV's own recipe need no tick
  assert.equal(visitState({ ...all, ecwNote: { status: 'sent', at: '2031-09-09T18:00:00Z', by: 'dana' } }).text, 'Note in eCW');

  // A no-show leaves the list for its own place under it, where it can be put back.
  assert.equal((await req('POST', '/log/noshow', { id: 'st2', on: '1' })).statusCode, 200);
  ({ body } = await req('GET', `/log?date=${date}`));
  assert.deepEqual(Object.keys(cards(body)), ['st1']);
  assert.match(body, /<div class="vaway"><h3>No-show or cancelled<\/h3><div class="gone" data-gone="st2"><strong>Step Two<\/strong>[^]*?<button type="button" class="link small" data-noshow="0">Put back<\/button><\/div><\/div>/);
});

test('treatment log: "Send to eCW" checks the row, starts the robot once and shows how it went', async () => {
  const { setRobotForTests } = await import('../src/web/app.mjs');
  const { runWrite } = await import('../src/sync/index.mjs');
  const store = await getStore();
  const date = '2031-07-08';
  const filled = { vitals: '124/75', hr: '75', rr: '18', temp: '98.9', o2: '99', ivLocation: 'L forearm', ivStart: '08:00', pullTime: '10:00', ivInitials: 'Lee Demo RN', nadMg: '250' };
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
  // The button is at the end of the row itself, in sight: nothing has to be unfolded to find it.
  assert.match(sam, /<td class="f-ecw ecw no-print" data-label="eCW note"[^>]* data-ecw><span class="ecw-badge" aria-hidden="true">eCW<\/span><div class="ecw-state" role="status">.*<\/div>\n<button type="button" class="ecw-go send" data-send aria-label="Send to eCW: the note of Test, Sam"><svg [^]*?<\/svg>Send to eCW<\/button><ul class="ecw-problems reason red" hidden><\/ul><\/td><\/tr><tr class="more/);
  assert.doesNotMatch(sam.slice(sam.indexOf('<tr class="more')), /data-send|data-ecw/);
  new Function((await req('GET', '/app.js')).body); // the page's script must at least parse, or no box saves
  assert.doesNotMatch(rita, /data-send/);
  assert.match(rita, /<td class="f-ecw no-print"[^>]*><\/td><\/tr>/); // her row keeps the column, empty
  // A visit whose IV has no eCW form here yet says so from the start, and has no button to press.
  await store.put('appt', { id: 's5', date, column: 2, time: '09:00', patientName: 'Test, Flo', ivName: 'Flow 25', status: 'scheduled' });
  assert.match((await rowsOf()).s5, /<span class="reason cannot">Only Mito Boost, Cell Boost can be sent to eCW for now\. Write this Flow 25 note in eCW by hand\.<\/span><\/div>\n<button type="button" class="ecw-go send" data-send hidden /);
  assert.deepEqual([(await note('s5')).canSend, /Write this Flow 25 note in eCW by hand/.test((await note('s5')).html)], [false, true]);
  assert.equal((await send('s5')).status, 400); // and the site refuses, were it asked all the same
  await store.remove('appt', 's5');
  // A day on which no note can be sent has no such column at all.
  await store.put('appt', { id: 'r9', date: '2031-07-09', column: 1, time: '08:00', patientName: 'Real, Rita', ivName: 'Mito Boost', status: 'scheduled' });
  assert.doesNotMatch((await req('GET', '/log?date=2031-07-09')).body, /f-ecw|g-ecw/);
  assert.match((await req('GET', `/log?date=${date}`)).body, /<th class="start g-ecw no-print">eCW<\/th><\/tr>[^]*<th class="start g-ecw no-print">Note<\/th><\/tr><\/thead>/);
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
  // What whoever reviews the note must know is said with it: a bag the form has no box for was not ticked.
  await visit('s6', 'Test, Lara');
  await req('POST', '/log/save', { id: 's6', field: 'bag', value: 'Lactated Ringers 500 mL' });
  assert.equal((await send('s6')).status, 200);
  assert.deepEqual(await robot(async () => ({ form: 'IV Infusion - OVC/ONVC', cptCodes: 9 })), { ok: true });
  assert.match((await note('s6')).html, /Review it there and lock it\. The eCW form has no box for Lactated Ringers 500 mL: no bag is ticked under its materials\./);
  await store.remove('appt', 's6'); await store.remove('log', 's6'); await store.remove('rx', 'rx-s6');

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
  // The robot can look at such a note again, reading only, and the row then says how it stands.
  const { runCheck } = await import('../src/sync/index.mjs');
  const looked = (seen, id = 's3') => runCheck({ id }, { store, credentials: {}, today: date, read: async ({ plan }) => { assert.equal(plan.primary, 'Mito Boost'); return seen; } });
  assert.deepEqual(await looked({ hasForm: true, form: 'IV Infusion - OVC/ONVC', missing: ['vitals', 'assessment', 'assessment'], cptCodes: 9 }), { ok: true, hasForm: true, missing: ['vitals', 'assessment', 'assessment'], cptCodes: 9 });
  assert.match((await note('s3')).html, /class="reason red">The IV form is in the note in eCW\. The note does not have yet: the vitals, the assessments\. Finish it in eCW by hand\./);
  assert.equal((await send('s3')).status, 409); // still not sent again: part of it is there
  // With no IV form in the note, nothing was saved after all: the row can be sent again.
  assert.equal((await looked({ hasForm: false, form: 'IV Infusion - OVC/ONVC', missing: ['form'], cptCodes: 0 })).hasForm, false);
  assert.match((await note('s3')).html, /NOT sent\. eCW was looked at again: the IV form is not in the note, so nothing was saved\./);
  assert.equal((await note('s3')).canSend, true);
  assert.deepEqual(await looked({ hasForm: true, missing: [] }), { ok: false, skipped: true }); // only a row that waits to be checked
  assert.deepEqual(await looked({ hasForm: true, missing: [] }, 's1'), { ok: false, skipped: true });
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

  // The clinic's word opens it to every patient, and takes it back: the record `meta/ecwNote`.
  assert.equal((await send('s2')).status, 403);
  await store.put('meta', { id: 'ecwNote', realPatients: true });
  try {
    assert.match((await rowsOf()).s2, /<button type="button" class="ecw-go send" data-send aria-label="Send to eCW: the note of Real, Rita">/);
    setRobotForTests(async (payload) => { started.push(payload); });
    assert.equal((await send('s2')).status, 200);
    assert.deepEqual(await robot(write), { ok: true });
    assert.deepEqual(writes.at(-1), ['Real, Rita', 'Mito Boost', 1, true]); // the robot is told it may
    await store.put('meta', { id: 'ecwNote', realPatients: false });
    assert.doesNotMatch((await rowsOf()).s2, /data-send/);
    assert.equal((await send('s2')).status, 403);
  } finally { await store.remove('meta', 'ecwNote'); }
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
  assert.match(flow, /<td data-label="IV Rx" class="iv"><span><span class="name">Flow 5-25<\/span><span class="sub muted small">Titrate 5–25 g · given 5, 25 g · Sam Sample, MD<\/span><\/span><\/td>/);
  assert.match(flow, new RegExp(`data-status="renewed"[^]*17 of 60[^]*<span class="tag renewed" title="[^"]*">Renewed ${fmtDate(day(-45)).replaceAll('/', '\\/')}</span>`));
  assert.doesNotMatch(flow, /class="num exp expired"/); // the end date is not in red
  assert.match(flow, /rx\/edit\?id=torder/);            // the doctor's order is the record kept
  assert.match(mega, /data-status="active"[^]*<span class="name">MegaC<\/span><span class="sub muted small">Titrate 25–100 g · Sam Sample, MD · <span title="[^"]*">named from its contents<\/span><\/span>[^]*3 of 60/);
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

test('prescriptions: staff notes, a renewal request and archiving are set on the row, survive the robot, and archived ones leave the list', async () => {
  const { addDays } = await import('../src/shared/logic.mjs');
  const store = await getStore();
  const day = (n) => addDays(today, n);
  // One prescription the way eCW gives it: the doctor's order and an IV note filed under another dose. One row on the site.
  const order = { ecwId: 'rr1', patientName: 'Rita Renewal', ivName: 'Flow 5-25', prescribedDate: day(-150), expDate: day(-10), quantity: 60, used: 0, usedUnknown: true, visitCount: 9, nameFrom: 'note', prescriber: 'Sam Sample, MD' };
  const dose = { ecwId: 'rr2', patientName: 'Rita Renewal', ivName: 'Flow 25', prescribedDate: day(-150), expDate: day(-10), quantity: 60, used: 9, usedAsOf: day(-20), nameFrom: '', prescriber: 'Sam Sample, MD' };
  await applySync(store, { prescriptions: [order, dose], appointments: [] });
  const row = async (query = '') => (await req('GET', `/${query}`)).body.split('<tr data-search="').slice(1).find((r) => r.startsWith('rita renewal'));
  const records = async () => [await store.get('rx', 'ecw-rr1'), await store.get('rx', 'ecw-rr2')];
  assert.match(await row(), /data-id="ecw-rr1" data-status="expired"[^]*<td data-label="Renewal request" class="ask-cell"><button type="button" class="ask no-print" data-renewal="1">Request renewal<\/button><\/td>/);
  assert.match(await row(), /<textarea class="no-print" data-remark rows="1" maxlength="1000" placeholder="Add a note…" aria-label="Staff notes: Rita Renewal, Flow 5-25" data-saved=""><\/textarea>/);

  // A note typed in the row: it is the row's one text, kept on the record the row is named after.
  await store.patch('rx', 'ecw-rr2', { remarks: 'older note on the other record' });
  assert.match(await row(), /data-saved="older note on the other record">older note on the other record<\/textarea>/);
  let r = await req('POST', '/rx/quick/remarks', { id: 'ecw-rr1', value: '  Asked Dr. Sample on Monday <b> ' });
  assert.deepEqual([r.statusCode, JSON.parse(r.body)], [200, { ok: true }]);
  assert.deepEqual((await records()).map((x) => x.remarks), ['Asked Dr. Sample on Monday <b>', '']);
  assert.match(await row(), /data-saved="Asked Dr. Sample on Monday &lt;b&gt;">Asked Dr. Sample on Monday &lt;b&gt;<\/textarea><span class="print-only">Asked Dr. Sample on Monday &lt;b&gt;<\/span>/);
  assert.equal((await req('POST', '/rx/quick/remarks', { id: 'nope', value: 'x' })).statusCode, 404);

  // "Request renewal": who and when, on every record of the row; the list can be sorted and filtered by it.
  r = await req('POST', '/rx/quick/renewal', { id: 'ecw-rr1', on: '1' });
  const asked = JSON.parse(r.body);
  assert.match(asked.html, /^<span class="asked"><strong>Requested \d+\/\d+\/\d{4}<\/strong> <span class="muted" title="local-dev">by local-dev<\/span><\/span> <button type="button" class="link small no-print" data-renewal="0"/);
  assert.equal(asked.asked, true);
  assert.deepEqual((await records()).map((x) => [x.renewalRequest.by, x.renewalRequest.at]), [['local-dev', asked.at], ['local-dev', asked.at]]);
  assert.match(await row(), /data-status="expired" data-asked[^]*<strong>Requested /);
  assert.ok(JSON.parse(/data-sort="([^"]+)"/.exec(await row())[1].replaceAll('&quot;', '"')).includes(asked.at));
  assert.match((await req('GET', '/')).body, /<label for="f-asked">Renewal request<\/label><select id="f-asked"><option value="">Any<\/option><option value="yes">Requested<\/option><option value="no">Not requested<\/option>/);

  // The robot reads the chart again: what staff set stays, on both records.
  await applySync(store, { prescriptions: [{ ...order, visitCount: 10 }, { ...dose, used: 10, usedAsOf: day(-12) }], appointments: [] });
  assert.deepEqual((await records()).map((x) => [x.remarks, x.renewalRequest?.at]), [['Asked Dr. Sample on Monday <b>', asked.at], ['', asked.at]]);
  assert.match(await row(), /10 of 60[^]*data-asked|data-asked[^]*10 of 60/);

  // The Edit page: what the prescription is, with its buttons.
  let edit = (await req('GET', '/rx/edit?id=ecw-rr1')).body;
  assert.match(edit, /<div class="card pad rx-head">[^]*<strong>Rita Renewal<\/strong>[^]*Flow 5-25 · IV 10 of 60 · [^<]*Sam Sample, MD<\/span>[^]*<span class="tag expired">Expired<\/span> <span class="tag asked">Renewal requested /);
  assert.match(edit, /<label for="ivName">IV prescribed<\/label>\s*<input id="ivName" name="ivName" type="text" value="Flow 5-25" required placeholder="e.g. Mito Boost">/);
  assert.match(edit, /<label for="remarks">Staff notes<\/label><textarea[^>]*>Asked Dr. Sample on Monday &lt;b&gt;<\/textarea>/);
  assert.match(edit, /action="\/rx\/renewal">[^]*name="on" value="0"><button type="submit" class="">Undo request<\/button>/);
  assert.match(edit, /action="\/rx\/archive">[^]*name="on" value="1"><button type="submit">Archive<\/button>/);
  r = await req('POST', '/rx/renewal', { id: 'ecw-rr1', on: '0' });
  assert.deepEqual([r.statusCode, r.headers.location], [303, '/rx/edit?id=ecw-rr1']);
  assert.deepEqual((await records()).map((x) => x.renewalRequest), [null, null]);
  assert.match((await req('GET', '/rx/edit?id=ecw-rr1')).body, /Not requested yet[^]*<button type="submit" class="strong">Request IV renewal<\/button>/);
  assert.doesNotMatch(await row(), /data-asked/);

  // Archived: off the list ("All" leaves it out), still there under Status: Archived, and put back with one press.
  r = await req('POST', '/rx/archive', { id: 'ecw-rr1', on: '1' });
  assert.deepEqual([r.statusCode, r.headers.location], [303, '/?done=archived']);
  assert.deepEqual((await records()).map((x) => x.archived.by), ['local-dev', 'local-dev']);
  const listed = (await req('GET', '/?done=archived')).body;
  assert.match(listed, /<div class="note ok no-print" role="status">Archived\./);
  assert.match(listed, /<option value="archived">Archived<\/option>/);
  assert.match(await row(), /data-status="archived"[^]*<span class="tag archived" title="Archived \d+\/\d+\/\d{4} by local-dev">Archived<\/span>/);
  assert.doesNotMatch(await row(), /data-renewal="1"/); // nothing to ask for on an archived one
  await applySync(store, { prescriptions: [order, dose], appointments: [] });
  assert.match(await row(), /data-status="archived"/); // the robot does not bring it back
  // A visit of that IV is still checked against it: archiving only takes it off the list.
  await store.put('appt', { id: 'rv', date: today, time: '09:00', column: 1, patientName: 'Rita Renewal', ivName: 'Flow 25', status: 'scheduled' });
  assert.match((await req('GET', `/day?date=${today}`)).body.split('<div class="appt').find((c) => c.includes('Rita Renewal')), /is-red[^]*Rx expired/);
  edit = (await req('GET', '/rx/edit?id=ecw-rr1')).body;
  assert.match(edit, /<span class="tag archived"[^>]*>Archived<\/span>[^]*Archived \d+\/\d+\/\d{4} <span class="muted" title="local-dev">by local-dev<\/span>\.[^]*name="on" value="0"><button type="submit">Put back on the list<\/button>/);
  r = await req('POST', '/rx/archive', { id: 'ecw-rr1', on: '0' });
  assert.equal(r.headers.location, '/rx/edit?id=ecw-rr1');
  assert.match(await row(), /data-status="expired"/);
  // One that is still valid can be archived too, after a question that says what archiving does not do.
  await store.put('rx', { id: 'valid-1', patientName: 'Vera Valid', ivName: 'Mito Boost', prescribedDate: day(-10), expDate: day(100), quantity: 10, used: 1, source: 'manual' });
  assert.match((await req('GET', '/rx/edit?id=valid-1')).body, /action="\/rx\/archive" data-confirm="This prescription is still valid until [^"]*Archive it anyway\?/);
  assert.equal((await req('POST', '/rx/archive', { id: 'nope', on: '1' })).statusCode, 404);

  // Saving the Edit form keeps what staff set, and its notes are the row's.
  await req('POST', '/rx/quick/renewal', { id: 'ecw-rr2', on: '1' }); // by the other record's name: the same row
  await req('POST', '/rx', { id: 'ecw-rr1', patientName: 'Rita Renewal', ivName: 'Flow 5-25', prescribedDate: day(-150), expDate: day(-10), quantity: '60', used: '10', prescriber: 'Sam Sample, MD', remarks: 'Not renewing, per Dr. Sample' });
  assert.deepEqual((await records()).map((x) => [x.remarks, Boolean(x.renewalRequest?.at)]), [['Not renewing, per Dr. Sample', true], ['', true]]);
});

test('an open page can tell that a newer version of the site was published', async () => {
  const v = JSON.parse((await req('GET', '/version')).body).v;
  assert.match(v, /^[0-9a-f]{12}$/);
  for (const page of ['/', '/day', '/log']) assert.ok((await req('GET', page)).body.startsWith(`<!doctype html>\n<html lang="en" data-version="${v}">`));
  // Asked by the page's script, also after the session ended: it answers without a sign-in and says nothing else.
  auth.setAuthConfigForTests({ sessionSecret: 's', allowedGroups: ['staff'], backend: {} });
  process.env.AUTH_DISABLED = '0';
  try {
    assert.deepEqual(JSON.parse((await req('GET', '/version')).body), { v });
    // The row's quick saves answer "signed out" in a form the page's script can read, instead of the sign-in page.
    const out = await req('POST', '/rx/quick/remarks', { id: 'x', value: 'y' });
    assert.deepEqual([out.statusCode, JSON.parse(out.body)], [401, { error: 'Signed out' }]);
    assert.equal((await req('POST', '/rx/archive', { id: 'x', on: '1' })).statusCode, 303);
  } finally { process.env.AUTH_DISABLED = '1'; auth.setAuthConfigForTests(null); }
});

test('the robot reads two years back: whoever was read in full with the old one-year reach is read in full once more', async () => {
  const store = fileStore(path.join(dir, 'reach.json'));
  const visit = (id, patientName) => store.put('appt', { id, ecwId: id, date: '2026-12-01', time: '09:00', column: 1, patientName, ivName: 'Mito Boost', fullRead: true, rxReadAt: '2026-12-01T14:00:00Z' });
  await visit('ecw-o', 'Olden, Olga');
  await visit('ecw-n', 'Newly, Nina');
  const { createHash } = await import('node:crypto');
  const idOf = (patient) => createHash('sha256').update(patient).digest('hex').slice(0, 24); // as the robot files what it read of each patient
  await store.put('read', { id: idOf('olden, olga'), patient: 'olden, olga', visits: { 'k|x|F/U|p': { orders: [] } }, limit: 30 }); // read in full when that meant one year
  await store.put('read', { id: idOf('newly, nina'), patient: 'newly, nina', visits: {}, limit: 60, days: 730 });                    // read in full to two years
  const seen = [];
  const fetch = (full) => async ({ history, cache }) => {
    seen.push([...history].sort());
    return { prescriptions: [], reads: { 'olden, olga': { visits: { 'k2|y|F/U|p': { orders: [] } }, blocked: [] } },
      appointments: [{ ecwId: 'o', date: '2026-12-29', time: '09:00', column: 1, patientName: 'Olden, Olga', ivName: 'Mito Boost', fullRead: full, rxRead: true }],
      covered: { date: '2026-12-29', columns: [1] }, cached: Boolean(cache.get('olden, olga')) };
  };
  // A morning that had no time for her full read: she is still owed one, and what was read is kept.
  await runSync({ store, credentials: {}, column: 1, fetch: fetch(false), saveNote: async () => {} });
  let olga = (await store.list('read')).find((r) => r.patient === 'olden, olga');
  assert.deepEqual([seen[0], olga.days, Object.keys(olga.visits).sort()], [['newly, nina'], 365, ['k2|y|F/U|p', 'k|x|F/U|p']]);
  // The morning she is read in full: from then on she is not read in full again.
  await runSync({ store, credentials: {}, column: 1, fetch: fetch(true), saveNote: async () => {} });
  olga = (await store.list('read')).find((r) => r.patient === 'olden, olga');
  assert.deepEqual([seen[1], olga.days, olga.limit], [['newly, nina'], 730, 60]);
  await runSync({ store, credentials: {}, column: 1, fetch: fetch(false), saveNote: async () => {} });
  assert.deepEqual(seen[2], ['newly, nina', 'olden, olga']);
  assert.equal((await store.list('read')).find((r) => r.patient === 'olden, olga').days, 730); // a shorter read later does not take the mark away
});

test('prescriptions: "IVs last 60 days" counts the visits checked against each prescription, and a row is archived from the list itself', async () => {
  const { addDays } = await import('../src/shared/logic.mjs');
  const store = await getStore();
  const day = (n) => addDays(today, n);
  const rx = (id, more) => store.put('rx', { id, patientName: 'Uma Usage', ivName: 'Mito Boost', prescribedDate: day(-200), expDate: day(-60), quantity: 20, used: 15, prescriber: 'Sam Sample, MD', remarks: '', source: 'manual', ...more });
  await rx('u-old');                                                                   // ended; no longer the one visits are checked against
  await rx('u-new', { prescribedDate: day(-50), expDate: day(90), used: 4 });          // its renewal
  await rx('u-other', { ivName: 'Core Restore', prescribedDate: day(-120), expDate: day(-5), used: 9 }); // ended, and she still comes for it
  const visit = (id, n, ivName) => store.put('appt', { id, date: day(n), time: '09:00', column: 1, patientName: 'Uma Usage', ivName, notes: '', status: n < 0 ? 'given' : 'scheduled', source: 'manual' });
  await visit('uv1', -3, 'Mito Boost'); await visit('uv2', -10, 'Mito Boost'); await visit('uv3', -29, 'Mito Boost');
  await visit('uv4', -61, 'Mito Boost');   // before the 60 days
  await visit('uv5', 2, 'Mito Boost');     // not yet
  await visit('uv6', -2, 'Core Restore'); await visit('uv7', 0, 'Core Restore');
  await visit('uv8', -4, 'PRP Prep');      // not an infusion
  const rows = async () => Object.fromEntries((await req('GET', '/')).body.split('<tr data-search="').slice(1).filter((r) => r.startsWith('uma usage'))
    .map((r) => [/data-id="([^"]+)"/.exec(r)[1], r]));
  let all = await rows();
  const shown = (r) => [/data-recent="(\d+)"/.exec(r)[1], /<td data-label="IVs last 60 days" class="num recent">([^<]*)<\/td>/.exec(r)[1]];
  assert.deepEqual([shown(all['u-new']), shown(all['u-other']), shown(all['u-old'])], [['3', '3'], ['2', '2'], ['0', '']]);
  assert.ok(JSON.parse(/data-sort="([^"]+)"/.exec(all['u-other'])[1].replaceAll('&quot;', '"'))[5] === '00002'); // sorts as a number, in the header's place
  const page = (await req('GET', '/')).body;
  assert.match(page, /<label for="f-recent">IVs last 60 days<\/label><select id="f-recent"><option value="">Any<\/option><option value="1">1 or more<\/option>/);
  assert.match(page, /<th title="IVs in the last 60 days: the visits that the site checks against this prescription\."><button type="button" class="sort" data-col="5">Last 60 days<\/button>/);
  // Who prescribed is said under the IV's name; the table has no column for it.
  assert.match(all['u-new'], /<td data-label="IV Rx" class="iv"><span><span class="name">Mito Boost<\/span><span class="sub muted small">Sam Sample, MD<\/span><\/span><\/td>/);
  assert.doesNotMatch(page, /Prescribed by<\/button>/);
  assert.match(page, /<option value="archived">Archived<\/option>/); // offered even before anything is archived on this page

  // "Archive" in the row (the page asks "are you sure" first): the row's new state comes back for the page to show.
  assert.match(all['u-old'], /<a href="\/rx\/edit\?id=u-old">Edit<\/a><button type="button" class="link small" data-archive="1">Archive<\/button>/);
  let r = await req('POST', '/rx/quick/archive', { id: 'u-old', on: '1' });
  let state = JSON.parse(r.body);
  assert.deepEqual([r.statusCode, state.status, state.label, state.askHtml, state.archiveHtml], [200, 'archived', 'Archived', '', '<button type="button" class="link small" data-archive="0">Put back</button>']);
  assert.match(state.statusHtml, /^<span class="tag archived" title="Archived \d+\/\d+\/\d{4} by local-dev">Archived<\/span>$/);
  assert.equal((await store.get('rx', 'u-old')).archived.by, 'local-dev');
  assert.match((await rows())['u-old'], /data-status="archived"[^]*data-archive="0">Put back<\/button>/);
  // Put back: it is what it was, here "Renewed", since a later prescription took it over.
  r = await req('POST', '/rx/quick/archive', { id: 'u-old', on: '0' });
  state = JSON.parse(r.body);
  assert.deepEqual([state.status, state.archiveHtml], ['renewed', '<button type="button" class="link small" data-archive="1">Archive</button>']);
  assert.equal((await store.get('rx', 'u-old')).archived, null);
  // One that ended with nobody renewing it comes back "Expired", with its "Request renewal" button.
  await req('POST', '/rx/quick/archive', { id: 'u-other', on: '1' });
  state = JSON.parse((await req('POST', '/rx/quick/archive', { id: 'u-other', on: '0' })).body);
  assert.deepEqual([state.status, state.label], ['expired', 'Expired']);
  assert.match(state.askHtml, /data-renewal="1">Request renewal<\/button>$/);
  assert.equal((await req('POST', '/rx/quick/archive', { id: 'nope', on: '1' })).statusCode, 404);
});

test('a day far back is read for its patients only: their prescriptions are kept, its visits are not, and nobody is read twice', async () => {
  const { KEEP_VISITS_DAYS } = await import('../src/sync/index.mjs');
  const store = fileStore(path.join(dir, 'far.json'));
  const asked = [];
  const fetch = (day) => async ({ known, history, daysBack }) => {
    asked.push({ daysBack, known: [...known].sort(), history: [...history].sort() });
    const first = !known.has('gone, gail');
    return { prescriptions: first ? [{ ecwId: 'g1', patientName: 'Gone, Gail', ivName: 'Mito Boost', prescribedDate: '2025-03-01', expDate: '2025-07-19', quantity: 20, used: 7 }] : [],
      reads: first ? { 'gone, gail': { visits: { 'k|x|F/U|p': { orders: [] } }, blocked: [] } } : {},
      appointments: [{ ecwId: `g-${day}`, date: day, time: '09:00', column: 1, patientName: 'Gone, Gail', ivName: 'Mito Boost', fullRead: first, justRead: first, rxRead: true }],
      covered: { date: day, columns: [1] } };
  };
  const since = new Date(Date.now() - 60_000).toISOString();
  await runSync({ store, credentials: {}, column: 1, daysBack: KEEP_VISITS_DAYS + 200, readSince: since, fetch: fetch('2025-06-02'), saveNote: async () => {} });
  assert.equal((await store.list('appt')).length, 0);                                  // the visit of long ago is not put on the site
  assert.deepEqual((await store.list('rx')).map((r) => [r.patientName, r.prescribedDate]), [['Gone, Gail', '2025-03-01']]);
  const [read] = await store.list('read');
  assert.deepEqual([read.patient, read.days, read.readAt === read.fullAt, read.readAt > since], ['gone, gail', 730, true, true]);
  assert.equal(await store.get('meta', 'lastSync-1'), null);                           // and it does not pass for this morning's sync
  // An earlier day she was also on: she is known by what was read of her, though no visit of hers is on file.
  await runSync({ store, credentials: {}, column: 1, daysBack: KEEP_VISITS_DAYS + 207, readSince: since, fetch: fetch('2025-05-26'), saveNote: async () => {} });
  assert.deepEqual(asked[1], { daysBack: KEEP_VISITS_DAYS + 207, known: ['gone, gail'], history: ['gone, gail'] });
  assert.equal((await store.list('appt')).length, 0);
  // A recent past day keeps its visits, as before.
  await runSync({ store, credentials: {}, column: 1, daysBack: KEEP_VISITS_DAYS, readSince: since, fetch: fetch('2026-11-14'), saveNote: async () => {} });
  assert.deepEqual((await store.list('appt')).map((a) => a.date), ['2026-11-14']);
});

test('a run may be asked for a day as far back as a full read of a patient reaches, and no further', async () => {
  const { daysBackOf, MAX_DAYS_BACK } = await import('../src/sync/index.mjs');
  assert.equal(MAX_DAYS_BACK, 800);
  assert.deepEqual([730, '381', 0, undefined, 'x', -4, 5000].map(daysBackOf), [730, 381, 0, 0, 0, 0, 800]);
});

test('prescriptions: PRN ones do not expire, ones no longer in use are "Not active", and past ones are told apart for the list to leave out', async () => {
  const { addDays, fmtDate } = await import('../src/shared/logic.mjs');
  const store = await getStore();
  const day = (n) => addDays(today, n);
  const rx = (id, ivName, more) => store.put('rx', { id, patientName: 'Nell Needed', ivName, prescribedDate: day(-300), expDate: day(-160), quantity: 20, used: 3, prescriber: 'Sam Sample, MD', remarks: '', source: 'manual', ...more });
  await rx('n-prn', 'Migraine', { asNeeded: true });                                   // the order says PRN: read by the robot
  await rx('n-old', 'Core Rest');                                                     // ended long ago, no visit since
  await rx('n-used', 'Mito Boost');                                                   // ended long ago, and she still comes for it
  await rx('n-recent', 'Chelation', { expDate: day(-20) });                           // ended three weeks ago: may still be wanted
  await store.put('appt', { id: 'nv', date: day(-7), time: '09:00', column: 1, patientName: 'Nell Needed', ivName: 'Mito Boost', notes: '', status: 'given', source: 'manual' });
  const rows = async () => Object.fromEntries((await req('GET', '/')).body.split('<tr data-search="').slice(1).filter((r) => r.startsWith('nell needed')).map((r) => [/data-id="([^"]+)"/.exec(r)[1], r]));
  let all = await rows();
  const status = (r) => /data-status="([a-z]+)"/.exec(r)[1];
  assert.deepEqual([status(all['n-prn']), status(all['n-old']), status(all['n-used']), status(all['n-recent'])], ['prn', 'unused', 'expired', 'expired']);
  assert.match(all['n-prn'], /<span class="tag prn" title="Given as needed: it has no end date to renew\.">PRN<\/span>/);
  assert.match(all['n-old'], /<span class="tag unused" title="It ended more than 60 days ago, no IV was given under it in the last 60 days, and the provider's recent notes do not list it: nothing to renew\.">Not active<\/span>/);
  assert.match(all['n-old'], /<span class="name">Core Restore<\/span>/);   // the IV's name as the clinic writes it, whatever short form was used
  assert.doesNotMatch(all['n-old'], /data-renewal="1"/);                    // nothing to ask for
  assert.doesNotMatch(all['n-prn'], /data-renewal="1"/);
  assert.match(all['n-used'], /data-renewal="1"/);
  const page = (await req('GET', '/')).body;
  assert.match(page, /<label class="check"[^>]*><input type="checkbox" id="f-past"> Show past ones<\/label>/);
  assert.match(page, /<option value="">All current<\/option>/);
  // One that ended long ago with no visit since, but that the provider's recent note still lists ("Therapies prescribed"):
  // a renewal is what is missing, so it stays on the list as Expired, says why, and can be asked for. An old note does not count.
  await rx('n-listed', 'EBOO Boost', { source: 'ecw', listedOn: day(-44) });
  await rx('n-listed-long-ago', 'Cell Boost', { source: 'ecw', listedOn: day(-120) });
  // One whose order may be in an encounter that eCW does not open (assigned to someone who has left) says which, and the filter finds it.
  await rx('n-blocked', 'Detox Prime', { source: 'ecw', expDate: day(40), notes: [{ key: 'notes/x/1.pdf', date: day(-9) }], unread: [{ date: '2026-09-03', type: 'TEL' }] });
  all = await rows();
  assert.deepEqual([status(all['n-listed']), status(all['n-listed-long-ago']), status(all['n-blocked'])], ['expired', 'unused', 'active']);
  assert.match(all['n-listed'], new RegExp(`still listed in the provider's note of ${fmtDate(day(-44)).replaceAll('/', '\\/')}</span>`));
  assert.match(all['n-listed'], /data-renewal="1"/);
  assert.doesNotMatch(all['n-listed-long-ago'], /still listed/);
  assert.match(all['n-blocked'], /<span class="unread" title="eCW answers &quot;… is inactive\. Please assign to another user&quot; and does not show what is in this encounter\. Once someone reassigns it in eCW, the next reading picks it up\.">eCW does not open the TEL of 9\/3\/2026: reassign it in eCW<\/span>/);
  assert.match(all['n-blocked'], /^nell needed detox prime sam sample, md active not opened by ecw reassign inactive"/);
  assert.doesNotMatch(all['n-listed'], /class="unread"|reassign/);
  // A PRN visit is in order, without a count.
  await store.put('appt', { id: 'nm', date: today, time: '10:00', column: 1, patientName: 'Nell Needed', ivName: 'Migraine', notes: '', status: 'scheduled', source: 'manual' });
  assert.match((await req('GET', `/day?date=${today}`)).body.split('<div class="appt').find((c) => c.includes('Nell Needed') && c.includes('Migraine')), /is-green[^]*Migraine · PRN/);

  // Staff's word decides, either way, from the Edit page, and the robot's next reading does not undo it.
  assert.match((await req('GET', '/rx/edit?id=n-prn')).body, /The order in eCW says PRN\. It does not expire and is not renewed\.[^]*name="on" value="0"><button type="submit">Not PRN<\/button>/);
  let r = await req('POST', '/rx/prn', { id: 'n-prn', on: '0' });
  assert.deepEqual([r.statusCode, r.headers.location], [303, '/rx/edit?id=n-prn']);
  assert.equal((await store.get('rx', 'n-prn')).prn.off, true);
  assert.equal(status((await rows())['n-prn']), 'expired'); // ended long ago, but she is here for it today: a renewal is due
  await req('POST', '/rx/prn', { id: 'n-recent', on: '1' });
  assert.equal(status((await rows())['n-recent']), 'prn');
  assert.match((await req('GET', '/rx/edit?id=n-recent')).body, /Marked PRN \d+\/\d+\/\d{4} <span class="muted" title="local-dev">by local-dev<\/span>\. It does not expire/);
  const sync = fileStore(path.join(dir, 'prn.json'));
  const p = { ecwId: 'p1', patientName: 'Nell Needed', ivName: 'Migraine', prescribedDate: day(-300), expDate: day(-160), quantity: 20, used: 3 };
  await applySync(sync, { prescriptions: [p], appointments: [] });
  await sync.patch('rx', 'ecw-p1', { prn: { at: 'x', by: 'y' } });
  await applySync(sync, { prescriptions: [{ ...p, used: 4 }], appointments: [] });
  assert.deepEqual((await sync.get('rx', 'ecw-p1')).prn, { at: 'x', by: 'y' });
  // What the robot says beyond the order is saved as it read it this time: it is not staff's, so a reading without it clears it.
  await applySync(sync, { prescriptions: [{ ...p, listedOn: '2026-10-20', unread: [{ date: '2026-09-03', type: 'TEL', ivs: ['Mito Boost'] }, { date: 'soon', type: 'WEB' }] }], appointments: [] });
  assert.deepEqual([(await sync.get('rx', 'ecw-p1')).listedOn, (await sync.get('rx', 'ecw-p1')).unread], ['2026-10-20', [{ date: '2026-09-03', type: 'TEL' }]]);
  await applySync(sync, { prescriptions: [p], appointments: [] });
  assert.deepEqual([(await sync.get('rx', 'ecw-p1')).listedOn, (await sync.get('rx', 'ecw-p1')).unread], ['', []]);
});

test('visits without a valid Rx: the IV visits no prescription covered, with what is on file and the renewal request in the row', async () => {
  const { addDays, fmtDate } = await import('../src/shared/logic.mjs');
  const store = await getStore();
  const day = (n) => addDays(today, n);
  const rx = (id, ivName, more) => store.put('rx', { id, patientName: 'Gail Gap', ivName, prescribedDate: day(-150), expDate: day(-12), quantity: 60, used: 20, prescriber: 'Sam Sample, MD', remarks: '', source: 'ecw', ...more });
  const visit = (id, n, ivName, more) => store.put('appt', { id, date: day(n), time: '09:00', column: 2, patientName: 'Gail Gap', ivName, notes: '', status: 'given', source: 'ecw', rxRead: true, ...more });
  await rx('g-mito', 'Mito Boost', { remarks: 'Renewal asked at the front desk', unread: [{ date: '2026-09-03', type: 'TEL' }] });
  await rx('g-eboo', 'EBOO Boost', { expDate: day(-40) });
  await rx('g-eboo-ask', 'EBOO Boost', { prescribedDate: day(-10), expDate: day(130), requested: true, requestedOn: day(-9) });
  await visit('g1', -20, 'Mito Boost');                         // covered that day
  await visit('g2', -8, 'Mito Boost');                          // after it ended
  await visit('g3', 0, 'Mito Boost', { status: 'scheduled' });  // today, and still not covered
  await visit('g4', -5, 'EBOO Boost');                          // ended, and its renewal is asked for in eCW
  await visit('g5', -3, 'Cell Boost');                          // nothing on file for it
  await visit('g6', -35, 'EBOO Boost');                         // after it ended too, and more than 30 days ago
  await visit('g7', -2, 'CASH Rocephin');                       // paid in cash: needs no prescription, so it is never listed

  const rows = async (days = '') => Object.fromEntries((await req('GET', `/gaps${days}`)).body.split('<tr data-search="').slice(1).filter((r) => r.startsWith('gail gap')).map((r) => [/<span class="name">([^<]+)</.exec(r)[1], r]));
  let all = await rows();
  assert.deepEqual(Object.keys(all), ['Mito Boost', 'Cellular Boost', 'Eboo Boost']); // the latest uncovered visit first, each IV by the name the clinic writes
  // The cash visit is on its day's sheet and on the log, saying why it has no light.
  const card = (await req('GET', `/day?date=${day(-2)}`)).body.split('<div class="appt').find((c) => c.includes('Gail Gap'));
  assert.match(card, /CASH Rocephin <span class="muted small">· cash visit: no prescription needed<\/span>/);
  assert.doesNotMatch(card.slice(0, card.indexOf('>')), /is-(red|yellow|green)/); // no light at all
  assert.match((await req('GET', `/log?date=${day(-2)}`)).body, /<td class="valid" data-label="Valid IV\?"[^>]*><span class="muted" title="[^"]+">Cash visit: no Rx needed<\/span>/);
  // Each row: the dates, each a link to its day; from when a renewal is needed; what is on file and why it did not cover them.
  assert.match(all['Mito Boost'], new RegExp(`<strong>2</strong> <span class="muted">visits:</span> <a href="/day\\?date=${day(-8)}" title="Marked as given in eCW: open that day">${fmtDate(day(-8))}</a>, <a href="/day\\?date=${today}" class="today" title="Today\\. Not closed out in eCW: open that day">${fmtDate(today)}</a>`));
  assert.match(all['Mito Boost'], new RegExp(`<td data-label="Renewal needed from" class="num">${fmtDate(day(-8))}</td>\\n<td data-label="Prescription on file" class="iv"><span class="tag expired">Expired ${fmtDate(day(-12))}</span><span class="sub muted small">${fmtDate(day(-150))} – ${fmtDate(day(-12))} · Sam Sample, MD</span><span class="sub small unread"[^>]*>eCW does not open the TEL of 9/3/2026</span>`));
  assert.match(all['Mito Boost'], /data-id="g-mito"[^]*<button type="button" class="ask no-print" data-renewal="1">Request renewal<\/button>[^]*Renewal asked at the front desk/);
  assert.match(all['Cellular Boost'], /<span class="tag none">None found in eCW<\/span><\/td>\n<td data-label="Renewal request" class="ask-cell"><span class="muted small">No prescription to renew: a new one is needed<\/span>/);
  assert.doesNotMatch(all['Cellular Boost'], /data-id=|data-renewal/);
  // Asked for in eCW already: said in the row, so nobody asks twice.
  assert.match(all['Eboo Boost'], new RegExp(`<strong>2</strong> <span class="muted">visits:</span>[^]*<td data-label="Renewal needed from" class="num">${fmtDate(day(-35))}</td>[^]*<strong>Requested in eCW ${fmtDate(day(-9))}</strong> <span class="muted">from ${fmtDate(day(-10))}, not signed yet</span>`));
  assert.doesNotMatch(all['Eboo Boost'], /data-renewal/);
  // Fewer days back: only the visits of those days.
  assert.match((await rows('?days=30'))['Eboo Boost'], new RegExp(`<strong>1</strong> <span class="muted">visit:</span>[^]*<td data-label="Renewal needed from" class="num">${fmtDate(day(-5))}</td>`));
  assert.equal(Object.keys(await rows('?days=14')).length, 3);
  const page = (await req('GET', '/gaps')).body;
  assert.match(page, /<a href="\/gaps" class="on">Visits without Rx<\/a>/);
  assert.match(page, /<a href="\/gaps\?days=60" class="on" aria-current="true">60 days<\/a>/);

  // "Request renewal" in the row is the same record as on the Prescriptions list, and it shows in both.
  const r = await req('POST', '/rx/quick/renewal', { id: 'g-mito', on: '1' });
  assert.equal(r.statusCode, 200);
  assert.match((await rows())['Mito Boost'], /<strong>Requested \d+\/\d+\/\d{4}<\/strong>[^]*data-renewal="0"/);
  assert.ok((await req('GET', '/')).body.split('<tr data-search="').find((x) => x.includes('data-id="g-mito"')).includes('data-asked'));
  // Once a prescription that covers the dates is read from eCW, the visits leave the list.
  await rx('g-mito-new', 'Mito Boost', { prescribedDate: day(-9), expDate: day(131) });
  assert.equal((await rows())['Mito Boost'], undefined);
});
