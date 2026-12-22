// The IV treatment log: what staff write down while giving each IV. Same columns as their sheet.
// It is typed by people and kept only here; nothing is ever sent to eCW.
import { norm } from './logic.mjs';

const time = (v) => !v || /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const short = (n) => (v) => v.length <= n;

export const LOG_FIELDS = [
  { key: 'visitType', group: '', label: 'Visit Type', ok: short(60) },
  { key: 'vitals', group: 'Vitals', label: 'Values', ok: short(200) },
  { key: 'ivLocation', group: 'IV', label: 'Location', ok: short(100) },
  { key: 'ivStart', group: 'IV', label: 'Start Time', type: 'time', ok: time },
  { key: 'ivInitials', group: 'IV', label: 'Initials', ok: short(10) },
  { key: 'nadMg', group: 'NAD', label: 'mg', mode: 'decimal', ok: short(20) },
  { key: 'pushCount', group: 'Pushes/Piggybacks', label: '#', mode: 'decimal', ok: short(20) },
  { key: 'pushNotes', group: 'Pushes/Piggybacks', label: 'Exception Notes', ok: short(500) },
  { key: 'glutGrams', group: 'Glut', label: 'Grams', mode: 'decimal', ok: short(20) },
  { key: 'glutStart', group: 'Glut', label: 'Start Time', type: 'time', ok: time },
  { key: 'pullTime', group: 'Final Pull', label: 'Pull Time', type: 'time', ok: time },
  { key: 'pullInitials', group: 'Final Pull', label: 'Initials', ok: short(10) },
  { key: 'notes', group: '', label: 'Notes', ok: short(1000) },
];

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
    return { id: a.id, date, column: Number(a.column), time: a.time, patientName: a.patientName, ivName: a.ivName, log: log ?? {} };
  });
  const left = [...byId.values()].filter((l) => LOG_FIELDS.some((f) => l[f.key])).sort(order)
    .map((l) => ({ id: l.id, date, column: Number(l.column), time: l.time, patientName: l.patientName, ivName: l.ivName, log: l, offSchedule: true }));
  return [...rows, ...left];
}

/** Checks one typed value. Returns { value } or { error }. */
export function parseLogValue(key, raw) {
  const field = LOG_FIELDS.find((f) => f.key === key);
  if (!field) return { error: 'Unknown field.' };
  const value = String(raw ?? '').trim();
  return field.ok(value) ? { value } : { error: field.type === 'time' ? 'Enter a time.' : 'Too long.' };
}
