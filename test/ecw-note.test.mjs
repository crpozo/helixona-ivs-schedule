// The note writer, run against a stand-in for the eCW screens (fixtures/ecw-note-mock.html).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildNote, useFormBook } from '../src/shared/ecw-note.mjs';
import { addDays, todayPT } from '../src/shared/logic.mjs';
import { lookAtForm, readVisitNote, writeIvNote, NoteStop } from '../src/sync/ecw-note.mjs';

let chromium;
for (const from of [import.meta.url, '/opt/node-tools/']) {
  try { ({ chromium } = createRequire(from)('playwright')); break; } catch { /* not installed here */ }
}
const fixture = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/ecw-note-mock.html')).href;
const today = todayPT();
const usDay = `${today.slice(5, 7)}/${today.slice(8)}/${today.slice(0, 4)}`;

const log = { vitals: '124/75', hr: '75', rr: '18', temp: '98.9', o2: '99', ivLocation: 'L forearm', ivStart: '08:00', ivStop: '10:00', ivInitials: 'Lee Demo RN', nadMg: '250',
  pushes: 'Methylcobalamin', piggybacks: 'Magnesium Sulfate', glutGrams: '1.0', glutStart: '10:00', glutStop: '10:20', addOns: 'Zofran 4 mg, Zofran 4 mg (second dose), Rocephin, Benadryl 25 mg', oxygenStart: '09:00', oxygenStop: '09:40',
  rocephinDose: '1 gram', rocephinTime: '07:50', portFlushed: 'Yes' };
const planFor = (patientName, time, changes = {}, more = {}) => {
  const appt = { id: 'a', date: today, time, column: 2, patientName, ivName: 'Mito Boost', status: 'scheduled', ...more };
  const rx = { id: 'r', patientName, ivName: 'Mito Boost', prescribedDate: addDays(today, -30), expDate: addDays(today, 90), quantity: 20, used: 1, prescriber: 'Sampl, Sam', // eCW spells the name two ways
    diagnoses: [{ code: 'E88.40', name: 'Mitochondrial metabolism disorder' }, { code: 'G93.9', name: 'Disorder of brain, unspecified' }, { code: 'R53.82', name: 'Chronic fatigue, unspecified' }] };
  const { problems, plan } = buildNote({ appt, log: { ...log, ...changes }, prescriptions: [{ ...rx, ...more.rx }] });
  assert.deepEqual(problems, []);
  return plan;
};

/** Runs `use(page, write)` on a fresh copy of the stand-in; `write(plan, options)` is the writer with eCW's waits cut short. */
async function withEcw(use) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles', viewport: { width: 1640, height: 1080 } });
    context.setDefaultTimeout(4000);
    const page = await context.newPage();
    await page.goto(fixture);
    const steps = [];
    return await use(page, (plan, options) => writeIvNote(page, today, plan, { waits: 0.01, at: (s) => steps.push(s), ...options }), steps);
  } finally { await browser.close(); }
}
const stops = async (promise, reason, saved) => {
  await assert.rejects(promise, (e) => { assert.ok(e instanceof NoteStop && e.safe, e.stack); assert.match(e.message, reason); assert.equal(e.saved, saved); return true; });
};
const state = (page) => page.evaluate(() => ({ saves: window.saves, forbidden: window.forbidden, charts: window.charts }));

