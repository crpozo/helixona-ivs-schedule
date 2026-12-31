// The IV treatment log: what staff write down while giving each IV. Same columns as their sheet.
// Patient and time come from eCW and cannot be changed here. The IV can be corrected, never blanked.
// It is typed by people and kept only here; nothing is sent to eCW yet (docs/ecw-iv-note.md).
import { norm, rxStatus, USABLE_STATUSES } from './logic.mjs';

const time = (v) => !v || /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const short = (n) => (v) => v.length <= n;

// Choices offered in the dropdowns. Anything else can still be entered with "Other...".
const range = (from, to, step, digits = 0) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => (from + i * step).toFixed(digits));
const LOCATIONS = ['R AC', 'L AC', 'R forearm', 'L forearm', 'R hand', 'L hand', 'R wrist', 'L wrist', 'R upper arm', 'L upper arm', 'Port', 'PICC'];

// A number people can have; anything else is a slip of the finger.
const between = (min, max) => ({ mode: 'decimal', hint: `Enter a number from ${min} to ${max}.`, ok: (v) => !v || (/^\d+(\.\d)?$/.test(v) && Number(v) >= min && Number(v) <= max) });
const only = (...options) => ({ options, strict: true, hint: 'Choose one from the list.', ok: (v) => !v || options.includes(v) });
const at = { type: 'time', ok: time };

// The rest of what the eCW IV note asks for, by section. It opens under the row ("Note details").
// For a push or medicine, the time it was given says that it was given; blank means it was not.
// Who verified the note is not asked: in eCW it must be whoever gave the IV ("Initials").
// The real times are entered: nothing here is worked out from the start time.
const PUSHES = { MethylB12: 'Methylcobalamin', BComplex: 'B Complex 100', Dexpanthenol: 'Dexpanthenol', Pyridoxine: 'Pyridoxine', Leucovorin: 'Leucovorin', Levocarnitine: 'Levocarnitine', MagSulfate: 'Magnesium Sulfate', MagChloride: 'Magnesium Chloride', Thiamine: 'Thiamine' };
const MAST = { Zofran: 'Zofran', Diphenhydramine: 'Diphenhydramine', Quzyttir: 'Quzyttir', Famotidine: 'Famotidine', Midazolam: 'Midazolam', Toradol: 'Toradol' };
const NOTE_FIELDS = [
  { key: 'hr', panel: 'Vitals', label: 'Heart rate (/min)', ...between(20, 250) },
  { key: 'rr', panel: 'Vitals', label: 'Respirations (/min)', ...between(4, 60) },
  { key: 'temp', panel: 'Vitals', label: 'Temperature (F)', ...between(90, 110) },
  { key: 'o2', panel: 'Vitals', label: 'Oxygen (%)', ...between(50, 100) },
  // The bag the IV was mixed in. A recipe that names its bag (Mito Boost: sterile water 500 mL) does not need it.
  { key: 'bag', panel: 'IV', label: 'IV bag', ...only('Sterile Water 250 mL', 'Sterile Water 500 mL', 'Sterile Water 1000 mL', 'Lactated Ringers 250 mL', 'Normal Saline 250 mL', 'Normal Saline 500 mL') },
  { key: 'portFlushed', panel: 'IV', label: 'Port flushed?', ...only('Yes', 'No') },
  { key: 'ivStop', panel: 'IV', label: 'Primary infusion ended', ...at },
  { key: 'glutStop', panel: 'IV', label: 'Glut ended', ...at },
  ...Object.entries(PUSHES).map(([k, label]) => ({ key: `push${k}`, panel: 'Pushes: time given', label, ...at })),
  // Add-ons, as the nurses name them: what is pushed, and what is piggybacked (`sub`: the part of the panel).
  { key: 'zofran1', panel: 'Add-Ons', sub: 'Pushes', label: 'Zofran 4 mg', ...at },
  { key: 'zofran2', panel: 'Add-Ons', sub: 'Pushes', label: 'Zofran 4 mg (second dose)', ...at },
  { key: 'toradol', panel: 'Add-Ons', sub: 'Pushes', label: 'Toradol 30 mg', ...at },
  { key: 'rocephinDose', panel: 'Add-Ons', sub: 'Piggy Backs', label: 'Rocephin dose', ...only('1 gram', '2 grams') },
  { key: 'rocephinTime', panel: 'Add-Ons', sub: 'Piggy Backs', label: 'Rocephin time', ...at },
  { key: 'benadryl', panel: 'Add-Ons', sub: 'Piggy Backs', label: 'Benadryl 25 mg', ...at },
  { key: 'oxygenStart', panel: 'Oxygen', label: 'Started', ...at },
  { key: 'oxygenStop', panel: 'Oxygen', label: 'Stopped', ...at },
  ...Object.entries(MAST).flatMap(([k, label]) => [
    { key: `mast${k}Start`, panel: 'Mast cell IV', label: `${label} started`, ...at },
    { key: `mast${k}Stop`, panel: 'Mast cell IV', label: `${label} stopped`, ...at }]),
];

export const LOG_FIELDS = [
  // Which IV it really is, when it differs from the eCW visit type. Shown beside "Valid IV?".
  { key: 'visitType', group: '', label: 'Visit Type', iv: true, ok: (v) => v !== '' && v.length <= 60 },
  { key: 'vitals', group: 'Vitals', label: 'Values', mode: 'numeric', bp: true, ok: short(200) },
  { key: 'ivLocation', group: 'IV', label: 'Location', options: LOCATIONS, ok: short(100) },
  { key: 'ivStart', group: 'IV', label: 'Start Time', type: 'time', ok: time },
  { key: 'ivInitials', group: 'IV', label: 'Initials', options: 'staff', ok: short(60) },
  { key: 'nadMg', group: 'NAD', label: 'mg', options: range(50, 250, 50), ok: short(20) },
  { key: 'pushCount', group: 'Pushes/Piggybacks', label: '#', options: range(0, 10, 1), ok: short(20) },
  { key: 'pushNotes', group: 'Pushes/Piggybacks', label: 'Exception Notes', ok: short(500) },
  { key: 'glutGrams', group: 'Glut', label: 'Grams', options: ['No GSH', ...range(0.2, 2, 0.2, 1)], ok: short(20) },
  { key: 'glutStart', group: 'Glut', label: 'Start Time', type: 'time', ok: time },
  { key: 'pullTime', group: 'Final Pull', label: 'Pull Time', type: 'time', ok: time },
  { key: 'pullInitials', group: 'Final Pull', label: 'Initials', options: 'staff', ok: short(60) },
  { key: 'notes', group: '', label: 'Notes', ok: short(1000) },
  ...NOTE_FIELDS,
];

const STAFF_KEYS = LOG_FIELDS.filter((f) => f.options === 'staff').map((f) => f.key);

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
    return { id: a.id, date, column: Number(a.column), time: a.time, patientName: a.patientName, ivName: a.ivName, appt: withChosenIv(a, log), log: { ...log, visitType: log?.visitType || a.ivName } };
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
