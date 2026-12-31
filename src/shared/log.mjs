// The IV treatment log: what staff write down while giving each IV. Same columns as their sheet.
// Patient and time come from eCW and cannot be changed here. The IV can be corrected, never blanked.
// It is typed by people and kept only here; nothing is sent to eCW yet (docs/ecw-iv-note.md).
import { canonIv, norm, rxStatus, USABLE_STATUSES } from './logic.mjs';

const time = (v) => !v || /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const short = (n) => (v) => v.length <= n;

// Choices offered in the dropdowns. Anything else can still be entered with "Other...".
const range = (from, to, step, digits = 0) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => (from + i * step).toFixed(digits));
const LOCATIONS = ['R AC', 'L AC', 'R forearm', 'L forearm', 'R hand', 'L hand', 'R wrist', 'L wrist', 'R upper arm', 'L upper arm', 'Port', 'PICC'];

// A number people can have; anything else is a slip of the finger.
const between = (min, max) => ({ mode: 'decimal', hint: `Enter a number from ${min} to ${max}.`, ok: (v) => !v || (/^\d+(\.\d)?$/.test(v) && Number(v) >= min && Number(v) <= max) });
const only = (...options) => ({ options, strict: true, hint: 'Choose one from the list.', ok: (v) => !v || options.includes(v) });
const at = { type: 'time', ok: time };

// Several choices in one box: kept as their names in the list's order, joined by ", ". "None" says that none was
// given; a blank box says nothing was changed (for pushes: the ones the IV's own recipe has).
export const NONE = 'None';
export const listOf = (value) => (value && value !== NONE ? String(value).split(', ').map((x) => x.trim()).filter(Boolean) : []);
const many = (groups) => {
  const all = groups.flatMap((g) => g.choices);
  return { multi: groups, hint: 'Choose from the list.', ok: (v) => !v || v === NONE || (listOf(v).every((x) => all.includes(x)) && new Set(listOf(v)).size === listOf(v).length) };
};

// What an IV's own recipe adds to the bag, by the names the eCW form uses, as the nurses tell them apart: what is
// pushed (the B vitamins) and what is piggybacked (magnesium, carnitine).
export const PUSH_NAMES = ['Methylcobalamin', 'B Complex 100', 'Dexpanthenol', 'Pyridoxine', 'Leucovorin', 'Thiamine'];
export const PIGGY_NAMES = ['Magnesium Sulfate', 'Magnesium Chloride', 'Levocarnitine'];
// What each IV's recipe gives beside the bag, as the clinic's prescription texts list it ("Pushes of B12 5mg/mL,
// Pyridoxine ..."). It is what a nurse gives unless she says otherwise, so it is what the boxes show until she changes them.
const FIVE = ['Methylcobalamin', 'Pyridoxine', 'Leucovorin', 'Levocarnitine', 'Magnesium Sulfate'];
const RECIPE_GIVEN = {
  'Mito Boost': FIVE, 'Mini MB': FIVE, 'Mini Cust': FIVE, 'Cell Boost': FIVE, 'Core Restore': FIVE, 'EBOO Boost': FIVE,
  'Detox Prime': ['Methylcobalamin', 'Dexpanthenol', 'Pyridoxine'], Flow: ['Methylcobalamin', 'B Complex 100', 'Dexpanthenol'],
  MegaC: ['Methylcobalamin'], 'Cog Supp': ['Methylcobalamin', 'Pyridoxine'], 'Ess Amino': ['Methylcobalamin', 'Pyridoxine'],
};
// The clinic's own recipe book says it for every IV. It is kept privately (the `meta` record "recipeGiven", built from
// the book), and where it has the IV its word replaces the short list above.
let book = {};
/** Takes the recipe book's lists, { [IV as the book names it]: { pushes, piggybacks } }; nothing to go back to the short list. */
export function useRecipeBook(ivs) {
  book = {};
  for (const [name, r] of Object.entries(ivs ?? {})) book[canonIv(name)] = [...(r?.pushes ?? []), ...(r?.piggybacks ?? [])];
}
const recipeGiven = (ivName) => {
  const c = canonIv(ivName);
  return book[c] ?? RECIPE_GIVEN[c] ?? RECIPE_GIVEN[/^flow\b/i.test(c) ? 'Flow' : /^megac\b/i.test(c) ? 'MegaC' : ''] ?? [];
};
/** The pushes, and the piggybacks, of an IV's own recipe ([] for an IV whose recipe is not known here). */
export const recipePushes = (ivName) => PUSH_NAMES.filter((n) => recipeGiven(ivName).includes(n));
export const recipePiggybacks = (ivName) => PIGGY_NAMES.filter((n) => recipeGiven(ivName).includes(n));

