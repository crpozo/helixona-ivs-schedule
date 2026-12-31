// Pure text handling for what the eCW screens show. No browser here, so it is easy to test.
import { createHash } from 'node:crypto';
import { addDays, canonIv, isIsoDate, titrateOf } from '../shared/logic.mjs';
import { ivFromRecipes } from './recipes.mjs';

// Labels that appear in an IV encounter note. A value runs from its label to the next label.
const NOTE_LABELS = [
  'Patient', 'DOB', 'Account Number', 'Chief Complaint', 'IV Treatment Plan', 'IV Prescription',
  'Ordering Provider', 'IVRx Start Date', 'IVRx End Date', 'Rx Start Date', 'Rx End Date',
  'Frequency/Duration', 'Total Infusion Time', 'Total', 'Treatment #',
  'Prescribed Sequential Infusion', 'Standing Order', 'Primary Diagnosis', 'Start Time', 'Stop Time',
  'Push Time', 'Length of Primary Infusion', 'Administered by', 'Note verified by',
];
const rx = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const ANY_LABEL = NOTE_LABELS.map(rx).join('|');

function field(text, label) {
  const m = new RegExp(`(?<![\\w/])${rx(label)}\\s*:\\s*(.*?)(?=\\s*(?:${ANY_LABEL})\\s*:|\\s*This is IV treatment|\\n|$)`, 'i').exec(text);
  return m ? m[1].trim() : '';
}

/**
 * The diagnoses written with a prescription, as [{ code, name }]:
 *   "Primary Diagnoses: E88.40 Mitochondrial metabolism disorder, G93.9 Disorder of brain, unspecified"
 * Names have commas of their own, so each code marks where one starts. A code without a dot only
 * counts at the start of an item ("..., I10 Hypertension"), or "Vitamin B12 deficiency" would be cut in two.
 */
export function parseDiagnoses(text) {
  const t = String(text || '').replace(/\u00a0/g, ' ');
  const label = /(?<![\w/])(?:Primary\s+)?Diagnos[ie]s\s*:/i.exec(t);
  if (!label) return [];
  let rest = t.slice(label.index + label[0].length);
  const end = new RegExp(`\\n[ \\t]*\\n|_{10,}|This is IV treatment|(?<![\\w/])(?:${ANY_LABEL}|Other|Standing Orders|Glutathione|Provider)\\s*:|\\n[ \\t]*[A-Z][\\w /#-]{2,40}:`).exec(rest);
  if (end) rest = rest.slice(0, end.index);
  const codes = [...rest.matchAll(/\b[A-TV-Z]\d[0-9AB](\.[0-9A-TV-Z]{1,4})?(?![\w.])/g)]
    .filter((m) => m[1] || /(^|[,;.:)\n])\s*$/.test(rest.slice(0, m.index)));
  const out = [];
  codes.forEach((m, i) => {
    const name = rest.slice(m.index + m[0].length, codes[i + 1]?.index ?? rest.length).replace(/\([^)]{0,30}\)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '').slice(0, 120);
    if (!out.some((d) => d.code === m[0])) out.push({ code: m[0], name });
  });
  return out;
}

