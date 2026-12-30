// Prescriptions kept in eCW's Global Alerts ("IV Rx"). Everyone here is fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { alertsHeader, parseIvAlerts, stableId } from '../src/sync/ecw-parse.mjs';
import { applySync } from '../src/sync/apply.mjs';
import { fileStore } from '../src/shared/store.mjs';
import { mergeSameOrders, rxStatus } from '../src/shared/logic.mjs';
import * as views from '../src/web/views.mjs';

const today = '2026-12-30';
const read = (notes, expiry = '', name = 'IV Rx') => parseIvAlerts([{ name, notes, expiry }], today);
const one = (notes, expiry) => { const [f] = read(notes, expiry).found; return f && [f.ivName, f.prescribedDate, f.expDate, f.endFrom, f.yearGuessed]; };
const flags = (notes, expiry) => { const [f] = read(notes, expiry).found; return f && [f.ivName, f.prescribedDate, f.expDate, f.startGuessed, f.undated, f.asNeeded]; };

test('an "IV Rx" alert gives the IV and its dates, however the dates are written', () => {
  // The start in the notes, the end in the alert's own expiry date.
  assert.deepEqual(one('Mito Boost 9/18/26', '02/05/2027'), ['Mito Boost', '2026-09-18', '2027-02-05', 'alert', false]);
  assert.deepEqual(one('Mast Cell 9/3/26', '01/21/2027'), ['MastC', '2026-09-03', '2027-01-21', 'alert', false]);
  assert.deepEqual(one('Essential Aminos 10/01/2026', '02/18/2027'), ['Ess Amino', '2026-10-01', '2027-02-18', 'alert', false]);
  // Both in the notes: with dots or slashes, the year on both, on the end only, or four digits long.
  assert.deepEqual(one('Mito Boost 07.01.26 - 11.18.26'), ['Mito Boost', '2026-07-01', '2026-11-18', 'alert', false]);
  assert.deepEqual(one('Foundational Flow 25 (Titrate) 12.07 - 04.26.27'), ['Flow 5-25', '2026-12-07', '2027-04-26', 'alert', false]);
  assert.deepEqual(one('Foundational Flow 25 (Titrate) 11/20 - 04/09/2027'), ['Flow 5-25', '2026-11-20', '2027-04-09', 'alert', false]);
  assert.deepEqual(one('Mega C Titrate 03.02 - 07.20.26'), ['MegaC', '2026-03-02', '2026-07-20', 'alert', false]);
  // The titrate is one order for its whole range; a dose above it is its own IV.
  assert.equal(one('Flow (Titrate) 10.05.26 - 02.22.27')[0], 'Flow 5-25');
  assert.equal(one('Foundational Flow 50 11/02/26', '03/22/2027')[0], 'Flow 50');
  assert.equal(one('Foundational Flow Titrate (5g - 25g) 11/02/26', '03/22/2027')[0], 'Flow 5-25');
  // No year anywhere: the latest such period that has begun, or begins within a month. The row says so.
  assert.deepEqual(one('Mega C Titrate 08/15 - 01/02'), ['MegaC', '2026-08-15', '2027-01-02', 'alert', true]);
  assert.deepEqual(one('Mito Boost 01/20 - 06/09'), ['Mito Boost', '2027-01-20', '2027-06-09', 'alert', true]);
  assert.deepEqual(one('Mito Boost 02/20 - 07/10'), ['Mito Boost', '2026-02-20', '2026-07-10', 'alert', true]);
  // No end at all: the usual 20 weeks, and the row says that it is assumed.
  assert.deepEqual(one('Cellular Boost 9/3/26'), ['Cell Boost', '2026-09-03', '2027-01-21', 'assumed', false]);
  // Only the end is written: the start is put the usual 20 weeks before it, and the row says so.
  assert.deepEqual(flags('Mito Boost', '02/05/2027'), ['Mito Boost', '2026-09-18', '2027-02-05', true, false, false]);
  assert.deepEqual(flags('Mito Boost (Start with 50 mg NAD+ and titrate as tolerated. Max 500 mg)', '02/05/2027'), ['Mito Boost', '2026-09-18', '2027-02-05', true, false, false]);
  // Only the IV is written: no dates are made up here.
  assert.deepEqual(flags('Migraine PRN'), ['Migraine', '', '', false, true, true]);
  assert.deepEqual(flags('Foundational Flow 25 (Titrate)'), ['Flow 5-25', '', '', false, true, false]);
  // As needed.
  assert.equal(read('Migraine prn 12/1/26', '12/01/2027').found[0].asNeeded, true);
  assert.equal(read('Migraine prn 12/1/26', '12/01/2027').found[0].ivName, 'Migraine');
  assert.equal(read('Mito Boost 9/18/26', '02/05/2027').found[0].text, 'IV Rx: Mito Boost 9/18/26. Expiry Date: 02/05/2027');
});