// How staff write these in a note ("Mag, Carni, B12, Leuco").
const SAID = [
  [/\b(?:vit(?:amin)?\.?\s*)?b-?\s?12\b|\bvit(?:amin)?\.?\s*12\b|methyl\s?cobalamin|\bmethyl\b|\bcobalamin\b/i, 'Methylcobalamin'], [/\bb-?\s?comp(?:lex)?\b(?:\s*100)?/i, 'B Complex 100'],
  [/\bdex(?:panthenol)?\b|\bb-?\s?5\b/i, 'Dexpanthenol'], [/\bb-?\s?6\b|\bpyr[io]\w*/i, 'Pyridoxine'], [/\bb-?\s?9\b|\bleuco\w*|\bfolinic\b/i, 'Leucovorin'],
  [/\bb-?\s?1\b|\bthiamine\b/i, 'Thiamine'], [/\bmag(?:nesium)?\s*(?:chloride|cl)\b/i, 'Magnesium Chloride'], [/\bmag(?:nesium)?(?:\s*sulfate)?\b/i, 'Magnesium Sulfate'],
  [/\b(?:l-?|levo)?car(?:n\w*)?\b/i, 'Levocarnitine'],
  [/\bzofran\b|\bondansetron\b/i, 'Zofran 4 mg'], [/\btoradol\b|\bketorolac\b/i, 'Toradol 30 mg'], [/\bbenadryl\b|\bdiphenhydramine\b/i, 'Benadryl 25 mg'], [/\brocephin\b|\bceftriaxone\b/i, 'Rocephin'],
];
/**
 * What a row's push notes say was given, when they are a plain list of it. Until the boxes of ticks existed, staff
 * wrote the number in "#" and the names in the notes ("3" and "B12, MAG, BComp"): those rows are read as they were
 * written, so nobody types them twice. null when the notes are empty, say what was NOT given ("refused B complex"),
 * or name anything that is not made out: then nothing is taken from them.
 */
export function givenInNotes(notes) {
  let left = String(notes ?? '').trim();
  if (!left || /\b(?:no|not|none|refus\w*|declin\w*|without|w\/o|except\w*|h[eo]ld|skip\w*|d\/c|instead)\b/i.test(left)) return null;
  const named = [];
  for (const [re, name] of SAID) {
    if (!re.test(left)) continue;
    named.push(name);
    left = left.replace(new RegExp(re.source, 'gi'), ' ');
  }
  if (!named.length || /[a-z0-9]{2,}/i.test(left.replace(/\b(?:and|push(?:es)?|iv|\d+\s*(?:mg|g|gm|grams?))\b/gi, ' '))) return null;
  const among = (names) => names.filter((n) => named.includes(n));
  return { pushes: among(PUSH_NAMES), piggybacks: among(PIGGY_NAMES), addOns: among(ADD_ONS.flatMap((g) => g.choices)) };
}
/**
 * What goes without saying for a row while its boxes of ticks are untouched: what its push notes list, if they are
 * such a list; else what the IV's own recipe gives. `from` says which ('notes' or 'recipe').
 */
export function usualGiven(log = {}, ivName = '') {
  const noted = givenInNotes(log.pushNotes);
  return noted ? { ...noted, from: 'notes' } : { pushes: recipePushes(log.visitType || ivName), piggybacks: recipePiggybacks(log.visitType || ivName), addOns: [], from: 'recipe' };
}

// Add-ons, as the nurses name them: what is pushed and what is piggybacked on top of the IV's own recipe.
export const ADD_ONS = [
  { name: 'Pushes', choices: ['Zofran 4 mg', 'Zofran 4 mg (second dose)', 'Toradol 30 mg'] },
  { name: 'Piggy Backs', choices: ['Rocephin', 'Benadryl 25 mg'] },
];

