// What the eCW IV infusion note needs for one visit, taken from the Treatment Log and the
// prescription. Nothing here touches eCW: src/sync/ecw-note.mjs types the result in
// (docs/ecw-iv-note.md has the screens).
//
// The rule throughout: only what was recorded goes in. When something the note needs is missing,
// or does not fit the eCW form, no note is written and `problems` says why, in words for the nurse.
import { canonIv, norm, trafficLight } from './logic.mjs';

// One entry per IV that may be sent. The rest wait for the recipe book.
// `bag` is always in the bag; a push, NAD or glutathione adds its own material only when it was given.
// `solution` is the bag itself when the recipe names it; otherwise the nurse says which one was used.
const MITO_BAG = ['Ascorbic Acid 500mg/mL', 'Plenamine 15% Amino Acid', 'Calcium Gluconate 100mg/mL', 'Taurine 50mg/mL Injectable', 'Dexpanthenol 250mg/mL Injectable', 'B-Complex'];
export const RECIPES = {
  // From the clinic's training videos.
  'Mito Boost': { treatment: 'IV Infusion of Ascorbic Acid', ascorbic: true, option: 'Mito Boost', nad: true, solution: 'Sterile Water 500mL', bag: MITO_BAG },
  // As the clinic's own Cellular Boost prescriptions word it: sterile water with the same contents as
  // Mito Boost, and no NAD. They do not say how much water.
  'Cell Boost': { treatment: 'IV Infusion of Ascorbic Acid', ascorbic: true, option: 'Cellular Boost', nad: false, solution: '', bag: MITO_BAG },
};
// The log's bag -> the material's name in the eCW form.
const BAGS = { 'Sterile Water 250 mL': 'Sterile Water 250mL', 'Sterile Water 500 mL': 'Sterile Water 500mL', 'Sterile Water 1000 mL': 'Sterile Water 1000mL',
  'Lactated Ringers 250 mL': 'Lactated Ringers 250mL', 'Normal Saline 250 mL': '0.9% Sodium Chloride 250mL', 'Normal Saline 500 mL': '0.9% Sodium Chloride 500mL' };

// Log field -> the push's name in the eCW form and the material it uses.
export const PUSHES = {
  pushMethylB12: ['Methylcobalamin', 'Methylcobalamin (B-12) 5mg/mL Injectable'],
  pushBComplex: ['B Complex 100', 'B-Complex'],
  pushDexpanthenol: ['Dexpanthenol', 'Dexpanthenol 250mg/mL Injectable'],
  pushPyridoxine: ['Pyridoxine', 'Pyridoxine 100mg/mL'],
  pushLeucovorin: ['Leucovorin', 'Leucovorin Calcium 200mg/vial'],
  pushLevocarnitine: ['Levocarnitine', 'Levocarnitine 200mg/mL'],
  pushMagSulfate: ['Magnesium Sulfate', 'Magnesium Sulfate Injection, USP 500mg/mL'],
  pushMagChloride: ['Magnesium Chloride', ''], // the form lists no material for it
  pushThiamine: ['Thiamine', 'Thiamine HCl'],
};
// Standing-order medicines: [log field, the dose the form shows, which one with that dose, material].
const EXTRAS = [
  ['zofran1', '4mg', 0, 'Ondansetron Injection, USP 2mg/mL'], ['zofran2', '4mg', 1, 'Ondansetron Injection, USP 2mg/mL'],
  ['toradol', '30mg', 0, 'Ketorolac Tromethamine Injection, USP 30mg/mL'], ['benadryl', '25mg', 0, 'Dihenhydramine HCl, USP 50mg/mL'], // spelled as in the form
];
const SITES = { 'r ac': 'R AC', 'l ac': 'L AC', 'r forearm': 'RFA', 'l forearm': 'LFA', 'r wrist': 'R Wrist', 'l wrist': 'L Wrist', 'r hand': 'R Hand', 'l hand': 'L Hand' };
const NAD_MG = [25, 50, 100, 150, 200, 250, 500];
const GLUT_MG = [200, 400, 600, 800, 1000];
const TOTALS = [[90, 'Less than 90 min'], [150, '1.5 to 2.5 Hours'], [210, '2.5 to 3.5 Hours'], [270, '3.5 to 4.5 Hours'], [330, '4.5 to 5.5 Hours'], [390, '5.5 to 6.5 Hours']];

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
/** "13:05" -> "01:05 PM", as the eCW time boxes show it. */
export const clock12 = (hhmm) => {
  const h = Number(hhmm.slice(0, 2));
  return `${String(h % 12 || 12).padStart(2, '0')}:${hhmm.slice(3)} ${h < 12 ? 'AM' : 'PM'}`;
};

