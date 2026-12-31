// Pure business rules: dates, prescription status, matching appointments to prescriptions.

export const CLINIC_TZ = 'America/Los_Angeles';
export const IV_COLUMNS = [1, 2, 3];
export const EXPIRING_SOON_DAYS = 14;

/** Today's date in the clinic's time zone, as YYYY-MM-DD. */
export function todayPT(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_TZ }).format(now);
}

export function isIsoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 2026-07-13 -> 7/13/2026 (the format staff use in the spreadsheet). */
export function fmtDate(iso) {
  if (!isIsoDate(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${m}/${d}/${y}`;
}

export function fmtLongDate(iso) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
  }).format(new Date(iso + 'T00:00:00Z'));
}

/** 14:30 -> 2:30 PM */
export function fmtTime(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

export const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Status of a prescription on a given date.
 * completed: every prescribed IV has been given
 * expired:   the date is after the expiration date
 * pending:   prescribed for a later date
 * expiring:  active, but expires within EXPIRING_SOON_DAYS
 * active
 */
/**
 * How many IVs of a prescription have been given: the treatment number written in eCW plus the
 * visits given after it was written or, when no note has a number, all visits given under it.
 */
export const givenCount = (rx) => (Number(rx.used) || 0) + (Number(rx.usedUnknown ? rx.visitCount : rx.usedSince) || 0);

export function rxStatus(rx, onDate) {
  // A request counts while the time it asks for lasts. After that it is one that was never signed: history.
  if (isRequested(rx)) return rx.expDate && rx.expDate < onDate ? 'unsigned' : 'requested';
  if (isPrn(rx)) return 'prn';
  const qty = Number(rx.quantity) || 0;
  const used = givenCount(rx);
  if (qty > 0 && used >= qty) return 'completed';
  if (rx.expDate && rx.expDate < onDate) return 'expired';
  if (rx.prescribedDate && rx.prescribedDate > onDate) return 'pending';
  if (rx.expDate && rx.expDate <= addDays(onDate, EXPIRING_SOON_DAYS)) return 'expiring';
  return 'active';
}

export const STATUS_LABEL = {
  active: 'Active',
  expiring: 'Expiring soon',
  expired: 'Expired',
  requested: 'Requested', // asked of the provider in an eCW telephone or web encounter, with no answer from the provider there yet
  unsigned: 'Never signed', // such a request, never answered, whose dates have passed
  renewed: 'Renewed', // past or nearly past its end date, but a later prescription has taken over
  completed: 'All doses given',
  pending: 'Not started',
  prn: 'PRN', // given as needed: it has no end to renew
  unused: 'Not active', // ended long ago and the patient no longer comes for it: nothing to renew
  archived: 'Archived', // taken off the list by staff: the doctor is not renewing it
};
/** Statuses that are history: nothing is due on them, and the list leaves them out unless asked. */
export const PAST_STATUSES = ['renewed', 'unused', 'unsigned', 'archived'];
/** Statuses under which an IV may be given. */
export const USABLE_STATUSES = ['active', 'expiring', 'prn'];

/**
 * What staff add to a prescription on the site: their notes, that a renewal was asked for ({ at, by }),
 * that it is archived ({ at, by }). The robot's reading of eCW never replaces these.
 */
export const STAFF_FIELDS = ['remarks', 'renewalRequest', 'archived', 'prn', 'confirmed'];

/** The stored records a prescription row stands for (mergeSameOrders): what staff set on the row is set on each. */
export const membersOf = (rx) => rx.members ?? [rx.id];
/** A staff mark ({ at, by }) that is set, or null: a cleared one is stored empty. */
export const markOf = (mark) => (mark && typeof mark === 'object' && typeof mark.at === 'string' && mark.at ? mark : null);
/**
 * Given as needed ("PRN"): such a prescription is not renewed and does not expire. Staff's word decides
 * ({ at, by }, or with `off` to say it is not one); otherwise what the robot read in the order (`asNeeded`).
 */
export const isPrn = (rx) => (markOf(rx.prn) ? !rx.prn.off : Boolean(rx.asNeeded));
/**
 * Asked for, not prescribed yet. Staff ask the provider for a prescription in a telephone or web encounter and
 * write the order there for the provider to sign. Until the provider answers in that encounter it is a request:
 * no IV may be given under it, and it renews nothing. Staff can say on the site that it was signed (`confirmed`,
 * { at, by }) when the provider said so some other way.
 */
export const isRequested = (rx) => Boolean(rx?.requested) && !markOf(rx.confirmed);
/**
 * What the robot adds to a prescription beyond its order, kept when several records are shown as one row: the
 * provider's latest note that still lists the IV (`listedOn`), and the telephone or web encounters eCW would not
 * open that may hold its order (`unread`, [{ date, type }]).
 */
const alsoRead = (rows) => {
  const unread = [];
  for (const u of rows.flatMap((r) => r.unread ?? [])) if (!unread.some((x) => x.date === u.date && x.type === u.type)) unread.push(u);
  return { listedOn: rows.map((r) => r.listedOn).filter(Boolean).sort().at(-1) ?? '', unread };
};
const latestMark = (rows, field) => rows.map((r) => markOf(r[field])).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
const latestRequest = (rows) => rows.map((r) => markOf(r.renewalRequest)).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;

/**
 * One spelling for the names used in notes and on the schedule: "Modified Mito Boost Rx" ->
 * "Mito Boost", "Foundational Flow 25g" -> "Flow 25", "Mega C 75 g" -> "MegaC 75g".
 */
export function canonIv(name) {
  const s = String(name ?? '').replace(/\bI?V?\s*Rx\b/gi, ' ').replace(/[_*:]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/mito\s*boost/i.test(s) && !/mini/i.test(s)) return 'Mito Boost';
  // The schedule abbreviates what the notes spell out.
  if (/\bmini\s*(mb|mito\s*boost)\b/i.test(s)) return 'Mini MB';
  if (/\bcore\s*rest(ore)?\b/i.test(s)) return 'Core Restore';
  if (/\b(dtx|detox)\s*prime\b/i.test(s)) return 'Detox Prime';
  if (/^cell(ular)?\s*boost$/i.test(s)) return 'Cell Boost';
  if (/^cog(nitive)?\s*supp(ort)?$/i.test(s)) return 'Cog Supp';
  if (/^chelation( protocol)?$/i.test(s)) return 'Chelation';
  if (/\bess(ential)?\.?\s*amino/i.test(s)) return 'Ess Amino';
  if (/\bmast\s*(c|cell)\b/i.test(s)) return 'MastC';
  if (/eboo\s*boost/i.test(s)) return 'EBOO Boost';
  if (/^hyd(ration)?\b/i.test(s)) return 'Hydration';
  if (/^migraine\b/i.test(s)) return 'Migraine'; // written "Migraine Mag", "Migraine Mag +/- Rocephin"...
  // "Foundational Flow Titrate (5g - 25g)" is one order for the whole range, not for 5 g.
  const range = /\bflow\b.*?(\d+)\s*g?\s*[-–]\s*(\d+)\s*g?\b/i.exec(s);
  if (range) return `Flow ${range[1]}-${range[2]}`;
  const dose = /(\d+)\s*g?\b/i.exec(s)?.[1];
  if (/\bflow\b/i.test(s)) return dose ? `Flow ${dose}` : 'Flow';
  if (/mega\s*c\b/i.test(s)) return dose ? `MegaC ${dose}g` : 'MegaC';
  return s;
}

/**
 * Is a visit of this IV given under a prescription for that one? An order written without a dose
 * ("Flow") covers every dose, and a titrate covers each dose in its range. The Mega C titrate starts
 * at 25 g, where the Foundational Flow titrate ends, so a "Flow 25" visit can be given under either.
 */
export function sameIv(scheduled, prescribed) {
  const [a, b] = [norm(canonIv(scheduled)), norm(canonIv(prescribed))];
  const [, from, to] = /^flow (\d+)-(\d+)$/.exec(b) ?? [];
  const dose = Number(/^flow (\d+)$/.exec(a)?.[1]);
  if (from && dose) return dose >= Number(from) && dose <= Number(to);
  return a === b || (['flow', 'megac'].includes(b) && a.startsWith(`${b} `)) || (a === 'flow 25' && b === 'megac');
}

/** Vitamin C IVs: Foundational Flow at any dose, and Mega C. The clinic follows them as one line of treatment. */
const vitaminC = (name) => /^(flow|megac)\b/.test(norm(canonIv(name)));
/**
 * The titrate a vitamin C visit or order belongs to: "Flow 5-25" (Foundational Flow at 25 g or less, or the
 * order for its range), "MegaC" (the Mega C titrate, 25 g to 100 g), or '' for what is no titrate (Flow 50).
 */
export function titrateOf(name) {
  const c = norm(canonIv(name));
  if (/^megac\b/.test(c)) return 'MegaC';
  const dose = Number(/^flow (\d+)$/.exec(c)?.[1]);
  return /^flow \d+-\d+$/.test(c) || (dose > 0 && dose <= 25) ? 'Flow 5-25' : '';
}

/**
 * Could one of these prescriptions be the renewal of the other, or what the patient moved on to? The same
 * IV, or both vitamin C: a finished Flow titrate is followed by Mega C or by Flow 50, not renewed.
 */
export const sameLine = (x, y) => (vitaminC(x) && vitaminC(y)) || sameIv(x, y) || sameIv(y, x);

/**
 * One titrate, one row. eCW's IV notes are filed under each visit's dose, so one titrate prescription is
 * read as "Flow 5", "Flow 10", "Flow 25"... with the same start date, beside the doctor's own order. Those
 * are one prescription: the treatment number in the notes runs on from one dose to the next. The row kept is
 * the doctor's order when it was read (its end date decides), else the note with the latest treatment
 * number, and the highest count among them is the count. `names` are the visit types given under it, `doses`
 * their grams. Only the doses of one titrate are put together: Flow 50 is its own prescription, and so is
 * Mega C beside a Flow titrate, whatever dates they share.
 */
function foldDoses(prescriptions) {
  const groups = new Map();
  const order = [];
  for (const rx of prescriptions) {
    const key = rx.source === 'ecw' && rx.nameFrom !== 'none' && rx.prescribedDate && titrateOf(rx.ivName) && [norm(rx.patientName), titrateOf(rx.ivName), rx.prescribedDate].join('|');
    if (!key) { order.push(rx); continue; }
    if (!groups.has(key)) { groups.set(key, []); order.push(key); }
    groups.get(key).push(rx);
  }
  return order.flatMap((x) => {
    if (typeof x !== 'string') return [x];
    const rows = groups.get(x);
    const names = [...new Set(rows.map((r) => canonIv(r.ivName)))];
    const orders = rows.filter((r) => ['note', 'contents'].includes(r.nameFrom) && !isRequested(r)); // read from what the doctor wrote (and signed)
    // One row already, or two different orders written the same day: nothing to fold.
    if (names.length === 1 || new Set(orders.map((r) => canonIv(r.ivName))).size > 1) return rows;
    const latest = rows.filter((r) => r.usedAsOf).sort((a, b) => b.usedAsOf.localeCompare(a.usedAsOf))[0];
    const base = orders[0] ?? latest ?? rows[0];
    const doses = [...new Set(names.map((n) => Number(/^flow (\d+)$|^megac (\d+)g$/i.exec(n)?.slice(1).find(Boolean))).filter(Boolean))].sort((a, b) => a - b);
    const name = orders[0] ? canonIv(orders[0].ivName) : titrateOf(rows[0].ivName); // without the doctor's order: the titrate the doses belong to
    const given = Math.max(...rows.map(givenCount));
    const notes = [];
    for (const n of [base, ...rows].flatMap((r) => r.notes ?? [])) if (!notes.some((m) => m.key === n.key)) notes.push(n); // the kept record's own first
    return [{
      ...base, ivName: name, names, doses, notes,
      quantity: Math.max(...rows.map((r) => Number(r.quantity) || 0)),
      // So that givenCount() of the result is `given`, said the way the record it came from says it.
      ...(latest ? { used: given, usedUnknown: false, usedAsOf: latest.usedAsOf, usedSince: 0 } : { used: 0, usedUnknown: true, usedAsOf: '', visitCount: given }),
      prescriber: base.prescriber || rows.find((r) => r.prescriber)?.prescriber || '',
      diagnoses: rows.map((r) => r.diagnoses ?? []).sort((a, b) => b.length - a.length)[0],
      remarks: [...new Set(rows.map((r) => r.remarks).filter(Boolean))].join(' · '),
      // Asked for or archived on any of them is asked for or archived: they are one prescription.
      renewalRequest: latestRequest(rows), archived: rows.map((r) => markOf(r.archived)).find(Boolean) ?? null, members: rows.flatMap(membersOf),
      prn: latestMark(rows, 'prn'), asNeeded: rows.some((r) => r.asNeeded),
      // A request only while every part of it is one.
      requested: rows.every((r) => Boolean(r.requested)), confirmed: latestMark(rows, 'confirmed'),
      ...alsoRead(rows),
    }];
  });
}

/**
 * The same order read twice (from an IV note and from the provider's note) is shown once,
 * keeping the copy that knows the treatment number and the PDFs of both. Then the doses given
 * under one vitamin C prescription are shown as the one prescription they are (foldDoses).
 */
export function mergeSameOrders(prescriptions) {
  // The same patient, IV and start date is the same order when the end dates agree to within a week: an IV note has
  // the end typed in, a provider's order only a length to work it out from, and the two can be a day or two apart.
  const sameEnd = (a, b) => a === b || (isIsoDate(a) && isIsoDate(b) && Math.abs(Date.parse(a) - Date.parse(b)) <= 7 * 86400e3);
  const slots = []; // one per row of the result, in the order first seen
  const byOrder = new Map();
  for (const rx of prescriptions) {
    if (rx.source !== 'ecw' || rx.nameFrom === 'none' || !rx.prescribedDate) { slots.push({ row: rx }); continue; }
    const key = [norm(rx.patientName), norm(canonIv(rx.ivName)), rx.prescribedDate].join('|');
    const slot = (byOrder.get(key) ?? []).find((x) => sameEnd(x.row.expDate, rx.expDate));
    if (!slot) { const mine = { row: rx }; slots.push(mine); byOrder.set(key, [...(byOrder.get(key) ?? []), mine]); continue; }
    const other = slot.row;
    const [keep, drop] = other.usedUnknown && !rx.usedUnknown ? [rx, other] : [other, rx];
    const notes = [...(keep.notes ?? [])];
    for (const n of drop.notes ?? []) if (!notes.some((m) => m.key === n.key)) notes.push(n);
    slot.row = { ...keep, notes, remarks: keep.remarks || drop.remarks || '', renewalRequest: latestRequest([keep, drop]),
      prescriber: keep.prescriber || drop.prescriber || '',
      // An end that was only assumed gives way to one that was written.
      ...(keep.endFrom === 'assumed' && drop.endFrom !== 'assumed' && drop.expDate && !drop.requested ? { expDate: drop.expDate, endFrom: drop.endFrom ?? '' } : {}),
      // The same order read from a note as well is no longer only a request.
      requested: Boolean(keep.requested && drop.requested), confirmed: latestMark([keep, drop], 'confirmed'),
      archived: markOf(keep.archived) ?? markOf(drop.archived), members: [...membersOf(other), ...membersOf(rx)],
      prn: latestMark([keep, drop], 'prn'), asNeeded: Boolean(keep.asNeeded || drop.asNeeded), ...alsoRead([keep, drop]) };
  }
  // A request that is plainly a prescription already signed (the same kind of IV, starting or ending within ten days
  // of it) is not a row of its own: the provider wrote the order in a note, with dates a little apart from those asked.
  const rows = slots.map((x) => x.row);
  const near = (a, b) => isIsoDate(a) && isIsoDate(b) && Math.abs(Date.parse(a) - Date.parse(b)) <= 10 * 86400e3;
  const sameKind = (x, y) => sameIv(x, y) || sameIv(y, x) || Boolean(titrateOf(x) && titrateOf(x) === titrateOf(y));
  const isAsk = (rx) => rx.source === 'ecw' && Boolean(rx.requested);
  const gone = new Set();
  for (const ask of rows.filter(isAsk)) {
    const at = rows.findIndex((o) => !gone.has(o) && o.source === 'ecw' && !o.requested && o.nameFrom !== 'none' && norm(o.patientName) === norm(ask.patientName)
      && sameKind(o.ivName, ask.ivName) && (near(o.prescribedDate, ask.prescribedDate) || near(o.expDate, ask.expDate)));
    if (at < 0) continue;
    const signed = rows[at];
    const notes = [...(signed.notes ?? [])];
    for (const n of ask.notes ?? []) if (!notes.some((m) => m.key === n.key)) notes.push(n);
    rows[at] = { ...signed, notes, remarks: signed.remarks || ask.remarks || '', renewalRequest: latestRequest([signed, ask]),
      archived: markOf(signed.archived) ?? markOf(ask.archived), members: [...membersOf(signed), ...membersOf(ask)], ...alsoRead([signed, ask]) };
    gone.add(ask);
  }
  return foldDoses(rows.filter((r) => !gone.has(r)));
}

/**
 * Find the prescription that covers an appointment (same patient + same IV).
 * Prefers one that is usable on the appointment date; otherwise returns the most
 * recent one so the sheet can show *why* it is not valid (expired / used up).
 */
export function matchRx(appt, prescriptions) {
  // A prescription shown as one row for several doses (foldDoses) covers each of the visit types given under it.
  const candidates = prescriptions.filter(
    (rx) => norm(rx.patientName) === norm(appt.patientName) && [rx.ivName, ...(rx.names ?? [])].some((name) => sameIv(appt.ivName, name))
      && rxStatus(rx, appt.date) !== 'unsigned', // a request of long ago that nobody signed says nothing about this visit
  );
  if (!candidates.length) return null;
  const usable = candidates
    .filter((rx) => USABLE_STATUSES.includes(rxStatus(rx, appt.date)))
    .sort((a, b) => (b.prescribedDate || '').localeCompare(a.prescribedDate || '')); // a renewal replaces the one before it
  if (usable.length) return usable[0];
  return candidates.sort((a, b) => (b.expDate || '').localeCompare(a.expDate || ''))[0];
}

/**
 * IV visits that no prescription covered on their day: what staff otherwise look for date by date in eCW, to ask the
 * provider for a renewal that covers them. A visit is covered when a prescription for its IV (not one only asked for)
 * runs over its date, or is given as needed. A cash visit needs none. Only the dates decide here: a prescription whose doses have all been
 * given since still covered the visits given under it.
 * One row per patient and IV: { patientName, ivName, visits: [{ id, date, time, given }] (oldest first),
 *   rx: the prescription that ran out before them (or starts after them), or null when there is none at all,
 *   ask: a prescription asked for in eCW that would cover them, not signed yet, or null,
 *   unread: the patient's prescriptions could not be read from eCW }.
 * `from`, `to`: the days looked at. Rows with the latest uncovered visit first.
 */
export function uncoveredVisits(appointments, prescriptions, { from, to }) {
  const ofPatient = new Map();
  for (const r of prescriptions) ofPatient.set(norm(r.patientName), [...(ofPatient.get(norm(r.patientName)) ?? []), r]);
  const over = (rx, date) => Boolean(rx.prescribedDate) && rx.prescribedDate <= date && (!rx.expDate || rx.expDate >= date);
  const rows = new Map();
  for (const a of appointments) {
    if (!(a.date >= from && a.date <= to) || isNonInfusion(a.ivName) || isCashVisit(a.ivName)) continue;
    const mine = (ofPatient.get(norm(a.patientName)) ?? []).filter((rx) => [rx.ivName, ...(rx.names ?? [])].some((name) => sameIv(a.ivName, name)));
    const signed = mine.filter((rx) => !isRequested(rx));
    if (signed.some((rx) => isPrn(rx) || over(rx, a.date))) continue;
    // The one that ran out last before the visit; failing that, one that only starts after it.
    const before = signed.filter((rx) => rx.expDate && rx.expDate < a.date).sort((x, y) => y.expDate.localeCompare(x.expDate))[0];
    const rx = before ?? signed.sort((x, y) => (x.prescribedDate || '').localeCompare(y.prescribedDate || ''))[0] ?? null;
    const ask = mine.filter((r) => isRequested(r) && over(r, a.date)).sort((x, y) => (y.requestedOn || '').localeCompare(x.requestedOn || ''))[0] ?? null;
    const key = [norm(a.patientName), rx?.id ?? `none ${norm(canonIv(a.ivName))}`].join('|');
    if (!rows.has(key)) rows.set(key, { patientName: a.patientName, ivName: rx?.ivName ?? a.ivName, visits: [], rx, ask: null, unread: false });
    const row = rows.get(key);
    row.visits.push({ id: a.id, date: a.date, time: a.time ?? '', given: a.status === 'given' });
    row.ask ??= ask;
    row.unread ||= a.rxRead === false;
  }
  const last = (row) => row.visits.at(-1).date;
  return [...rows.values()].map((row) => ({ ...row, visits: row.visits.sort((x, y) => x.date.localeCompare(y.date) || x.time.localeCompare(y.time)) }))
    .sort((x, y) => last(y).localeCompare(last(x)) || norm(x.patientName).localeCompare(norm(y.patientName)));
}

// Visits that sit on the IV columns but are not infusions, so they need no IV prescription.
// (Lab Draw, Quest Draw, G6PD Draw, PortAcc, PortDeAcc, PRP Prep - only blood is drawn - ...)
export const isNonInfusion = (name) => /\bdraw\b|port\s*(de|dec)?\s*-?\s*acc|\bprp\s*prep\b/i.test(String(name || ''));

/**
 * Visits paid in cash, as eCW names them ("CASH Mast", "CASH Rocephin"). They are IVs, but they are given without
 * an IV prescription on file, so none is looked for and none is missed (the clinic's rule, 2026-12-30).
 */
export const isCashVisit = (name) => /^cash\b/i.test(String(name || '').trim());

/** Everything the daily sheet needs to say about one appointment. */
export function describeAppt(appt, prescriptions) {
  if (isNonInfusion(appt.ivName)) return { rx: null, status: 'n/a', warning: '', dose: '' };
  if (isCashVisit(appt.ivName)) return { rx: null, status: 'cash', warning: '', dose: '' };
  // Once an IV has been counted against a prescription, keep showing that prescription.
  const rx = (appt.countedRxId && prescriptions.find((r) => r.id === appt.countedRxId)) || matchRx(appt, prescriptions);
  if (!rx) {
    let warning = 'No prescription on file';
    if (appt.rxRead === false) warning = 'Prescription could not be read from eCW. Check eCW';
    else if (appt.rxRead) {
      // One prescription can cover several kinds of IV, so point at the patient's other current ones.
      const others = [...new Set(prescriptions
        .filter((r) => norm(r.patientName) === norm(appt.patientName) && USABLE_STATUSES.includes(rxStatus(r, appt.date)))
        .map((r) => r.ivName))];
      warning = `No ${appt.ivName} prescription found in recent eCW notes${others.length ? ` (current Rx: ${others.join(', ')})` : ''}`;
    }
    return { rx: null, status: 'none', warning, dose: '' };
  }
  const status = rxStatus(rx, appt.date);
  const qty = Number(rx.quantity) || 0;
  const used = givenCount(rx);
  const given = appt.status === 'given';
  // If this visit is already counted, it *is* dose `used`; otherwise it is the next one.
  const n = given ? used : used + 1;
  const dose = status === 'prn' ? 'PRN' : ['requested', 'unsigned'].includes(status) ? '' : qty ? `IV ${Math.max(n, 1)} of ${qty}` : `IV #${Math.max(n, 1)}`;
  let warning = '';
  if (!given) {
    if (status === 'expired') {
      warning = `Rx expired ${fmtDate(rx.expDate)}`;
      // A newer order that could be its renewal, but whose note does not clearly say for which IV.
      const newer = prescriptions.find((r) => r.nameFrom === 'none' && r.prescribedDate > rx.prescribedDate
        && norm(r.patientName) === norm(appt.patientName) && USABLE_STATUSES.includes(rxStatus(r, appt.date)));
      if (newer) warning += `. A newer Rx (${fmtDate(newer.prescribedDate)} – ${fmtDate(newer.expDate)}) does not name its IV: check the F/U note`;
    }
    else if (status === 'requested') warning = `Rx requested in eCW${rx.requestedOn ? ` on ${fmtDate(rx.requestedOn)}` : ''}, not signed by the provider yet`;
    else if (status === 'unsigned') warning = 'No valid prescription: the one requested in eCW was never signed';
    else if (status === 'completed') warning = `All ${qty} prescribed IVs already given`;
    else if (status === 'pending') warning = `Rx starts ${fmtDate(rx.prescribedDate)}`;
  }
  return { rx, status, warning, dose };
}

/**
 * Traffic light for one visit, always with its reason in words:
 * red = check before giving the IV; yellow = needs attention soon; green = prescription in order.
 */
export function trafficLight(appt, prescriptions) {
  const d = describeAppt(appt, prescriptions);
  const light = (level, reason = '') => ({ ...d, level, reason });
  if (d.status === 'n/a' || d.status === 'cash') return light(''); // nothing to check: no light
  if (d.warning) return light('red', d.warning);
  if (appt.status === 'given') return light('green');
  const reasons = [];
  if (d.status === 'expiring') reasons.push(`Rx expires ${fmtDate(d.rx.expDate)}`);
  const left = (Number(d.rx.quantity) || 0) - givenCount(d.rx);
  if (d.status !== 'prn' && Number(d.rx.quantity) > 2 && left > 0 && left <= 2) reasons.push(left === 1 ? 'Last IV of this Rx' : 'Only 2 IVs left on this Rx');
  return reasons.length ? light('yellow', reasons.join('. ')) : light('green');
}

/** One status for the page from the three per-column runs (or a single run of everything). */
export function combineSyncs(metas) {
  const all = metas.find((m) => m.id === 'lastSync');
  const cols = metas.filter((m) => /^lastSync-\d$/.test(m.id));
  const newest = cols.map((m) => m.at).sort().at(-1);
  if (!cols.length || (all && all.at > newest)) return all ?? null;
  const failed = cols.filter((m) => !m.ok);
  return {
    at: cols.map((m) => m.at).sort()[0], // the oldest: the page is only as fresh as that
    ok: !failed.length,
    error: failed.map((m) => `IV ${m.id.slice(-1)}: ${m.error}`).join(' '),
    result: { unreadPatients: cols.reduce((n, m) => n + (Number(m.result?.unreadPatients) || 0), 0) },
  };
}

// ---- input validation -------------------------------------------------------

const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const int = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

export function parseRx(input) {
  const rx = {
    patientName: str(input.patientName),
    ivName: str(input.ivName),
    prescribedDate: str(input.prescribedDate, 10),
    expDate: str(input.expDate, 10),
    quantity: int(input.quantity),
    used: int(input.used),
    prescriber: str(input.prescriber),
    remarks: str(input.remarks, 1000),
  };
  const errors = [];
  if (!rx.patientName) errors.push('Patient name is required.');
  if (!rx.ivName) errors.push('IV name is required.');
  if (!isIsoDate(rx.prescribedDate)) errors.push('Prescribed date is required.');
  if (!isIsoDate(rx.expDate)) errors.push('Expiration date is required.');
  if (!errors.length && rx.expDate < rx.prescribedDate) errors.push('Expiration date is before the prescribed date.');
  return { rx, errors };
}

export function parseAppt(input) {
  const appt = {
    date: str(input.date, 10),
    time: str(input.time, 5),
    column: int(input.column),
    patientName: str(input.patientName),
    ivName: str(input.ivName),
    notes: str(input.notes, 500),
  };
  const errors = [];
  if (!isIsoDate(appt.date)) errors.push('Date is required.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(appt.time)) errors.push('Time is required.');
  if (!IV_COLUMNS.includes(appt.column)) errors.push('Choose IV column 1, 2 or 3.');
  if (!appt.patientName) errors.push('Patient name is required.');
  if (!appt.ivName) errors.push('IV name is required.');
  return { appt, errors };
}