// The rest of what the eCW IV note asks for, by section. It opens under the row ("Note details").
// Times are asked only where they cannot be worked out: a push is given a minute after the one before it, starting a
// minute after the IV (the clinic's rule), so only which ones were given is asked. Rocephin has a time of its own.
// Who verified the note is not asked: in eCW it must be whoever gave the IV ("Initials").
const MAST = { Zofran: 'Zofran', Diphenhydramine: 'Diphenhydramine', Quzyttir: 'Quzyttir', Famotidine: 'Famotidine', Midazolam: 'Midazolam', Toradol: 'Toradol' };
// Asked only when the bag differs from the IV's own: no hydration, or another bag. (Sterile water is never recorded.)
export const BAG_CHOICES = ['No hydration', 'Normal Saline 250 mL', 'Normal Saline 500 mL', 'Normal Saline 1000 mL', 'Lactated Ringers 250 mL', 'Lactated Ringers 500 mL', 'Lactated Ringers 1000 mL'];
const NOTE_FIELDS = [
  { key: 'bag', panel: 'IV', label: 'Hydration change', toggle: true, ...only(...BAG_CHOICES) },
  { key: 'portFlushed', panel: 'IV', label: 'Port flushed?', ...only('Yes', 'No') },
  // Left blank, these follow from the other times: the primary infusion ends when glutathione starts, or at the
  // final pull when there is none; glutathione ends at the final pull.
  { key: 'ivStop', panel: 'IV', label: 'Primary infusion ended', note: 'blank: at the glut start, or the pull', ...at },
  { key: 'glutStop', panel: 'IV', label: 'Glut ended', note: 'blank: at the pull time', ...at },
  { key: 'oxygenStart', panel: 'Oxygen', label: 'Started', ...at },
  { key: 'oxygenStop', panel: 'Oxygen', label: 'Stopped', ...at },
  ...Object.entries(MAST).flatMap(([k, label]) => [
    { key: `mast${k}Start`, panel: 'Mast cell IV', label: `${label} started`, ...at },
    { key: `mast${k}Stop`, panel: 'Mast cell IV', label: `${label} stopped`, ...at }]),
];

export const LOG_FIELDS = [
  // Which IV it really is, when it differs from the eCW visit type. Shown beside "Valid IV?".
  { key: 'visitType', group: '', label: 'Visit Type', iv: true, ok: (v) => v !== '' && v.length <= 60 },
  // What the note cannot go without is in the row itself; the rest is under "Note details".
  { key: 'vitals', group: 'Vitals', label: 'BP', mode: 'numeric', bp: true, ok: short(200) },
  { key: 'hr', group: 'Vitals', label: 'HR', title: 'Heart rate (/min)', ...between(20, 250) },
  { key: 'rr', group: 'Vitals', label: 'Resp', title: 'Respirations (/min)', ...between(4, 60) },
  { key: 'temp', group: 'Vitals', label: 'Temp', title: 'Temperature (F)', ...between(90, 110) },
  { key: 'o2', group: 'Vitals', label: 'O2', title: 'Oxygen (%)', ...between(50, 100) },
  { key: 'ivLocation', group: 'IV', label: 'Location', options: LOCATIONS, ok: short(100) },
  { key: 'ivStart', group: 'IV', label: 'Start Time', type: 'time', ok: time },
  { key: 'ivInitials', group: 'IV', label: 'Initials', options: 'staff', ok: short(60) },
  { key: 'nadMg', group: 'NAD', label: 'mg', options: ['25', ...range(50, 250, 50), '500'], ok: short(20) },
  // Which were given, in two boxes of ticks, each with its number. Untouched, they are what the IV's own recipe gives.
  { key: 'pushCount', group: 'Pushes', label: '#', options: range(0, 10, 1), ok: short(20) },
  { key: 'pushes', group: 'Pushes', label: 'Which', usual: 'pushes', ...many([{ name: '', choices: PUSH_NAMES }]) },
  { key: 'piggyCount', group: 'Piggybacks', label: '#', options: range(0, 6, 1), ok: short(20) },
  { key: 'piggybacks', group: 'Piggybacks', label: 'Which', usual: 'piggybacks', ...many([{ name: '', choices: PIGGY_NAMES }]) },
  { key: 'pushNotes', group: 'Pushes & Piggybacks', label: 'Notes', title: 'Anything else about the pushes and piggybacks', ok: short(500) },
  { key: 'addOns', group: 'Add-Ons', label: 'Pushes and piggy backs', usual: 'addOns', ...many(ADD_ONS) },
  // Rocephin is the one add-on with a time of its own: its boxes show in the Add-Ons cell once it is chosen.
  { key: 'rocephinDose', within: 'addOns', label: 'Rocephin dose', ...only('1 gram', '2 grams') },
  { key: 'rocephinTime', within: 'addOns', label: 'Rocephin time', ...at },
  { key: 'glutGrams', group: 'Glut', label: 'Grams', options: ['No GSH', ...range(0.2, 2, 0.2, 1), '3.0'], ok: short(20) },
  { key: 'glutStart', group: 'Glut', label: 'Start Time', type: 'time', ok: time },
  { key: 'pullTime', group: 'Final Pull', label: 'Pull Time', type: 'time', ok: time },
  { key: 'pullInitials', group: 'Final Pull', label: 'Initials', options: 'staff', ok: short(60) },
  { key: 'notes', group: '', label: 'Notes', ok: short(1000) },
  ...NOTE_FIELDS,
];