test('note writer: fills the form, assessments and vitals of the right visit, and reads the note back', { skip: !chromium }, async () => {
  await withEcw(async (page, write, steps) => {
    const out = await write(planFor('Test, Pat,(Patty Demo...)', '08:00'));
    assert.deepEqual(out, { form: 'IV Infusion - OVC/ONVC', cptCodes: 6 }); // out of network, by the insurance in the chart
    const { saves, forbidden, charts } = await state(page);
    assert.deepEqual(saves, ['Procedures', 'Assessment', 'Vitals']);
    assert.deepEqual(forbidden, []); // never Lock, "No", "Delete All Assessments" or "Do not show again"
    assert.deepEqual(charts.pat.form.split('\n'), [
      'IV Infusion - OVC/ONVC', 'Treatment: IV Infusion of Ascorbic Acid', 'Ordering Provider: Sam Sample, MD',
      'After informed consent was obtained, the LFA was cleaned with an alcohol prep pad and was the site of the IV access.', 'Port flushed with 10 mL NS; confirmed patency without resistance.',
      'IV Push of less than 16 minutes | Rocephin : In a sterile fashion, Rocephin was reconstituted.', 'Dosage: 1 Gram', `Push Time: ${usDay} 07:50 AM`,
      'Primary Infusion - Mito Boost', 'Concurrent Infusion: In a sterile fashion, 250mg of NAD was drawn into a separate sterile syringe',
      `Start Date/Time: ${usDay} 08:00 AM`, `Stop Date/Time: ${usDay} 10:00 AM`, 'Total Infusion Time: 1.5 to 2.5 Hours',
      'IV Push of less than 16 minutes | Methylcobalamin : In a sterile fashion it was drawn in a separate sterile syringe.', `Push Time: ${usDay} 08:01 AM`,
      'IV Push of less than 16 minutes | Magnesium Sulfate : In a sterile fashion it was drawn in a separate sterile syringe.', `Push Time: ${usDay} 08:04 AM`, // piggybacked: after every push
      `Zofran: 4mg ${usDay} 08:02 AM`, `Zofran: 4mg ${usDay} 08:03 AM`, `Benadryl: 25mg ${usDay} 08:05 AM`,
      `Oxygen Start: ${usDay} 09:00 AM`, `Oxygen Stop: ${usDay} 09:40 AM`,
      'Sequential IV Infusion | Glutathione:', `Start Time: ${usDay} 10:00 AM`, `Stop Time: ${usDay} 10:20 AM`, 'In a sterile fashion, 1,000mg of Glutathione (200 mg/mL) was drawn',
      ...['Sterile Water 500mL', 'Ascorbic Acid 500mg/mL', 'Plenamine 15% Amino Acid', 'Calcium Gluconate 100mg/mL', 'Taurine 50mg/mL Injectable', 'Dexpanthenol 250mg/mL Injectable', 'B-Complex',
        'Methylcobalamin (B-12) 5mg/mL Injectable', 'Magnesium Sulfate Injection, USP 500mg/mL', 'Dihenhydramine HCl, USP 50mg/mL', 'Ondansetron Injection, USP 2mg/mL', 'BR+/NAD 50mg/mL', 'Glutathione 200mg/mL Injectable'].map((m) => `${m} | NDC: 0000-0000-00`),
      'Administered by: Lee Demo, RN', 'Note verified by: Lee Demo, RN', // the same person in both, as the clinic requires
    ]);
    // Every diagnosis of the prescription, each under the name the prescription uses.
    assert.deepEqual(charts.pat.dx, [['E88.40', 'Mitochondrial metabolism disorder, unspecified'], ['G93.9', 'Disorder of brain, unspecified'], ['R53.82', 'Chronic fatigue, unspecified']]);
    assert.deepEqual(charts.pat.vitals, { '*BP': '124/75', '*HR': '75', '*RR': '18', '*Temp': '98.9', '*Oxygen': '99' });
    assert.ok(steps.every((s) => !/demo|sample|pat\b/i.test(s)), steps.join(' ')); // step names never carry a person's name
    // Sent a second time, nothing more is written.
    await page.reload();
  });
  await withEcw(async (page, write) => {
    await stops(write(planFor('Test, Done', '10:00')), /already has an IV infusion note/, false);
    assert.deepEqual((await state(page)).saves, []);
  });
});

