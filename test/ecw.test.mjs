import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fetchEcwData, EcwNotConfiguredError } from '../src/sync/ecw.mjs';
import { redactDom } from '../src/sync/redact.mjs';

const fakeBrowser = () => {
  const b = { closed: false, newContext: async () => ({ setDefaultTimeout() {}, newPage: async () => ({ on() {} }) }), close: async () => { b.closed = true; } };
  return b;
};
const creds = { url: 'https://ecw.test', username: 'u', password: 'p' };

test('connector is reported as not set up until the screens are mapped or the login is saved', async () => {
  await assert.rejects(
    fetchEcwData({ credentials: creds, today: '2026-01-01', screens: { SCREENS_MAPPED: false } }), EcwNotConfiguredError);
  await assert.rejects(fetchEcwData({ credentials: {}, today: '2026-01-01' }), /not been saved/);
});

test('connector logs in, reads both screens, and always closes the browser', async () => {
  const calls = [];
  const screens = {
    SCREENS_MAPPED: true,
    login: async (_p, c) => { calls.push(`login:${c.username}`); },
    readAll: async (_p, today) => { calls.push(`read:${today}`); return { prescriptions: [{ ecwId: '1' }], appointments: [] }; },
  };
  const b = fakeBrowser();
  const out = await fetchEcwData({ credentials: creds, today: '2026-03-02', screens, launch: async () => b });
  assert.deepEqual(calls, ['login:u', 'read:2026-03-02']);
  assert.equal(out.prescriptions.length, 1);
  assert.equal(b.closed, true);

  const b2 = fakeBrowser();
  const failing = { ...screens, login: async () => { throw new Error('bad password'); } };
  await assert.rejects(fetchEcwData({ credentials: creds, today: 't', screens: failing, launch: async () => b2 }), (e) => /^Error at/.test(e.message) && !/bad password/.test(e.stack)); // the text of a browser error stays inside
  assert.equal(b2.closed, true);
});

