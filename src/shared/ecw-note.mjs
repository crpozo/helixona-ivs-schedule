// What the eCW IV infusion note needs for one visit, taken from the Treatment Log and the
// prescription. Nothing here touches eCW: src/sync/ecw-note.mjs types the result in
// (docs/ecw-iv-note.md has the screens).
//
// The rule throughout: only what was recorded goes in. When something the note needs is missing,
// or does not fit the eCW form, no note is written and `problems` says why, in words for the nurse.
import { canonIv, norm, trafficLight } from './logic.mjs';
import { listOf, NONE, PIGGY_NAMES, PUSH_NAMES, usualGiven } from './log.mjs';

// One entry per IV that may be sent: which of the form's two treatments it is, its name in the form's list, and what
// is always in its bag, by the names of the form's own boxes. A push, NAD or glutathione adds its material only when
// it was given. `solution` is the bag itself when the recipe names it; otherwise the nurse says which one was used.
// `nad`: true when the form always asks how much NAD; 'optional' when the IV may have some (the form then says).
//
// Only what the clinic's training videos and prescriptions show is written here. The other IVs' entries come from the
// clinic's own recipe book, which is not public: they are kept privately (the `meta` record "ecwForms", built from the
// book and from what the form offers, read with the robot's "look") and added with `useFormBook` by whoever checks
// or builds a note. An entry there takes the place of the one here.
const MITO_BAG = ['Ascorbic Acid 500mg/mL', 'Plenamine 15% Amino Acid', 'Calcium Gluconate 100mg/mL', 'Taurine 50mg/mL Injectable', 'Dexpanthenol 250mg/mL Injectable', 'B-Complex'];
export const RECIPES = {
  // From the clinic's training videos.
  'Mito Boost': { treatment: 'IV Infusion of Ascorbic Acid', ascorbic: true, option: 'Mito Boost', nad: true, solution: 'Sterile Water 500mL', bag: MITO_BAG },
  // As the clinic's own Cellular Boost prescriptions word it: sterile water with the same contents as
  // Mito Boost, and no NAD. They do not say how much water.
  'Cell Boost': { treatment: 'IV Infusion of Ascorbic Acid', ascorbic: true, option: 'Cellular Boost', nad: false, solution: '', bag: MITO_BAG },
};
let formBook = {};
const usable = (r) => Boolean(r) && typeof r.treatment === 'string' && typeof r.option === 'string' && Array.isArray(r.bag);
/** Takes the privately kept entries (`{ [IV as canonIv names it]: entry }`); anything else empties them. */
export const useFormBook = (ivs) => { formBook = ivs && typeof ivs === 'object' ? Object.fromEntries(Object.entries(ivs).filter(([, r]) => usable(r))) : {}; };
const recipeOf = (ivName) => formBook[canonIv(ivName)] ?? RECIPES[canonIv(ivName)];

// The bag chosen under "Hydration change" -> the material's name in the eCW form. These are all the bags the form has a
// box for besides sterile water (read from it on 2026-12-31): it has none for the larger bags of either.
const BAGS = { 'Lactated Ringers 250 mL': 'Lactated Ringers 250mL', 'Normal Saline 250 mL': '0.9% Sodium Chloride 250mL', 'Normal Saline 500 mL': '0.9% Sodium Chloride 500mL' };