const STAFF_KEYS = LOG_FIELDS.filter((f) => f.options === 'staff').map((f) => f.key);

// The nurse's way through one visit, in the order she does it: one screen for each step, with only that step's
// boxes. `need` are the boxes a finished visit always has; the others are filled in only when they apply.
const MAST_KEYS = NOTE_FIELDS.filter((f) => f.panel === 'Mast cell IV').map((f) => f.key);
export const LOG_STEPS = [
  { name: 'Vitals', short: 'Vitals', icon: 'pulse', title: 'Vital signs', lead: 'Confirm the IV treatment and record the patient’s vital signs.',
    fields: ['visitType', 'vitals', 'hr', 'rr', 'temp', 'o2'], need: ['vitals', 'hr', 'rr'] },
  { name: 'IV start', short: 'IV start', icon: 'needle', go: 'IV start', title: 'IV start', lead: 'Record where the IV was placed, when it started and who started it; and the NAD, when there is some.',
    fields: ['ivLocation', 'ivStart', 'ivInitials', 'nadMg', 'bag', 'portFlushed'], need: ['ivLocation', 'ivStart', 'ivInitials'] },
  { name: 'Given', short: 'Given', icon: 'ticks', go: 'what was given', title: 'What was given', lead: 'The choices start as this IV’s own recipe. Change only what was different today.',
    fields: ['pushCount', 'pushes', 'piggyCount', 'piggybacks', 'addOns', 'rocephinDose', 'rocephinTime', 'pushNotes'], need: [] },
  { name: 'Glutathione', short: 'Glut', icon: 'drop', go: 'glutathione', title: 'Glutathione', lead: 'Record the grams and when it started. Choose “No GSH” when none was given.',
    fields: ['glutGrams', 'glutStart', 'glutStop'], need: ['glutGrams'] },
  { name: 'Final pull', short: 'Pull', icon: 'bag', go: 'final pull', title: 'Final pull', lead: 'Record when the IV was removed and who removed it.',
    fields: ['pullTime', 'pullInitials', 'notes', 'ivStop', 'oxygenStart', 'oxygenStop', ...MAST_KEYS], need: ['pullTime', 'pullInitials'] },
];
// What each box asks, in plain words, on those screens. (The sheet keeps its own short column headings.)
export const ASK = {
  visitType: 'IV for this visit', vitals: 'Blood pressure', hr: 'Heart rate', rr: 'Respirations', temp: 'Temperature', o2: 'Oxygen saturation',
  ivLocation: 'IV location', ivStart: 'Start time', ivInitials: 'Started by', bag: 'Hydration change', portFlushed: 'Port flushed?',
  nadMg: 'NAD (mg), if given', pushCount: 'Pushes: how many', pushes: 'Pushes given', piggyCount: 'Piggybacks: how many', piggybacks: 'Piggybacks given',
  addOns: 'Add-ons given', rocephinDose: 'Rocephin dose', rocephinTime: 'Rocephin time', pushNotes: 'Notes on pushes and piggybacks',
  glutGrams: 'Glutathione (grams)', glutStart: 'Start time', glutStop: 'Glutathione ended',
  pullTime: 'Pull time', pullInitials: 'Pulled by', notes: 'Notes', ivStop: 'Primary infusion ended', oxygenStart: 'Oxygen started', oxygenStop: 'Oxygen stopped',
};
// The unit written inside a box on those screens.
export const UNIT = { hr: 'bpm', rr: 'breaths/min', temp: '°F', o2: '%' };
/** The step (0, 1, 2...) that asks for a box, or -1. */
export const stepOf = (key) => LOG_STEPS.findIndex((s) => s.fields.includes(key));
/**
 * How far each step of a visit is: 'done' (what it always needs is there; for a step that needs nothing, something
 * is), 'part' (begun) or '' (untouched). The IV's own name does not count as something typed.
 */
