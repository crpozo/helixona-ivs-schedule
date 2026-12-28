import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNote, clock12, formFor, mayWrite, totalTime } from '../src/shared/ecw-note.mjs';
import { parseDiagnoses, parseIvOrders } from '../src/sync/ecw-parse.mjs';
import { checkNote, orderingProvider } from '../src/sync/ecw-note.mjs';

const appt = { id: 'a', date: '2031-03-04', time: '08:00', column: 2, patientName: 'Test, Pat', ivName: 'Mito Boost', status: 'scheduled' };
const rx = { id: 'r', patientName: 'Test, Pat', ivName: 'Mito Boost', prescribedDate: '2031-01-01', expDate: '2031-06-01', quantity: 20, used: 3, prescriber: 'Sample, Sam',
  diagnoses: [{ code: 'E88.40', name: 'Mitochondrial metabolism disorder' }, { code: 'G93.9', name: 'Disorder of brain, unspecified' }] };
const log = { vitals: '124/75', hr: '75', rr: '18', temp: '98.9', o2: '99', ivLocation: 'L forearm', ivStart: '08:00', ivStop: '10:00', ivInitials: 'Lee Demo RN', nadMg: '250',
  pushMethylB12: '08:02', pushPyridoxine: '08:04', glutGrams: '1.0', glutStart: '10:00', glutStop: '10:20' };
const note = (changes = {}, a = appt, list = [rx]) => buildNote({ appt: a, log: { ...log, ...changes }, prescriptions: list });

test('eCW note: the Treatment Log becomes what the IV form asks for', () => {
  const { problems, plan } = note();
  assert.deepEqual(problems, []);
  assert.deepEqual(plan, {
    date: '2031-03-04', time: '08:00', column: 2, patientName: 'Test, Pat', visitType: 'Mito Boost',
    treatment: 'IV Infusion of Ascorbic Acid', ascorbic: true, primary: 'Mito Boost', nad: '250mg', prescriber: 'Sample, Sam',
    site: 'LFA', portFlushed: false, rocephin: null, start: '08:00', stop: '10:00', total: '1.5 to 2.5 Hours',
    pushes: [{ name: 'Methylcobalamin', time: '08:02' }, { name: 'Pyridoxine', time: '08:04' }], extras: [], oxygen: null,
    glutathione: { amount: '1,000mg', start: '10:00', stop: '10:20' },
    // The bag, then only what was given: two pushes, NAD and glutathione.
    materials: ['Sterile Water 500mL', 'Ascorbic Acid 500mg/mL', 'Plenamine 15% Amino Acid', 'Calcium Gluconate 100mg/mL', 'Taurine 50mg/mL Injectable', 'Dexpanthenol 250mg/mL Injectable', 'B-Complex',
      'Methylcobalamin (B-12) 5mg/mL Injectable', 'Pyridoxine 100mg/mL', 'BR+/NAD 50mg/mL', 'Glutathione 200mg/mL Injectable'],
    nurse: 'Lee Demo RN', vitals: { bp: '124/75', hr: '75', rr: '18', temp: '98.9', o2: '99' }, diagnoses: rx.diagnoses,
  });
  // Standing-order medicines and Rocephin, only when given.
  const more = note({ rocephinDose: '2 grams', rocephinTime: '07:50', zofran1: '09:00', zofran2: '09:30', benadryl: '09:20', portFlushed: 'Yes', glutGrams: 'No GSH', glutStart: '', glutStop: '', ivLocation: 'R AC' });
  assert.deepEqual(more.problems, []);
  assert.deepEqual([more.plan.rocephin, more.plan.extras, more.plan.portFlushed, more.plan.glutathione, more.plan.site],
    [{ dose: '2 Grams', time: '07:50' }, [{ dose: '4mg', nth: 0, time: '09:00' }, { dose: '4mg', nth: 1, time: '09:30' }, { dose: '25mg', nth: 0, time: '09:20' }], true, null, 'R AC']);
  assert.ok(more.plan.materials.includes('Ondansetron Injection, USP 2mg/mL') && !more.plan.materials.includes('Glutathione 200mg/mL Injectable'));
  // Cellular Boost: the same bag without NAD. Its recipe does not name the bag, so the nurse's choice is needed and used.
  const cell = (changes) => note({ nadMg: '', ...changes }, { ...appt, ivName: 'Cell Boost' }, [{ ...rx, ivName: 'Cellular Boost' }]);
  assert.deepEqual(cell({}).problems, ['The IV bag is missing (Note details).']);
  assert.deepEqual(cell({ nadMg: '250', bag: 'Sterile Water 500 mL' }).problems, ['NAD is recorded, but this IV has none in eCW.']);
  const sent = cell({ bag: 'Normal Saline 500 mL' });
  assert.deepEqual([sent.problems, sent.plan.primary, sent.plan.nad, sent.plan.materials[0], sent.plan.materials.includes('BR+/NAD 50mg/mL')], [[], 'Cellular Boost', '', '0.9% Sodium Chloride 500mL', false]);
  assert.equal(note({ bag: 'Sterile Water 1000 mL' }).plan.materials[0], 'Sterile Water 1000mL'); // and it overrides the recipe's own
  // The IV corrected in the log decides, and eCW's own visit type is kept to find the visit.
  const changed = note({}, { ...appt, ivName: 'Mito Boost', ecwIvName: 'Cell Boost' });
  assert.deepEqual([changed.problems, changed.plan.visitType], [[], 'Cell Boost']);
});

