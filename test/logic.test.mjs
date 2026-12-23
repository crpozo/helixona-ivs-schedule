import test from 'node:test';
import assert from 'node:assert/strict';
import { canonIv, sameIv, isNonInfusion, describeAppt, fmtDate, fmtTime, isIsoDate, matchRx, mergeSameOrders, parseRx, rxStatus, todayPT } from '../src/shared/logic.mjs';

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
