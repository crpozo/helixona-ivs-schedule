// A prescription asked of the provider in a telephone or web encounter is a request until the provider answers there.
// Everyone here is fictional.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { providerAnswered } from '../src/sync/ecw-parse.mjs';
import { applySync } from '../src/sync/apply.mjs';
import { fileStore } from '../src/shared/store.mjs';
import { describeAppt, isRequested, matchRx, mergeSameOrders, rxStatus, trafficLight, USABLE_STATUSES } from '../src/shared/logic.mjs';
import * as views from '../src/web/views.mjs';

const today = '2026-12-30';

test('the provider has answered a request when the message or "Action Taken" says so', () => {
  const ask = 'Hi Dr. S, when you have a moment, kindly review and sign off on IVRx if agreeable to plan. Thank you! ';
  // Answers, as providers write them.
  assert.equal(providerAnswered(`${ask}Hello, encounter reviewed. Agree with plan and IV. Labs ordered and sent to pt for review. Thanks, Dr.S`), true);
  assert.equal(providerAnswered(`${ask}Chart reviewed, agree w plan Dr.S`), true);
  assert.equal(providerAnswered(`${ask}Agreed, thank you Dr.S`), true);
  assert.equal(providerAnswered('Hi Dr. S, I wanted to check in... Thank you, BR Hello, I see it was an error on my part, please see new Mito Boost Rx Thanks, dr.S'), true);
  assert.equal(providerAnswered('Hi, need the Rx renewed for this pt. Thanks', 'Sample, Sam 02/02/2026 10:15:02 AM PST > done per request'), true);
  assert.equal(providerAnswered(`${ask}Approved. Dr.S`), true);
  // Requests, and what is not an answer.
  assert.equal(providerAnswered(ask), false);
  assert.equal(providerAnswered('Hello Dr S This patient has an expired IVRx. Please review and renew the prescription for the requested start date. Thank you.'), false);
  assert.equal(providerAnswered('Hi, Need the Rx renewed for this pt please, see the Rx below, thanks!'), false);
  assert.equal(providerAnswered('Can we please get a script for Core Restore for this pt Thank you -BR'), false);
  assert.equal(providerAnswered('Hi Dr. S, if you agree with the plan, please sign the IVRx. Thank you!'), false);
  assert.equal(providerAnswered('Hi, I sent you the Rx. :) BR Hi, I need the start date you need this Rx for. Thanks, Dr.S'), false); // a question back
  assert.equal(providerAnswered('Hello Dr S ... Thank you.', 'Nurse, Nan 12/29/2026 3:15:22 PM PST > Sent to provider. Patient is aware'), false);
  assert.equal(providerAnswered('', ''), false);
  assert.equal(providerAnswered(undefined, undefined), false);
});

const base = { source: 'ecw', patientName: 'Beta, Bob', quantity: 60, used: 0, usedUnknown: true, visitCount: 0, notes: [], remarks: '' };
const old = { ...base, id: 'ecw-old', ecwId: 'old', ivName: 'Mito Boost', prescribedDate: '2026-07-24', expDate: '2026-12-11', usedUnknown: false, used: 14, nameFrom: '' };
const asked = { ...base, id: 'ecw-asked', ecwId: 'asked', ivName: 'Mito Boost', prescribedDate: '2026-12-12', expDate: '2027-05-01', nameFrom: 'contents', requested: true, requestedOn: '2026-12-29' };

test('a request is not a prescription: it has its own status, no IV is given under it, and it renews nothing', () => {
  assert.equal(rxStatus(asked, today), 'requested');
  assert.ok(isRequested(asked) && !USABLE_STATUSES.includes('requested'));
  assert.equal(rxStatus({ ...asked, requested: false }, today), 'active');
  // On the day's sheet the visit is red, and it says why.
  const appt = { patientName: 'Beta, Bob', ivName: 'Mito Boost', date: today, status: 'scheduled', rxRead: true };
  assert.equal(matchRx(appt, [old, asked]).id, 'ecw-asked');
  const d = describeAppt(appt, [old, asked]);
  assert.deepEqual([d.status, d.dose, d.warning], ['requested', '', 'Rx requested in eCW on 12/29/2026, not signed by the provider yet']);
  assert.equal(trafficLight(appt, [old, asked]).level, 'red');
  // On the list the old one stays Expired (not "Renewed"), and the request says what it is.
  const html = views.rxListPage({ prescriptions: mergeSameOrders([old, asked]), appointments: [], today });
  const row = (id) => html.split('<tr data-search="').find((r) => r.includes(`data-id="${id}"`));
  assert.match(row('ecw-old'), /data-status="expired"/);
  assert.match(row('ecw-asked'), /data-status="requested"/);
  assert.match(row('ecw-asked'), /class="tag requested"[^>]*>Requested</);
  assert.match(row('ecw-asked'), /requested in eCW 12\/29\/2026, not signed yet/);
  assert.match(html, /1 requested/);
  // Once the provider has answered, it is the renewal.
  const signed = views.rxListPage({ prescriptions: mergeSameOrders([old, { ...asked, requested: false, requestedOn: '' }]), appointments: [], today });
  assert.match(signed.split('<tr data-search="').find((r) => r.includes('data-id="ecw-old"')), /data-status="renewed"/);
});

