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
import { isIvResource, parseIvNote, parseIvOrders, noteMatch, samePatient, time12To24, usDateToIso } from '../src/sync/ecw-parse.mjs';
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
    quantity: 10, used: 4, accountNumber: '1001', patient: 'Ann Alpha', diagnoses: [{ code: 'R53.83', name: '' }],
  });
  // "tbd" and no ordering provider (as on Mito Boost notes): number unknown, not zero.
  const tbd = parseIvNote('Account Number: 7 IVRx Start Date: 09-18-2026 IVRx End Date: 02-05-2027 Total Infusion Time: 45 min Treatment #: tbd');
  assert.deepEqual([tbd.prescribedDate, tbd.expDate, tbd.used, tbd.quantity, tbd.prescriber], ['2026-09-18', '2027-02-05', null, 0, '']);
  // The earlier wording still reads.
  const older = parseIvNote('IV Prescription: Mito Boost Rx Start Date: 1/9/2026 Rx End Date: 5/29/2026 Total: 10 This is IV treatment # 3/10');
  assert.deepEqual([older.ivName, older.used, older.quantity], ['Mito Boost', 3, 10]);
  assert.equal(parseIvNote('Chief Complaint: follow up'), null); // a visit that has not happened yet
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
      // Newest note has no end date and "NEED RX": dates from the visit left in ARR, number from the one before.
      ['Beta, Bob', 'MegaC 75g', '2026-11-01', '2027-03-20', 2, 8, false, '2026-11-24', 'Dana Demo, NP'],
      // Written only in a web encounter whose reason says "IV Script".
      ['Beta, Bob', 'MastC', '2026-12-03', '2027-04-22', 0, 60, true, '', 'Sample, Sam'],
    ]);
    // Visits given under each prescription: 11/30 for Ann's first Mito Boost, 12/14 for its renewal,
    // none for the MegaC (its only visit was after it expired).
    assert.deepEqual(out.prescriptions.map((p) => p.visitCount), [1, 0, 1, 0, 2, 0]);
    // Given after the last written number: Bob's note of 11/24 says 2, and he had another on 12/2.
    assert.deepEqual(out.prescriptions.map((p) => p.usedSince), [0, 0, 0, 0, 1, 0]);
    assert.deepEqual(out.prescriptions.map((p) => p.nameFrom ?? ''), ['', '', 'contents', 'none', '', 'note']);
    // Gia's only visit has not happened yet, so there is no note to read: nothing found, no failure.
    assert.equal(out.unreadPatients, 0);
    // Gia's Flow 10 and Bob's Flow 25 have never been given before.
    assert.deepEqual(out.problems, { // twice each: the day's read, then the first full read
      'read-but-no-prescription': 2, 'todays-iv:never-given-before': 4,
      'order-from-provider-note:name-from-contents': 2, 'order-from-provider-note:name-from-none': 2,
      'order-from-provider-note:name-from-note': 2,
      'phone:inactive-user': 2, // a call about an IV with no order in it
    });
    assert.deepEqual(out.appointments.map((a) => a.rxRead), [null, true, true, true, true, true]);

    // One column only, keeping PDF copies of the notes used.
    await page.goto(pathToFileURL(fixture).href);
    const pdfs = new Map();
    const one = await readAll(page, today, { answerTimeoutMs: 50, only: 1, saveNote: async (k, b) => { pdfs.set(k, b); } });
    assert.deepEqual(one.covered, { date: today, columns: [1] });
    assert.ok(one.appointments.length === 3 && one.appointments.every((a) => a.column === 1));
    const ann = one.prescriptions.find((p) => p.ivName === 'Mito Boost');
    assert.deepEqual(ann.notes.map((n) => n.date), ['2026-12-14', '2026-11-30', '2026-12-08']); // dates note, number note, provider's order
    for (const n of ann.notes) assert.equal(Buffer.from(pdfs.get(n.key)).subarray(0, 5).toString(), '%PDF-');
    if (process.env.KEEP_PDF) (await import('node:fs')).writeFileSync(process.env.KEEP_PDF, pdfs.get(ann.notes[1].key));
    assert.equal(one.problems['pdf-not-saved'], undefined);
    assert.deepEqual(await page.evaluate(() => window.forbidden), []);

    // On later mornings only the web/telephone encounters that announce an IV order are opened.
    await page.goto(pathToFileURL(fixture).href);
    const later = await readAll(page, today, { answerTimeoutMs: 50, only: 2, history: new Set(['beta, bob']) });
    assert.ok(later.prescriptions.some((p) => p.ivName === 'MastC') && !later.appointments[0].fullRead);
    assert.equal(await page.evaluate(() => window.phoneOpened), 2);
    assert.deepEqual(await page.evaluate(() => window.forbidden), []);

    // Recently read patients are not opened again when going through earlier days.
    await page.goto(pathToFileURL(fixture).href);
    const skip = await readAll(page, today, { answerTimeoutMs: 50, only: 2, history: new Set(['beta, bob']), known: new Set(['beta, bob']) });
    assert.equal(skip.prescriptions.length, 0);
    assert.deepEqual([skip.unreadPatients, skip.appointments[0].rxRead, skip.appointments[0].justRead], [0, true, false]);

    // One of Bob's notes is under another surname: it is not used, the others are. If all of them are, nothing is.
    for (const [which, expected] of [[/11\/24/, 0], [/./, 1]]) {
      await page.goto(pathToFileURL(fixture).href);
      await page.evaluate((re) => { for (const v of patients['Beta, Bob']) if (new RegExp(re).test(v[0])) v[5] = v[5].replaceAll('Bob Beta', 'Bob Other'); }, which.source);
      const other = await readAll(page, today, { answerTimeoutMs: 50, only: 2 });
      assert.equal(other.unreadPatients, expected);
      const mega = other.prescriptions.find((p) => p.ivName === 'MegaC 75g');
      if (expected) assert.equal(other.prescriptions.length, 0);
      else { assert.equal(mega.expDate, '2027-03-20'); assert.equal(mega.usedUnknown, true); assert.ok(other.problems['note-under-another-surname']); }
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
