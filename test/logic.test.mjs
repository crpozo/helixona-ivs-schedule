import test from 'node:test';
import assert from 'node:assert/strict';
import { canonIv, sameIv, isCashVisit, isNonInfusion, describeAppt, fmtDate, fmtTime, isIsoDate, matchRx, mergeSameOrders, parseRx, rxStatus, todayPT, trafficLight, uncoveredVisits } from '../src/shared/logic.mjs';

const rx = (o = {}) => ({ id: 'r', patientName: 'Pat One', ivName: 'Mito Boost', prescribedDate: '2026-02-23', expDate: '2026-07-13', quantity: 10, used: 3, ...o });

test('todayPT uses California time, not UTC', () => {
  assert.equal(todayPT(new Date('2026-12-21T05:00:00Z')), '2026-12-20'); // 9pm PST the day before
  assert.equal(todayPT(new Date('2026-12-21T14:00:00Z')), '2026-12-21'); // 6am PST
});

test('date helpers', () => {
  assert.equal(fmtDate('2026-07-13'), '7/13/2026');
  assert.equal(fmtTime('14:05'), '2:05 PM');
  assert.equal(fmtTime('00:30'), '12:30 AM');
  assert.equal(isIsoDate('2026-02-30'), false);
});

test('rxStatus', () => {
  assert.equal(rxStatus(rx(), '2026-03-01'), 'active');
  assert.equal(rxStatus(rx(), '2026-07-13'), 'expiring'); // last valid day
  assert.equal(rxStatus(rx(), '2026-07-14'), 'expired');
  assert.equal(rxStatus(rx(), '2026-07-01'), 'expiring');
  assert.equal(rxStatus(rx(), '2026-02-01'), 'pending');
  assert.equal(rxStatus(rx({ used: 10 }), '2026-03-01'), 'completed');
  assert.equal(rxStatus(rx({ quantity: 0, used: 50 }), '2026-03-01'), 'active'); // unknown quantity
});

test('matchRx prefers a prescription valid on the appointment date', () => {
  const old = rx({ id: 'old', prescribedDate: '2026-02-23', expDate: '2026-07-13' });
  const cur = rx({ id: 'cur', prescribedDate: '2026-07-21', expDate: '2026-12-08' });
  const appt = { date: '2026-08-01', patientName: ' pat  one ', ivName: 'MITO BOOST' };
  assert.equal(matchRx(appt, [old, cur]).id, 'cur');
  assert.equal(matchRx({ ...appt, ivName: 'Vitamin C' }, [old, cur]), null);
});

test('describeAppt flags an IV scheduled on an expired prescription', () => {
  const d = describeAppt({ date: '2026-07-14', patientName: 'Pat One', ivName: 'Mito Boost' }, [rx()]);
  assert.equal(d.status, 'expired');
  assert.equal(d.warning, 'Rx expired 7/13/2026');
  assert.equal(d.dose, 'IV 4 of 10');
});

test('describeAppt: no prescription, used up, already given', () => {
  assert.equal(describeAppt({ date: '2026-03-01', patientName: 'Nobody', ivName: 'X' }, [rx()]).warning, 'No prescription on file');
  assert.match(describeAppt({ date: '2026-03-01', patientName: 'Pat One', ivName: 'Mito Boost' }, [rx({ used: 10 })]).warning, /already given/);
  const given = describeAppt({ date: '2026-03-01', patientName: 'Pat One', ivName: 'Mito Boost', status: 'given' }, [rx({ used: 4 })]);
  assert.equal(given.dose, 'IV 4 of 10');
  assert.equal(given.warning, '');
});

test('parseRx validates', () => {
  assert.equal(parseRx(rx()).errors.length, 0);
  assert.ok(parseRx(rx({ expDate: '2026-01-01' })).errors.length);
  assert.ok(parseRx({}).errors.length >= 4);
});

