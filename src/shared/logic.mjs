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
export function rxStatus(rx, onDate) {
  const qty = Number(rx.quantity) || 0;
  const used = Number(rx.used) || 0;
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
  completed: 'All doses given',
  pending: 'Not started',
};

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
  if (/^chelation( protocol)?$/i.test(s)) return 'Chelation';
  if (/\bess(ential)?\.?\s*amino/i.test(s)) return 'Ess Amino';
  if (/\bmast\s*(c|cell)\b/i.test(s)) return 'MastC';
  if (/eboo\s*boost/i.test(s)) return 'EBOO Boost';
  if (/^hyd(ration)?\b/i.test(s)) return 'Hydration';
  // "Foundational Flow Titrate (5g - 25g)" is one order for the whole range, not for 5 g.
  const range = /\bflow\b.*?(\d+)\s*g?\s*[-–]\s*(\d+)\s*g?\b/i.exec(s);
  if (range) return `Flow ${range[1]}-${range[2]}`;
  const dose = /(\d+)\s*g?\b/i.exec(s)?.[1];
  if (/\bflow\b/i.test(s)) return dose ? `Flow ${dose}` : 'Flow';
  if (/mega\s*c\b/i.test(s)) return dose ? `MegaC ${dose}g` : 'MegaC';
  return s;
}

/** Same IV? An order written without a dose ("Flow") covers every dose of that IV. */
export function sameIv(scheduled, prescribed) {
  const [a, b] = [norm(canonIv(scheduled)), norm(canonIv(prescribed))];
  const [, from, to] = /^flow (\d+)-(\d+)$/.exec(b) ?? [];
  const dose = Number(/^flow (\d+)$/.exec(a)?.[1]);
  if (from && dose) return dose >= Number(from) && dose <= Number(to);
  return a === b || (['flow', 'megac'].includes(b) && a.startsWith(`${b} `));
}

/**
 * The same order read twice (from an IV note and from the provider's note) is shown once,
 * keeping the copy that knows the treatment number and the PDFs of both.
 */
export function mergeSameOrders(prescriptions) {
  const byOrder = new Map();
  for (const rx of prescriptions) {
    const key = rx.source !== 'ecw' || rx.nameFrom === 'none' || !rx.prescribedDate ? rx
      : [norm(rx.patientName), norm(canonIv(rx.ivName)), rx.prescribedDate, rx.expDate].join('|');
    const other = byOrder.get(key);
    if (!other) { byOrder.set(key, rx); continue; }
    const [keep, drop] = other.usedUnknown && !rx.usedUnknown ? [rx, other] : [other, rx];
    const notes = [...(keep.notes ?? [])];
    for (const n of drop.notes ?? []) if (!notes.some((m) => m.key === n.key)) notes.push(n);
    byOrder.set(key, { ...keep, notes, remarks: keep.remarks || drop.remarks || '' });
  }
  return [...byOrder.values()];
}

/**
 * Find the prescription that covers an appointment (same patient + same IV).
 * Prefers one that is usable on the appointment date; otherwise returns the most
 * recent one so the sheet can show *why* it is not valid (expired / used up).
 */
export function matchRx(appt, prescriptions) {
  const candidates = prescriptions.filter(
    (rx) => norm(rx.patientName) === norm(appt.patientName) && sameIv(appt.ivName, rx.ivName),
  );
  if (!candidates.length) return null;
  const usable = candidates
    .filter((rx) => ['active', 'expiring'].includes(rxStatus(rx, appt.date)))
    .sort((a, b) => (b.prescribedDate || '').localeCompare(a.prescribedDate || '')); // a renewal replaces the one before it
  if (usable.length) return usable[0];
  return candidates.sort((a, b) => (b.expDate || '').localeCompare(a.expDate || ''))[0];
}

// Visits that sit on the IV columns but are not infusions, so they need no IV prescription.
// (Lab Draw, Quest Draw, G6PD Draw, PortAcc, PortDeAcc, PRP Prep - only blood is drawn - ...)
export const isNonInfusion = (name) => /\bdraw\b|port\s*(de|dec)?\s*-?\s*acc|\bprp\s*prep\b/i.test(String(name || ''));

/** Everything the daily sheet needs to say about one appointment. */
export function describeAppt(appt, prescriptions) {
  if (isNonInfusion(appt.ivName)) return { rx: null, status: 'n/a', warning: '', dose: '' };
  // Once an IV has been counted against a prescription, keep showing that prescription.
  const rx = (appt.countedRxId && prescriptions.find((r) => r.id === appt.countedRxId)) || matchRx(appt, prescriptions);
  if (!rx) {
    let warning = 'No prescription on file';
    if (appt.rxRead === false) warning = 'Prescription could not be read from eCW. Check eCW';
    else if (appt.rxRead) {
      // One prescription can cover several kinds of IV, so point at the patient's other current ones.
      const others = [...new Set(prescriptions
        .filter((r) => norm(r.patientName) === norm(appt.patientName) && ['active', 'expiring'].includes(rxStatus(r, appt.date)))
        .map((r) => r.ivName))];
      warning = `No ${appt.ivName} prescription found in recent eCW notes${others.length ? ` (current Rx: ${others.join(', ')})` : ''}`;
    }
    return { rx: null, status: 'none', warning, dose: '' };
  }
  const status = rxStatus(rx, appt.date);
  const qty = Number(rx.quantity) || 0;
  const used = Number(rx.used) || 0;
  const given = appt.status === 'given';
  // If this visit is already counted in `used`, it *is* dose `used`; otherwise it is the next one.
  const n = given ? used : used + 1;
  // eCW sometimes records the treatment number as "tbd": then say nothing rather than guess.
  // The number in eCW is typed by hand on each visit's note. When it comes from an earlier visit,
  // say so instead of guessing which number today is.
  const asOf = rx.usedAsOf && rx.usedAsOf < appt.date && !given
    ? `Last recorded: IV ${used}${qty ? ` of ${qty}` : ''} on ${fmtDate(rx.usedAsOf)}` : '';
  const counted = rx.usedUnknown && rx.visitCount ? `About ${rx.visitCount}${qty ? ` of ${qty}` : ''} given so far (counted from eCW visits)` : '';
  const dose = asOf || counted || (rx.usedUnknown ? '' : qty ? `IV ${Math.max(n, 1)} of ${qty}` : `IV #${Math.max(n, 1)}`);
  let warning = '';
  if (!given) {
    if (status === 'expired') {
      warning = `Rx expired ${fmtDate(rx.expDate)}`;
      // A newer order that could be its renewal, but whose note does not clearly say for which IV.
      const newer = prescriptions.find((r) => r.nameFrom === 'none' && r.prescribedDate > rx.prescribedDate
        && norm(r.patientName) === norm(appt.patientName) && ['active', 'expiring'].includes(rxStatus(r, appt.date)));
      if (newer) warning += `. A newer Rx (${fmtDate(newer.prescribedDate)} – ${fmtDate(newer.expDate)}) does not name its IV: check the F/U note`;
    }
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
  if (d.status === 'n/a') return light('');
  if (d.warning) return light('red', d.warning);
  if (appt.status === 'given') return light('green');
  const reasons = [];
  if (d.status === 'expiring') reasons.push(`Rx expires ${fmtDate(d.rx.expDate)}`);
  const left = (Number(d.rx.quantity) || 0) - (Number(d.rx.used) || 0);
  if (!d.rx.usedUnknown && Number(d.rx.quantity) > 2 && left > 0 && left <= 2) reasons.push(left === 1 ? 'Last IV of this Rx' : 'Only 2 IVs left on this Rx');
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