/**
 * The tick box for how long the infusion ran. Exactly 90 minutes still counts as "less than 90"
 * (the clinic's rule), so each box takes its upper limit. '' when longer than the form offers.
 */
export const totalTime = (start, stop) => TOTALS.find(([max]) => minutes(stop) - minutes(start) <= max)?.[1] ?? '';

/**
 * Which eCW form the visit's insurance calls for: M Medicare, A Anthem / Blue Cross, O the rest
 * (out of network). '' when it cannot be told: no insurance (cash visits use other forms) or both.
 */
export function formFor(insurance) {
  const s = String(insurance || '');
  const medicare = /\bmedicare\b/i.test(s), anthem = /\banthem\b|\bblue\s*cross\b/i.test(s);
  if (!/\p{L}{3,}/u.test(s) || /\b(self|cash)\b/i.test(s) || (medicare && anthem)) return '';
  return `IV Infusion - ${medicare ? 'MVC/MVC' : anthem ? 'AVC/ANC' : 'OVC/ONVC'}`;
}

/** eCW's own test charts are the patients named "Test, ...". */
export const isTestChart = (patientName) => /^test\s*,/i.test(String(patientName || '').trim());

/** Until the clinic says otherwise, notes are written only in eCW's test charts. */
export const mayWrite = (patientName, { realPatients = false } = {}) => realPatients === true || isTestChart(patientName);

/**
 * The note for one row of the Treatment Log: { problems, plan }. `appt` is the visit with the IV
 * chosen in the log; `log` what was typed. Times are HH:MM on the visit's date.
 */
