// The IV treatment log: what staff write down while giving each IV. Same columns as their sheet.
// Patient and time come from eCW and cannot be changed here. The IV can be corrected, never blanked.
// It is typed by people and kept only here; nothing is ever sent to eCW.
import { norm, rxStatus } from './logic.mjs';

const time = (v) => !v || /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const short = (n) => (v) => v.length <= n;

// Choices offered in the dropdowns. Anything else can still be entered with "Other...".
const range = (from, to, step, digits = 0) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => (from + i * step).toFixed(digits));
const LOCATIONS = ['R AC', 'L AC', 'R forearm', 'L forearm', 'R hand', 'L hand', 'R wrist', 'L wrist', 'R upper arm', 'L upper arm', 'Port', 'PICC'];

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
];

/** The visit with the IV chosen in the log, if it was changed there; `ecwIvName` keeps what eCW says. */
export const withChosenIv = (appt, log) => (log?.visitType && log.visitType !== appt.ivName
  ? { ...appt, ivName: log.visitType, ecwIvName: appt.ivName } : appt);

/** The IVs this patient has a valid prescription for on a date: the choices for "Visit Type". */
export const validIvs = (patientName, date, prescriptions) => [...new Set(prescriptions
  .filter((r) => r.nameFrom !== 'none' && norm(r.patientName) === norm(patientName) && ['active', 'expiring'].includes(rxStatus(r, date)))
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
  for (const l of logs) if (l.date >= since) for (const k of ['ivInitials', 'pullInitials']) if (l[k] && !names.has(norm(l[k]))) names.set(norm(l[k]), l[k]);
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

/** Checks one typed value. Returns { value } or { error }. */
export function parseLogValue(key, raw) {
  const field = LOG_FIELDS.find((f) => f.key === key);
  if (!field) return { error: 'Unknown field.' };
  const value = String(raw ?? '').trim();
  return field.ok(value) ? { value } : { error: field.iv ? 'Choose an IV.' : field.type === 'time' ? 'Enter a time.' : 'Too long.' };
}
