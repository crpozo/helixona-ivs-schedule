import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNote, cannotSend, clock12, formFor, mayWrite, totalTime, useFormBook } from '../src/shared/ecw-note.mjs';
import { parseDiagnoses, parseIvOrders } from '../src/sync/ecw-parse.mjs';
import { givenInNotes, recipePiggybacks, recipePushes, useRecipeBook } from '../src/shared/log.mjs';
import { checkNote, orderingProvider } from '../src/sync/ecw-note.mjs';

const appt = { id: 'a', date: '2031-03-04', time: '08:00', column: 2, patientName: 'Test, Pat', ivName: 'Mito Boost', status: 'scheduled' };
const rx = { id: 'r', patientName: 'Test, Pat', ivName: 'Mito Boost', prescribedDate: '2031-01-01', expDate: '2031-06-01', quantity: 20, used: 3, prescriber: 'Sample, Sam',
  diagnoses: [{ code: 'E88.40', name: 'Mitochondrial metabolism disorder' }, { code: 'G93.9', name: 'Disorder of brain, unspecified' }] };
const log = { vitals: '124/75', hr: '75', rr: '18', temp: '98.9', o2: '99', ivLocation: 'L forearm', ivStart: '08:00', ivStop: '10:00', ivInitials: 'Lee Demo RN', nadMg: '250',
  pushes: 'Methylcobalamin, Pyridoxine', piggybacks: 'Magnesium Sulfate', glutGrams: '1.0', glutStart: '10:00', glutStop: '10:20' };
const note = (changes = {}, a = appt, list = [rx]) => buildNote({ appt: a, log: { ...log, ...changes }, prescriptions: list });