test('note writer: Medicare and Anthem get their own form, and an older visit is found on its day', { skip: !chromium }, async () => {
  await withEcw(async (page, write) => {
    assert.equal((await write(planFor('Test, Care', '17:00'))).form, 'IV Infusion - MVC/MVC');
  });
  await withEcw(async (page, write) => {
    const plan = planFor('Test, Past', '07:30', {}, { date: addDays(today, -1), column: 1, ecwIvName: 'Cell Boost' });
    assert.equal((await write(plan)).form, 'IV Infusion - AVC/ANC');
    assert.match((await state(page)).charts.past.form, new RegExp(`Start Date/Time: ${addDays(today, -1).slice(5, 7)}/${addDays(today, -1).slice(8)}/\\d{4} 08:00 AM`));
  });
  // Cellular Boost: its own choice in the form, no NAD, and the bag the nurse chose.
  await withEcw(async (page, write) => {
    const appt = { id: 'a', date: today, time: '08:00', column: 2, patientName: 'Test, Pat,(Patty Demo...)', ivName: 'Cell Boost', status: 'scheduled' };
    const rx = { id: 'r', patientName: appt.patientName, ivName: 'Cell Boost', prescribedDate: addDays(today, -30), expDate: addDays(today, 90), quantity: 60, used: 1, prescriber: 'Sample, Sam', diagnoses: [{ code: 'E88.40', name: '' }] };
    const { problems, plan } = buildNote({ appt, log: { ...log, nadMg: '', bag: 'Normal Saline 500 mL' }, prescriptions: [rx] });
    assert.deepEqual(problems, []);
    await write(plan);
    const text = (await state(page)).charts.pat.form;
    assert.match(text, /Primary Infusion - Cellular Boost\n/);
    assert.match(text, /\n0\.9% Sodium Chloride 500mL \| NDC/);
    assert.doesNotMatch(text, /Concurrent Infusion|BR\+\/NAD|Sterile Water 500mL/);
  });
  // A trial fills and checks everything and saves nothing.
  await withEcw(async (page, write) => {
    const out = await write(planFor('Test, Pat,(Patty Demo...)', '08:00'), { dryRun: true });
    assert.deepEqual([out.dryRun, out.ticks, (await state(page)).saves], [true, 26, []]);
  });
});

test('note writer: a visit of weeks ago is reached through the calendar, and the list is looked at again before giving up', { skip: !chromium }, async () => {
  await withEcw(async (page, write, steps) => {
    const out = await write(planFor('Test, Pat,(Patty Demo...)', '09:00', {}, { date: addDays(today, -29), column: 1 }));
    assert.equal(out.form, 'IV Infusion - OVC/ONVC');
    // Not twenty-nine times "previous day": the day after it in the calendar, then eCW's own step back.
    assert.equal(await page.evaluate(() => window.previousClicks), 1);
    // Of the patient's two visits at that time, the one of this IV. (Logged: how many the list has, of this patient, at this time, of this IV.)
    assert.ok(steps.includes('visit:list:2:2:2:1'), steps.join(' '));
    assert.match((await state(page)).charts.pat.form, new RegExp(`Start Date/Time: ${addDays(today, -29).slice(5, 7)}/${addDays(today, -29).slice(8)}/\\d{4} 08:00 AM`));
  });
  // A visit that is not there is looked for three times, then said so; nothing is written.
  await withEcw(async (page, write, steps) => {
    await stops(write(planFor('Test, Pat,(Patty Demo...)', '09:30', {}, { date: addDays(today, -29), column: 1 })), /no longer on the eCW schedule/, false);
    assert.equal(steps.filter((s) => s === 'visit:list:2:2:0:0').length, 3);
    assert.deepEqual((await state(page)).saves, []);
  });
});