/** "7/13/2026", "07/13/2026" or "07-13-2026" (month first) -> "2026-07-13"; '' when not a date. */
export function usDateToIso(s) {
  const m = /(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(s || '');
  if (!m) return '';
  return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

/** "02:30 PM" -> "14:30" */
export function time12To24(s) {
  const m = /(\d{1,2}):(\d{2})\s*([AP])M/i.exec(s || '');
  if (!m) return '';
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === 'P') h += 12;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/**
 * Reads the prescription out of the text of an IV encounter note. Returns null if it has none
 * (notes of visits that have not happened yet are empty).
 *
 * eCW has two note formats (the template changed in December 2026) and both are read:
 *   older: "Rx Start Date:", "Rx End Date:", "Total:", "This is IV treatment # 3/10"
 *   newer: "IVRx Start Date:", "IVRx End Date:", "Treatment #: 3/10"
 * The number is typed by hand, so it can be "tbd", "NEED RX" or missing: then `used` is null.
 * A third wording has "IV Rx Start Date:" and no end date, only the length ("..., 20 weeks"): the end is start + weeks.
 * "Ordering Provider:" is optional.
 */
export function parseIvNote(text) {
  const t = String(text || '').replace(/\u00a0/g, ' ');
  const prescribedDate = usDateToIso(field(t, 'IVRx Start Date') || field(t, 'Rx Start Date'));
  let expDate = usDateToIso(field(t, 'IVRx End Date') || field(t, 'Rx End Date'));
  // Some notes give the length instead of an end date: "IV Rx Start Date: 10/23/2026 ... Frequency/Duration: 1-3 x per week, 20 weeks".
  const weeks = Number(/(?<![\w/])(?:Frequency\/)?Duration\s*:[^\n]*?(?<![\d-])(\d{1,3})\s*w(?:ee)?ks?\b/i.exec(t)?.[1]);
  if (prescribedDate && !expDate && weeks) expDate = addDays(prescribedDate, weeks * 7);
  if (!prescribedDate || !expDate) return null;
  const nth = /treatment\s*#\s*:?\s*(\d+)\s*\/\s*(\d+)/i.exec(t);
  const total = Number.parseInt(field(t, 'Total'), 10);
  return {
    patient: field(t, 'Patient'),
    ivName: field(t, 'IV Prescription'),
    prescriber: field(t, 'Ordering Provider'),
    prescribedDate,
    expDate,
    quantity: nth ? Number(nth[2]) : Number.isFinite(total) ? total : 0,
    used: nth ? Number(nth[1]) : null,
    accountNumber: field(t, 'Account Number'),
    diagnoses: parseDiagnoses(t),
    asNeeded: saysPrn(field(t, 'IV Prescription'), /Frequency(?:\/Duration)?\s*:\s*([^\n]*)/i.exec(t)?.[1]),
  };
}

/**
 * Is this prescription written to be given as needed? Only where the IV is named and where its frequency is
 * said: standing orders and add-ons say "prn" of other medicines ("Zofran 4 mg prn nausea").
 */
export const saysPrn = (...parts) => /\bprn\b|\bas[- ]needed\b/i.test(parts.filter(Boolean).join(' '));

/**
 * Is the note's "Ann Alpha" the schedule's "Alpha, Ann A"? True when either name is missing or
 * both the surname and the first name share a word. Guards against reading another chart.
 */
export function samePatient(scheduleName, noteName) { return nameMatch(scheduleName, noteName) === 'same'; }

/** 'same', 'first-name-differs' (often a nickname), 'surname-differs' or 'different'. */
export function nameMatch(scheduleName, noteName) {
  const words = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/\p{L}{2,}/gu) ?? [];
  const inNote = new Set(words(noteName));
  if (!inNote.size) return 'same';
  const [last, first = ''] = String(scheduleName || '').split(',');
  const [l, f] = [last, first].map((part) => !words(part).length || words(part).some((w) => inNote.has(w)));
  return l && f ? 'same' : l ? 'first-name-differs' : f ? 'surname-differs' : 'different';
}

/**
 * Is this note the scheduled patient's? The chart header at the top ("Alpha, Ann / 34 Y old ... /
 * Account Number: ...") decides; "Patient:" labels count too, but the words "Patient:" also turn up
 * inside what the provider wrote, so one that does not match proves nothing if another name does.
 */
export function noteMatch(scheduleName, text) {
  const t = String(text || '').replace(/\u00a0/g, ' ');
  const header = /^([\s\S]{0,600}?)(?:\d+\s*Y\s*old|DOB\s*:|Account Number\s*:)/i.exec(t)?.[1] ?? '';
  const names = [header, ...[...t.matchAll(/(?<![\w/])Patient\s*:/gi)].map((m) => field(t.slice(m.index), 'Patient'))]
    .map((n) => n.replace(/\bPatient\s*:/gi, ' ')).filter((n) => /\p{L}{2,}/u.test(n));
  const results = names.map((n) => nameMatch(scheduleName, n));
  return !results.length || results.includes('same') ? 'same' : results[0];
}

export const isIvResource = (s) => /^IV\s*-\s*\d/i.test(String(s || '').trim());
export const isGivenStatus = (s) => /IV\s*(Locked|Comp)/i.test(s || '');
// The treatment number also advances on visits still marked "IV in sess".
export const isAdministeredStatus = (s) => /IV\s*(Locked|Comp|in\s*sess)/i.test(s || '');
// Cancelled / no-show / rescheduled visits are left off the daily sheet.
export const isCancelledStatus = (s) => /^(CANC|N\/S|R\/S)/i.test(String(s || '').trim());

/** Stable id that does not reveal what it was made from. */
export const stableId = (...parts) =>
  createHash('sha256').update(parts.map((p) => String(p).trim().toLowerCase()).join('|')).digest('hex').slice(0, 24);

/** Header fields shared by every kind of note. */
export const noteHeader = (text) => {
  const t = String(text || '').replace(/\u00a0/g, ' ');
  return { patient: field(t, 'Patient'), accountNumber: field(t, 'Account Number') };
};

/**
 * What this file makes of a provider's note or of an encounter is kept with the patient, so that a note that is weeks
 * old is not opened again (ecw-screens.mjs). When what is read out of such a text changes, this number goes up, and
 * what was kept under an older one is read again. (A reading kept from before the robot understood an order with a
 * blank "Duration" once hid a renewal for good.)
 */
export const PARSER_VERSION = 2;

/** Does a note hold anything this file reads? One that does not is never worth opening again, whatever changes here. */
export const hasOrderText = (text) => /IV\s*Prescription|IV\s*Rx|Ascorbic Acid - IV Infusion|Therapies prescribed/i.test(String(text || ''));

// The IVs by the words the notes use for them. "EBOO" alone is the procedure, not the IV that goes with it.
const IV_WORDS = [
  [/\bmini\s*(?:mb|mito\s*boost)\b/gi, 'Mini MB'], [/\bmito\s*boost\b/gi, 'Mito Boost'], [/\bcore\s*rest(?:ore)?\b/gi, 'Core Restore'],
  [/\beboo\s*boost\b/gi, 'EBOO Boost'], [/\b(?:dtx|detox)\s*prime\b/gi, 'Detox Prime'], [/\bcell(?:ular)?\s*boost\b/gi, 'Cell Boost'],
  [/\bcog(?:nitive)?\s*supp(?:ort)?\b/gi, 'Cog Supp'], [/\bchelation\b/gi, 'Chelation'], [/\bess(?:ential)?\.?\s*aminos?\b/gi, 'Ess Amino'],
  [/\bmega\s*c\b/gi, 'MegaC'], [/\b(?:foundational\s*)?flow\b/gi, 'Flow'],
];
/** The IVs a line of free text names ("IV Rx - Mito Boost", "Continue IVRx: Foundational Flow + Core Restore"). */
export function ivsNamedIn(text) {
  let t = String(text || '').replace(/\u00a0/g, ' ');
  const out = [];
  for (const [re, name] of IV_WORDS) {
    const found = t.replace(re, ' '); // taken out, so that "Mini Mito Boost" is not also "Mito Boost"
    if (found === t) continue;
    out.push(name);
    t = found;
  }
  return out;
}

/**
 * The IVs a provider's follow-up note still lists for the patient. Such a note ends with what the patient is on:
 *   Therapies prescribed:
 *   **Continue IVRx: Mito Boost
 *   IV EBOO Boost to be scheduled 7 and 3 days before AND after EBOO
 *   Therapies recommended:
 * It is not an order (no dates), but it says the provider means the IV to go on: staff ask for a renewal on it.
 * A line that stops or holds an IV lists nothing.
 */
export function listedIvs(text) {
  const lines = String(text || '').replace(/\u00a0/g, ' ').split('\n').map((l) => l.trim());
  const at = lines.findIndex((l) => /^[*\s-]*Therapies prescribed\s*:?\s*$/i.test(l));
  if (at < 0) return [];
  const out = new Set();
  for (const line of lines.slice(at + 1, at + 26)) {
    if (!line) continue;
    // The next heading ("Therapies recommended:", "Supplements:"), or the orders themselves, end the list.
    if (/^[*\s-]*[A-Z][A-Za-z /&-]{2,40}:\s*$/.test(line) || /^_{5,}/.test(line) || /^IV Prescription\b/i.test(line)) break;
    if (/\b(?:stop|stopped|discontinue[ds]?|d\/c|hold|pause[ds]?|no longer)\b/i.test(line)) continue;
    for (const name of ivsNamedIn(line)) out.add(name);
  }
  return [...out];
}

/**
 * A titrate that the provider limits to one dose in the order's own comments:
 *   Precautions/Comments: Flow 5 only. No titration.
 * The form has no choice for a single low dose, so the titrate's text is chosen and the limit is written beside it.
 * '' when the comments set no such limit.
 */
export function singleFlowDose(orderText) {
  const said = [...String(orderText || '').matchAll(/^[ \t]*(?:[\w-]+\/)?(?:Precautions|Comments|Notes|Other)(?:\/[\w-]+)?[ \t]*:[ \t]*([^\n]*)/gim)].map((m) => m[1]).join(' . ');
  const dose = /\bflow\s*(\d{1,3})\s*g?\s*only\b/i.exec(said) ?? (/\bno\s+titrat/i.test(said) ? /\bflow\s*(\d{1,3})\b/i.exec(said) : null);
  return dose ? `Flow ${Number(dose[1])}` : '';
}
/** The order's name, or the one dose its comments limit a Foundational Flow titrate to. */
const withDoseLimit = (name, orderText) => (/^flow \d+-\d+$/i.test(name) && titrateOf(name) ? singleFlowDose(orderText) || name : name);

/**
 * Which IV has these contents? The practice's notes use one fixed text per IV, so this compares
 * against the texts seen in notes that do carry the name. '' when none fits: never a guess from a
 * single ingredient (NAD, for one, is in Mito Boost, Mini Mito Boost and Core Restore).
 */
/** What an order is called while nothing says which IV it is. */
export const UNNAMED_IV = 'IV not named in note';

// Only the ingredients: later instructions can mention other IVs.
const ingredientsOf = (block) => String(block || '').split(/Glutathione\s*:|IV\s*Rx\s*Start|\d+\s+\w+\s+IVs? in a row/i)[0].replace(/\s+/g, ' ');

export function ivFromContents(block) {
  const t = ingredientsOf(block);
  const has = (...all) => all.every((re) => re.test(t));
  const NAD = /\bNAD\b/, SALINE = /normal saline 0\.9%/i, AA = /ascorbic acid/i, PLEN = /plenamine/i, TAUR = /taurine/i;
  if (has(/EDTA/)) return 'Chelation';
  if (has(/ondansetron/i, /midazolam/i, /ketorolac/i)) return 'MastC';
  if (has(NAD, PLEN, TAUR)) {
    if (has(/titration/i, /250mg\)/, AA)) return 'Mito Boost';
    if (has(/IV infusion of normal saline/i, /NAD\) 250mg/) && !has(AA)) return 'Core Restore';
    if (has(AA, /sterile water/i, /potassium chloride/i, /calcium gluconate/i)) return 'Mini MB';
    return '';
  }
  if (has(NAD)) return '';
  if (has(/IV infusion of 25g titration/i, AA)) return 'Flow 5-25';
  if (has(/25g 50g 75g or 100g/i, AA)) return 'MegaC';
  if (!has(AA) && has(SALINE, PLEN, TAUR)) return 'EBOO Boost';
  if (!has(AA) && has(SALINE, PLEN, /zinc/i, /potassium chloride/i)) return 'Ess Amino';
  if (has(AA, /zinc/i, /sodium bicarbonate/i) && !has(PLEN)) return 'Detox Prime';
  if (has(AA, /thiamine/i, /magnesium/i) && !has(/calcium/i) && !has(PLEN)) return 'Migraine';
  return '';
}