// A push's name in the eCW form -> the material it uses.
export const PUSHES = {
  Methylcobalamin: 'Methylcobalamin (B-12) 5mg/mL Injectable',
  'B Complex 100': 'B-Complex',
  Dexpanthenol: 'Dexpanthenol 250mg/mL Injectable',
  Pyridoxine: 'Pyridoxine 100mg/mL',
  Leucovorin: 'Leucovorin Calcium 200mg/vial',
  Levocarnitine: 'Levocarnitine 200mg/mL',
  'Magnesium Sulfate': 'Magnesium Sulfate Injection, USP 500mg/mL',
  'Magnesium Chloride': '', // the form lists no material for it
  Thiamine: 'Thiamine HCl',
};
// Add-ons (standing-order medicines), in the order they are given: [name in the log, the dose the form shows, which one
// with that dose, material, piggybacked?]. Rocephin is apart: it has a time of its own.
const EXTRAS = [
  ['Zofran 4 mg', '4mg', 0, 'Ondansetron Injection, USP 2mg/mL'], ['Zofran 4 mg (second dose)', '4mg', 1, 'Ondansetron Injection, USP 2mg/mL'],
  ['Toradol 30 mg', '30mg', 0, 'Ketorolac Tromethamine Injection, USP 30mg/mL'], ['Benadryl 25 mg', '25mg', 0, 'Dihenhydramine HCl, USP 50mg/mL', true], // spelled as in the form
];
const SITES = { 'r ac': 'R AC', 'l ac': 'L AC', 'r forearm': 'RFA', 'l forearm': 'LFA', 'r wrist': 'R Wrist', 'l wrist': 'L Wrist', 'r hand': 'R Hand', 'l hand': 'L Hand' };
const NAD_MG = [25, 50, 100, 150, 200, 250, 500];
const GLUT_MG = [200, 400, 600, 800, 1000];
const TOTALS = [[90, 'Less than 90 min'], [150, '1.5 to 2.5 Hours'], [210, '2.5 to 3.5 Hours'], [270, '3.5 to 4.5 Hours'], [330, '4.5 to 5.5 Hours'], [390, '5.5 to 6.5 Hours']];

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
/** A time some minutes later, on the same day ('' past midnight: nobody is given a push then). */
const later = (hhmm, n) => { const m = minutes(hhmm) + n; return m < 24 * 60 ? `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` : ''; };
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
 * Why this IV's note cannot be sent from here, whatever is filled in ('' when it can): the eCW form is known for
 * the IVs of `RECIPES` only. The page says so before anything is asked for; `buildNote` says it again if asked.
 */
export function cannotSend(ivName) {
  const name = String(ivName ?? '').trim();
  if (/^cash\b/i.test(name)) return 'Cash visits use other eCW forms. They cannot be sent yet.';
  if (recipeOf(name)) return '';
  const byHand = `Write this ${name ? `${name} ` : ''}note in eCW by hand.`;
  return Object.keys(formBook).length ? `This IV cannot be sent to eCW from here yet. ${byHand}` : `Only ${Object.keys(RECIPES).join(', ')} can be sent to eCW for now. ${byHand}`;
}

/**
 * The note for one row of the Treatment Log: { problems, plan }. `appt` is the visit with the IV
 * chosen in the log; `log` what was typed. Times are HH:MM on the visit's date.
 */