test('only "IV Rx" alerts are prescriptions, and one that cannot be made out is counted, not guessed', () => {
  assert.deepEqual(read('NO NAD/GSH', '', 'IV Rx Notes'), { found: [], unread: 0 });
  assert.deepEqual(read('12.3', '', 'G6PD Result'), { found: [], unread: 0 });
  assert.deepEqual(read('Balance 2026 past due of $120', '', 'Billing'), { found: [], unread: 0 });
  assert.deepEqual(read('see chart'), { found: [], unread: 1 });            // no date, and not an IV the schedule knows
  assert.deepEqual(read('see chart', '02/05/2027'), { found: [], unread: 1 });
  assert.deepEqual(read('9/18/26', '02/05/2027'), { found: [], unread: 1 }); // no IV
  assert.deepEqual(read('Mito Boost 13/45/26'), { found: [], unread: 1 });   // not a date
  assert.deepEqual(read('Mito Boost 9/18/26', '02/05/2026'), { found: [], unread: 1 }); // ends before it starts
  assert.deepEqual(parseIvAlerts(undefined, today), { found: [], unread: 0 });
  assert.equal(parseIvAlerts([{ name: ' iv rx ', notes: 'Mito Boost 9/18/26', expiry: '02/05/2027' }], today).found.length, 1);
});

test('the alerts window says whose it is', () => {
  assert.deepEqual(alertsHeader('ALPHA, Ann A   \u{1F382}  Jan 02, 1960 (66 yo F)   \u{1F4C1}  Acct No. 1001'), { patient: 'ALPHA, Ann A', accountNumber: '1001' });
  assert.deepEqual(alertsHeader('Global Alerts  Alpha, Ann A \u{1F382} Jan 02, 1960 (66 yo F) \u{1F4C1} Acct No. 1001'), { patient: 'Alpha, Ann A', accountNumber: '1001' });
  assert.deepEqual(alertsHeader('× Global Alerts Beta, Bob DOB: 03/04/1970 Acct No: 1002'), { patient: 'Beta, Bob DOB:', accountNumber: '1002' });
  assert.deepEqual(alertsHeader(''), { patient: '', accountNumber: '' });
});

test('a prescription saved from an alert gives way to the note that has it, and the list says where one comes from', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-alerts-'));
  const store = fileStore(path.join(dir, 'db.json'));
  const base = { patientName: 'Gamma, Gia', ivName: 'Flow 5-25', prescribedDate: '2026-12-20', expDate: '2027-05-09', quantity: 0, used: 0, usedUnknown: true };
  const fromAlert = stableId('1003', 'Flow 5-25', '2026-12-20', 'alert');
  await applySync(store, { prescriptions: [{ ...base, ecwId: fromAlert, nameFrom: 'alert', endFrom: 'alert', alertText: 'IV Rx: Foundational Flow 25 (Titrate) 12/20/26. Expiry Date: 05/09/2027' }] });
  let [rx] = await store.list('rx');
  assert.deepEqual([rx.nameFrom, rx.alertText, rx.yearGuessed, rxStatus(rx, today)], ['alert', 'IV Rx: Foundational Flow 25 (Titrate) 12/20/26. Expiry Date: 05/09/2027', false, 'active']);
  await store.patch('rx', rx.id, { remarks: 'Starts after labs' });

  // On the list: where it comes from, under the IV's name.
  const html = views.rxListPage({ prescriptions: mergeSameOrders(await store.list('rx')), appointments: [], today });
  assert.match(html, /from the eCW Global Alert<\/span>/);
  assert.match(html, /title="No eCW note with this prescription was found\. It is what the patient's Global Alert in eCW says: IV Rx: Foundational Flow 25 \(Titrate\) 12\/20\/26\. Expiry Date: 05\/09\/2027\."/);

  // Later the doctor's note is read: the same prescription, written a day apart. The one from the alert goes, and what staff wrote on it stays.
  const fromNote = stableId('1003', 'Flow 5-25', '2026-12-21');
  const out = await applySync(store, { prescriptions: [{ ...base, ecwId: fromNote, prescribedDate: '2026-12-21', expDate: '2027-05-10', nameFrom: 'note', quantity: 60 }], renamed: [{ from: fromAlert, to: fromNote }] });
  assert.equal(out.rxRenamed, 1);
  const all = await store.list('rx');
  assert.deepEqual(all.map((r) => [r.nameFrom, r.prescribedDate, r.remarks]), [['note', '2026-12-21', 'Starts after labs']]);
  assert.doesNotMatch(views.rxListPage({ prescriptions: all, appointments: [], today }), /Global Alert/);
  fs.rmSync(dir, { recursive: true, force: true });
});