test('note writer: stops before typing when the visit, the chart or the form is not the expected one', { skip: !chromium }, async () => {
  const untouched = async (who, time, reason, changes, more, options) => withEcw(async (page, write) => {
    await stops(write(planFor(who, time, changes, more), options), reason, false);
    const { saves, forbidden } = await state(page);
    assert.deepEqual([saves, forbidden], [[], []]);
  });
  await untouched('Alpha, Ann', '13:00', /only for eCW test patients/);                       // a real patient: refused before eCW is opened
  await untouched('Test, Mix', '11:00', /another patient's chart/);                           // eCW opened someone else's chart
  await untouched('Test, Mix', '11:00', /another patient's chart/, {}, {}, { realPatients: true });
  await untouched('Test, Pat,(Patty Demo...)', '08:30', /no longer on the eCW schedule/);     // moved or cancelled since
  await untouched('Test, Cash', '09:00', /does not tell which IV form/);                      // no insurance: cash forms are not known yet
  await untouched('Test, Lock', '14:00', /may already be locked/);
  await untouched('Test, Deny', '15:00', /no permission to edit Procedures/);
  await untouched('Test, Pat,(Patty Demo...)', '08:00', /Notes can be sent for visits of the last/, {}, { date: addDays(today, 1) });
  // Two visits of one patient at one time: the visit type tells them apart.
  await withEcw(async (page, write) => {
    await write(planFor('Test, Twin', '16:00'));
    const { charts } = await state(page);
    assert.ok(charts.twin.form && !charts.ann.form);
  });
  await untouched('Test, Twin', '16:00', /no longer on the eCW schedule/, {}, { ecwIvName: 'MegaC 75g' });
  // The form lacks something the plan needs: nothing is saved.
  await untouched('Test, Pat,(Patty Demo...)', '08:00', /does not list Pat Other RN under "Administered by"/, { ivInitials: 'Pat Other RN' });
  await untouched('Test, Pat,(Patty Demo...)', '08:00', /does not offer this ordering provider/, {}, { rx: { prescriber: 'Other, Olive' } });
});

test('note writer: a box that does not take its value, or a question it does not know, stops it', { skip: !chromium }, async () => {
  await withEcw(async (page, write, steps) => {
    await page.evaluate(() => { window.rejectTime = 'TimePicker8_common'; }); // the start of the primary infusion
    await stops(write(planFor('Test, Pat,(Patty Demo...)', '08:00')), /did not take every entry, so the note was not saved/, false);
    assert.deepEqual((await state(page)).saves, []);
    assert.ok(steps.some((s) => /^not-set:time:/.test(s)));
  });
  await withEcw(async (page, write) => {
    await page.evaluate(() => { window.oddQuestion = true; });
    // What it looked like is said (its heading and its buttons, eCW's own words), never what it says: that can name the patient.
    await stops(write(planFor('Test, Pat,(Patty Demo...)', '08:00')), /asked something the robot does not know while saving \(“Encounter in use” with “Retry”, “Cancel”\): “The encounter of TEST, Pat is being edited by another user\.”\. Open the note in eCW/, true);
    assert.deepEqual((await state(page)).saves, []);
  });
  // A code eCW knows under several names, none of them the prescription's: the form is in, the rest is left to a person.
  await withEcw(async (page, write) => {
    const plan = planFor('Test, Pat,(Patty Demo...)', '08:00', {}, { rx: { diagnoses: [{ code: 'Q00.0', name: 'Something else' }] } });
    await stops(write(plan), /has several diagnoses for Q00\.0/, true);
    assert.deepEqual((await state(page)).saves, ['Procedures']);
  });
  await withEcw(async (page, write) => {
    const plan = planFor('Test, Pat,(Patty Demo...)', '08:00', {}, { rx: { diagnoses: [{ code: 'Z99.9', name: 'Not in eCW' }] } });
    await stops(write(plan), /found nothing for Z99\.9/, true);
  });
  // Vitals someone already entered are never overwritten.
  await withEcw(async (page, write) => {
    await page.evaluate(() => { window.charts.pat.vitals = { '*BP': '110/70' }; });
    await stops(write(planFor('Test, Pat,(Patty Demo...)', '08:00')), /already has different vitals/, true);
    assert.equal((await state(page)).charts.pat.vitals['*BP'], '110/70');
  });
  await withEcw(async (page, write) => {
    await page.evaluate(() => { window.dropVitals = true; });
    await stops(write(planFor('Test, Pat,(Patty Demo...)', '08:00')), /did not take the vitals/, true);
  });
});

test('note writer: looking at a form lists what it offers, on a test chart, and leaves eCW as it was', { skip: !chromium }, async () => {
  await withEcw(async (page) => {
    const steps = [];
    const seen = await lookAtForm(page, today, { date: today, time: '08:00', column: 2, patientName: 'Test, Pat,(Patty Demo...)', visitType: 'Mito Boost' }, { waits: 0.01, at: (s) => steps.push(s) });
    assert.deepEqual([seen.form, seen.hasForm, steps], ['IV Infusion - OVC/ONVC', false, ['visit', 'visit:list:10:1:1:1', 'form:open', 'form:read']]);
    const of = (kind) => seen.items.filter((i) => i.kind === kind);
    assert.deepEqual(of('section').map((s) => s.text).slice(0, 3), ['Rocephin Infusion', 'Primary Infusion - Ascorbic Acid', 'Primary Infusion - Non-Ascorbic Acid']);
    // Every list's choices, each with the form's wording before it: a list that is not on screen yet too.
    const lists = of('list');
    assert.deepEqual(lists.map((l) => [/Primary Infusion -$/.test(l.before), l.shown, l.options.length]).filter(([primary]) => primary), [[true, true, 17], [true, true, 5]]);
    assert.deepEqual(lists.find((l) => /Primary Infusion -$/.test(l.before)).options.slice(0, 4), ['Cellular Boost', 'Chelation', 'Detox Prime', 'Foundational Flow 5g']);
    assert.deepEqual(lists.filter((l) => /Concurrent Infusion/.test(l.before)).map((l) => l.shown), [false, false]);
    // Who may order is counted, not copied; nor are the nurses' names.
    assert.deepEqual(lists.find((l) => /Ordering Provider/.test(l.before)).options, ['(2 people)', 'NP/PA']);
    assert.equal(JSON.stringify(seen).includes('Demo'), false);
    assert.equal(of('radio').filter((r) => r.person).length, 4);
    // The boxes to tick, by their own words.
    assert.ok(of('tick').some((t) => t.text === 'Sterile Water 500mL') && of('radio').some((r) => r.text === 'IV Infusion (non-Ascorbic Acid)'));
    // Nothing was ticked, chosen or saved.
    assert.equal(await page.locator('.modal.in#pn input:checked').count(), 0);
    assert.equal(await page.locator('.modal.in#pn .badges-text').count(), 0);
    assert.deepEqual(await state(page), { saves: [], forbidden: [], charts: await page.evaluate(() => window.charts) });
  });
  // Never on a real patient's chart: refused before eCW is opened.
  await withEcw(async (page) => {
    await stops(lookAtForm(page, today, { date: today, time: '13:00', column: 2, patientName: 'Alpha, Ann', visitType: 'Mito Boost' }, { waits: 0.01 }), /test charts only/, false);
    assert.deepEqual((await state(page)).saves, []);
  });
});

test('note writer: the forms word a few things their own way, and the other treatment has its own list, times and NAD', { skip: !chromium }, async () => {
  // (Made-up entries, as the private record holds the clinic's.)
  useFormBook({
    'Core Restore': { treatment: 'IV Infusion (non-Ascorbic Acid)', ascorbic: false, option: 'Core Restore', nad: 'optional', solution: '0.9% Sodium Chloride 250mL', bag: ['B-Complex'] },
    'Mini MB': { treatment: 'IV Infusion of Ascorbic Acid', ascorbic: true, option: 'Mini Mito Boost', nad: 'optional', solution: 'Sterile Water 250mL', bag: ['Ascorbic Acid 500mg/mL'] },
    'Flow 25': { treatment: 'IV Infusion of Ascorbic Acid', ascorbic: true, option: 'Foundational Flow 25g', nad: false, solution: 'Sterile Water 500mL', bag: ['Ascorbic Acid 500mg/mL', 'Calcium Gluconate 100mg/mL'] },
  });
  const given = { pushes: 'Methylcobalamin, B Complex 100', piggybacks: 'Magnesium Sulfate' };
  try {
    // Anthem's form: "B-Complex 100", and glutathione's amount is a box to tick ("5mL (1000mg)").
    await withEcw(async (page, write) => {
      const plan = planFor('Test, Past', '07:30', { ...given, nadMg: '' }, { date: addDays(today, -1), column: 1, ivName: 'Flow 25', ecwIvName: 'Cell Boost', rx: { ivName: 'Flow 25' } });
      const out = await write(plan);
      assert.equal(out.form, 'IV Infusion - AVC/ANC');
      const text = await page.locator('#pnController').innerText();
      assert.match(text, /Primary Infusion - Foundational Flow 25g/);
      assert.match(text, /B-Complex 100[^]*In a sterile fashion, 5mL \(1000mg\)/);
      assert.deepEqual((await state(page)).forbidden, []);
    });
    // Medicare's form: "1 gram", "B Complex 100" as a tick box, and glutathione's amount in a list of volumes.
    await withEcw(async (page, write) => {
      const out = await write(planFor('Test, Care', '17:00', { ...given, nadMg: '' }, { ivName: 'Flow 25', rx: { ivName: 'Flow 25' } }));
      assert.equal(out.form, 'IV Infusion - MVC/MVC');
      const text = await page.locator('#pnController').innerText();
      assert.match(text, /Dosage: 1 gram/);
      assert.match(text, /In a sterile fashion, 5mL \(1000mg\) of Glutathione/);
    });
    // The form's other treatment: its own list of IVs, its own start, stop and total time, and its own line for NAD.
    await withEcw(async (page, write) => {
      const out = await write(planFor('Test, Pat,(Patty Demo...)', '08:00', { ...given, nadMg: '100' }, { ivName: 'Core Rest', rx: { ivName: 'Core Restore' } }));
      assert.equal(out.form, 'IV Infusion - OVC/ONVC');
      const text = await page.locator('#pnController').innerText();
      assert.match(text, /Treatment: IV Infusion \(non-Ascorbic Acid\)[^]*Primary Infusion - Core Restore[^]*Concurrent Infusion: In a sterile fashion, 100mg[^]*Total Infusion Time: 1\.5 to 2\.5 Hours/);
      assert.doesNotMatch(text, /Primary Infusion - (Mito|Cellular)/);
    });
    // An IV for which the form asks how much NAD, and none was recorded: it stops, and nothing is saved.
    await withEcw(async (page, write) => {
      await stops(write(planFor('Test, Pat,(Patty Demo...)', '08:00', { ...given, nadMg: '' }, { ivName: 'Mini MB', rx: { ivName: 'Mini Mito Boost' } })), /eCW asks how much NAD/, false);
      assert.deepEqual((await state(page)).saves, []);
    });
    // NAD recorded for an IV that has no place for it in the form: it stops too.
    await withEcw(async (page, write) => {
      const plan = { ...planFor('Test, Pat,(Patty Demo...)', '08:00', { ...given, nadMg: '' }, { ivName: 'Flow 25', rx: { ivName: 'Flow 25' } }), nad: '100mg' };
      await stops(write(plan), /no place for NAD amount/, false);
      assert.deepEqual((await state(page)).saves, []);
    });
  } finally { useFormBook(); }
});

test('note writer: a note can be read again against its plan, and reading changes nothing', { skip: !chromium }, async () => {
  await withEcw(async (page, write) => {
    const plan = planFor('Test, Pat,(Patty Demo...)', '08:00');
    // Before anything is written: no IV form in the note.
    const before = await readVisitNote(page, today, plan, { waits: 0.01 });
    assert.deepEqual([before.hasForm, before.missing.includes('form'), (await state(page)).saves], [false, true, []]);
    await page.reload();
    await write(plan);
    const saves = (await state(page)).saves.length;
    await page.evaluate(() => { document.querySelector('#pnController').style.display = 'none'; }); // back to the schedule
    // After: the form is there and the note says everything the plan does.
    const after = await readVisitNote(page, today, plan, { waits: 0.01 });
    assert.deepEqual([after.hasForm, after.form, after.missing], [true, 'IV Infusion - OVC/ONVC', []]);
    assert.ok(after.cptCodes > 0);
    assert.deepEqual([(await state(page)).saves.length, (await state(page)).forbidden], [saves, []]);
  });
  // Never a chart the robot may not write in.
  await withEcw(async (page) => {
    await stops(readVisitNote(page, today, planFor('Alpha, Ann', '13:00'), { waits: 0.01 }), /only for eCW test patients/, false);
  });
});


test('note writer: a notice that only tells something is closed; a form that eCW will not save says why, in eCW\'s words', { skip: !chromium }, async () => {
  // Told once (information), the form then saves: the note goes through.
  await withEcw(async (page, write, steps) => {
    await page.evaluate(() => { window.tells = 1; });
    const out = await write(planFor('Test, Pat,(Patty Demo...)', '08:00'));
    assert.equal(out.form, 'IV Infusion - OVC/ONVC');
    assert.ok(steps.includes('asked:“eClinicalWorks” with “OK”'), steps.join(' '));
    assert.equal(steps.some((s) => /mandatory/i.test(s)), false); // what it said is never among the steps that are logged
  });
  // Told every time the form is closed: eCW will not save it. Nothing is kept, and the row can say why and be sent again.
  await withEcw(async (page, write) => {
    await page.evaluate(() => { window.tells = 9; });
    await stops(write(planFor('Test, Pat,(Patty Demo...)', '08:00')), /eCW would not save the IV form\. It said: “Please complete the mandatory field: Solution\.” Nothing was saved\./, false);
    assert.deepEqual((await state(page)).saves, []);
  });
});