test('eCW note: nothing is sent when something is missing or does not fit the form, and it says why', () => {
  const why = (changes, a, list) => note(changes, a, list).problems;
  assert.deepEqual(why({ hr: '', o2: '', vitals: '' }), ['Blood pressure is missing.', 'Heart rate is missing.', 'Oxygen is missing.']);
  assert.deepEqual(why({ vitals: '120 over 80' }), ['Blood pressure must look like 120/80.']);
  assert.deepEqual(why({ ivLocation: 'Port' }), ['The eCW form has no "Port" as IV site.']);
  assert.deepEqual(why({ ivStop: '07:59' }), ['The end of the primary infusion is not after its start.']);
  assert.deepEqual(why({ ivStop: '15:00' }), ['The infusion is longer than 6.5 hours: the eCW form has no box for it.']);
  assert.deepEqual(why({ nadMg: '' }), ['NAD mg is missing.']);
  assert.deepEqual(why({ nadMg: '75' }), ['The eCW form has no 75 mg of NAD.']);
  assert.deepEqual(why({ pushMethylB12: '', pushPyridoxine: '' }), ['No push has a time. Enter each push under Note details, or 0 in "#" if none was given.']);
  assert.deepEqual(why({ pushMethylB12: '', pushPyridoxine: '', pushCount: '0' }), []);
  assert.deepEqual(why({ glutGrams: '1.4' }), ['The eCW form has no 1.4 g of glutathione.']);
  assert.deepEqual(why({ glutStop: '' }), ['The time glutathione ended is missing.']);
  assert.deepEqual(why({ glutGrams: '' }), ['Glutathione has a time but no grams.']);
  assert.deepEqual(why({ rocephinTime: '07:50' }), ['Rocephin dose is missing.']);
  assert.deepEqual(why({ zofran2: '09:30' }), ['The second Zofran has a time but the first has none.']);
  assert.deepEqual(why({ oxygenStart: '09:00' }), ['The time oxygen stopped is missing.']);
  assert.deepEqual(note({ oxygenStart: '09:00', oxygenStop: '09:40' }).plan.oxygen, { start: '09:00', stop: '09:40' });
  assert.deepEqual(why({ mastZofranStart: '09:00' }), ['Mast cell medicines cannot be sent yet. Write this note in eCW by hand.']);
  assert.deepEqual(why({ ivInitials: '' }), ['Who started the IV (Initials) is missing.']);
  // The prescription: it must be valid on the day, and bring its diagnoses.
  assert.deepEqual(why({}, appt, []), ['No valid prescription: No prescription on file.']);
  assert.match(why({}, appt, [{ ...rx, expDate: '2031-02-01' }])[0], /^No valid prescription: Rx expired/);
  assert.deepEqual(why({}, appt, [{ ...rx, diagnoses: [] }]), ['The prescription has no diagnoses on file. Add the assessments in eCW by hand.']);
  // Other IVs and cash visits wait for the recipe book.
  assert.match(why({}, { ...appt, ivName: 'Flow 25' }, [{ ...rx, ivName: 'Flow 25' }]).join(' '), /Only Mito Boost, Cell Boost can be sent to eCW for now/);
  assert.match(why({}, { ...appt, ivName: 'CASH Mast' }).join(' '), /Cash visits use other eCW forms/);
});