// eCW's form "Helixona Treatments Prescriptions" does not write the IV's name into the note: each
// choice writes its own fixed text instead. These are those texts (read from the form itself on
// 2026-12-28), with the name the schedule uses. Cell Boost and Mito Boost differ by a few words only.
const FORM_TEXTS = [
  ['Cell Boost', 'IV Infusion of 25g Ascorbic Acid 500mg/mL with Calcium Gluconate 100mg/mL, Plenamine 15%, Taurine 50mg/mL, B-Complex 100, Dexpanthenol 250mg/mL. Pushes of B12 5mg/mL Pyridoxine 100mg/mL, Leucovorin 10mg/mL, Magnesium Sulfate 500mg/mL, sodium chloride 0.9%, and L-Carnitine.'],
  ['Chelation', 'IV Infusion of 5g Ascorbic Acid 500mg/mL with Calcium EDTA 1500mg, Sodium Bicarbonate 8.4%, Magnesium Sulfate 500mg/mL, Potassium Chloride 2mEq/mL, Dexpanthenol 250mg/mL, Thiamine HCL 100mg/mL, Pyridoxine 100mg/mL, and B-Complex 100.'],
  ['Detox Prime', 'IV Infusion of 25g Ascorbic Acid 500mg/mL, Calcium Gluconate 100mg/mL, Zinc Chloride 1mg/mL, B-Complex 100, Sodium Bicarbonate 8.4%, and Magnesium Sulfate 500mg/mL. Pushes of B12 5mg/mL, Pyridoxine 100mg/mL and Dexpanthenol 250mg/mL.'],
  ['Flow 5-25', 'IV Infusion of Ascorbic Acid 500mg/mL as tolerated 5g x2 10g x2 15g x2 20g x2 then 25g | Ascorbic Acid 500mg/mL, with Calcium Gluconate 100mg/mL, Magnesium Sulfate 500mg/mL. Pushes of B12 5mg/mL, B Complex 100, and Dexpanthenol 250mg/mL.'],
  ['Flow 50', 'IV Infusion of 50g Ascorbic Acid 500mg/mL with Calcium Gluconate 100mg/mL, and Magnesium Sulfate 500mg/mL. Pushes of B12 5mg/mL, B Complex 100 and Dexpanthenol 250mg/mg.'],
  ['MegaC', 'IV Infusion of Ascorbic Acid 500mg/mL as tolerated 25g, 50g, 75g, and 100g. With Calcium Gluconate 100mg/mL, Potassium Chloride 2mEq/mL, and Magnesium Sulfate 500mg/mL. With push of B12 5mg/mL.'],
  ['Migraine', 'IV Infusion of 3g Ascorbic Acid 500mg/mL with B-Complex 100, and Magnesium Sulfate 500mg/mL. Pushes of B-12 5'],
  ['Mini MB', 'IV Infusion of 5g Ascorbic Acid 500mg/mL with Calcium Gluconate 100mg/mL, Plenamine 15%, Taurine 50mg/mL, B-Complex 100, Dexpanthenol 150mg/mL, Potassium Chloride 2meq/mL. Pushes of B12 5mg/mL, Pyridoxine 100mg/mL, Leucovorin 10mg/mL, Magnesium Sulfate 500mg/mL, L-Carnitine 500mg/mL.'],
  ['Mini Cust', 'IV Infusion of 5g Ascorbic Acid 500mg/mL with Plenamine 15%, Taurine 50mg/mL, B-Complex 100, Dexpanthenol 150mg/mL, Potassium Chloride 2meq/mL. Pushes of B12 5mg/mL, Pyridoxine 100mg/mL, Leucovorin 10mg/mL, Magnesium Sulfate 500mg/mL, L-Carnitine 500mg/mL.'],
  ['Mito Boost', 'IV Infusion of 25g Ascorbic Acid 500mg/mL with Calcium Gluconate 100mg/mL, Plenamine 15%, Taurine 50mg/mL, B-Complex 100, Dexpanthenol 250mg/mL. Pushes of B12 5mg/mL, Pyridoxine 100mg/mL, Leucovorin 10mg/mL, Magnesium Sulfate 500mg/mL, L-Carnitine 500mg/mL.'],
  ['Cog Supp', 'IV infusion of Normal Saline 0.9%, with Zinc Chloride 1mg/mL, Dexpanthenol 250mg/mL, B-Complex 100, Taurine 50mg/mL, Glycine 50mg/mL, and Magnesium Sulfate 500mg/mL. A push of B12 5mg/mL, and Pyridoxine 100mg/mL.'],
  ['Core Restore', 'IV infusion of Normal Saline 0.9% with Nicotinamide Adenine Dinucleotide (NAD) 250mg, Calcium Gluconate 100mg/mL Plenamine 15%, Taurine 50mg/mL, B-Complex 100, Dexpanthenol 250mg/mL. Pushes of B12 5mg/mL, Pyridoxine 100mg/mL, Leucovorin, Magnesium Sulfate 500mg/mL, Carnitine 500mg/mL.'],
  ['EBOO Boost', 'IV infusion of Normal Saline 0.9% with Calcium Gluconate 100mg/mL, Plenamine 15%, Taurine 50mg/mL, B-Complex 100, Dexpanthenol 250mg/mL. Pushes of B12 5mg/mL, Pyridoxine 100mg/mL, Leucovorin, Magnesium Sulfate 500mg/mL, Carnitine 500mg/mL.'],
  ['Ess Amino', 'IV infusion of Normal Saline 0.9% with Plenamine (Amino Acid) 15%, Potassium Chloride 2mEq/mL, Dexpanthenol 250mg/mL, Calcium Gluconate 100mg/mL, Zinc Chloride 1mg/mL, B-Complex 100, and Magnesium Sulfate 500mg/mL. Pushes of Pyridoxine 100mg/mL and B12 5mg/mL.'],
  ['MastC', 'IV infusion of Normal Saline 0.9%, and Diphenhydramine (Benadryl) 50mg/mL. With sequential pushes of Ondansetron (Zofran) 2mg/mL, Famotidine 20mg/2mL, Midazolam (Versed) 1mg/mL, and Ketorolac (Toradol) 30mg/mL.'],
];
const words = (s) => new Set(String(s).toLowerCase().match(/[a-z0-9]+(?:[./][a-z0-9]+)*%?/g) ?? []);
const FORM_WORDS = FORM_TEXTS.map(([name, text]) => [name, words(text)]);