test('eCW note: the Treatment Log becomes what the IV form asks for', () => {
  const { problems, plan } = note();
  assert.deepEqual(problems, []);
  assert.deepEqual(plan, {
    date: '2031-03-04', time: '08:00', column: 2, patientName: 'Test, Pat', visitType: 'Mito Boost',
    treatment: 'IV Infusion of Ascorbic Acid', ascorbic: true, primary: 'Mito Boost', nad: '250mg', prescriber: 'Sample, Sam',
    site: 'LFA', portFlushed: false, rocephin: null, start: '08:00', stop: '10:00', total: '1.5 to 2.5 Hours',
    // Their times are not typed: one a minute, the first a minute after the IV starts; pushes, then piggybacks.
    pushes: [{ name: 'Methylcobalamin', time: '08:01' }, { name: 'Pyridoxine', time: '08:02' }, { name: 'Magnesium Sulfate', time: '08:03' }], extras: [], oxygen: null,
    glutathione: { amount: '1,000mg', start: '10:00', stop: '10:20' },
    // The bag, then only what was given: two pushes, a piggyback, NAD and glutathione.
    materials: ['Sterile Water 500mL', 'Ascorbic Acid 500mg/mL', 'Plenamine 15% Amino Acid', 'Calcium Gluconate 100mg/mL', 'Taurine 50mg/mL Injectable', 'Dexpanthenol 250mg/mL Injectable', 'B-Complex',
      'Methylcobalamin (B-12) 5mg/mL Injectable', 'Pyridoxine 100mg/mL', 'Magnesium Sulfate Injection, USP 500mg/mL', 'BR+/NAD 50mg/mL', 'Glutathione 200mg/mL Injectable'],
    nurse: 'Lee Demo RN', vitals: { bp: '124/75', hr: '75', rr: '18', temp: '98.9', o2: '99' }, diagnoses: rx.diagnoses, remarks: [],
  });
  // Add-ons, only when chosen. Every push comes first (the recipe's, then the add-ons'), then what is piggybacked (the
  // recipe's, then the add-ons'), a minute apart. Rocephin alone has its own time.
  const more = note({ addOns: 'Zofran 4 mg, Zofran 4 mg (second dose), Rocephin, Benadryl 25 mg', rocephinDose: '2 grams', rocephinTime: '07:50', portFlushed: 'Yes', glutGrams: 'No GSH', glutStart: '', glutStop: '', ivLocation: 'R AC' });
  assert.deepEqual(more.problems, []);
  assert.deepEqual([more.plan.rocephin, more.plan.extras, more.plan.portFlushed, more.plan.glutathione, more.plan.site],
    [{ dose: '2 Grams', time: '07:50' }, [{ dose: '4mg', nth: 0, time: '08:03' }, { dose: '4mg', nth: 1, time: '08:04' }, { dose: '25mg', nth: 0, time: '08:06' }], true, null, 'R AC']);
  assert.deepEqual(more.plan.pushes.map((x) => [x.name, x.time]), [['Methylcobalamin', '08:01'], ['Pyridoxine', '08:02'], ['Magnesium Sulfate', '08:05']]);
  // Left alone, pushes and piggybacks are the ones of the IV's own recipe; "None" says that none was given.
  const usual = [['Methylcobalamin', '08:01'], ['Pyridoxine', '08:02'], ['Leucovorin', '08:03'], ['Magnesium Sulfate', '08:04'], ['Levocarnitine', '08:05']];
  assert.deepEqual(note({ pushes: '', piggybacks: '' }).plan.pushes.map((x) => [x.name, x.time]), usual);
  assert.deepEqual([recipePushes('Mito Boost'), recipePiggybacks('Mito Boost'), recipePushes('Flow 25'), recipePiggybacks('Flow 25'), recipePushes('Something new')],
    [['Methylcobalamin', 'Pyridoxine', 'Leucovorin'], ['Magnesium Sulfate', 'Levocarnitine'], ['Methylcobalamin', 'B Complex 100', 'Dexpanthenol'], [], []]);
  // The clinic's recipe book, where it has the IV, says it instead (it is kept privately and handed over when read):
  // by the names the book uses, each dose on its own. An IV it does not have keeps what is known here.
  useRecipeBook({ 'Foundational Flow 25': { pushes: ['Methylcobalamin'], piggybacks: ['Magnesium Chloride'] }, 'Mega C 50g': { pushes: [], piggybacks: ['Magnesium Sulfate'] }, 'Sample Blend': { pushes: ['Thiamine'] } });
  assert.deepEqual([recipePushes('Flow 25'), recipePiggybacks('Flow 25'), recipePushes('Flow 10'), recipePiggybacks('MegaC 50'), recipePushes('MegaC 50'), recipePushes('MegaC 75'), recipePushes('Sample Blend'), recipePushes('Mito Boost')],
    [['Methylcobalamin'], ['Magnesium Chloride'], ['Methylcobalamin', 'B Complex 100', 'Dexpanthenol'], ['Magnesium Sulfate'], [], ['Methylcobalamin'], ['Thiamine'], ['Methylcobalamin', 'Pyridoxine', 'Leucovorin']]);
  useRecipeBook(null);
  assert.deepEqual([recipePushes('Flow 25'), recipePiggybacks('Flow 25')], [['Methylcobalamin', 'B Complex 100', 'Dexpanthenol'], []]);
  assert.deepEqual([note({ pushes: 'None', piggybacks: 'None' }).problems, note({ pushes: 'None', piggybacks: 'None' }).plan.pushes], [[], []]);
  assert.deepEqual(note({ pushes: 'None' }).plan.pushes, [{ name: 'Magnesium Sulfate', time: '08:01' }]);
  // A row from before the boxes of ticks: the number in "#" and the names in the notes, as staff wrote them. It is read
  // as written, pushes and piggybacks counted in one. Notes that say what was NOT given, or anything not made out, are not read.
  const old = note({ pushes: '', piggybacks: '', pushCount: '3', pushNotes: 'Mag, B12, Bcomp' });
  assert.deepEqual([old.problems, old.plan.pushes.map((x) => x.name)], [[], ['Methylcobalamin', 'B Complex 100', 'Magnesium Sulfate']]);
  assert.deepEqual(note({ pushes: '', piggybacks: '', pushCount: '4', pushNotes: 'Mag, Carni, B12, B9' }).plan.pushes.map((x) => x.name), ['Methylcobalamin', 'Leucovorin', 'Magnesium Sulfate', 'Levocarnitine']);
  assert.deepEqual([givenInNotes('B12'), givenInNotes('b-12 and mag chloride'), givenInNotes('B6, B1, dex')],
    [{ pushes: ['Methylcobalamin'], piggybacks: [], addOns: [] }, { pushes: ['Methylcobalamin'], piggybacks: ['Magnesium Chloride'], addOns: [] }, { pushes: ['Dexpanthenol', 'Pyridoxine', 'Thiamine'], piggybacks: [], addOns: [] }]);
  // The nurses' own short forms, and add-ons named among them.
  assert.deepEqual([givenInNotes('Mag, Carni, B12, Leuco'), givenInNotes('b12, b9, car, mag sulfate'), givenInNotes('Zofran, Mag, Carni, Vit12, Pyro'), givenInNotes('Mag, Carni, B12, B9, Toradol 30mg')], [
    { pushes: ['Methylcobalamin', 'Leucovorin'], piggybacks: ['Magnesium Sulfate', 'Levocarnitine'], addOns: [] }, { pushes: ['Methylcobalamin', 'Leucovorin'], piggybacks: ['Magnesium Sulfate', 'Levocarnitine'], addOns: [] },
    { pushes: ['Methylcobalamin', 'Pyridoxine'], piggybacks: ['Magnesium Sulfate', 'Levocarnitine'], addOns: ['Zofran 4 mg'] }, { pushes: ['Methylcobalamin', 'Leucovorin'], piggybacks: ['Magnesium Sulfate', 'Levocarnitine'], addOns: ['Toradol 30 mg'] }]);
  const withAddOn = note({ pushes: '', piggybacks: '', pushCount: '5', pushNotes: 'Zofran, Mag, Carni, Vit12, Pyro' });
  assert.deepEqual([withAddOn.problems, withAddOn.plan.pushes.map((x) => `${x.name} ${x.time}`), withAddOn.plan.extras], [[], ['Methylcobalamin 08:01', 'Pyridoxine 08:02', 'Magnesium Sulfate 08:04', 'Levocarnitine 08:05'], [{ dose: '4mg', nth: 0, time: '08:03' }]]);
  for (const unread of ['', 'refused B complex', 'no mag', 'B12 only, pt declined the rest', 'B12, vit C', 'B12, B9, 2 Piggy', 'tolerated well']) assert.equal(givenInNotes(unread), null, unread);
  assert.deepEqual(note({ pushes: '', piggybacks: '', pushNotes: 'refused B complex' }).plan.pushes.map((x) => [x.name, x.time]), usual);
  // Ticks, once made, are what counts, whatever the notes say.
  assert.deepEqual(note({ pushNotes: 'B12' }).plan.pushes.map((x) => x.name), ['Methylcobalamin', 'Pyridoxine', 'Magnesium Sulfate']);
  // Temperature and oxygen go in the note when they were taken, and are not asked for when they were not.
  const untaken = note({ temp: '', o2: '' });
  assert.deepEqual([untaken.problems, untaken.plan.vitals], [[], { bp: '124/75', hr: '75', rr: '18', temp: '', o2: '' }]);
  // The primary infusion ends when glutathione starts or, with none, at the final pull; glutathione ends at the pull. A time typed for either stands.
  assert.deepEqual([note({ ivStop: '', glutStop: '', pullTime: '10:25' }).problems, note({ ivStop: '', glutStop: '', pullTime: '10:25' }).plan.stop, note({ ivStop: '', glutStop: '', pullTime: '10:25' }).plan.glutathione.stop], [[], '10:00', '10:25']);
  const plain = note({ ivStop: '', glutGrams: 'No GSH', glutStart: '', glutStop: '', pullTime: '09:20' });
  assert.deepEqual([plain.problems, plain.plan.stop, plain.plan.total], [[], '09:20', 'Less than 90 min']);
  assert.ok(more.plan.materials.includes('Ondansetron Injection, USP 2mg/mL') && !more.plan.materials.includes('Glutathione 200mg/mL Injectable'));
  // Cellular Boost: the same bag without NAD. Its recipe does not name the bag, so the nurse's choice is needed and used.
  const cell = (changes) => note({ nadMg: '', ...changes }, { ...appt, ivName: 'Cell Boost' }, [{ ...rx, ivName: 'Cellular Boost' }]);
  assert.deepEqual(cell({}).problems, ['This IV\'s bag is not known here. Say which one was used under "Hydration change" (Note details).']);
  assert.deepEqual(cell({ nadMg: '250', bag: 'Normal Saline 500 mL' }).problems, ['NAD is recorded, but this IV has none in eCW.']);
  const sent = cell({ bag: 'Normal Saline 500 mL' });
  assert.deepEqual([sent.problems, sent.plan.primary, sent.plan.nad, sent.plan.materials[0], sent.plan.materials.includes('BR+/NAD 50mg/mL')], [[], 'Cellular Boost', '', '0.9% Sodium Chloride 500mL', false]);
  assert.equal(note({ bag: 'Lactated Ringers 250 mL' }).plan.materials[0], 'Lactated Ringers 250mL'); // a change of hydration overrides the recipe's own bag
  // A bag the form has no box for: the note goes without a bag among its materials (never the recipe's own in its place), and says so.
  const large = note({ bag: 'Lactated Ringers 1000 mL' });
  assert.deepEqual([large.problems, large.plan.materials[0], large.plan.remarks], [[], 'Ascorbic Acid 500mg/mL', ['The eCW form has no box for Lactated Ringers 1000 mL: no bag is ticked under its materials.']]);
  assert.deepEqual(note({}).plan.remarks, []);
  // No hydration at all: no bag among the materials, and nothing is missing. Sterile water is never a choice.
  assert.deepEqual([cell({ bag: 'No hydration' }).problems, cell({ bag: 'No hydration' }).plan.materials[0]], [[], 'Ascorbic Acid 500mg/mL']);
  assert.equal(note({ bag: 'Sterile Water 1000 mL' }).plan.materials[0], 'Sterile Water 500mL'); // an old choice of it is not used: the recipe's own stands
  // The IV corrected in the log decides, and eCW's own visit type is kept to find the visit.
  const changed = note({}, { ...appt, ivName: 'Mito Boost', ecwIvName: 'Cell Boost' });
  assert.deepEqual([changed.problems, changed.plan.visitType], [[], 'Cell Boost']);
});