test('eCW note: form by insurance, total time, clock, who may be written to', () => {
  assert.equal(formFor('Blue Shield of California'), 'IV Infusion - OVC/ONVC'); // out of network
  assert.equal(formFor('Medicare Part B'), 'IV Infusion - MVC/MVC');
  assert.equal(formFor('Anthem Blue Cross'), 'IV Infusion - AVC/ANC');
  assert.equal(formFor('Blue Cross of Idaho'), 'IV Infusion - AVC/ANC');
  for (const unclear of ['', '   ', 'Self Pay', 'Anthem Medicare Advantage']) assert.equal(formFor(unclear), '');
  // Exactly 90 minutes is still "less than 90": each box includes its upper limit.
  assert.deepEqual([['08:00', '09:30'], ['08:00', '09:31'], ['08:00', '10:30'], ['08:00', '10:31'], ['08:00', '14:30'], ['08:00', '14:31']].map(([a, b]) => totalTime(a, b)),
    ['Less than 90 min', '1.5 to 2.5 Hours', '1.5 to 2.5 Hours', '2.5 to 3.5 Hours', '5.5 to 6.5 Hours', '']);
  assert.deepEqual(['00:05', '08:00', '12:00', '13:30', '23:59'].map(clock12), ['12:05 AM', '08:00 AM', '12:00 PM', '01:30 PM', '11:59 PM']);
  assert.ok(mayWrite('Test, Pat') && mayWrite('TEST , Pat') && !mayWrite('Tester, Pat') && !mayWrite('Alpha, Ann') && mayWrite('Alpha, Ann', { realPatients: true }));
});

test('eCW note: diagnoses are read from the prescription, and the ordering provider is found in the form', () => {
  assert.deepEqual(parseDiagnoses('IV Prescription\nAscorbic Acid - IV Infusion\nPrimary Diagnoses: E88.40 Mitochondrial metabolism disorder, G93.9 Disorder of brain, unspecified , K90.89 Other intestinal malabsorption\n \n \nStanding Orders: Hydration NS'),
    [{ code: 'E88.40', name: 'Mitochondrial metabolism disorder' }, { code: 'G93.9', name: 'Disorder of brain, unspecified' }, { code: 'K90.89', name: 'Other intestinal malabsorption' }]);
  // Older wording; a name with a code-like word in it; a code without a dot; the same code twice.
  assert.deepEqual(parseDiagnoses('Diagnoses: D51.9 Vitamin B12 deficiency anemia, unspecified, I10 Essential (primary) hypertension, D51.9 again\nOther: _'),
    [{ code: 'D51.9', name: 'Vitamin B12 deficiency anemia, unspecified' }, { code: 'I10', name: 'Essential hypertension' }]);
  assert.deepEqual(parseDiagnoses('Primary Diagnosis: R53.83 Treatment #: 3/10 Start Time: 09:00'), [{ code: 'R53.83', name: '' }]);
  assert.deepEqual(parseDiagnoses('Chief Complaint: fatigue'), []);
  const [order] = parseIvOrders('x\nIV Prescription: Mito Boost\nDiagnoses: G93.9 Disorder of brain, unspecified\nIV Rx Start Date: 12/07/2026\nDuration: 20 weeks\nTotal number of IVs: 60\nOther: _');
  assert.deepEqual(order.diagnoses, [{ code: 'G93.9', name: 'Disorder of brain, unspecified' }]);

  const options = ['Sam Sample, MD', 'NP/PA'];
  assert.equal(orderingProvider('Sample, Sam', options), 'Sam Sample, MD');
  assert.equal(orderingProvider('Sam Sampel, MD', options), undefined);   // two letters swapped is another name
  assert.equal(orderingProvider('Sam Samples, MD', options), 'Sam Sample, MD'); // eCW spells some names two ways: one letter may differ
  assert.equal(orderingProvider('Dana Demo, NP', options), 'NP/PA');
  assert.equal(orderingProvider('Demo, Dana', options), undefined);        // title unknown: not guessed
  assert.equal(orderingProvider('', options), undefined);
});