/**
 * Which IV a text written by that form is: the one whose text it is, give or take a retouched word.
 * '' when no text is close, or two are about as close (never a guess between near twins).
 */
export function ivFromFormText(contents) {
  const mine = words(contents);
  if (mine.size < 6) return '';
  const scored = FORM_WORDS.map(([name, theirs]) => {
    const shared = [...mine].filter((w) => theirs.has(w)).length;
    return [name, shared / (mine.size + theirs.size - shared)];
  }).sort((a, b) => b[1] - a[1]);
  return scored[0][1] >= 0.85 && scored[0][1] - scored[1][1] >= 0.04 ? scored[0][0] : '';
}

/**
 * Orders written with that form. One "IV Prescription" can hold two: one with ascorbic acid and one
 * without, each with its own frequency and start date.
 *   IV Prescription
 *   Ascorbic Acid - IV Infusion - IV Infusion of 25g Ascorbic Acid 500mg/mL with ...
 *   Primary Diagnoses: E88.40 Mitochondrial metabolism disorder, G93.9 ...
 *   Standing Orders: ...
 *   Frequency/Duration: 2-3 IVs per week x 20 weeks (60 IVs)
 *   Start Date: 10/13/2026
 *   Non-Ascorbic Acid - IV Infusion: IV infusion of Normal Saline 0.9% with ...
 */