test('eCW note: nothing is sent when something is missing or does not fit the form, and it says why', () => {
  const why = (changes, a, list) => note(changes, a, list).problems;
  assert.deepEqual(why({ hr: '', rr: '', vitals: '' }), ['Blood pressure is missing.', 'Heart rate is missing.', 'Respirations is missing.']);
  assert.deepEqual(why({ vitals: '120 over 80' }), ['Blood pressure must look like 120/80.']);
  assert.deepEqual(why({ ivLocation: 'Port' }), ['The eCW form has no "Port" as IV site.']);
  assert.deepEqual(why({ ivStop: '07:59' }), ['The end of the primary infusion is not after its start.']);
  assert.deepEqual(why({ ivStop: '15:00' }), ['The infusion is longer than 6.5 hours: the eCW form has no box for it.']);
  assert.deepEqual(why({ nadMg: '' }), ['NAD mg is missing.']);
  assert.deepEqual(why({ nadMg: '75' }), ['The eCW form has no 75 mg of NAD.']);
  // The number of pushes, and of piggybacks, when it is given, is the number chosen.
  assert.deepEqual(why({ pushCount: '4' }), ['"#" says 4 pushes, but 2 are chosen.']);
  assert.deepEqual(why({ pushCount: '3', piggyCount: '1' }), ['"#" says 3 pushes, but 2 are chosen.']);
  assert.deepEqual(why({ pushCount: '1', pushes: '' }), ['"#" says 1 push, but 3 are chosen.']);
  assert.deepEqual(why({ piggyCount: '2' }), ['"#" says 2 piggybacks, but 1 is chosen.']);
  assert.deepEqual(why({ piggyCount: '1', piggybacks: 'None' }), ['"#" says 1 piggyback, but 0 are chosen.']);
  assert.deepEqual([why({ pushCount: '2' }), why({ pushCount: '2', piggyCount: '1' }), why({ pushCount: '0', pushes: 'None' }), why({ pushCount: '3' })], [[], [], [], []]); // (3: both in one, as before)
  assert.deepEqual(why({ glutGrams: '1.4' }), ['The eCW form has no 1.4 g of glutathione.']);
  assert.deepEqual(why({ glutStop: '' }), ['Pull time is missing.']); // it ends at the final pull, which is not there either
  assert.deepEqual(why({ ivStop: '', glutGrams: 'No GSH', glutStart: '', glutStop: '' }), ['Pull time is missing.']); // said once, though two things need it
  assert.deepEqual(why({ ivStop: '', glutStart: '' }), ['Glutathione start time is missing.']);
  assert.deepEqual(why({ glutGrams: '' }), ['Glutathione has a time but no grams.']);
  assert.deepEqual(why({ addOns: 'Rocephin', rocephinTime: '07:50' }), ['Rocephin dose is missing.']);
  assert.deepEqual(why({ addOns: 'Rocephin', rocephinDose: '1 gram' }), ['Rocephin time is missing.']);
  assert.deepEqual(why({ rocephinTime: '07:50' }), []); // not among the add-ons: not given
  assert.deepEqual(why({ addOns: 'Zofran 4 mg (second dose)' }), ['The second dose of Zofran is chosen, but not the first.']);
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
  const { plan } = note({ piggybacks: 'None', addOns: 'Zofran 4 mg, Toradol 30 mg, Rocephin', rocephinDose: '1 gram', rocephinTime: '07:50', oxygenStart: '09:00', oxygenStop: '09:40', portFlushed: 'Yes' });
  // As eCW words it (a test chart's note, with the people's names changed).
  const text = `Vitals:\n\t\nBP: 124/75 mm Hg, HR: 75 /min, RR: 18 /min, Temp: 98.9 F, Oxygen sat %: 99 %.\nAssessment:\n \tMitochondrial metabolism disorder, unspecified - E88.40 (Primary)   \n \tDisorder of brain, unspecified - G93.9   \n
Procedures:\n     IV Infusion - OVC/ONVC\n\nTreatment: IV Infusion of Ascorbic Acid\nOrdering Provider: Sam Sample, MD\n \nAfter informed consent was obtained, the LFA was cleaned with an alcohol prep pad and was the site of the IV access.\n
Port flushed with 10 mL NS; confirmed patency without resistance.\nRocephin Infusion\nIV Push of less than 16 minutes | Rocephin : In a sterile fashion, Rocephin was reconstituted.\nDosage: 1 Gram\nPush Time: 03/04/2031 07:50 AM\n
Primary Infusion - Ascorbic Acid\nPrimary Infusion - IV Infusion of 25,000mg Ascorbic Acid 500mg/mL with Calcium Gluconate 100mg/mL.\nStart Date/Time: 03/04/2031 08:00 AM\nStop Date/Time: 03/04/2031 10:00 AM\n \nTotal Infusion Time: 1.5 to 2.5 Hours\n
IV Push of less than 16 minutes | Methylcobalamin : In a sterile fashion 0.2mL of B12 was drawn.\nPush Time: 03/04/2031 08:01 AM\n\nIV Push of less than 16 minutes | Pyridoxine: In a sterile fashion.\nPush Time: 03/04/2031 08:02 AM\n
Zofran: 4mg 03/04/2031 08:03 AM\nToradol: 30mg 03/04/2031 08:04 AM\nOxygen Start: 03/04/2031 09:00 AM\nOxygen Stop: 03/04/2031 09:40 AM\nSequential IV Infusion | Glutathione:\nStart Time: 03/04/2031 10:00 AM\nStop Time: 03/04/2031 10:20 AM\n
Materials Used for IV Infusion Solution:\n${plan.materials.map((m) => `${m} | NDC: 0000-0000-00`).join('\n')}\n\nAdministered by: Lee Demo, RN\nNote verified by: Lee Demo, RN\n
Billing Information:\n   Visit Code:\n\n   Procedure Codes:\n\n\t96367 OON - TX/PROPH/DG ADDL SEQ IV INF.\n\tJ1955 OON - Levocarnitine 200mg/mL.\n\t96365 OON - THER/PROPH/DIAG IV INF, INIT.\n        `;
  const check = (changes = {}, t = text) => checkNote(t, { ...plan, ...changes }, 'IV Infusion - OVC/ONVC');
  assert.deepEqual(check(), { missing: [], cptCodes: 3 });
  // Anything the plan says that the note does not, or the other way round, is named by its kind only.
  assert.deepEqual(check({ pushes: [{ name: 'Methylcobalamin', time: '08:09' }, plan.pushes[1]] }).missing, ['push-time']);
  assert.deepEqual(check({ pushes: plan.pushes.slice(0, 1) }).missing, ['push-count']);
  assert.deepEqual(check({ extras: [], oxygen: null, portFlushed: false }).missing, ['extra-count', 'port']);
  assert.deepEqual(check({ vitals: { ...plan.vitals, hr: '57' }, site: 'RFA', nurse: 'Kit Sample NP' }).missing, ['vitals', 'site', 'nurse']);
  // Temperature and oxygen are looked for only when they were taken.
  assert.deepEqual(check({ vitals: { ...plan.vitals, temp: '', o2: '' } }, text.replace(', Temp: 98.9 F, Oxygen sat %: 99 %', '')).missing, []);
  assert.equal(check({}, text.replace(', Temp: 98.9 F, Oxygen sat %: 99 %', '')).missing.includes('vitals'), true);
  assert.deepEqual(check({ diagnoses: [...plan.diagnoses, { code: 'R53.82', name: '' }] }).missing, ['assessment']);
  assert.deepEqual(check({}, text.replace(/Procedure Codes:[^]*$/, 'Procedure Codes:\n')).missing, ['cpt']);
});