test('a request whose dates have passed is history, and one that matches a signed prescription is not shown apart', () => {
  // Asked for in February, never answered: by now nothing is due on it, and it says nothing about today's visit.
  const longAgo = { ...asked, id: 'ecw-long-ago', ecwId: 'long-ago', prescribedDate: '2026-02-01', expDate: '2026-06-21', requestedOn: '2026-01-28' };
  assert.equal(rxStatus(longAgo, today), 'unsigned');
  assert.equal(rxStatus(longAgo, '2026-03-01'), 'requested');
  const appt = { patientName: 'Beta, Bob', ivName: 'Mito Boost', date: today, status: 'scheduled', rxRead: true };
  assert.equal(matchRx(appt, [longAgo]), null);
  assert.equal(describeAppt(appt, [old, longAgo]).warning, 'Rx expired 12/11/2026');
  const html = views.rxListPage({ prescriptions: mergeSameOrders([old, longAgo]), appointments: [], today });
  const row = html.split('<tr data-search="').find((r) => r.includes('data-id="ecw-long-ago"'));
  assert.match(row, /data-status="unsigned"/);
  assert.match(row, /class="tag unsigned"[^>]*>Never signed</);
  assert.match(row, /requested in eCW 1\/28\/2026, never signed/);
  assert.doesNotMatch(html, /\d+ requested/); // not among what needs attention

  // The provider signed it in a note with the dates a day apart: one prescription, with the request's file beside its own.
  const signedNote = { ...base, id: 'ecw-signed', ecwId: 'signed', ivName: 'Mito Boost', prescribedDate: '2026-12-13', expDate: '2027-05-02', nameFrom: '', usedUnknown: false, used: 1, usedAsOf: '2026-12-28', notes: [{ key: 'notes/signed/2026-12-28.pdf', date: '2026-12-28' }] };
  const ask = { ...asked, notes: [{ key: 'notes/asked/2026-12-29-tel.pdf', date: '2026-12-29', kind: 'tel' }], remarks: 'Asked Dr. Sample' };
  const merged = mergeSameOrders([old, ask, signedNote]);
  assert.deepEqual(merged.map((r) => [r.id, rxStatus(r, today)]), [['ecw-old', 'expired'], ['ecw-signed', 'active']]);
  assert.deepEqual([merged[1].notes.map((n) => n.key), merged[1].remarks, merged[1].members], [['notes/signed/2026-12-28.pdf', 'notes/asked/2026-12-29-tel.pdf'], 'Asked Dr. Sample', ['ecw-signed', 'ecw-asked']]);
  // A request for the next period is not the one that is running: it stays a row of its own.
  const next = { ...asked, id: 'ecw-next', ecwId: 'next', prescribedDate: '2027-05-03', expDate: '2027-09-20', requestedOn: '2026-12-29' };
  assert.deepEqual(mergeSameOrders([signedNote, next]).map((r) => [r.id, rxStatus(r, today)]), [['ecw-signed', 'active'], ['ecw-next', 'requested']]);
  // Another IV asked for on the same dates is another prescription.
  assert.equal(mergeSameOrders([signedNote, { ...ask, id: 'ecw-other', ecwId: 'other', ivName: 'Core Restore' }]).length, 2);
});

test('the same order read from a note as well is a prescription, and staff can say that a request was signed', async () => {
  // From the IV note of the first visit under it: the same IV and start date.
  const fromNote = { ...base, id: 'ecw-note', ecwId: 'note', ivName: 'Mito Boost', prescribedDate: '2026-12-12', expDate: '2027-05-01', usedUnknown: false, used: 1, usedAsOf: '2026-12-28', nameFrom: '' };
  const [one] = mergeSameOrders([asked, fromNote]);
  assert.deepEqual([one.requested, rxStatus(one, today)], [false, 'active']);
  assert.equal(mergeSameOrders([asked, { ...asked, id: 'ecw-asked2', ecwId: 'asked2', expDate: '2027-05-02' }])[0].requested, true); // asked for twice is still asked for

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-requested-'));
  const store = fileStore(path.join(dir, 'db.json'));
  const pull = (more = {}) => applySync(store, { prescriptions: [{ ...asked, ...more }] });
  await pull();
  let rx = await store.get('rx', 'ecw-asked');
  assert.deepEqual([rx.requested, rx.requestedOn, rxStatus(rx, today)], [true, '2026-12-29', 'requested']);
  // Staff know the provider signed it: their word stands, also after the next read still finds no answer.
  await store.patch('rx', 'ecw-asked', { confirmed: { at: '2026-12-30T16:00:00Z', by: 'nurse@example.org' } });
  await pull();
  rx = await store.get('rx', 'ecw-asked');
  assert.deepEqual([rx.requested, Boolean(rx.confirmed?.at), rxStatus(rx, today)], [true, true, 'active']);
  assert.match(views.rxFormPage({ rx, row: rx, prescriptions: [rx], appointments: [], today }), /Marked as signed 12\/30\/2026 <span[^>]*>by nurse<\/span>\. It counts as a prescription\./);
  // The provider answers in eCW: the next read says so.
  await pull({ requested: false, requestedOn: '' });
  rx = await store.get('rx', 'ecw-asked');
  assert.deepEqual([rx.requested, rx.requestedOn], [false, '']);
  fs.rmSync(dir, { recursive: true, force: true });
});