const START = /^[ \t]*(?:Non-)?Ascorbic Acid - IV Infusion[ \t]*[-:]/im;
// The IV's own text runs up to the next label ("Concurrent Infusion:", "Primary Diagnoses:", ...).
const formContents = (part) => part.replace(START, '').split(/\n[ \t]*[A-Z][A-Za-z /]{2,40}:/)[0];

function parseFormOrders(text, book) {
  const orders = [];
  for (const section of text.split(/^[ \t]*IV Prescription[ \t]*$/im).slice(1)) {
    const body = section.split(/^[ \t]*(?:Erchonia Laser|BioCharger Protocols|Care Plan Details|IV Prescription[ \t]*:)/im)[0];
    for (const part of body.split(new RegExp(`(?=${START.source})`, 'im')).filter((p) => START.test(p.split('\n')[0]))) {
      const prescribedDate = usDateToIso(/^[ \t]*Start Date[ \t]*:[ \t]*([\d/-]+)/im.exec(part)?.[1]);
      const [, weeks, quantity] = /Frequency\/Duration[ \t]*:[^\n]*?x[ \t]*(\d{1,3})[ \t]*w(?:ee)?ks?[ \t]*\((\d{1,3})/i.exec(part) ?? [];
      if (!prescribedDate || !weeks) continue;
      const contents = formContents(part);
      const name = withDoseLimit(ivFromFormText(contents) || ivFromRecipes(contents, book), part);
      const diagnoses = parseDiagnoses(part);
      orders.push({
        ivName: name || UNNAMED_IV, nameFrom: name ? 'contents' : 'none',
        prescribedDate, expDate: addDays(prescribedDate, Number(weeks) * 7), quantity: Number(quantity),
        diagnoses: diagnoses.length ? diagnoses : parseDiagnoses(body),
        text: `IV Prescription\n${part}`.trim(),
      });
    }
  }
  return orders;
}

/**
 * IV orders written in a provider's follow-up note. This is where a prescription is started or
 * renewed, often before any IV note mentions it. Each is a block like:
 *   IV Prescription: Mito Boost Rx          (the name is often left blank)
 *   IV infusion of Nicotinamide Adenine Dinucleotide (NAD) ...
 *   IV Rx Start Date: 12/07/2026
 *   Duration: 20 weeks                      (the end date is not written: start + weeks)
 *   Total number of IVs: 60
 * `nameFrom`: 'note', 'contents' (blank name, but the contents are those of a known IV) or 'none'.
 * `book`: the clinic's recipe book (recipes.mjs), for the contents that the notes' usual texts do not cover.
 */
export function parseIvOrders(text, { book } = {}) {
  const whole = String(text || '').replace(/\u00a0/g, ' ');
  const blocks = whole.split(/IV Prescription[ \t]*:/i).slice(1);
  const orders = [];
  for (const raw of blocks) {
    const block = raw.split(/\n\s*_{10,}/)[0];
    const prescribedDate = usDateToIso(/IV\s*Rx\s*Start\s*Date\s*:\s*([\d/-]+)/i.exec(block)?.[1]);
    if (!prescribedDate) continue;
    // The length is often left blank. Then it is the practice's usual 20 weeks, which is what staff count with, and the
    // prescription says that its end is assumed. The count ("Total number of IVs: 24", "per week: 2") can only make it
    // shorter: 60 IVs at "1-2 per week" are still 20 weeks, not 30.
    const written20 = Number(/Duration\s*:\s*(\d{1,3})\s*w(?:ee)?ks?/i.exec(block)?.[1]);
    const total = Number(/Total\s+number\s+of\s+IVs\s*:\s*(\d+)/i.exec(block)?.[1]) || 0;
    const perWeek = /Number\s+of\s+IVs\s+per\s+week\s*:\s*(\d+)(?:\s*(?:-|–|to)\s*(\d+))?/i.exec(block);
    const fromCount = total && perWeek ? Math.ceil(total / Number(perWeek[2] || perWeek[1])) : 0;
    const asNeeded = saysPrn(block.split('\n')[0], /Duration\s*:\s*([^\n]*)/i.exec(block)?.[1], /Number\s+of\s+IVs\s+per\s+week\s*:\s*([^\n]*)/i.exec(block)?.[1]);
    const counted = fromCount >= 1 && fromCount <= 104 ? fromCount : 0;
    const weeks = written20 || (asNeeded ? counted || 52 : Math.min(counted || 20, 20));
    const endFrom = written20 ? 'duration' : counted && (asNeeded || counted <= 20) ? 'count' : 'assumed';
    const firstLine = canonIv(block.split('\n')[0].replace(/\b(prn|as[- ]needed)\b.*$/i, ''));
    const written = /^(iv)?\W*$/i.test(firstLine) ? '' : firstLine; // "=" or "IV" is not a name
    const fromContents = written ? '' : ivFromContents(block) || ivFromRecipes(ingredientsOf(block), book);
    orders.push({
      ivName: withDoseLimit(written || fromContents, block) || UNNAMED_IV,
      nameFrom: written ? 'note' : fromContents ? 'contents' : 'none',
      prescribedDate,
      expDate: addDays(prescribedDate, weeks * 7),
      quantity: total,
      diagnoses: parseDiagnoses(block),
      endFrom, asNeeded,
      text: `IV Prescription:${block}`.trim(),
    });
  }
  // The newer form, unless the same order (same IV, same start) is already there, written the older way.
  for (const o of parseFormOrders(whole, book)) {
    if (!orders.some((x) => x.prescribedDate === o.prescribedDate && x.ivName === o.ivName && o.nameFrom !== 'none')) orders.push(o);
  }
  return orders;
}

/**
 * An order kept from an earlier run without a name, named now if its contents say which IV it is (they are
 * looked at again because what is known about contents grows: the recipe book). Anything else comes back as it is.
 */
export function nameOrder(o, book) {
  if (o?.nameFrom !== 'none') return o;
  const text = String(o.text ?? '');
  const form = /^IV Prescription[ \t]*\n/i.test(text); // the newer form's copy starts with the bare heading
  const body = text.replace(/^IV Prescription[ \t]*:?/i, '');
  const name = form
    ? ivFromFormText(formContents(body.trimStart())) || ivFromRecipes(formContents(body.trimStart()), book)
    : ivFromContents(body) || ivFromRecipes(ingredientsOf(body), book);
  return name ? { ...o, ivName: name, nameFrom: 'contents' } : o;
}

// The IVs the schedule knows. An alert with no start date is believed only when it names one of them.
const KNOWN_IV = /^(Mito Boost|Mini MB|Mini Cust|Core Restore|Detox Prime|Cell Boost|Cog Supp|Chelation|Ess Amino|MastC|EBOO Boost|Hydration|Migraine|Flow( \d+(-\d+)?)?|MegaC( \d+g)?)$/;

/**
 * Prescriptions that staff keep in eCW's Global Alerts. Such an alert is named "IV Rx". Its notes give the IV and,
 * most often, the day it starts; the end is in the notes too, or in the alert's own "Expiry Date":
 *   IV Rx | Mito Boost 9/18/26                              | 02/05/2027
 *   IV Rx | Foundational Flow 25 (Titrate) 12.07 - 04.26.27 |
 *   IV Rx | Mega C Titrate 08/15 - 01/02                    |           (no year anywhere)
 *   IV Rx | Mito Boost                                      | 02/05/2027   (no start)
 *   IV Rx | Migraine PRN                                    |           (no dates at all)
 * An "IV Rx Notes" alert is a remark, not a prescription. `alerts`: [{ name, notes, expiry }].
 * `endFrom`: 'alert', or 'assumed' where no end is written (the practice's usual 20 weeks).
 * `yearGuessed`: no year is written, so it is taken as the latest such period that has begun.
 * `startGuessed`: only the end is written; the start is put the usual 20 weeks before it.
 * `undated`: nothing but the IV is written, so there are no dates here (the caller decides what that is worth).
 * `unread`: how many "IV Rx" alerts could not be made out.
 */
export function parseIvAlerts(alerts, today) {
  const found = [];
  let unread = 0;
  const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const year = (y) => (y === undefined ? 0 : Number(y) < 100 ? 2000 + Number(y) : Number(y));
  for (const a of alerts ?? []) {
    if (!/^IV\s*Rx$/i.test(String(a?.name ?? '').trim())) continue;
    const notes = String(a.notes ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    const dates = [...notes.matchAll(/(?<!\d)(\d{1,2})[./](\d{1,2})(?:[./](\d{4}|\d{2}))?(?!\d)/g)];
    // The IV is what stands before the first date, without "prn" and without a remark in brackets ("(Titrate)" is part of the name).
    const raw = (dates.length ? notes.slice(0, dates[0].index) : notes).replace(/\((?!\s*titrat)[^)]*\)?/gi, ' ')
      .replace(/\b(prn|as[- ]needed)\b/gi, ' ').replace(/\s+/g, ' ').replace(/[\s\-–:,;(]+$/, '').trim();
    // "Foundational Flow 25 (Titrate)" and "Flow (Titrate)" are the order for the whole titrate, not for one dose.
    const dose = Number(/(\d+)/.exec(raw)?.[1]);
    const ivName = /\bflow\b/i.test(raw) && /titrat/i.test(raw) && !/\d\s*g?\s*[-–]\s*\d/.test(raw) && !(dose > 25) ? 'Flow 5-25' : canonIv(raw);
    const written = usDateToIso(a.expiry); // the alert's own expiry date, always with its year
    const asNeeded = saysPrn(notes);
    const text = `IV Rx: ${notes}${written ? `. Expiry Date: ${String(a.expiry).trim()}` : ''}`.slice(0, 300);
    if (!ivName || (!dates.length && !KNOWN_IV.test(ivName))) { unread++; continue; }
    if (!dates.length && !written) { found.push({ ivName, prescribedDate: '', expDate: '', endFrom: '', yearGuessed: false, startGuessed: false, undated: true, asNeeded, text }); continue; }
    const [d1, d2] = dates;
    let yearGuessed = false;
    let end = written || (d2 && year(d2[3]) ? iso(year(d2[3]), d2[1], d2[2]) : '');
    let start = d1 && year(d1[3]) ? iso(year(d1[3]), d1[1], d1[2]) : '';
    const startGuessed = !d1;
    if (!d1) start = isIsoDate(end) ? addDays(end, -20 * 7) : '';
    if (!start && end) { // the start's year follows from the end
      start = iso(end.slice(0, 4), d1[1], d1[2]);
      if (start > end) start = iso(Number(end.slice(0, 4)) - 1, d1[1], d1[2]);
    }
    if (!start) { // no year at all: the latest year in which it has begun (or begins within a month)
      yearGuessed = true;
      const limit = addDays(today, 31);
      start = iso(limit.slice(0, 4), d1[1], d1[2]);
      if (start > limit) start = iso(Number(limit.slice(0, 4)) - 1, d1[1], d1[2]);
    }
    if (!end && d2) { // an end without a year: the first such day from the start on
      end = iso(start.slice(0, 4), d2[1], d2[2]);
      if (end < start) end = iso(Number(start.slice(0, 4)) + 1, d2[1], d2[2]);
    }
    const endFrom = end ? 'alert' : 'assumed';
    if (!end && isIsoDate(start)) end = addDays(start, 20 * 7);
    if (!isIsoDate(start) || !isIsoDate(end) || end < start || end > addDays(start, 2 * 366)) { unread++; continue; }
    found.push({ ivName, prescribedDate: start, expDate: end, endFrom, yearGuessed, startGuessed, undated: false, asNeeded, text });
  }
  return { found, unread };
}

/** The patient a Global Alerts window is for, from the patient part of its heading ("ALPHA, Ann A  🎂 Jan 02, 1960 (66 yo F)  📁 Acct No. 1001"). */
export function alertsHeader(heading) {
  const t = String(heading ?? '').replace(/\u00a0/g, ' ').replace(/^\s*[×x]?\s*Global Alerts?\s*/i, '');
  return { patient: t.split(/\p{Extended_Pictographic}|\d/u)[0].trim(), accountNumber: /No\.?\s*:?\s*(\d+)/i.exec(t)?.[1] ?? '' };
}

/**
 * Has the provider answered a telephone or web encounter's request for an IV prescription? Staff write the request
 * in its message ("kindly review and sign off on IVRx if agreeable to plan", "Please review and renew the
 * prescription for the requested start date") and the order for the provider to sign. The provider answers in the
 * same message ("encounter reviewed. Agree with plan and IV.", "Agreed", "please see new Mito Boost Rx") or under
 * "Action Taken" ("done per request"). Until then the order is a request, not a prescription. A question back
 * ("I need the start date...") is no answer, and neither are the request's own words ("if agreeable", "if you agree").
 */
export function providerAnswered(message, action) {
  const said = `${message ?? ''}\n${action ?? ''}`.replace(/\u00a0/g, ' ').replace(/\bagreeable\b/gi, ' ').replace(/\bif\b[^.?!\n]{0,40}\bagree\w*/gi, ' ');
  return /\bagree[ds]?\b|\bapproved\b|\bsigned\b|\bdone per request\b|\bsee (the )?new\b[^.?!\n]{0,40}\b(rx|script|prescription|order)\b/i.test(said);
}

/** Visits where a provider writes or renews orders (not IVs, vitals, calls or devices). */
export const isProviderVisit = (type) =>
  /\bF\/?U\b|\bFUP\b|follow|\bNP\b|TOCPT|telemed/i.test(type || '') && !/MEAD|web/i.test(type || '');

/** Telephone and web encounters, and whether their "Reason" announces an IV order. */
export const isPhoneVisit = (type) => /^(WEB|TEL)\b/i.test(String(type || '').trim());
export const isIvReason = (reason) => /\bIV\b|\bIV\s*-?\s*Rx|\bIVs\b|script/i.test(reason || '');