test('eCW note: the other IVs are sent by entries kept privately, each said as the form says it', () => {
  // (Made-up entries: the clinic's own are not in the repository.)
  const drip = { ...appt, ivName: 'Demo Drip' }, dripRx = [{ ...rx, ivName: 'Demo Drip' }];
  const of = (changes = {}) => buildNote({ appt: drip, log: { ...log, nadMg: '', ...changes }, prescriptions: dripRx });
  assert.deepEqual(of().problems, ['Only Mito Boost, Cell Boost can be sent to eCW for now. Write this Demo Drip note in eCW by hand.']);
  try {
    useFormBook({
      'Demo Drip': { treatment: 'IV Infusion (non-Ascorbic Acid)', ascorbic: false, option: 'Demo Drip', nad: 'optional', solution: '0.9% Sodium Chloride 250mL', bag: ['B-Complex'] },
      'Cell Boost': { treatment: 'IV Infusion of Ascorbic Acid', ascorbic: true, option: 'Cellular Boost', nad: false, solution: 'Sterile Water 500mL', bag: ['Ascorbic Acid 500mg/mL'] },
      Broken: { option: 'No treatment named' }, // not an entry: left out
    });
    assert.deepEqual([cannotSend('Demo Drip'), cannotSend('Cellular Boost'), cannotSend('Mito Boost')], ['', '', '']);
    assert.deepEqual([cannotSend('Broken'), cannotSend('Vitamin Z')], ['This IV cannot be sent to eCW from here yet. Write this Broken note in eCW by hand.', 'This IV cannot be sent to eCW from here yet. Write this Vitamin Z note in eCW by hand.']);
    // It is the form's other treatment, with its own bag; NAD goes in only when it was recorded.
    const plain = of();
    assert.deepEqual([plain.problems, plain.plan.treatment, plain.plan.ascorbic, plain.plan.primary, plain.plan.nad], [[], 'IV Infusion (non-Ascorbic Acid)', false, 'Demo Drip', '']);
    assert.deepEqual(plain.plan.materials.slice(0, 2), ['0.9% Sodium Chloride 250mL', 'B-Complex']);
    assert.equal(plain.plan.materials.includes('BR+/NAD 50mg/mL'), false);
    const withNad = of({ nadMg: '50' });
    assert.deepEqual([withNad.problems, withNad.plan.nad, withNad.plan.materials.includes('BR+/NAD 50mg/mL')], [[], '50mg', true]);
    assert.deepEqual(of({ nadMg: '75' }).problems, ['The eCW form has no 75 mg of NAD.']);
    // An entry kept privately takes the place of the one written here: the bag is then known without being asked.
    const cell = buildNote({ appt: { ...appt, ivName: 'Cell Boost' }, log: { ...log, nadMg: '' }, prescriptions: [{ ...rx, ivName: 'Cellular Boost' }] });
    assert.deepEqual([cell.problems, cell.plan.materials.slice(0, 2)], [[], ['Sterile Water 500mL', 'Ascorbic Acid 500mg/mL']]);
  } finally { useFormBook(); }
  assert.match(cannotSend('Demo Drip'), /^Only Mito Boost, Cell Boost can be sent/);
});