export const stepStates = (log = {}) => LOG_STEPS.map((s) => {
  const has = (k) => k !== 'visitType' && Boolean(log[k]);
  return (s.need.length ? s.need.every(has) : s.fields.some(has)) ? 'done' : s.fields.some(has) ? 'part' : '';
});

/** The visit with the IV chosen in the log, if it was changed there; `ecwIvName` keeps what eCW says. */
export const withChosenIv = (appt, log) => (log?.visitType && log.visitType !== appt.ivName
  ? { ...appt, ivName: log.visitType, ecwIvName: appt.ivName } : appt);

/** The IVs this patient has a valid prescription for on a date: the choices for "Visit Type". */
export const validIvs = (patientName, date, prescriptions) => [...new Set(prescriptions
  .filter((r) => r.nameFrom !== 'none' && norm(r.patientName) === norm(patientName) && USABLE_STATUSES.includes(rxStatus(r, date)))
  .map((r) => r.ivName))].sort();

/**
 * The rows for one day: every visit on the schedule in column and time order, with what was typed.
 * A row that has entries but whose visit has since left the schedule stays, at the end, so nothing
 * written about a patient disappears.
 */
export function logRows(date, appointments, logs) {
  const byId = new Map(logs.filter((l) => l.date === date).map((l) => [l.id, l]));
  const order = (a, b) => Number(a.column) - Number(b.column) || (a.time || '').localeCompare(b.time || '') || norm(a.patientName).localeCompare(norm(b.patientName));
  const rows = appointments.filter((a) => a.date === date).sort(order).map((a) => {
    const log = byId.get(a.id);
    byId.delete(a.id);
    return { id: a.id, date, column: Number(a.column), time: a.time, patientName: a.patientName, ivName: a.ivName, appt: withChosenIv(a, log), log: { ...log, visitType: log?.visitType || a.ivName },
      // Staff said the visit did not take place ({ at, by }): it is listed apart, and no prescription is missed for it.
      ...(log?.noShow?.at ? { noShow: log.noShow } : {}) };
  });
  const left = [...byId.values()].filter((l) => LOG_FIELDS.some((f) => l[f.key])).sort(order)
    .map((l) => ({ id: l.id, date, column: Number(l.column), time: l.time, patientName: l.patientName, ivName: l.ivName, log: { ...l, visitType: l.visitType || l.ivName }, offSchedule: true }));
  return [...rows, ...left];
}

/** Names for the "who did it" dropdowns: the saved staff list, plus anyone entered in the log lately. */
export function staffNames(saved, logs, since) {
  const names = new Map(saved.map((n) => [norm(n), n]));
  for (const l of logs) if (l.date >= since) for (const k of STAFF_KEYS) if (l[k] && !names.has(norm(l[k]))) names.set(norm(l[k]), l[k]);
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

/** Checks one typed value. Returns { value } or { error }. */
export function parseLogValue(key, raw) {
  const field = LOG_FIELDS.find((f) => f.key === key);
  if (!field) return { error: 'Unknown field.' };
  const value = String(raw ?? '').trim();
  return field.ok(value) ? { value } : { error: field.hint ? `${field.label}: ${field.hint}` : field.iv ? 'Choose an IV.' : field.type === 'time' ? 'Enter a time.' : 'Too long.' };
}