test('eCW note: the finished note is read back against the plan, in eCW\'s own wording', () => {
  const { plan } = note({ rocephinDose: '1 gram', rocephinTime: '07:50', zofran1: '09:00', toradol: '09:10', oxygenStart: '09:00', oxygenStop: '09:40', portFlushed: 'Yes' });
  // As eCW words it (a test chart's note, with the people's names changed).
  const text = `Vitals:\n\t\nBP: 124/75 mm Hg, HR: 75 /min, RR: 18 /min, Temp: 98.9 F, Oxygen sat %: 99 %.\nAssessment:\n \tMitochondrial metabolism disorder, unspecified - E88.40 (Primary)   \n \tDisorder of brain, unspecified - G93.9   \n
Procedures:\n     IV Infusion - OVC/ONVC\n\nTreatment: IV Infusion of Ascorbic Acid\nOrdering Provider: Sam Sample, MD\n \nAfter informed consent was obtained, the LFA was cleaned with an alcohol prep pad and was the site of the IV access.\n
Port flushed with 10 mL NS; confirmed patency without resistance.\nRocephin Infusion\nIV Push of less than 16 minutes | Rocephin : In a sterile fashion, Rocephin was reconstituted.\nDosage: 1 Gram\nPush Time: 03/04/2031 07:50 AM\n
Primary Infusion - Ascorbic Acid\nPrimary Infusion - IV Infusion of 25,000mg Ascorbic Acid 500mg/mL with Calcium Gluconate 100mg/mL.\nStart Date/Time: 03/04/2031 08:00 AM\nStop Date/Time: 03/04/2031 10:00 AM\n \nTotal Infusion Time: 1.5 to 2.5 Hours\n
IV Push of less than 16 minutes | Methylcobalamin : In a sterile fashion 0.2mL of B12 was drawn.\nPush Time: 03/04/2031 08:02 AM\n\nIV Push of less than 16 minutes | Pyridoxine: In a sterile fashion.\nPush Time: 03/04/2031 08:04 AM\n
Zofran: 4mg 03/04/2031 09:00 AM\nToradol: 30mg 03/04/2031 09:10 AM\nOxygen Start: 03/04/2031 09:00 AM\nOxygen Stop: 03/04/2031 09:40 AM\nSequential IV Infusion | Glutathione:\nStart Time: 03/04/2031 10:00 AM\nStop Time: 03/04/2031 10:20 AM\n
Materials Used for IV Infusion Solution:\n${plan.materials.map((m) => `${m} | NDC: 0000-0000-00`).join('\n')}\n\nAdministered by: Lee Demo, RN\nNote verified by: Lee Demo, RN\n
Billing Information:\n   Visit Code:\n\n   Procedure Codes:\n\n\t96367 OON - TX/PROPH/DG ADDL SEQ IV INF.\n\tJ1955 OON - Levocarnitine 200mg/mL.\n\t96365 OON - THER/PROPH/DIAG IV INF, INIT.\n        `;
  const check = (changes = {}, t = text) => checkNote(t, { ...plan, ...changes }, 'IV Infusion - OVC/ONVC');
  assert.deepEqual(check(), { missing: [], cptCodes: 3 });
  // Anything the plan says that the note does not, or the other way round, is named by its kind only.
  assert.deepEqual(check({ pushes: [{ name: 'Methylcobalamin', time: '08:03' }, plan.pushes[1]] }).missing, ['push-time']);
  assert.deepEqual(check({ pushes: plan.pushes.slice(0, 1) }).missing, ['push-count']);
  assert.deepEqual(check({ extras: [], oxygen: null, portFlushed: false }).missing, ['extra-count', 'port']);
  assert.deepEqual(check({ vitals: { ...plan.vitals, hr: '57' }, site: 'RFA', nurse: 'Kit Sample NP' }).missing, ['vitals', 'site', 'nurse']);
  assert.deepEqual(check({ diagnoses: [...plan.diagnoses, { code: 'R53.82', name: '' }] }).missing, ['assessment']);
  assert.deepEqual(check({}, text.replace(/Procedure Codes:[^]*$/, 'Procedure Codes:\n')).missing, ['cpt']);
});