test('draws and port access are not infusions; a missing number falls back to the visit count', () => {
  for (const t of ['Lab Draw', 'Quest Draw', 'G6PD Draw', 'PortAcc', 'PortDeAcc', 'PortDecAccess', 'PRP Prep']) assert.ok(isNonInfusion(t), t);
  for (const t of ['Mito Boost', 'MegaC 75g', 'Flow 25', 'Ess Amino']) assert.ok(!isNonInfusion(t), t);
  const appt = { date: '2026-03-01', patientName: 'Pat One', ivName: 'Mito Boost' };
  assert.equal(describeAppt({ ...appt, ivName: 'Quest Draw' }, [rx()]).warning, '');
  assert.equal(describeAppt({ ...appt, ivName: 'PRP Prep' }, [rx()]).warning, '');
  assert.equal(describeAppt(appt, [rx({ usedUnknown: true, visitCount: 9, used: 0, quantity: 0 })]).dose, 'IV #10');
  assert.equal(describeAppt(appt, [rx({ used: 35, quantity: 60, usedAsOf: '2026-02-25', usedSince: 3 })]).dose, 'IV 39 of 60');
});

test('an unread patient is never reported as having no prescription', () => {
  const appt = { date: '2026-03-01', patientName: 'Pat One', ivName: 'Flow 25' };
  assert.match(describeAppt({ ...appt, rxRead: false }, []).warning, /could not be read/);
  assert.equal(describeAppt({ ...appt, rxRead: true }, [rx()]).warning, 'No Flow 25 prescription found in recent eCW notes (current Rx: Mito Boost)');
});