export function buildNote({ appt, log = {}, prescriptions = [] }) {
  const problems = [];
  const v = (k) => String(log[k] ?? '').trim();
  const need = (k, label) => { if (!v(k)) problems.push(`${label} is missing.`); return v(k); };
  const after = (a, b, label) => { if (a && b && minutes(b) <= minutes(a)) problems.push(`${label} is not after its start.`); };

  const recipe = recipeOf(appt.ivName);
  if (cannotSend(appt.ivName)) problems.push(cannotSend(appt.ivName));

  // The prescription: the note says the IV was given under it, and its diagnoses go in the note.
  const light = trafficLight(appt, prescriptions);
  if (!light.rx || (light.level === 'red' && appt.status !== 'given')) problems.push(`No valid prescription: ${light.reason || light.warning || 'none on file'}.`);
  const diagnoses = (light.rx?.diagnoses ?? []).filter((d) => d?.code);
  if (light.rx && !diagnoses.length) problems.push('The prescription has no diagnoses on file. Add the assessments in eCW by hand.');

  const bp = need('vitals', 'Blood pressure');
  if (bp && !/^\d{2,3}\/\d{2,3}$/.test(bp)) problems.push('Blood pressure must look like 120/80.');
  // Temperature and oxygen go in the note when they were taken. They are not asked for: a value nobody measured must
  // not be typed to get a note through (the clinic has yet to say whether they become required).
  const vitals = { bp, hr: need('hr', 'Heart rate'), rr: need('rr', 'Respirations'), temp: v('temp'), o2: v('o2') };

  const site = SITES[norm(need('ivLocation', 'IV location'))] ?? '';
  if (v('ivLocation') && !site) problems.push(`The eCW form has no "${v('ivLocation')}" as IV site.`);
  const start = need('ivStart', 'IV start time');
  // The primary infusion ends when glutathione starts or, with none, at the final pull: its own time is asked only
  // when it was otherwise (the clinic's rule).
  const grams = v('glutGrams');
  const withGlut = Boolean(grams) && grams !== 'No GSH';
  const stop = v('ivStop') || (withGlut ? need('glutStart', 'Glutathione start time') : need('pullTime', 'Pull time'));
  after(start, stop, 'The end of the primary infusion');
  const total = start && stop && minutes(stop) > minutes(start) ? totalTime(start, stop) : '';
  if (start && stop && minutes(stop) > minutes(start) && !total) problems.push('The infusion is longer than 6.5 hours: the eCW form has no box for it.');

  // NAD: always asked for with some IVs; with others it goes in when it was recorded (the form then says whether it
  // has a place for it, or wants it: the robot stops there, before anything is saved).
  let nad = '';
  if (recipe?.nad) {
    const mg = Number(recipe.nad === true ? need('nadMg', 'NAD mg') : v('nadMg'));
    if (v('nadMg') && !NAD_MG.includes(mg)) problems.push(`The eCW form has no ${v('nadMg')} mg of NAD.`);
    else if (mg) nad = `${mg}mg`;
  } else if (v('nadMg')) problems.push('NAD is recorded, but this IV has none in eCW.');

  // Pushes and piggybacks: which ones were given is all that is asked. Left alone, they are what the row's notes list
  // or, with none, what the IV's own recipe gives. Their times are not typed: one a minute, the first a minute after
  // the IV starts; every push first (the recipe's, then the add-ons'), then what is piggybacked (the clinic's rule).
  const usual = usualGiven(log, appt.ivName);
  const given = (key, names) => (v(key) ? listOf(v(key)).filter((name) => names.includes(name)) : usual[key]);
  const [pushed, piggybacked] = [given('pushes', PUSH_NAMES), given('piggybacks', PIGGY_NAMES)];
  // "#" must agree with what is chosen. A row from before piggybacks had a number of their own counted both in one.
  const [count, piggyCount] = [v('pushCount'), v('piggyCount')];
  const says = (n, list, one, many) => `"#" says ${n} ${n === '1' ? one : many}, but ${list.length} ${list.length === 1 ? 'is' : 'are'} chosen.`;
  const addOns = v('addOns') ? listOf(v('addOns')) : usual.addOns;
  const inOne = pushed.length + piggybacked.length;
  const both = piggyCount === '' && [inOne, ...(v('addOns') ? [] : [inOne + usual.addOns.length])].includes(Number(count)); // (add-ons named in the notes were counted too)
  if (count !== '' && Number(count) !== pushed.length && !both) problems.push(says(count, pushed, 'push', 'pushes'));
  if (piggyCount !== '' && Number(piggyCount) !== piggybacked.length) problems.push(says(piggyCount, piggybacked, 'piggyback', 'piggybacks'));
  if (!pushed.length && !piggybacked.length && v('pushes') !== NONE && count !== '0') problems.push('No push is chosen. Choose the pushes that were given, or 0 in "#" if none was.');
  const extra = (piggy) => EXTRAS.filter(([name, , , , p]) => addOns.includes(name) && Boolean(p) === piggy);
  let minute = 0;
  const next = () => (start ? later(start, ++minute) : '');
  const timed = { pushes: pushed.map((name) => [name, next()]), extras: extra(false).map((e) => [e, next()]) };
  timed.pushes.push(...piggybacked.map((name) => [name, next()]));
  timed.extras.push(...extra(true).map((e) => [e, next()]));
  const pushes = timed.pushes.map(([name, time]) => ({ name, time, material: PUSHES[name] }));

  let glutathione = null;
  if (withGlut) {
    const mg = Math.round(Number(grams) * 1000);
    if (!GLUT_MG.includes(mg)) problems.push(`The eCW form has no ${grams} g of glutathione.`);
    // It ends at the final pull, unless its own end is given.
    const [s, e] = [need('glutStart', 'Glutathione start time'), v('glutStop') || need('pullTime', 'Pull time')];
    after(s, e, 'The end of glutathione');
    glutathione = { amount: `${mg.toLocaleString('en-US')}mg`, start: s, stop: e };
  } else if (v('glutStart') || v('glutStop')) problems.push('Glutathione has a time but no grams.');

  let rocephin = null;
  if (addOns.includes('Rocephin')) {
    rocephin = { dose: { '1 gram': '1 Gram', '2 grams': '2 Grams' }[need('rocephinDose', 'Rocephin dose')] ?? '', time: need('rocephinTime', 'Rocephin time') };
  }
  if (addOns.includes('Zofran 4 mg (second dose)') && !addOns.includes('Zofran 4 mg')) problems.push('The second dose of Zofran is chosen, but not the first.');
  const extras = timed.extras.map(([[, dose, nth, material], time]) => ({ dose, nth, time, material }));
  let oxygen = null;
  if (v('oxygenStart') || v('oxygenStop')) {
    oxygen = { start: need('oxygenStart', 'The time oxygen started'), stop: need('oxygenStop', 'The time oxygen stopped') };
    after(oxygen.start, oxygen.stop, 'The end of oxygen');
  }
  if (Object.keys(log).some((k) => /^mast/.test(k) && v(k))) problems.push('Mast cell medicines cannot be sent yet. Write this note in eCW by hand.');

  const nurse = need('ivInitials', 'Who started the IV (Initials)');
  // The IV's own bag, unless a change of hydration was recorded: another bag, or none.
  // A bag the form has no box for (the larger ones) cannot be ticked by anyone, by hand either: the note goes without
  // a bag among its materials, and says so to whoever reviews it. (Sterile water is never a choice: the recipe's own stands.)
  const remarks = [];
  const noBox = /^(Lactated Ringers|Normal Saline)\b/.test(v('bag')) && !BAGS[v('bag')];
  const solution = v('bag') === 'No hydration' || noBox ? '' : BAGS[v('bag')] ?? recipe?.solution ?? '';
  if (noBox) remarks.push(`The eCW form has no box for ${v('bag')}: no bag is ticked under its materials.`);
  else if (recipe && !solution && v('bag') !== 'No hydration') problems.push('This IV\'s bag is not known here. Say which one was used under "Hydration change" (Note details).');

  const materials = recipe ? [...new Set([solution, ...recipe.bag, ...pushes.map((p) => p.material), ...extras.map((e) => e.material),
    ...(nad ? ['BR+/NAD 50mg/mL'] : []), ...(glutathione ? ['Glutathione 200mg/mL Injectable'] : [])].filter(Boolean))] : [];

  return {
    problems: [...new Set(problems)], // a time that two things depend on is asked for once
    plan: {
      date: appt.date, time: appt.time, column: Number(appt.column), patientName: appt.patientName, visitType: appt.ecwIvName ?? appt.ivName,
      treatment: recipe?.treatment ?? '', ascorbic: Boolean(recipe?.ascorbic), primary: recipe?.option ?? '', nad,
      prescriber: light.rx?.prescriber ?? '', site, portFlushed: v('portFlushed') === 'Yes', rocephin,
      start, stop, total, pushes: pushes.map(({ name, time }) => ({ name, time })), extras: extras.map(({ dose, nth, time }) => ({ dose, nth, time })), oxygen,
      glutathione, materials, nurse, vitals, diagnoses, remarks,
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
  if (n.status === 'sent') return { kind: 'sent', canSend: false, text: [`In eCW since ${clock(n.at)}, sent by ${n.by}. Review it there and lock it.`, ...(Array.isArray(n.remarks) ? n.remarks : [])].join(' ') };
  if (n.status === 'check') return { kind: 'check', canSend: false, text: n.reason };
  return { kind: 'failed', canSend: true, text: `NOT sent. ${n.reason}` };
}