export function buildNote({ appt, log = {}, prescriptions = [] }) {
  const problems = [];
  const v = (k) => String(log[k] ?? '').trim();
  const need = (k, label) => { if (!v(k)) problems.push(`${label} is missing.`); return v(k); };
  const after = (a, b, label) => { if (a && b && minutes(b) <= minutes(a)) problems.push(`${label} is not after its start.`); };

  const iv = canonIv(appt.ivName);
  const recipe = RECIPES[iv];
  if (/^cash\b/i.test(appt.ivName)) problems.push('Cash visits use other eCW forms. They cannot be sent yet.');
  else if (!recipe) problems.push(`Only ${Object.keys(RECIPES).join(', ')} can be sent to eCW for now. Write this ${appt.ivName} note in eCW by hand.`);

  // The prescription: the note says the IV was given under it, and its diagnoses go in the note.
  const light = trafficLight(appt, prescriptions);
  if (!light.rx || (light.level === 'red' && appt.status !== 'given')) problems.push(`No valid prescription: ${light.reason || light.warning || 'none on file'}.`);
  const diagnoses = (light.rx?.diagnoses ?? []).filter((d) => d?.code);
  if (light.rx && !diagnoses.length) problems.push('The prescription has no diagnoses on file. Add the assessments in eCW by hand.');

  const bp = need('vitals', 'Blood pressure');
  if (bp && !/^\d{2,3}\/\d{2,3}$/.test(bp)) problems.push('Blood pressure must look like 120/80.');
  const vitals = { bp, hr: need('hr', 'Heart rate'), rr: need('rr', 'Respirations'), temp: need('temp', 'Temperature'), o2: need('o2', 'Oxygen') };

  const site = SITES[norm(need('ivLocation', 'IV location'))] ?? '';
  if (v('ivLocation') && !site) problems.push(`The eCW form has no "${v('ivLocation')}" as IV site.`);
  const start = need('ivStart', 'IV start time');
  const stop = need('ivStop', 'The time the primary infusion ended');
  after(start, stop, 'The end of the primary infusion');
  const total = start && stop && minutes(stop) > minutes(start) ? totalTime(start, stop) : '';
  if (start && stop && minutes(stop) > minutes(start) && !total) problems.push('The infusion is longer than 6.5 hours: the eCW form has no box for it.');

  let nad = '';
  if (recipe?.nad) {
    const mg = Number(need('nadMg', 'NAD mg'));
    if (v('nadMg') && !NAD_MG.includes(mg)) problems.push(`The eCW form has no ${v('nadMg')} mg of NAD.`);
    else if (mg) nad = `${mg}mg`;
  } else if (v('nadMg')) problems.push('NAD is recorded, but this IV has none in eCW.');

  const pushes = Object.entries(PUSHES).filter(([k]) => v(k)).map(([k, [name, material]]) => ({ name, time: v(k), material }));
  if (!pushes.length && v('pushCount') !== '0') problems.push('No push has a time. Enter each push under Note details, or 0 in "#" if none was given.');

  const grams = v('glutGrams');
  let glutathione = null;
  if (grams && grams !== 'No GSH') {
    const mg = Math.round(Number(grams) * 1000);
    if (!GLUT_MG.includes(mg)) problems.push(`The eCW form has no ${grams} g of glutathione.`);
    const [s, e] = [need('glutStart', 'Glutathione start time'), need('glutStop', 'The time glutathione ended')];
    after(s, e, 'The end of glutathione');
    glutathione = { amount: `${mg.toLocaleString('en-US')}mg`, start: s, stop: e };
  } else if (v('glutStart') || v('glutStop')) problems.push('Glutathione has a time but no grams.');

  let rocephin = null;
  if (v('rocephinDose') || v('rocephinTime')) {
    rocephin = { dose: { '1 gram': '1 Gram', '2 grams': '2 Grams' }[need('rocephinDose', 'Rocephin dose')] ?? '', time: need('rocephinTime', 'Rocephin time') };
  }
  if (v('zofran2') && !v('zofran1')) problems.push('The second Zofran has a time but the first has none.');
  const extras = EXTRAS.filter(([k]) => v(k)).map(([k, dose, nth, material]) => ({ dose, nth, time: v(k), material }));
  let oxygen = null;
  if (v('oxygenStart') || v('oxygenStop')) {
    oxygen = { start: need('oxygenStart', 'The time oxygen started'), stop: need('oxygenStop', 'The time oxygen stopped') };
    after(oxygen.start, oxygen.stop, 'The end of oxygen');
  }
  if (Object.keys(log).some((k) => /^mast/.test(k) && v(k))) problems.push('Mast cell medicines cannot be sent yet. Write this note in eCW by hand.');

  const nurse = need('ivInitials', 'Who started the IV (Initials)');
  // The bag the nurse chose, else the one the recipe names.
  const solution = BAGS[v('bag')] ?? recipe?.solution ?? '';
  if (recipe && !solution) problems.push('The IV bag is missing (Note details).');

  const materials = recipe ? [...new Set([solution, ...recipe.bag, ...pushes.map((p) => p.material), ...extras.map((e) => e.material),
    ...(nad ? ['BR+/NAD 50mg/mL'] : []), ...(glutathione ? ['Glutathione 200mg/mL Injectable'] : [])].filter(Boolean))] : [];

  return {
    problems,
    plan: {
      date: appt.date, time: appt.time, column: Number(appt.column), patientName: appt.patientName, visitType: appt.ecwIvName ?? appt.ivName,
      treatment: recipe?.treatment ?? '', ascorbic: Boolean(recipe?.ascorbic), primary: recipe?.option ?? '', nad,
      prescriber: light.rx?.prescriber ?? '', site, portFlushed: v('portFlushed') === 'Yes', rocephin,
      start, stop, total, pushes: pushes.map(({ name, time }) => ({ name, time })), extras: extras.map(({ dose, nth, time }) => ({ dose, nth, time })), oxygen,
      glutathione, materials, nurse, vitals, diagnoses,
    },
  };
}

const STALE_MS = 20 * 60e3; // a run that has not answered by then has died
const clock = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/**
 * How sending a row's note stands, for the Treatment Log: { kind, text, canSend }.
 * kind: none | busy | sent | failed (nothing is in eCW) | check (part of it may be: a person must look).
 */
export function noteState(n, now = Date.now()) {
  if (!n?.status) return { kind: 'none', canSend: true, text: 'Not sent to eCW yet.' };
  if (['sending', 'writing'].includes(n.status)) {
    if (now - Date.parse(n.startedAt ?? n.askedAt) < STALE_MS) return { kind: 'busy', canSend: false, text: 'Sending to eCW… It takes about 5 minutes.' };
    return { kind: 'check', canSend: true, text: 'The robot did not answer. Look at the note in eCW before sending it again.' };
  }
  if (n.status === 'sent') return { kind: 'sent', canSend: false, text: `In eCW since ${clock(n.at)}, sent by ${n.by}. Review it there and lock it.` };
  if (n.status === 'check') return { kind: 'check', canSend: false, text: n.reason };
  return { kind: 'failed', canSend: true, text: `NOT sent. ${n.reason}` };
}