test('a renewal in a follow-up note clears the expired flag; an unnamed one is only pointed out', () => {
  const appt = { date: '2026-12-21', patientName: 'Pat One', ivName: 'Mito Boost' };
  const old = rx({ expDate: '2026-12-09' });
  const renewed = rx({ id: 'n', prescribedDate: '2026-12-07', expDate: '2027-04-26', quantity: 60, used: 0, usedUnknown: true, visitCount: 1 });
  assert.match(describeAppt(appt, [old]).warning, /expired 12\/9\/2026/);
  assert.equal(describeAppt(appt, [old, renewed]).warning, '');
  assert.equal(describeAppt(appt, [old, renewed]).rx.id, 'n');
  const unnamed = { ...renewed, ivName: 'IV not named in note', nameFrom: 'none' };
  assert.match(describeAppt(appt, [old, unnamed]).warning, /expired 12\/9\/2026\. A newer Rx \(12\/7\/2026/);
});

test('IV names written differently are the same IV', () => {
  const pairs = { 'Modified Mito Boost Rx': 'Mito Boost', MitoBoost: 'Mito Boost', 'Mini Mito Boost': 'Mini MB', 'Core Rest': 'Core Restore', 'Dtx Prime': 'Detox Prime', 'Foundational Flow Titrate (5g - 25g)': 'Flow 5-25', 'Foundational Flow 25g': 'Flow 25', 'Essential Amino Acid': 'Ess Amino', 'Mast Cell IV': 'MastC', Hydration: 'Hydration', 'Mega C 75 g': 'MegaC 75g' };
  assert.equal(canonIv('Cellular Boost'), 'Cell Boost');
  assert.equal(canonIv('Cognitive Support'), 'Cog Supp');
  for (const [a, b] of Object.entries(pairs)) assert.equal(canonIv(a), b);
  assert.ok(sameIv('Flow 15', 'Foundational Flow') && !sameIv('Flow 15', 'Flow 25') && !sameIv('Mini MB', 'Mito Boost'));
  assert.ok(sameIv('Flow 20', 'Flow 5-25') && sameIv('Flow 5-25', 'Flow 5-25') && !sameIv('Flow 50', 'Flow 5-25'));
});

test('one order read from two notes is listed once, with its number and both PDFs', () => {
  const a = rx({ id: 'a', source: 'ecw', used: 0, usedUnknown: true, notes: [{ key: 'fu' }] });
  const b = rx({ id: 'b', source: 'ecw', used: 9, notes: [{ key: 'iv' }] });
  const out = mergeSameOrders([a, b, rx({ id: 'c', source: 'ecw', expDate: '2030-01-01' })]);
  assert.deepEqual(out.map((r) => [r.id, r.used, r.notes?.length ?? 0]), [['b', 9, 2], ['c', rx().used, 0]]);
});

test('IV visits that no prescription covered on their day are found, one row per patient and IV', () => {
  const visit = (id, patientName, date, ivName, more = {}) => ({ id, patientName, date, time: '09:00', column: 1, ivName, status: 'given', ...more });
  const prescriptions = [
    rx({ id: 'mito', patientName: 'Ann Alpha', prescribedDate: '2026-07-30', expDate: '2026-12-17' }),
    // Asked for in eCW to follow it, and not signed yet: it covers nothing, but the row says that it was asked for.
    rx({ id: 'mito-ask', patientName: 'Ann Alpha', prescribedDate: '2026-12-18', expDate: '2027-05-07', requested: true, requestedOn: '2026-12-30', source: 'ecw' }),
    rx({ id: 'flow', patientName: 'Bob Beta', ivName: 'Flow 5-25', prescribedDate: '2026-11-12', expDate: '2027-04-01' }),
    // All its doses given since: on the days of those visits it was in force all the same.
    rx({ id: 'done', patientName: 'Cy Gamma', ivName: 'MegaC 75g', prescribedDate: '2026-10-01', expDate: '2027-02-18', quantity: 6, used: 6 }),
    rx({ id: 'prn', patientName: 'Cy Gamma', ivName: 'Migraine', prescribedDate: '2026-01-05', expDate: '2026-05-25', asNeeded: true }),
    rx({ id: 'later', patientName: 'Dee Delta', ivName: 'Core Restore', prescribedDate: '2026-12-21', expDate: '2027-05-10' }),
  ];
  const appointments = [
    visit('a1', 'Ann Alpha', '2026-12-11', 'Mito Boost'),                       // covered
    visit('a2', 'Ann Alpha', '2026-12-30', 'Mito Boost', { status: 'scheduled' }),
    visit('a3', 'Ann Alpha', '2026-12-22', 'Mito Boost'),
    visit('a4', 'Ann Alpha', '2026-12-23', 'Lab Draw'),                         // not an infusion
    visit('a5', 'Ann Alpha', '2026-10-02', 'Mito Boost'),                       // covered, and before the days asked about anyway
    visit('b1', 'Bob Beta', '2026-12-18', 'Dtx Prime', { rxRead: true }),       // no such prescription at all
    visit('b2', 'Bob Beta', '2026-12-20', 'Flow 10'),                           // a dose of his titrate: covered
    visit('c1', 'Cy Gamma', '2026-12-05', 'MegaC 75g'),
    visit('c2', 'Cy Gamma', '2026-12-06', 'Migraine'),                          // as needed: no end to run past
    visit('d1', 'Dee Delta', '2026-12-14', 'Core Rest'),                        // given a week before its prescription starts
    visit('e1', 'Eve Echo', '2026-12-29', 'Mito Boost', { rxRead: false }),     // her chart could not be read
    visit('f1', 'Fay Foxtrot', '2026-12-28', 'CASH Rocephin'),                  // paid in cash: no prescription is needed
  ];
  // A cash visit is an IV with nothing to check: no light and no warning, whatever is on file.
  assert.deepEqual([isCashVisit('CASH Rocephin'), isCashVisit(' cash Mast'), isCashVisit('Cashew'), isCashVisit('Mito Boost'), isNonInfusion('CASH Rocephin')], [true, true, false, false, false]);
  const cash = trafficLight(appointments.at(-1), prescriptions);
  assert.deepEqual([cash.status, cash.level, cash.warning, cash.rx], ['cash', '', '', null]);
  const rows = uncoveredVisits(appointments, prescriptions, { from: '2026-11-01', to: '2026-12-30' });
  assert.deepEqual(rows.map((r) => [r.patientName, r.ivName, r.visits.map((v) => [v.date, v.given]), r.rx?.id ?? null, r.ask?.id ?? null, r.unread]), [
    ['Ann Alpha', 'Mito Boost', [['2026-12-22', true], ['2026-12-30', false]], 'mito', 'mito-ask', false], // the latest uncovered visit first
    ['Eve Echo', 'Mito Boost', [['2026-12-29', true]], null, null, true],
    ['Bob Beta', 'Dtx Prime', [['2026-12-18', true]], null, null, false],
    ['Dee Delta', 'Core Restore', [['2026-12-14', true]], 'later', null, false],
  ]);
  // Once the renewal is signed, her visits are covered and she leaves the list.
  const signed = prescriptions.map((p) => (p.id === 'mito-ask' ? { ...p, requested: false } : p));
  assert.ok(!uncoveredVisits(appointments, signed, { from: '2026-11-01', to: '2026-12-30' }).some((r) => r.patientName === 'Ann Alpha'));
  assert.deepEqual(uncoveredVisits(appointments, prescriptions, { from: '2026-12-31', to: '2027-01-31' }), []);
});

test('traffic light: red and yellow always say why', async () => {
  const { trafficLight } = await import('../src/shared/logic.mjs');
  const appt = { patientName: 'A, B', ivName: 'Mito Boost', date: '2026-12-22', status: 'scheduled' };
  const rx = { id: 'r', patientName: 'A, B', ivName: 'Mito Boost', prescribedDate: '2026-10-01', expDate: '2027-04-01', quantity: 60, used: 5 };
  const light = (change, a = {}) => { const t = trafficLight({ ...appt, ...a }, change ? [{ ...rx, ...change }] : []); return [t.level, t.reason]; };
  assert.deepEqual(light({}), ['green', '']);
  assert.deepEqual(light({ expDate: '2026-12-10' }), ['red', 'Rx expired 12/10/2026']);
  assert.deepEqual(light({ used: 60 }), ['red', 'All 60 prescribed IVs already given']);
  assert.equal(light(null)[0], 'red');
  assert.deepEqual(light({ expDate: '2026-12-24' }), ['yellow', 'Rx expires 12/24/2026']);
  assert.deepEqual(light({ used: 59 }), ['yellow', 'Last IV of this Rx']);
  assert.deepEqual(light({ used: 0, usedUnknown: true, visitCount: 59 }), ['yellow', 'Last IV of this Rx']);
  assert.deepEqual(light(null, { ivName: 'Lab Draw' }), ['', '']);
});

test('a titrate is one row whatever doses were given under it, other prescriptions stay their own, and a Flow 25 visit can be given under the Mega C titrate', async () => {
  const { givenCount, sameLine, titrateOf, trafficLight } = await import('../src/shared/logic.mjs');
  assert.deepEqual(['Flow 5', 'Foundational Flow 25g', 'Flow 5-25', 'Flow 50', 'MegaC', 'Mega C 75 g', 'Mito Boost'].map(titrateOf), ['Flow 5-25', 'Flow 5-25', 'Flow 5-25', '', 'MegaC', 'MegaC', '']);
  // The Mega C titrate starts at 25 g: a Flow 25 visit counts under it, the lower doses do not.
  assert.ok(sameIv('Flow 25', 'MegaC') && !sameIv('Flow 20', 'MegaC') && !sameIv('MegaC 25g', 'Flow 5-25') && !sameIv('Flow 50', 'MegaC'));
  // For renewals the clinic follows vitamin C as one line: a Flow 50 is renewed as a Flow titrate, a Flow titrate as Mega C.
  assert.ok(sameLine('Flow 5-25', 'MegaC') && sameLine('Flow 10', 'Flow 25') && sameLine('Flow 50', 'Flow 5-25') && sameLine('MegaC 50g', 'MegaC') && !sameLine('Flow 5-25', 'Mito Boost') && sameLine('Core Rest', 'Core Restore'));

  const row = (id, ivName, more = {}) => ({ id, patientName: 'Tess Titrate', ivName, prescribedDate: '2030-08-06', expDate: '2030-12-24', quantity: 60, used: 0, usedUnknown: false, usedAsOf: '', usedSince: 0, visitCount: 0, source: 'ecw', nameFrom: '', notes: [{ key: `k-${id}`, date: '2030-08-06' }], ...more });
  const rows = [
    row('f5', 'Flow 5', { used: 2, usedAsOf: '2030-08-18' }), row('f10', 'Flow 10', { used: 3, usedAsOf: '2030-08-25' }),
    row('f25', 'Flow 25', { used: 17, usedAsOf: '2030-11-13', usedSince: 1, remarks: 'call before' }),
    row('order', 'Flow 5-25', { usedUnknown: true, visitCount: 16, nameFrom: 'note', expDate: '2030-12-25', prescriber: 'Sam Sample, MD', diagnoses: [{ code: 'E88.40', name: '' }] }),
    row('later', 'Flow 25', { prescribedDate: '2030-12-26', expDate: '2031-05-15', used: 1, usedAsOf: '2030-12-27' }), // another prescription: other start date
    row('f50', 'Flow 50', { prescribedDate: '2030-02-02', expDate: '2030-06-22' }), row('mb', 'Mito Boost'),
    row('hand', 'Flow 20', { source: 'manual' }),                        // entered by staff: left as entered
    row('unnamed', 'IV not named in note', { nameFrom: 'none' }),
    { ...row('other', 'Flow 15', { used: 4, usedAsOf: '2030-09-01' }), patientName: 'Someone Else' }, // alone: stays "Flow 15"
    row('m50', 'MegaC 50g', { prescribedDate: '2030-01-05', expDate: '2030-05-25', used: 6, usedAsOf: '2030-03-01' }), row('m75', 'MegaC 75g', { prescribedDate: '2030-01-05', expDate: '2030-05-25', used: 9, usedAsOf: '2030-04-01' }),
  ];
  const out = mergeSameOrders(rows);
  assert.deepEqual(out.map((r) => [r.id, r.ivName]), [['order', 'Flow 5-25'], ['later', 'Flow 25'], ['f50', 'Flow 50'], ['mb', 'Mito Boost'], ['hand', 'Flow 20'], ['unnamed', 'IV not named in note'], ['other', 'Flow 15'], ['m75', 'MegaC']]);
  const [flow, , , , , , , mega] = out;
  // The doctor's order is the record kept and its end date decides; the count is the latest treatment number plus the visits since.
  assert.deepEqual([flow.expDate, givenCount(flow), flow.usedAsOf, flow.doses, flow.prescriber, flow.remarks, flow.diagnoses.length, flow.notes.map((n) => n.key)],
    ['2030-12-25', 18, '2030-11-13', [5, 10, 25], 'Sam Sample, MD', 'call before', 1, ['k-order', 'k-f5', 'k-f10', 'k-f25']]);
  // No order was read: the note with the latest number stands for the prescription.
  assert.deepEqual([mega.id, givenCount(mega), mega.usedAsOf, mega.doses], ['m75', 9, '2030-04-01', [50, 75]]);
  // Nothing typed anywhere: the visits counted.
  const counted = mergeSameOrders([row('a', 'Flow 5', { usedUnknown: true, visitCount: 2 }), row('b', 'Flow 10', { usedUnknown: true, visitCount: 5 })])[0];
  assert.deepEqual([counted.ivName, givenCount(counted), counted.usedUnknown], ['Flow 5-25', 5, true]);

  // Doses of different prescriptions are never put together, whatever dates they share: Flow 50 is no titrate, so a
  // Flow 50 prescription and the Flow 25 visits documented with its dates are two rows, each with its own count.
  const fifty = mergeSameOrders([row('o', 'Flow 50', { nameFrom: 'note', usedUnknown: true, visitCount: 15 }), row('n50', 'Flow 50', { expDate: '2030-12-23', used: 15, usedAsOf: '2030-10-31' }), row('n25', 'Flow 25', { used: 16, usedAsOf: '2030-11-05', usedSince: 1 })]);
  // (The Flow 50 order and its IV note, whose typed end date is a day off the order's, are the one prescription they are.)
  assert.deepEqual(fifty.map((r) => [r.id, r.ivName, r.doses, r.members]), [['n50', 'Flow 50', undefined, ['o', 'n50']], ['n25', 'Flow 25', undefined, undefined]]);
  const day = (ivName) => trafficLight({ id: 'v', patientName: 'Tess Titrate', ivName, date: '2030-11-20', status: 'scheduled' }, fifty);
  assert.deepEqual([day('Flow 25').rx.id, day('Flow 50').rx.id, day('Flow 10').level], ['n25', 'n50', 'red']);
  // End dates far apart are two prescriptions, even from the same start.
  assert.equal(mergeSameOrders([row('e1', 'Mito Boost', { expDate: '2030-12-24' }), row('e2', 'Mito Boost', { expDate: '2031-03-01' })]).length, 2);
  // Nor a Flow titrate with Mega C, nor Flow 25 with Flow 50 when no order was read.
  assert.equal(mergeSameOrders([row('x', 'Flow 5-25', { nameFrom: 'note' }), row('y', 'MegaC', { nameFrom: 'contents' })]).length, 2);
  assert.deepEqual(mergeSameOrders([row('p', 'Flow 25', { used: 3, usedAsOf: '2030-09-01' }), row('q', 'Flow 50', { used: 5, usedAsOf: '2030-10-01' })]).map((r) => [r.id, r.ivName]), [['p', 'Flow 25'], ['q', 'Flow 50']]);
  // A Flow 50 visit is not checked against a Mega C prescription.
  assert.equal(trafficLight({ id: 'v', patientName: 'Tess Titrate', ivName: 'Flow 50', date: '2030-09-01', status: 'scheduled', rxRead: true }, [row('mg', 'MegaC', { nameFrom: 'note' })]).rx, null);

  // Every dose of the titrate is checked against the one prescription, with the whole count.
  const visit = (ivName, date) => ({ id: 'v', patientName: 'Tess Titrate', ivName, date, status: 'scheduled' });
  assert.deepEqual([trafficLight(visit('Flow 10', '2030-11-20'), out).level, trafficLight(visit('Flow 10', '2030-11-20'), out).dose], ['green', 'IV 19 of 60']);
  // Past its end date, with a Mega C titrate written since: the Flow 25 visit is given under that one. A Flow 20 visit is not.
  const renewed = [...out, row('mega', 'MegaC', { prescribedDate: '2030-11-11', expDate: '2031-03-31', usedUnknown: true, visitCount: 3, nameFrom: 'contents' })];
  const after = trafficLight(visit('Flow 25', '2031-01-10'), renewed.filter((r) => r.id !== 'later'));
  assert.deepEqual([after.level, after.rx.id, after.dose], ['green', 'mega', 'IV 4 of 60']);
  assert.equal(trafficLight(visit('Flow 20', '2031-01-10'), renewed.filter((r) => r.id !== 'later')).level, 'red');
});

test('a prescription given as needed (PRN) does not expire and is not counted down', async () => {
  const { isPrn, rxStatus, trafficLight, mergeSameOrders: merge } = await import('../src/shared/logic.mjs');
  const rx = (more) => ({ id: 'm', patientName: 'Pia Prn', ivName: 'Migraine', prescribedDate: '2029-01-10', expDate: '2029-05-30', quantity: 20, used: 3, source: 'ecw', ...more });
  assert.equal(rxStatus(rx(), '2030-01-01'), 'expired');
  // What the robot read in the order, or staff's word, which decides either way.
  assert.deepEqual([rx({ asNeeded: true }), rx({ prn: { at: '2030-01-01T00:00:00Z', by: 'a@b' } }), rx({ asNeeded: true, prn: { at: '2030-01-01T00:00:00Z', by: 'a@b', off: true } }), rx({ prn: null }), rx({ prn: '' })].map(isPrn), [true, true, false, false, false]);
  assert.equal(rxStatus(rx({ asNeeded: true }), '2030-01-01'), 'prn');
  const light = trafficLight({ id: 'v', patientName: 'Pia Prn', ivName: 'Migraine', date: '2030-01-01', status: 'scheduled' }, [rx({ asNeeded: true })]);
  assert.deepEqual([light.level, light.dose, light.warning], ['green', 'PRN', '']);
  // Marked on one of the records a row stands for, it holds for the row.
  const [row] = merge([rx({ id: 'a', nameFrom: 'note', usedUnknown: true }), rx({ id: 'b', nameFrom: '', prn: { at: '2030-01-01T00:00:00Z', by: 'a@b' } })]);
  assert.equal(isPrn(row), true);
});