// Runs in a real browser when one is installed (it is not needed to run the site).
let chromium;
for (const from of [import.meta.url, '/opt/node-tools/']) {
  try { ({ chromium } = createRequire(from)('playwright')); break; } catch { /* not installed here */ }
}
test('screen capture masks every name, number and typed value', { skip: !chromium }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<body><script>var secret='Jane Roe'</script>
      <label for="pt7">Patient Name</label><input id="pt7" name="pt" value="Jane Roe">
      <table id="enc-4521"><thead><tr><th>IV Rx</th><th>Exp Date</th></tr></thead>
      <tbody>${'<tr class="row"><td><a href="/p?id=4521" title="Jane Roe">Jane Roe</a></td><td>7/13/2026</td></tr>'.repeat(9)}</tbody></table></body>`);
    const out = await page.evaluate(redactDom);
    assert.doesNotMatch(out, /Jane|Roe|4521|2026|7\/13/);
    assert.match(out, /Xxxx Xxx|xxxx xxx/i);       // the name, masked
    assert.match(out, /9\/99\/9999/);              // the date, masked but still recognisable as a date
    assert.match(out, /IV Rx/);                    // column headings kept
    assert.match(out, /Patient Name/);             // field labels kept
    assert.match(out, /id="enc-9999"/);
    assert.match(out, /5 more similar items not shown/);
  } finally { await browser.close(); }
});

// ---- eCW screen steps ---------------------------------------------------------
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hasOrderText, isIvResource, ivFromFormText, ivsNamedIn, listedIvs, parseIvNote, parseIvOrders, noteMatch, PARSER_VERSION, samePatient, singleFlowDose, stableId, time12To24, UNNAMED_IV, usDateToIso } from '../src/sync/ecw-parse.mjs';
import { readBook } from '../src/sync/recipes.mjs';
import { readAll } from '../src/sync/ecw-screens.mjs';
import { todayPT } from '../src/shared/logic.mjs';

test('IV note text is parsed by its labels', () => {
  const note = parseIvNote(`Patient: Ann Alpha DOB: 01/02/1960 Account Number: 1001
Procedures:
MegaC 75g IV Infusion
Chief Complaint: fatigue Ordering Provider: Sam Sample, MD IVRx Start Date: 02/23/2026 IVRx End Date: 7/13/2026 Frequency/Duration: 1-2 x per week Total Infusion Time: 45 min
Primary Diagnosis: R53.83 Treatment #: 4/10
Start Time: 09:00`);
  assert.deepEqual(note, {
    ivName: '', prescriber: 'Sam Sample, MD', prescribedDate: '2026-02-23', expDate: '2026-07-13',
    quantity: 10, used: 4, accountNumber: '1001', patient: 'Ann Alpha', diagnoses: [{ code: 'R53.83', name: '' }], asNeeded: false,
  });
  // Written to be given as needed: said where the IV is named or where its frequency is, not where a standing order says it of another medicine.
  assert.equal(parseIvNote('IV Prescription: Migraine Mag prn +/- Rocephin prn\nIV Rx Start Date: 1/9/2026 IV Rx End Date: 5/29/2026').asNeeded, true);
  assert.equal(parseIvNote('IV Prescription: Migraine\nIVRx Start Date: 1/9/2026 IVRx End Date: 5/29/2026\nFrequency/Duration: PRN').asNeeded, true);
  assert.equal(parseIvNote('IV Prescription: Mito Boost\nIVRx Start Date: 1/9/2026 IVRx End Date: 5/29/2026\nStanding Orders: Zofran 4 mg IV prn nausea').asNeeded, false);
  // "tbd" and no ordering provider (as on Mito Boost notes): number unknown, not zero.
  const tbd = parseIvNote('Account Number: 7 IVRx Start Date: 09-18-2026 IVRx End Date: 02-05-2027 Total Infusion Time: 45 min Treatment #: tbd');
  assert.deepEqual([tbd.prescribedDate, tbd.expDate, tbd.used, tbd.quantity, tbd.prescriber], ['2026-09-18', '2027-02-05', null, 0, '']);
  // The earlier wording still reads.
  const older = parseIvNote('IV Prescription: Mito Boost Rx Start Date: 1/9/2026 Rx End Date: 5/29/2026 Total: 10 This is IV treatment # 3/10');
  assert.deepEqual([older.ivName, older.used, older.quantity], ['Mito Boost', 3, 10]);
  assert.equal(parseIvNote('Chief Complaint: follow up'), null); // a visit that has not happened yet
  // A third wording gives the start date and the length, never the end date: the end is the start plus the weeks.
  const length = parseIvNote('Account Number: 7\nIV Prescription: Foundational Flow 5-25g Titrate\nIV Rx Start Date: 10/23/2026\nIndications: chronic conditions\nFrequency/Duration: 1-3 x per week, 20 weeks\nThis is IV treatment # 3/60\n- Additional infusion time (96366) is only reported when total infusion duration exceeds 90 minutes');
  assert.deepEqual([length.prescribedDate, length.expDate, length.used, length.quantity, length.ivName], ['2026-10-23', '2027-03-12', 3, 60, 'Foundational Flow 5-25g Titrate']);
  assert.equal(parseIvNote('IV Rx Start Date: 10/23/2026\nFrequency/Duration: 1-3 x per week'), null); // neither an end date nor a length
  assert.equal(parseIvNote('IVRx Start Date: 10/23/2026 IVRx End Date: 01/15/2027 Frequency/Duration: 1-3 x per week, 20 weeks').expDate, '2027-01-15'); // a written end date decides
  assert.equal(usDateToIso('1/9/2026'), '2026-01-09');
  assert.equal(time12To24('12:05 AM'), '00:05');
  assert.equal(time12To24('01:30 PM'), '13:30');
  assert.ok(isIvResource('IV - 3') && isIvResource('IV-1') && !isIvResource('Dr. Example'));
});

test('screen steps read the day and the prescriptions from the stand-in eCW page', { skip: !chromium }, async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles' });
    context.setDefaultTimeout(5_000);
    const page = await context.newPage();
    const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/ecw-mock.html');
    await page.goto(pathToFileURL(fixture).href);
    const today = todayPT();
    const { addDays } = await import('../src/shared/logic.mjs');
    const out = await readAll(page, today, { answerTimeoutMs: 50 });

    assert.deepEqual(out.appointments.map((a) => [a.column, a.time, a.patientName, a.ivName, a.status]), [
      [1, '08:00', 'Delta, Dee', 'Lab Draw', 'scheduled'],     // on the sheet, but no prescription is looked up
      [1, '09:00', 'Alpha, Ann A', 'Mito Boost', 'scheduled'], // arrived is not yet given
      [1, '11:30', 'Gamma, Gia', 'Flow 10', 'scheduled'],      // cancelled 3pm visit left out
      [2, '13:30', 'Beta, Bob', 'MegaC 75g', 'given'],
      [2, '13:30', 'Beta, Bob', 'Flow 25', 'scheduled'],       // second visit, same time and column
      [3, '14:15', 'Alpha, Ann A', 'MegaC 75g', 'scheduled'],
    ]);
    assert.equal(new Set(out.appointments.map((a) => a.ecwId)).size, 6);
    assert.ok(out.appointments.every((a) => a.date === today && /^[0-9a-f]{24}$/.test(a.ecwId)));

    const rx = out.prescriptions.map((p) => [p.patientName, p.ivName, p.prescribedDate, p.expDate, p.used, p.quantity, p.usedUnknown, p.usedAsOf, p.prescriber]);
    assert.deepEqual(rx, [
      // Newest note (still "IV in sess", new format) says tbd; the number comes from the previous
      // note of the same prescription (old format), with its date. The cancelled visit, the lab
      // draw and the earlier prescription's 43/60 are not used.
      ['Alpha, Ann A', 'Mito Boost', '2026-09-18', '2027-02-05', 35, 60, false, '2026-11-30', 'Sample, Sam'],
      ['Alpha, Ann A', 'MegaC 75g', '2026-01-09', '2026-05-29', 6, 6, false, '2026-06-01', 'Dana Demo, NP'],
      // Renewed in a follow-up note on 12/8, which no IV note shows yet: 20 weeks from the start date.
      // One order has no name but has Mito Boost's contents; the other gives no clue, so it is not guessed.
      ['Alpha, Ann A', 'Mito Boost', '2026-12-07', '2027-04-26', 0, 60, true, '', 'Sample, Sam'],
      ['Alpha, Ann A', 'IV not named in note', '2026-12-07', '2027-04-26', 0, 60, true, '', 'Sample, Sam'],
      // Asked for in a call in February that the provider never answered in writing. The IV note of 7/1 was written
      // under it (same start date), so it is a prescription, not a request left unsigned.
      ['Alpha, Ann A', 'Mito Boost', '2026-02-23', '2026-07-13', 0, 60, true, '', 'Sample, Sam'],
      // Gia has not had an IV yet, so no note has her prescription: it is in her Global Alerts ("IV Rx").
      ['Gamma, Gia', 'Flow 5-25', '2026-12-20', '2027-05-09', 0, 0, true, '', ''],
      // Newest note has no end date and "NEED RX": dates from the visit left in ARR, number from the one before. The call
      // it was asked for in was never answered in writing, but it is the same prescription: its order gives the end date.
      ['Beta, Bob', 'MegaC 75g', '2026-11-01', '2027-03-21', 2, 8, false, '2026-11-24', 'Dana Demo, NP'],
      // Asked for in a call that nobody has answered: a request, not a prescription yet.
      ['Beta, Bob', 'Cog Supp', '2026-12-21', '2027-05-10', 0, 60, true, '', 'Sample, Sam'],
      // Written only in a web encounter whose reason says "IV Script", and answered there by the provider.
      ['Beta, Bob', 'MastC', '2026-12-03', '2027-04-22', 0, 60, true, '', 'Sample, Sam'],
      // Only in Bob's Global Alerts, with its dates in the alert's notes.
      ['Beta, Bob', 'Detox Prime', '2026-12-10', '2027-04-29', 0, 0, true, '', ''],
      // "Migraine PRN", with no dates: as needed, counted from the day the alert was first seen.
      ['Beta, Bob', 'Migraine', today, addDays(today, 364), 0, 0, true, '', ''],
    ]);
    // Visits given under each prescription: 11/30 for Ann's first Mito Boost, 12/14 for its renewal,
    // none for the MegaC (its only visit was after it expired).
    assert.deepEqual(out.prescriptions.map((p) => p.visitCount), [2, 0, 1, 0, 1, 0, 2, 0, 0, 0, 0]); // Ann's: the visit it was renewed in, and the one of 11/30
    // Given after the last written number: Bob's note of 11/24 says 2, and he had another on 12/2.
    assert.deepEqual(out.prescriptions.map((p) => p.usedSince), [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
    assert.deepEqual(out.prescriptions.map((p) => p.nameFrom ?? ''), ['', '', 'contents', 'none', 'note', 'alert', '', 'note', 'note', 'alert', 'alert']);
    // Only the unanswered one that no note carries is a request; it says when it was asked.
    assert.deepEqual(out.prescriptions.filter((p) => p.requested).map((p) => [p.ivName, p.requestedOn]), [['Cog Supp', '2026-12-20']]);
    // The two that the IV notes carry are kept as signed, with where that comes from, so their calls are not opened at every read.
    const callOf = (who, day) => Object.entries(out.reads[who].visits).find(([k]) => k.startsWith(day) && k.includes('|TEL|'))[1];
    assert.deepEqual([callOf('alpha, ann a', '2026-02-23'), callOf('beta, bob', '2026-11-02')].map((r) => r.orders.map((o) => [o.signed, o.signedBy])), [[[true, 'notes']], [[true, 'notes']]]);
    // Ann's follow-up note of 12/8 still lists Mito Boost under "Therapies prescribed": each of her Mito Boost prescriptions
    // says so, and nothing else does. A call or web encounter lists nothing.
    assert.deepEqual(out.prescriptions.map((p) => p.listedOn ?? ''), ['2026-12-08', '', '2026-12-08', '', '2026-12-08', '', '', '', '', '', '']);
    assert.deepEqual(callOf('beta, bob', '2026-11-02').listed, []);
    // Bob's call of 12/2 is assigned to someone who has left, and eCW does not open it. Its reason names no IV, so every
    // prescription of his that it could be about says that a note is missing; Ann's say nothing.
    assert.deepEqual(out.reads['beta, bob'].blocked, [{ date: '2026-12-02', time: '03:10 PM', type: 'TEL', ivs: [], tried: today }]);
    assert.deepEqual(out.prescriptions.filter((p) => p.unread && p.ivName !== 'Migraine').map((p) => [p.patientName, p.ivName, p.unread]), // (the as-needed one counts from today)
      ['MegaC 75g', 'Cog Supp', 'MastC', 'Detox Prime'].map((iv) => ['Beta, Bob', iv, [{ date: '2026-12-02', type: 'TEL' }]]));
    assert.deepEqual(out.prescriptions.filter((p) => p.nameFrom === 'alert').map((p) => [p.alertText, p.endFrom]), [
      ['IV Rx: Foundational Flow 25 (Titrate) 12/20/26. Expiry Date: 05/09/2027', 'alert'], ['IV Rx: Detox Prime 12.10 - 04.29.27', 'alert'], ['IV Rx: Migraine PRN', 'assumed'],
    ]);
    assert.deepEqual(out.prescriptions.filter((p) => p.asNeeded).map((p) => [p.ivName, p.undated]), [['Migraine', true]]);
    // What was saved from each patient's alerts is remembered. Ann's alert is the order of her follow-up note: nothing of its own.
    assert.deepEqual(Object.entries(out.reads).map(([who, r]) => [who, r.alerts.map((a) => a.ivName)]), [['alpha, ann a', []], ['gamma, gia', ['Flow 5-25']], ['beta, bob', ['Detox Prime', 'Migraine']]]);
    // Gia's only visit has not happened yet, so there is no note to read: no failure.
    assert.equal(out.unreadPatients, 0);
    // Gia's Flow 10 and Bob's Flow 25 have never been given before.
    assert.deepEqual(out.problems, { // twice each: the day's read, then the first full read
      'todays-iv:never-given-before': 4,
      'order-from-provider-note:name-from-contents': 2, 'order-from-provider-note:name-from-none': 2,
      'order-from-provider-note:name-from-note': 5, // Ann's of February only on the full read, which reaches that far
      'order-requested:not-answered': 2,
      'order-requested:in-the-iv-notes': 3,
      'phone:inactive-user': 2, // a call about an IV with no order in it
      'alert:same-as-note': 4, 'alert:prescription': 6,
      'alert:not-made-out': 2, // one of Bob's "IV Rx" alerts says "see chart"
      'alert:no-dates': 2,     // and one names an IV with no dates, which is not "as needed"
    });
    // In the alerts window only "Cancel" was pressed.
    assert.deepEqual(await page.evaluate(() => window.forbidden), []);
    assert.deepEqual(out.appointments.map((a) => a.rxRead), [null, true, true, true, true, true]);

    // With a recipe book (a made-up one), the order that gave no clue has a name, also when it is taken from what
    // was kept of the note on an earlier run, and the run says which unnamed prescription it stands in for.
    await page.goto(pathToFileURL(fixture).href);
    const book = readBook({ substances: [{ name: 'sterile water' }, { name: 'ascorbic acid' }], recipes: [{ iv: 'Detox Prime', contains: ['sterile water', 'ascorbic acid'] }] });
    const kept = new Map([['alpha, ann a', out.reads['alpha, ann a'].visits]]);
    assert.ok(Object.values(kept.get('alpha, ann a')).some((v) => v.orders.some((o) => o.nameFrom === 'none')));
    // (Prescriptions saved from the alerts on an earlier run: Gia's with other dates, Ann's before her note was found.)
    const alertsBefore = new Map([['gamma, gia', [{ id: 'gia-before', ivName: 'Flow 5-25', prescribedDate: '2026-12-18', expDate: '2027-05-07' }, { id: 'gia-long-ago', ivName: 'Flow 5-25', prescribedDate: '2026-03-02', expDate: '2026-07-20' }]],
      ['alpha, ann a', [{ id: 'ann-before', ivName: 'Mito Boost', prescribedDate: '2026-12-07', expDate: '2027-04-26' }]]]);
    const named = await readAll(page, today, { answerTimeoutMs: 50, only: 1, book, cache: kept, history: new Set(['alpha, ann a', 'gamma, gia']), alertsBefore });
    assert.deepEqual(named.prescriptions.map((p) => [p.ivName, p.prescribedDate, p.nameFrom ?? '']), [
      ['Mito Boost', '2026-09-18', ''], ['MegaC 75g', '2026-01-09', ''], ['Mito Boost', '2026-12-07', 'contents'], ['Detox Prime', '2026-12-07', 'contents'],
      ['Flow 5-25', '2026-12-20', 'alert'],
    ]);
    // The alert with its dates put right takes the place of what was saved from it before, and so does the note that
    // has the same prescription. One from long ago that the alerts no longer give stays as it is.
    const gia = named.prescriptions.find((p) => p.nameFrom === 'alert').ecwId;
    assert.deepEqual(named.renamed.filter((r) => /before|ago/.test(r.from)), [{ from: 'ann-before', to: stableId('1001', 'Mito Boost', '2026-12-07') }, { from: 'gia-before', to: gia }]);
    assert.ok(named.renamed.some((r) => r.from === stableId('1001', UNNAMED_IV, '2026-12-07', 1) && r.to === stableId('1001', 'Detox Prime', '2026-12-07')));
    assert.ok(Object.values(named.reads['alpha, ann a'].visits).every((v) => v.orders.every((o) => o.nameFrom !== 'none'))); // and it is kept with its name
    assert.deepEqual(out.renamed.map((r) => r.to), Array(2).fill(stableId('1001', 'Mito Boost', '2026-12-07'))); // without a book: only what the notes' own texts name

    // The alerts window shows another patient's name: nothing in it is used, and the chart is read as before.
    await page.goto(pathToFileURL(fixture).href);
    await page.evaluate(() => { window.alertsFor = 'Zeta, Zed'; });
    const other = await readAll(page, today, { answerTimeoutMs: 50, only: 1, history: new Set(['alpha, ann a', 'gamma, gia']) });
    assert.deepEqual([other.problems['alerts:patient-not-confirmed'], other.problems['read-but-no-prescription'], other.prescriptions.filter((p) => p.nameFrom === 'alert').length], [2, 1, 0]);
    assert.equal(other.prescriptions.length, 4); // Ann's, from her notes
    assert.equal(other.reads['gamma, gia'].alerts, undefined); // what was saved from her alerts before is left alone
    // The window does not open: the row is chosen afresh, and the chart is read as before.
    await page.goto(pathToFileURL(fixture).href);
    await page.evaluate(() => { window.alertsBroken = true; });
    const shut = await readAll(page, today, { answerTimeoutMs: 50, only: 1, history: new Set(['alpha, ann a', 'gamma, gia']) });
    assert.deepEqual([shut.problems['alerts-not-read'], shut.prescriptions.length, shut.unreadPatients], [2, 4, 0]);
    assert.deepEqual(await page.evaluate(() => window.forbidden), []); // the Hub was never asked for with no row, or two, selected
    // eCW answers with a notice that covers the screen: its "OK" closes it, and only that patient's alerts go unread.
    await page.goto(pathToFileURL(fixture).href);
    await page.evaluate(() => { window.alertsNotice = '#strayNotice'; });
    const noticed = await readAll(page, today, { answerTimeoutMs: 50, only: 1, history: new Set(['alpha, ann a', 'gamma, gia']) });
    assert.deepEqual([noticed.problems['alerts-not-read'], noticed.unreadPatients, noticed.prescriptions.length], [1, 0, 5]); // Ann's four, and Gia's from her alert
    assert.deepEqual(await page.evaluate(() => window.forbidden), []);
    // One that asks a question is never answered: the page is loaded again, that patient is left for the next run, and the others are read.
    await page.goto(pathToFileURL(fixture).href);
    await page.evaluate(() => { window.alertsNotice = '#strayQuestion'; });
    const asked = await readAll(page, today, { answerTimeoutMs: 50, only: 1, history: new Set(['alpha, ann a', 'gamma, gia']) });
    assert.deepEqual([asked.problems['alerts-not-read'], asked.problems.alerts, asked.unreadPatients], [1, 1, 1]);
    assert.ok(asked.prescriptions.some((p) => p.patientName === 'Gamma, Gia') && !asked.prescriptions.some((p) => p.patientName === 'Alpha, Ann A'));
    assert.deepEqual(await page.evaluate(() => window.forbidden), []);

    // One column only, keeping PDF copies of the notes used.
    await page.goto(pathToFileURL(fixture).href);
    const pdfs = new Map();
    const one = await readAll(page, today, { answerTimeoutMs: 50, only: 1, saveNote: async (k, b) => { pdfs.set(k, b); } });
    assert.deepEqual(one.covered, { date: today, columns: [1] });
    assert.ok(one.appointments.length === 3 && one.appointments.every((a) => a.column === 1));
    const ann = one.prescriptions.find((p) => p.ivName === 'Mito Boost');
    // The note of the IV visit on the day the prescription starts (where it was renewed) comes first, marked as the
    // prescription's own; then the note the dates were read from, the one with the number, and the provider's order.
    assert.deepEqual(ann.notes.map((n) => [n.kind ?? 'iv', n.date]), [['rx', '2026-09-18'], ['iv', '2026-12-14'], ['iv', '2026-11-30'], ['fu', '2026-12-08']]);
    assert.match(ann.notes[0].key, /^notes\/[0-9a-f]+\/2026-09-18-rx\.pdf$/);
    for (const n of ann.notes) assert.equal(Buffer.from(pdfs.get(n.key)).subarray(0, 5).toString(), '%PDF-');
    if (process.env.KEEP_PDF) (await import('node:fs')).writeFileSync(process.env.KEEP_PDF, pdfs.get(ann.notes[1].key));
    assert.equal(one.problems['pdf-not-saved'], undefined);
    assert.deepEqual(await page.evaluate(() => window.forbidden), []);

    // On later mornings only the web/telephone encounters that announce an IV order are opened.
    await page.goto(pathToFileURL(fixture).href);
    const later = await readAll(page, today, { answerTimeoutMs: 50, only: 2, history: new Set(['beta, bob']) });
    assert.ok(later.prescriptions.some((p) => p.ivName === 'MastC') && !later.appointments[0].fullRead);
    assert.equal(await page.evaluate(() => window.phoneOpened), 4);
    assert.deepEqual(await page.evaluate(() => window.forbidden), []);
    assert.deepEqual(later.prescriptions.filter((p) => p.requested).map((p) => p.ivName), ['Cog Supp']);

    // What was kept of an encounter is used again only if the provider had answered it. A request is opened again, for
    // the answer: here the old web encounter is kept (answered), and the recent call and the one with nothing in it are opened.
    const bob = later.reads['beta, bob'].visits;
    const web = Object.keys(bob).find((k) => k.startsWith('2026-12-03') && k.includes('|WEB|'));
    assert.deepEqual(bob[web].orders.map((o) => [o.ivName, o.signed]), [['MastC', true]]);
    await page.goto(pathToFileURL(fixture).href);
    // An encounter eCW refused on an earlier run and that is not tried now stays on the list of those it does not open,
    // and the prescription it is about (its reason named the IV) says so.
    const refused = { date: '2026-11-20', type: 'WEB', ivs: ['MegaC'], tried: today };
    const again = await readAll(page, today, { answerTimeoutMs: 50, only: 2, history: new Set(['beta, bob']), cache: new Map([['beta, bob', bob]]), blockedBefore: new Map([['beta, bob', [refused, { date: '2026-12-02', type: 'TEL' }]]]) });
    assert.equal(await page.evaluate(() => window.phoneOpened), 2); // the recent call, and the one that eCW does not open; the two kept as signed are not opened
    assert.deepEqual(again.reads['beta, bob'].blocked.map((b) => [b.date, b.type, b.tried]), [['2026-12-02', 'TEL', today], ['2026-11-20', 'WEB', today]]);
    assert.deepEqual(again.prescriptions.find((p) => p.ivName === 'MegaC 75g').unread, [{ date: '2026-12-02', type: 'TEL' }, { date: '2026-11-20', type: 'WEB' }]);
    assert.deepEqual(again.prescriptions.find((p) => p.ivName === 'MastC').unread, [{ date: '2026-12-02', type: 'TEL' }]);
    // What was kept of a note under an older way of reading such notes is not trusted: the note is opened again. (A reading
    // kept from before the robot understood an order once hid a renewal.) Only a note with nothing in it that is ever read stays unopened.
    const web3 = Object.keys(bob).find((k) => k.startsWith('2026-12-03') && k.includes('|WEB|'));
    for (const [stale, found] of [[{ header: { accountNumber: '1002' }, match: 'same', orders: [] }, true], [{ header: { accountNumber: '1002' }, match: 'same', orders: [], maybe: false, v: PARSER_VERSION - 1 }, false]]) {
      await page.goto(pathToFileURL(fixture).href);
      const fresh = await readAll(page, today, { answerTimeoutMs: 50, only: 2, history: new Set(['beta, bob']), cache: new Map([['beta, bob', { ...bob, [web3]: stale }]]) });
      assert.equal(fresh.prescriptions.some((p) => p.ivName === 'MastC'), found);
      assert.equal(fresh.reads['beta, bob'].visits[web3].v, found ? PARSER_VERSION : PARSER_VERSION - 1);
    }
    // Kept from before the answer was there (or before answers were looked for): opened again, and it is a prescription now.
    for (const signed of [false, undefined]) {
      await page.goto(pathToFileURL(fixture).href);
      const before = { ...bob, [web]: { ...bob[web], orders: bob[web].orders.map((o) => ({ ...o, signed })) } };
      const now = await readAll(page, today, { answerTimeoutMs: 50, only: 2, history: new Set(['beta, bob']), cache: new Map([['beta, bob', before]]) });
      assert.equal(await page.evaluate(() => window.phoneOpened), 3);
      assert.deepEqual(now.prescriptions.filter((p) => p.requested).map((p) => p.ivName), ['Cog Supp']);
    }
    // The provider answers the call: its order is a prescription from the next read on.
    await page.goto(pathToFileURL(fixture).href);
    await page.evaluate(() => { window.telAnswers = { '12/20/2026': 'Hello Dr S ... Please review and renew the prescription for the requested start date. Thank you. Agreed, renewed. Thanks, Dr.S' }; });
    const answered = await readAll(page, today, { answerTimeoutMs: 50, only: 2, history: new Set(['beta, bob']), cache: new Map([['beta, bob', bob]]) });
    assert.deepEqual([answered.prescriptions.filter((p) => p.requested).length, answered.prescriptions.find((p) => p.ivName === 'Cog Supp').requestedOn, answered.problems['order-requested:not-answered']], [0, '', undefined]);

    // Recently read patients are not opened again when going through earlier days.
    await page.goto(pathToFileURL(fixture).href);
    const skip = await readAll(page, today, { answerTimeoutMs: 50, only: 2, history: new Set(['beta, bob']), known: new Set(['beta, bob']) });
    assert.equal(skip.prescriptions.length, 0);
    assert.deepEqual([skip.unreadPatients, skip.appointments[0].rxRead, skip.appointments[0].justRead], [0, true, false]);

    // A day far back is reached through the calendar the date box opens (it cannot be typed in): the day after it
    // is chosen there, and eCW's own "previous day" makes the last step, which proves where eCW was. One click, not forty.
    await page.goto(pathToFileURL(fixture).href);
    const far = await readAll(page, today, { answerTimeoutMs: 50, only: 1, daysBack: 40 });
    assert.deepEqual([far.covered, far.appointments.length, far.problems, await page.evaluate(() => window.previousClicks)],
      [{ date: addDays(today, -40), columns: [1] }, 0, {}, 1]);
    // Across a year's end, and two years back: the year and the month are both chosen.
    for (const back of [addDays(today, 0).slice(5) < '01-10' ? 20 : 370, 730]) {
      await page.goto(pathToFileURL(fixture).href);
      const old = await readAll(page, today, { answerTimeoutMs: 50, only: 1, daysBack: back });
      assert.deepEqual([old.covered.date, old.problems, await page.evaluate(() => window.previousClicks)], [addDays(today, -back), {}, 1]);
    }
    // Where no calendar opens, the robot notices, starts over and goes back one day at a time: slower, never a different day.
    await page.goto(pathToFileURL(fixture).href);
    await page.evaluate(() => { window.calendarBroken = true; });
    const slow = await readAll(page, today, { answerTimeoutMs: 50, only: 1, daysBack: 12 });
    assert.deepEqual([slow.covered.date, slow.problems, await page.evaluate(() => window.previousClicks)], [addDays(today, -12), { 'day-not-reached-directly': 1 }, 12]);
    // From very far there is no slow way: hundreds of lists one by one would leave no time to read. The run says so and reads nothing.
    await page.goto(pathToFileURL(fixture).href);
    await page.evaluate(() => { window.calendarBroken = true; });
    await assert.rejects(readAll(page, today, { answerTimeoutMs: 50, only: 1, daysBack: 300 }), (e) => e.safe === true && /did not go to the day asked for/.test(e.message));
    assert.equal(await page.evaluate(() => window.previousClicks), 0);

    // A near day is not worth the calendar.
    await page.goto(pathToFileURL(fixture).href);
    const near = await readAll(page, today, { answerTimeoutMs: 50, only: 1, daysBack: 3 });
    assert.deepEqual([near.covered.date, near.problems, await page.evaluate(() => window.previousClicks)], [addDays(today, -3), {}, 3]);

    // One of Bob's notes is under another surname: it is not used, the others are. If all of them are, nothing is.
    for (const [which, expected] of [[/11\/24/, 0], [/./, 1]]) {
      await page.goto(pathToFileURL(fixture).href);
      await page.evaluate((re) => { for (const v of patients['Beta, Bob']) if (new RegExp(re).test(v[0])) v[5] = v[5].replaceAll('Bob Beta', 'Bob Other'); }, which.source);
      const other = await readAll(page, today, { answerTimeoutMs: 50, only: 2 });
      assert.equal(other.unreadPatients, expected);
      const mega = other.prescriptions.find((p) => p.ivName === 'MegaC 75g');
      if (expected) assert.equal(other.prescriptions.length, 0);
      else { assert.equal(mega.expDate, '2027-03-21'); assert.equal(mega.usedUnknown, true); assert.ok(other.problems['note-under-another-surname']); }
    }

    // Out of time: the day's schedule is still complete, and patients are reported as unread.
    await page.goto(pathToFileURL(fixture).href);
    const late = await readAll(page, today, { answerTimeoutMs: 50, budgetMs: -1 });
    assert.equal(late.appointments.length, 6);
    assert.equal(late.unreadPatients, 3);
    assert.ok(late.appointments.filter((a) => a.ivName !== 'Lab Draw').every((a) => a.rxRead === false));
    assert.deepEqual(await page.evaluate(() => window.forbidden), []); // never touched an editing control
    assert.equal(await page.locator('.modal.in').count(), 0);          // left every window closed
  } finally { await browser.close(); }
});

test('an error that leaves the eCW reader never quotes what was typed', async () => {
  const { scrubbed } = await import('../src/sync/ecw.mjs');
  const e = new Error('locator.fill: Timeout 60000ms exceeded.\nCall log:\n - fill("Secret#1")'); e.name = 'TimeoutError';
  e.stack = `${e.message}\n    at typePassword (/var/task/sync/ecw-screens.mjs:67:3)`;
  const clean = scrubbed(e);
  assert.equal(clean.message, 'TimeoutError in locator.fill at typePassword (sync/ecw-screens.mjs:67:3)');
  assert.ok(!JSON.stringify([clean.message, clean.stack, String(clean.cause)]).includes('Secret'));
});

test('a note is matched to the scheduled patient', () => {
  assert.ok(samePatient('Alpha, Ann A', 'Ann Alpha'));
  assert.ok(samePatient('Núñez-Demo, José', 'Jose M Nunez Demo'));
  assert.ok(samePatient('Alpha, Ann', ''));
  assert.ok(!samePatient('Alpha, Ann', 'Bob Alpha'));
  assert.ok(!samePatient('Alpha, Ann', 'Bob Beta'));
});

test('an order that leaves its length blank is still read, and one written as needed says so', () => {
  const order = (lines) => parseIvOrders(`IV Prescription: Mito Boost Rx\nIV infusion of things\nIV Rx Start Date: 12/07/2026\n${lines}`)[0];
  // The length as written.
  assert.deepEqual([order('Duration: 12 weeks\nTotal number of IVs: 60').expDate, order('Duration: 12 weeks').endFrom], ['2027-03-01', 'duration']);
  // Left blank: it follows from the count (60 IVs at up to 3 a week are 20 weeks)...
  const counted = order('Duration:\nNumber of IVs per week: 2-3\nTotal number of IVs: 60');
  assert.deepEqual([counted.expDate, counted.endFrom, counted.quantity, counted.asNeeded], ['2027-04-26', 'count', 60, false]);
  // ...or, with nothing to go by, the usual 20 weeks, and the prescription says that its end is assumed.
  const assumed = order('Duration:\nTotal number of IVs:');
  assert.deepEqual([assumed.expDate, assumed.endFrom], ['2027-04-26', 'assumed']);
  // The count never makes it longer than those 20 weeks, which is what staff count with: 60 IVs at "1-2 per week" are not 30 weeks.
  const slow = order('Duration: _\nNumber of IVs per week: 1-2 x per week\nTotal number of IVs: 60');
  assert.deepEqual([slow.expDate, slow.endFrom], ['2027-04-26', 'assumed']);
  // It can make it shorter: 24 IVs at 2 a week run out in 12.
  const few = order('Duration: _\nNumber of IVs per week: 2\nTotal number of IVs: 24');
  assert.deepEqual([few.expDate, few.endFrom], ['2027-03-01', 'count']);
  assert.equal(parseIvOrders('IV Prescription: Mito Boost\nDuration: 20 weeks').length, 0); // no start date: not a prescription to follow
  // As needed: said in the IV's name or its frequency, never taken from a standing order about another medicine.
  const prn = parseIvOrders('IV Prescription: Migraine Mag prn +/- Rocephin prn\nIV Rx Start Date: 12/07/2026\nDuration:\nNumber of IVs per week: PRN')[0];
  assert.deepEqual([prn.ivName, prn.asNeeded, prn.expDate], ['Migraine', true, '2027-12-06']);
  assert.equal(order('Duration: 20 weeks\nStanding Orders: Zofran 4 mg IV prn nausea').asNeeded, false);
});

test('a titrate that the order\'s comments limit to one dose is that dose, and a provider\'s note says which IVs it still lists', () => {
  const form = (comments) => `IV Prescription\nAscorbic Acid - IV Infusion - IV Infusion of Ascorbic Acid 500mg/mL as tolerated 5g x2 10g x2 15g x2 20g x2 then 25g | Ascorbic Acid 500mg/mL, with Calcium Gluconate 100mg/mL, Magnesium Sulfate 500mg/mL. Pushes of B12 5mg/mL, B Complex 100, and Dexpanthenol 250mg/mL.
Primary Diagnoses: R53.82 Chronic fatigue, unspecified\nFrequency/Duration: 2-3 IVs per week x 20 weeks (60 IVs)\nStart Date: 12/22/2026\n\nPrecautions/Comments: ${comments}\n`;
  // The form has no choice for one low dose: the titrate's text is chosen, and the limit is written in the comments.
  assert.deepEqual(parseIvOrders(form('Flow 5 only. No titration. Hx of kidney stones.')).map((o) => [o.ivName, o.nameFrom, o.expDate]), [['Flow 5', 'contents', '2027-05-11']]);
  assert.equal(parseIvOrders(form('No titration, stay at Flow 10')).at(0).ivName, 'Flow 10');
  // No such limit: the titrate. A remark about something else, or "no titration" with no dose named, changes nothing.
  for (const other of ['_', 'Hx of kidney stones', 'No titration', 'Only if labs are in']) assert.equal(parseIvOrders(form(other)).at(0).ivName, 'Flow 5-25');
  // The older way of writing an order has its own lines for this.
  const old = (name, last) => parseIvOrders(`IV Prescription: ${name}\nIV infusion of things\nIV Rx Start Date: 12/07/2026\nDuration: 20 weeks\nAllergies/Precautions: ${last}\nOther: _`)[0].ivName;
  assert.deepEqual([old('Foundational Flow Titrate (5g - 25g)', 'Flow 5 only'), old('Foundational Flow Titrate (5g - 25g)', '_'), old('Mito Boost Rx', 'Flow 5 only')], ['Flow 5', 'Flow 5-25', 'Mito Boost']);
  assert.equal(singleFlowDose('Notes: nothing here'), '');

  // What the provider's note lists under "Therapies prescribed", up to the next heading. Not what it stops, and not
  // the EBOO procedure, which is no IV prescription.
  const note = ['Plan:', 'Therapies prescribed:', '**Continue IVRx: Mito Boost', 'IV EBOO Boost to be scheduled 7 and 3 days before AND after EBOO', 'New EBOO Rx: 3-6 sessions', '**Stop Mega C for now',
    '**New IVT: Foundational Flow 5 only alternating with Core restore 1-2x weekly', 'Mini Mito Boost on travel weeks', 'Therapies recommended:', 'Detox Prime'].join('\n');
  assert.deepEqual(listedIvs(note), ['Mito Boost', 'EBOO Boost', 'Core Restore', 'Flow', 'Mini MB']);
  assert.deepEqual([listedIvs('Therapies recommended:\nMito Boost'), listedIvs('Therapies prescribed:\n\nFollow Up:\nMito Boost')], [[], []]);
  // The IVs a line names, as an encounter's "Reason" does.
  assert.deepEqual([ivsNamedIn('IV Rx - Mito Boost'), ivsNamedIn('IV script: Mini MB + Dtx Prime'), ivsNamedIn('IV Rx Renewal'), ivsNamedIn('Foundational Flow 5 Only')], [['Mito Boost'], ['Mini MB', 'Detox Prime'], [], ['Flow']]);
  // A note with none of the words that are ever read is never worth opening again.
  assert.deepEqual([hasOrderText('Vitals reviewed. Follow up in 6 weeks.'), hasOrderText('IV Rx Start Date: 1/2/2026'), hasOrderText('Therapies prescribed:')], [false, true, true]);
  assert.ok(Number.isInteger(PARSER_VERSION) && PARSER_VERSION >= 2);
});

test('an order with a blank name is named only from the full contents of a known IV', () => {
  const nad = 'Nicotinamide Adenine Dinucleotide (NAD)';
  const cases = {
    'Mito Boost': `IV infusion of ${nad} 50mg/mL titration (start at 50mg then 100mg, 150mg, 200mg, 250mg). In 500mL of sterile water, Ascorbic Acid 500mg/mL, Plenamine 15%, Taurine 50mg/mL`,
    'Mini MB': `IV infusion of sterile water with Ascorbic Acid 500mg/mL with ${nad} 50mg/mL, Calcium Gluconate 100mg/mL, Plenamine 15%, Taurine 50mg/mL, Potassium Chloride 2meq/mL`,
    'Core Restore': `IV infusion of Normal Saline 0.9% with ${nad} 250mg, Calcium Gluconate 100mg/mL Plenamine 15%, Taurine 50mg/mL`,
    'EBOO Boost': 'IV infusion of Normal Saline 0.9% with Calcium Gluconate 100mg/mL Plenamine 15%, Taurine 50mg/mL',
    'Flow 5-25': `IV infusion of 25g titration | Ascorbic Acid 500mg/mL as tolerated 5g x2 then 25g. Glutathione: may be given with ${nad}`,
    MegaC: 'IV infusion of Sterile water with Ascorbic Acid 500mg/mL (Vitamin C 25g 50g 75g or 100g), Potassium Chloride',
    Chelation: 'IV infusion of Sterile water with Ascorbic Acid 500mg/mL with Calcium EDTA 1500mg. 5 Chelation IVs in a row and then a Foundational Flow 25g',
    'IV not named in note': `IV infusion of something new with ${nad}`,
  };
  for (const [name, text] of Object.entries(cases)) {
    for (const blank of ['', '=', 'IV']) {
      const [o] = parseIvOrders(`IV Prescription: ${blank}\n${text}\nIV Rx Start Date: 12/07/2026\nDuration: 20 weeks\nTotal number of IVs: 60`);
      assert.equal(o.ivName, name);
    }
  }
});

test('the chart header says whose note it is, not the word "Patient:" in the text', () => {
  const note = (name, body = '') => `${name}\n34 Y old Male, DOB: 01/02/1990\nAccount Number: 1\nProgress Notes\n${body}`;
  assert.equal(noteMatch('Alpha, Ann,(Annie)', note('Alpha, Ann', 'Plan for Patient: continue current protocol')), 'same');
  assert.equal(noteMatch('Alpha, Ann', note('Beta, Bob', 'Patient: continue current protocol')), 'different');
  assert.equal(noteMatch('Alpha, Ann', note('Alpha, Zoe')), 'first-name-differs');
  assert.equal(noteMatch('Alpha, Ann A', 'Patient: Ann Alpha DOB: 01/02/1990'), 'same');
  assert.equal(noteMatch('Alpha, Ann A', 'Patient: Bob Beta DOB: 01/02/1990'), 'different');
});

test('orders written with the form "Helixona Treatments Prescriptions" are read, and named from the form\'s own text', () => {
  const MITO = 'IV Infusion of 25g Ascorbic Acid 500mg/mL with Calcium Gluconate 100mg/mL, Plenamine 15%, Taurine 50mg/mL, B-Complex 100, Dexpanthenol 250mg/mL. Pushes of B12 5mg/mL, Pyridoxine 100mg/mL, Leucovorin 10mg/mL, Magnesium Sulfate 500mg/mL, L-Carnitine 500mg/mL.';
  const CELL = 'IV Infusion of 25g Ascorbic Acid 500mg/mL with Calcium Gluconate 100mg/mL, Plenamine 15%, Taurine 50mg/mL, B-Complex 100, Dexpanthenol 250mg/mL. Pushes of B12 5mg/mL Pyridoxine 100mg/mL, Leucovorin 10mg/mL, Magnesium Sulfate 500mg/mL, sodium chloride 0.9%, and L-Carnitine.';
  const MAST = 'IV infusion of Normal Saline 0.9%, and Diphenhydramine (Benadryl) 50mg/mL. With sequential pushes of Ondansetron (Zofran) 2mg/mL, Famotidine 20mg/2mL, Midazolam (Versed) 1mg/mL, and Ketorolac (Toradol) 30mg/mL.';
  // As the note shows it: the IV is not named, and Mito Boost and Cell Boost differ by a few words.
  const note = `Patient: Ann Alpha\nPlan:\n\tProcedures: \n    Helixona Treatments Prescriptions\nIV Prescription\nAscorbic Acid - IV Infusion - ${MITO}
Concurrent Infusion: Nicotinamide Adenine Dinucleotide (NAD) titration (50mg x2, 100mg x2, 200mg x2 up to 250mg)
Sequential Infusion: Patient may titrate as tolerated up to 1000mg (200mg, 400mg, 600mg, 800mg up to 1000mg)
Primary Diagnoses: E88.40 Mitochondrial metabolism disorder, G93.9 Disorder of brain, unspecified , K90.89 Other intestinal malabsorption\n \n \n
Standing Orders: Hydration NS 0.9% (250mL, 500mL, or 1000mL), Ondansetron 4mg\nFrequency/Duration: 2-3 IVs per week x 20 weeks (60 IVs)\nStart Date: 10/13/2026\nPrecautions/Comments: none
Non-Ascorbic Acid - IV Infusion: ${MAST}\nRocephin: Rocephin 1g\nStanding Orders: Ondansetron 4mg\nFrequency/Duration: 1 IV per week x 20 weeks (20)\nStart Date: 11/02/2026\n \n
Erchonia Laser\nLow-level laser therapy is prescribed.\nFrequency: 1x week\nDuration: 8 weeks\n`;
  const dx = [{ code: 'E88.40', name: 'Mitochondrial metabolism disorder' }, { code: 'G93.9', name: 'Disorder of brain, unspecified' }, { code: 'K90.89', name: 'Other intestinal malabsorption' }];
  assert.deepEqual(parseIvOrders(note).map(({ text, ...o }) => o), [
    { ivName: 'Mito Boost', nameFrom: 'contents', prescribedDate: '2026-10-13', expDate: '2027-03-02', quantity: 60, diagnoses: dx },
    // The second order has no diagnoses of its own: the prescription's are used. The laser's "Duration: 8 weeks" is not an IV.
    { ivName: 'MastC', nameFrom: 'contents', prescribedDate: '2026-11-02', expDate: '2027-03-22', quantity: 20, diagnoses: dx },
  ]);
  assert.match(parseIvOrders(note)[0].text, /^IV Prescription\nAscorbic Acid - IV Infusion - IV Infusion of 25g[^]*Start Date: 10\/13\/2026/);
  assert.doesNotMatch(parseIvOrders(note)[0].text, /Non-Ascorbic|Erchonia/); // the copy kept is of that order only
  assert.equal(parseIvOrders(note.replace(MITO, CELL))[0].ivName, 'Cell Boost');
  // A text the form does not have is not guessed, and neither is one between the two near twins.
  assert.equal(ivFromFormText(MITO.replace('L-Carnitine 500mg/mL', 'sodium chloride, L-Carnitine 500mg/mL')), '');
  assert.deepEqual(parseIvOrders(note.replace(MITO, 'IV Infusion of something new with Ascorbic Acid 500mg/mL and more words than six')).map((o) => [o.ivName, o.nameFrom]), [['IV not named in note', 'none'], ['MastC', 'contents']]);
  assert.equal(ivFromFormText(`${MITO.replace('Pushes of B12', 'Pushes of  B-12')}`), 'Mito Boost'); // a retouched word still reads
  // No start date or no frequency ticked: there is no order to keep.
  assert.deepEqual(parseIvOrders(note.replace(/Start Date:[^\n]*/g, 'Start Date:')), []);
  assert.deepEqual(parseIvOrders(note.replace(/Frequency\/Duration:[^\n]*/g, 'Frequency/Duration:')), []);
  // Written both ways in one note (as some are): once, from the older block.
  const both = `IV Prescription: Mito Boost\nIV infusion\nIV Rx Start Date: 10/13/2026\nDuration: 20 weeks\nTotal number of IVs: 60\n${'_'.repeat(40)}\n${note}`;
  assert.deepEqual(parseIvOrders(both).map((o) => [o.ivName, o.nameFrom, o.prescribedDate]), [['Mito Boost', 'note', '2026-10-13'], ['MastC', 'contents', '2026-11-02']]);
});

test('screen steps read a prescription written with the newer form; in a test chart, from whatever visit holds it', { skip: !chromium }, async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles' });
    context.setDefaultTimeout(5_000);
    const page = await context.newPage();
    await page.goto(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/ecw-mock.html')).href);
    await page.evaluate(() => {
      const CELL = 'IV Infusion of 25g Ascorbic Acid 500mg/mL with Calcium Gluconate 100mg/mL, Plenamine 15%, Taurine 50mg/mL, B-Complex 100, Dexpanthenol 250mg/mL. Pushes of B12 5mg/mL Pyridoxine 100mg/mL, Leucovorin 10mg/mL, Magnesium Sulfate 500mg/mL, sodium chloride 0.9%, and L-Carnitine.';
      const FLOW = 'IV Infusion of Ascorbic Acid 500mg/mL as tolerated 5g x2 10g x2 15g x2 20g x2 then 25g | Ascorbic Acid 500mg/mL, with Calcium Gluconate 100mg/mL, Magnesium Sulfate 500mg/mL. Pushes of B12 5mg/mL, B Complex 100, and Dexpanthenol 250mg/mL.';
      const form = (pt, acct, what, start) => [`Patient: ${pt} DOB: 01/02/1960 Account Number: ${acct}`, 'Plan:', 'Procedures:', 'Helixona Treatments Prescriptions', 'IV Prescription', `Ascorbic Acid - IV Infusion - ${what}`,
        'Primary Diagnoses: E88.40 Mitochondrial metabolism disorder, G93.9 Disorder of brain, unspecified', 'Standing Orders: Ondansetron 4mg', 'Frequency/Duration: 2-3 IVs per week x 20 weeks (60 IVs)', `Start Date: ${start}`,
        'Erchonia Laser', 'Frequency: 1x week', 'Duration: 8 weeks'].map((l) => `<div>${l}</div>`).join('');
      // A test chart: nothing is ever closed out (PEN), and the prescription sits in a visit of no particular kind.
      patients['Test, Tia'] = [['12/28/2099', '10:00 AM', 'Cell Boost', 'PEN', 'IV - 3', ''], ['10/13/2026', '09:00 AM', 'ErcCompEmp', 'PEN', '', form('Tia Test', '2001', CELL, '10/13/2026')]];
      // A patient: read from the follow-up visit as always; a pending visit of another kind is not opened.
      patients['Omega, Olga'] = [['12/28/2099', '11:00 AM', 'Flow 25', 'PEN', 'IV - 3', ''], ['12/10/2026', '09:00 AM', 'F/U', 'CHK', '', form('Olga Omega', '2002', FLOW, '12/09/2026')],
        ['11/05/2026', '09:00 AM', 'ErcCompPt', 'PEN', '', form('Olga Omega', '2002', CELL, '11/05/2026')]];
      visits[31] = [['Cell Boost', '10:00 AM', 'Test, Tia', 'PEN'], ['Flow 25', '11:00 AM', 'Omega, Olga', 'PEN']];
    });
    const out = await readAll(page, todayPT(), { answerTimeoutMs: 50, only: 3 });
    assert.deepEqual(out.prescriptions.map((p) => [p.patientName, p.ivName, p.nameFrom, p.prescribedDate, p.expDate, p.quantity, p.diagnoses.map((d) => d.code).join(' ')]), [
      ['Test, Tia', 'Cell Boost', 'contents', '2026-10-13', '2027-03-02', 60, 'E88.40 G93.9'],
      ['Omega, Olga', 'Flow 5-25', 'contents', '2026-12-09', '2027-04-28', 60, 'E88.40 G93.9'],
    ]);
    assert.deepEqual([out.unreadPatients, out.appointments.map((a) => a.rxRead)], [0, [true, true]]);
    assert.deepEqual(await page.evaluate(() => window.forbidden), []);
  } finally { await browser.close(); }
});
