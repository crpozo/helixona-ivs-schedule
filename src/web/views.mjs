import {
  PAST_STATUSES, USABLE_STATUSES, canonIv, givenCount, isNonInfusion, isPrn, isRequested, markOf, matchRx, sameLine,
  IV_COLUMNS, STATUS_LABEL, addDays, trafficLight, fmtDate, fmtLongDate, fmtTime, norm, rxStatus, todayPT,
} from '../shared/logic.mjs';

import { ASK, LOG_FIELDS, LOG_STEPS, NONE, UNIT, listOf, stepOf, stepStates, usualGiven, validIvs } from '../shared/log.mjs';
import { cannotSend, mayWrite, noteState } from '../shared/ecw-note.mjs';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// eCW cuts long preferred names short on screen ("Alpha, Ann,(Annie Al...)"); leave those fragments out.
const displayName = (s) => esc(String(s ?? '').replace(/,?\s*\([^)]*(?:\.\.\.|…)[^)]*\)?[\s.]*$/, ''));

/** Where the PDF copy of one of a prescription's eCW notes opens: named by its key, so it is that note whatever the row's order. */
const noteHref = (rx, n) => `/rx/note?id=${encodeURIComponent(rx.id)}&amp;k=${encodeURIComponent(n.key)}`;

/**
 * The PDF copy of an eCW note, shown as the file it is: a PDF mark, which note and of what day, and the
 * "open" sign. The whole of it is one link that opens the note in a new tab, where the browser's own viewer
 * also saves and prints it. (`short`: in the list's narrow column.)
 */
const noteFile = (rx, n, short) => {
  // "Rx": the note of the IV visit on the day the prescription starts, where it was written or renewed.
  const what = `${{ fu: 'F/U note', tel: 'Tel/Web note', rx: 'Rx note' }[n.kind] ?? 'IV note'} ${fmtDate(n.date)}`;
  const label = short ? `<span class="wide">${what.replace(' note', '')}</span><span class="narrow">${{ fu: 'F/U', tel: 'Tel', rx: 'Rx' }[n.kind] ?? 'IV'} ${fmtDate(n.date).replace(/\/20(\d\d)$/, '/$1')}</span>` : what;
  return `<a class="file" href="${noteHref(rx, n)}" target="_blank" rel="noopener" title="Open the ${what} from eCW (PDF) in a new tab. It can be downloaded from there.">`
    + `<svg class="pdf" width="18" height="21" aria-hidden="true"><use href="#pdf-file"/></svg><span>${label}<span class="sr"> (PDF, opens in a new tab)</span></span>`
    + '<svg class="go" width="15" height="15" aria-hidden="true"><use href="#open-new"/></svg></a>';
};

/** The PDF copies of the eCW notes a prescription was read from. */
// The note the prescription was written in (a provider's visit, a telephone or web encounter) comes first, then the IV
// notes its dates and count were read from. The same note saved under two of the row's records shows once.
//
// An IV note is not where a prescription is written, and its start date is sometimes left as it was after a renewal:
// beside the provider's own order it only confuses. So, when the order's file is there, the IV notes are left out.
// When IV notes are all there is, they are listed, as IV notes. The exception is a prescription given as needed
// (PRN): that one is renewed in the IV visit itself, so its IV notes are its source, the one of its first day
// ("Rx") before the others.
const ivNotesOnly = (rx) => Boolean(rx?.notes?.length) && !rx.notes.some((n) => n.kind === 'fu' || n.kind === 'tel');
const notesShown = (rx) => {
  const seen = new Set();
  const orders = (rx?.notes ?? []).filter((n) => n.kind === 'fu' || n.kind === 'tel');
  const shown = rx && isPrn(rx) ? rx.notes ?? [] : orders.length ? orders : (rx?.notes ?? []).map((n) => (n.kind === 'rx' ? { ...n, kind: undefined } : n));
  return [...shown].sort((a, b) => (a.kind ? 0 : 1) - (b.kind ? 0 : 1))
    .filter((n) => !seen.has(`${n.kind ?? ''}|${n.date}`) && seen.add(`${n.kind ?? ''}|${n.date}`));
};
const noteLinks = (rx, short) => notesShown(rx).map((n) => noteFile(rx, n, short)).join('');

const tag = (status) => `<span class="tag ${status}">${esc(STATUS_LABEL[status] ?? 'No Rx')}</span>`;

function syncLine(lastSync) {
  if (!lastSync) return 'eCW sync has not run yet. It runs every morning at 6:00 AM Pacific.';
  const when = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(lastSync.at));
  const unread = Number(lastSync.result?.unreadPatients) || 0;
  return lastSync.ok
    ? `Last eCW sync: ${esc(when)} Pacific.${unread ? ` Prescriptions for ${unread} patient${unread > 1 ? 's' : ''} could not be read from eCW and may be out of date.` : ''}`
    : `Last eCW sync attempt (${esc(when)} Pacific) did not complete: ${esc(lastSync.error)}`;
}

export function layout({ title, active, user, lastSync, body, version = '' }) {
  const nav = (href, key, label) => `<a href="${href}" class="${active === key ? 'on' : ''}">${label}</a>`;
  return `<!doctype html>
<html lang="en" data-version="${esc(version)}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(title)} · IV Schedule</title>
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/app.css?v=37"></head>
<body>
<svg class="sprite" aria-hidden="true"><symbol id="pdf-file" viewBox="0 0 24 28"><path d="M4.5 1.5h10l6 6v18a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-23a1 1 0 0 1 1-1z" fill="#fff" stroke="#8d8570"/><path d="M14.5 1.5v6h6" fill="none" stroke="#8d8570"/><rect x="0" y="13" width="19" height="10" rx="2" fill="#b3261e"/><text x="9.5" y="20.6" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="7" font-weight="700" fill="#fff">PDF</text></symbol><symbol id="open-new" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 9.5v3a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3"/><path d="M9.5 2.5h4v4"/><path d="M13.5 2.5 7.5 8.5"/></symbol></svg>
<div class="masthead"><header class="top">
  <a class="logo" href="/day"><img src="/brand/helixona-logo.png" alt="Helixona"><span>IV Schedule</span></a>
  <button type="button" class="menu-btn" aria-label="Menu" aria-expanded="false" aria-controls="site-menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
  <div class="menu" id="site-menu"><nav>${nav('/day', 'day', 'Daily schedule')}${nav('/log', 'log', 'Treatment log')}${nav('/', 'rx', 'Prescriptions')}${nav('/gaps', 'gaps', 'Visits without Rx')}</nav>
  ${user ? `<div class="who">${esc(user.email)} · <a href="/logout">Sign out</a></div>` : ''}</div>
</header></div>
<main>
${lastSync && !lastSync.ok ? `<div class="note warn no-print">${syncLine(lastSync)} Records shown are from earlier syncs or were entered by hand.</div>` : ''}
${body}
<footer>${!lastSync || lastSync.ok ? syncLine(lastSync) : ''}</footer>
</main>
<script src="/app.js?v=30"></script>
</body></html>`;
}

const errorBox = (errors) =>
  errors?.length ? `<div class="note bad">${errors.map(esc).join('<br>')}</div>` : '';

// ---- Prescriptions -----------------------------------------------------------

const RECENT_DAYS = 60; // "IVs last 60 days": how far back a prescription's use is counted
// A prescription that ended long ago stays on the list as "Expired" while the provider's notes still list its IV for the
// patient ("Therapies prescribed"): for this long after the latest such note.
const LISTED_DAYS = 90;
/** Does the provider's recent note still list this prescription's IV? */
const stillListed = (rx, today) => Boolean(rx.listedOn) && rx.listedOn >= addDays(today, -LISTED_DAYS);
// The list's columns. Who prescribed is said under the IV's name, not in a column of its own: it is nearly always
// the same doctor, and the table reads better with room between its columns. The last column is the eCW notes the
// prescription was read from, each by the day of its visit.
const RX_COLUMNS = ['Patient', 'IV Rx', 'Prescribed', 'Expires', 'IVs given', `Last ${RECENT_DAYS} days`, 'Status', 'Renewal request', 'Staff notes', 'eCW notes'];

/** An IV's name as the clinic's recipe book has it, whatever short form the schedule or a note used ("Core Rest", "Cell Boost"). */
const FULL_NAME = { 'Mini MB': 'Mini Mito Boost', MastC: 'Mast Cell', 'Cog Supp': 'Cognitive Support', 'Ess Amino': 'Essential Aminos', 'Cell Boost': 'Cellular Boost', 'EBOO Boost': 'Eboo Boost' };
export const displayIv = (name) => { const c = canonIv(name); return FULL_NAME[c] ?? c; };

/** The clinic's date of a moment, and the name staff know a colleague by on the site: their email up to the @. */
const dayOf = (iso) => todayPT(new Date(iso));
const shortName = (email) => String(email ?? '').split('@')[0];
const byWhom = (mark) => `<span class="muted" title="${esc(mark.by)}">by ${esc(shortName(mark.by))}</span>`;

/**
 * "Renewal request": that someone asked the doctor to renew this prescription, when and who, so nobody asks
 * twice. Otherwise the button that records it (`canAsk`: where a renewal is due).
 */
export const renewalCell = (rx, canAsk) => (markOf(rx.renewalRequest)
  ? `<span class="asked"><strong>Requested ${fmtDate(dayOf(rx.renewalRequest.at))}</strong> ${byWhom(rx.renewalRequest)}</span> <button type="button" class="link small no-print" data-renewal="0" title="Take the request back">Undo</button>`
  : canAsk ? '<button type="button" class="ask no-print" data-renewal="1">Request renewal</button>' : '');

/**
 * Each prescription's status as the list shows it. One at or past its end that a later one has taken over needs
 * nothing from anyone: it is "Renewed" (`next` is the one that replaced it), and "Expired" is left for those
 * nobody renewed. One that staff archived is "Archived" whatever its dates.
 */
function statusFinder(prescriptions, today, recent) {
  const ofPatient = new Map();
  for (const r of prescriptions) ofPatient.set(norm(r.patientName), [...(ofPatient.get(norm(r.patientName)) ?? []), r]);
  const renewal = (rx) => (ofPatient.get(norm(rx.patientName)) ?? []).filter((o) => o !== rx && o.id !== rx.id && o.nameFrom !== 'none' && !isRequested(o) // a request renews nothing
    && o.prescribedDate > rx.prescribedDate && rxStatus(o, today) !== 'expired' && sameLine(o.ivName, rx.ivName))
    .sort((a, b) => a.prescribedDate.localeCompare(b.prescribedDate))[0];
  return (rx) => {
    const own = rxStatus(rx, today);
    const next = ['expired', 'expiring'].includes(own) ? renewal(rx) : null;
    let status = markOf(rx.archived) ? 'archived' : next ? 'renewed' : own;
    // Ended long ago, and no IV given under it since: the patient no longer comes for it, so nothing is due. Unless the
    // provider's recent note still lists it: then a renewal is what is missing, and it stays where staff see it.
    if (status === 'expired' && recent && !recent.get(rx.id) && rx.expDate < addDays(today, -RECENT_DAYS) && !stillListed(rx, today)) status = 'unused';
    return { own, next, status };
  };
}
/**
 * How much each prescription is in use: the visits of the last 60 days that the site checks against it.
 * One that has ended and still has visits is the first to need a renewal; one with none needs nothing.
 */
function recentVisits(prescriptions, appointments, today) {
  const ofPatient = new Map();
  for (const r of prescriptions) ofPatient.set(norm(r.patientName), [...(ofPatient.get(norm(r.patientName)) ?? []), r]);
  const recent = new Map();
  for (const a of appointments) {
    if (!(a.date >= addDays(today, -RECENT_DAYS) && a.date <= today) || isNonInfusion(a.ivName)) continue;
    const rx = matchRx(a, ofPatient.get(norm(a.patientName)) ?? []);
    if (rx) recent.set(rx.id, (recent.get(rx.id) ?? 0) + 1);
  }
  return recent;
}
const STATUS_TITLE = {
  requested: 'Staff asked the provider for this in an eCW telephone or web encounter, and the provider has not answered there yet. It is not a prescription until then.',
  unsigned: 'Staff asked the provider for this in an eCW telephone or web encounter. The provider never answered there, and its dates have passed.',
  prn: 'Given as needed: it has no end date to renew.',
  unused: `It ended more than ${RECENT_DAYS} days ago, no IV was given under it in the last ${RECENT_DAYS} days, and the provider's recent notes do not list it: nothing to renew.`,
};
const statusTag = (rx, { status, next }) => (status === 'archived' ? `<span class="tag archived" title="Archived ${fmtDate(dayOf(rx.archived.at))} by ${esc(shortName(rx.archived.by))}">Archived</span>`
  : status === 'renewed' ? `<span class="tag renewed" title="A later prescription took over on this date. Nothing to renew.">Renewed ${fmtDate(next.prescribedDate)}</span>`
  : STATUS_TITLE[status] ? `<span class="tag ${status}" title="${STATUS_TITLE[status]}">${STATUS_LABEL[status]}</span>` : tag(status));
/** In the row, beside "Edit": takes the prescription off the list (the page asks first), or puts an archived one back. */
const archiveButton = (status) => `<button type="button" class="link small" data-archive="${status === 'archived' ? '0' : '1'}">${status === 'archived' ? 'Put back' : 'Archive'}</button>`;
/** What changes in a row of the list when staff archive it or put it back. */
export function rxRowState(rx, prescriptions, appointments, today) {
  const found = statusFinder(prescriptions, today, recentVisits(prescriptions, appointments, today))(rx);
  return { status: found.status, label: STATUS_LABEL[found.status], statusHtml: statusTag(rx, found), askHtml: renewalCell(rx, renewalDue(rx, found.status)), archiveHtml: archiveButton(found.status) };
}
/** A renewal is due, or nearly: the prescription has ended or is about to, or only two IVs are left on it. */
const renewalDue = (rx, status) => ['expiring', 'expired', 'completed'].includes(status)
  || (status === 'active' && Number(rx.quantity) > 2 && Number(rx.quantity) - givenCount(rx) <= 2);

export function rxListPage({ prescriptions, appointments = [], today, done }) {
  // For the Patients filter: each one's latest IV visit, and whether they have a prescription they can use today.
  const lastVisit = new Map();
  for (const a of appointments) {
    const who = norm(a.patientName);
    if (!isNonInfusion(a.ivName) && a.date > (lastVisit.get(who) ?? '')) lastVisit.set(who, a.date);
  }
  const canGet = new Set(prescriptions.filter((r) => USABLE_STATUSES.includes(rxStatus(r, today))).map((r) => norm(r.patientName)));
  const recent = recentVisits(prescriptions, appointments, today);
  const statusOf = statusFinder(prescriptions, today, recent);
  // Under the IV's name, in small print: that it is a titrate and the doses given so far, who prescribed it, and when the name is the robot's reading.
  const TITRATE = { 'Flow 5-25': 'Titrate 5–25 g', MegaC: 'Titrate 25–100 g' };
  const hints = (rx) => [TITRATE[canonIv(rx.ivName)], rx.doses?.length && `given ${rx.doses.join(', ')} g`, esc(rx.prescriber),
    isRequested(rx) && `<span title="The order is in a telephone or web encounter that the provider has not answered. If the provider did sign it, say so under Edit.">requested in eCW${rx.requestedOn ? ` ${fmtDate(rx.requestedOn)}` : ''}, ${rx.expDate && rx.expDate < today ? 'never signed' : 'not signed yet'}</span>`,
    rx.nameFrom === 'contents' && '<span title="The order leaves the IV\'s name blank: it was named from what the order contains.">named from its contents</span>',
    rx.source === 'ecw' && !isPrn(rx) && ivNotesOnly(rx) && '<span title="No order from the provider was found for this prescription. Its dates are those written in the IV notes, where the start date is sometimes not updated after a renewal: check eCW if in doubt.">from IV notes only</span>',
    rx.nameFrom === 'alert' && `<span title="No eCW note with this prescription was found. It is what the patient\'s Global Alert in eCW says${rx.alertText ? `: ${esc(rx.alertText)}` : ''}.">from the eCW Global Alert${rx.undated ? ', which gives no dates' : rx.yearGuessed ? ', which gives no year' : rx.startGuessed ? ', which gives no start date' : ''}</span>`,
    rx.endFrom === 'assumed' && !isPrn(rx) && !rx.undated && `<span title="${rx.nameFrom === 'alert' ? 'The alert gives no end date' : 'The order leaves its length blank'}: the usual 20 weeks were taken.">end date assumed, 20 weeks</span>`,
    (rx.expDate || '') < today && stillListed(rx, today) && `<span title="This prescription has ended, but the provider's note of that day still lists this IV under &quot;Therapies prescribed&quot;.">still listed in the provider's note of ${fmtDate(rx.listedOn)}</span>`,
    rx.unread?.length && `<span class="unread" title="eCW answers &quot;… is inactive. Please assign to another user&quot; and does not show what is in ${rx.unread.length > 1 ? 'these encounters' : 'this encounter'}. Once someone reassigns ${rx.unread.length > 1 ? 'them' : 'it'} in eCW, the next reading picks ${rx.unread.length > 1 ? 'them' : 'it'} up.">eCW does not open the ${rx.unread.map((u) => `${esc(u.type)} of ${fmtDate(u.date)}`).join(', ')}: reassign ${rx.unread.length > 1 ? 'them' : 'it'} in eCW</span>`].filter(Boolean);
  // Starts with what needs attention: soonest to expire first, then the already expired, latest first.
  const gone = (rx) => ((rx.expDate || '') < today ? 1 : 0);
  const rows = [...prescriptions].sort((a, b) =>
    gone(a) - gone(b) ||
    (a.expDate || '').localeCompare(b.expDate || '') * (gone(a) ? -1 : 1) ||
    norm(a.patientName).localeCompare(norm(b.patientName)) ||
    norm(a.ivName).localeCompare(norm(b.ivName)));

  const counts = {};
  const trs = rows.map((rx) => {
    const found = statusOf(rx);
    const { status } = found;
    counts[status] = (counts[status] || 0) + 1;
    const qty = Number(rx.quantity) || 0;
    const search = esc(norm(`${rx.patientName} ${rx.ivName} ${rx.prescriber} ${STATUS_LABEL[status]}${rx.unread?.length ? ' not opened by ecw reassign inactive' : ''}`));
    // One sort value per column, in the order of the headers.
    const given = givenCount(rx);
    const lately = recent.get(rx.id) ?? 0;
    const sort = [norm(rx.patientName), norm(rx.ivName), rx.prescribedDate, rx.expDate, String(given).padStart(5, '0'), String(lately).padStart(5, '0'), STATUS_LABEL[status], markOf(rx.renewalRequest)?.at ?? '', norm(rx.remarks), rx.notes?.map((n) => n.date).sort().at(-1) ?? ''];
    return `<tr data-search="${search}" data-id="${esc(rx.id)}" data-status="${status}"${markOf(rx.renewalRequest) ? ' data-asked' : ''} data-recent="${lately}"${canGet.has(norm(rx.patientName)) ? ' data-valid' : ''} data-visit="${lastVisit.get(norm(rx.patientName)) ?? ''}" data-exp="${esc(rx.expDate)}" data-sort="${esc(JSON.stringify(sort.map((v) => v ?? '')))}">
<td class="patient">${displayName(rx.patientName)}</td>
<td data-label="IV Rx" class="iv"><span><span class="name">${esc(displayIv(rx.ivName))}</span>${hints(rx).length ? `<span class="sub muted small">${hints(rx).join(' · ')}</span>` : ''}</span></td>
<td data-label="Prescribed" class="num">${fmtDate(rx.prescribedDate)}</td>
<td data-label="Expires" class="num exp ${status === 'expired' ? 'expired' : ''}">${fmtDate(rx.expDate)}</td>
<td data-label="IVs given" class="num" title="${rx.usedAsOf ? `Treatment number in the eCW note of ${fmtDate(rx.usedAsOf)}, plus the visits given after it` : rx.usedUnknown ? 'Visits given in eCW under this prescription' : ''}">${qty ? `${given} of ${qty}` : `${given} given`}</td>
<td data-label="IVs last ${RECENT_DAYS} days" class="num recent">${lately || ''}</td>
<td class="status">${statusTag(rx, found)}</td>
<td data-label="Renewal request" class="ask-cell">${renewalCell(rx, renewalDue(rx, status))}</td>
<td data-label="Staff notes" class="remark"><textarea class="no-print" data-remark rows="1" maxlength="1000" placeholder="Add a note…" aria-label="Staff notes: ${esc(rx.patientName)}, ${esc(rx.ivName)}" data-saved="${esc(rx.remarks ?? '')}">${esc(rx.remarks ?? '')}</textarea><span class="print-only">${esc(rx.remarks)}</span></td>
<td class="no-print files">${noteLinks(rx, true)}</td>
<td class="num no-print links"><a href="/rx/edit?id=${encodeURIComponent(rx.id)}">Edit</a>${archiveButton(status)}</td>
</tr>`;
  }).join('\n');

  const summary = ['active', 'expiring', 'expired', 'requested', 'completed', 'prn']
    .filter((s) => counts[s]).map((s) => `${counts[s]} ${STATUS_LABEL[s].toLowerCase()}`).join(' · ');

  return `${done === 'archived' ? '<div class="note ok no-print" role="status">Archived. It is off this list: choose <strong>Status: Archived</strong> to see it or to put it back.</div>' : ''}<div class="bar">
  <h2>IV prescriptions</h2>
  <span class="muted small">${esc(summary)}</span>
  <span class="grow"></span>
  <input id="filter" class="no-print" type="search" placeholder="Filter by patient, IV, prescriber, status" size="36" aria-label="Filter">
  <a class="btn primary no-print" href="/rx/new">Add prescription</a>
</div>
<div class="filters no-print">
  <div><label for="f-status">Status</label><select id="f-status"><option value="">All current</option>${Object.entries(STATUS_LABEL).filter(([k]) => counts[k] || k === 'archived').map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
  <div><label for="f-asked">Renewal request</label><select id="f-asked"><option value="">Any</option><option value="yes">Requested</option><option value="no">Not requested</option></select></div>
  <div><label for="f-recent">IVs last ${RECENT_DAYS} days</label><select id="f-recent"><option value="">Any</option><option value="1">1 or more</option><option value="4">4 or more</option><option value="8">8 or more</option><option value="0">None</option></select></div>
  <label class="check" title="Renewed ones (a later prescription took over), those no longer in use, requests that were never signed, and archived ones."><input type="checkbox" id="f-past"> Show past ones</label>
  <div><label for="f-pat">Patients</label><select id="f-pat"><option value="">All patients</option><optgroup label="Active patients">${[7, 14, 30].map((d) => `<option value="${addDays(today, -d)}">IV visit in the last ${d} days</option>`).join('')}</optgroup><optgroup label="Prescription"><option value="valid">Has an active Rx</option><option value="novalid">No active Rx</option></optgroup></select></div>
  <div><label for="f-exp">Expiration date</label><select id="f-exp">
    <option value="">Any date</option>
    ${[['Expires in the next 7 days', 0, 7], ['Expires in the next 14 days', 0, 14], ['Expires in the next 30 days', 0, 30], ['Expires in the next 60 days', 0, 60], ['Expired in the last 30 days', -30, -1], ['Expired in the last 90 days', -90, -1]]
    .map(([t, from, to]) => `<option value="${addDays(today, from)}|${addDays(today, to)}">${t}</option>`).join('')}
    <option value="custom">Choose dates…</option></select></div>
  <div class="custom" hidden><label for="f-from">From</label><input id="f-from" type="date"></div>
  <div class="custom" hidden><label for="f-to">To</label><input id="f-to" type="date"></div>
  <div class="m-sort"><label for="f-sort">Sort by</label><select id="f-sort"><option value="">Soonest to expire</option>${RX_COLUMNS.slice(0, 9).flatMap((c, i) => [['▲', 1], ['▼', -1]].map(([m, d]) => `<option value="${i}|${d}">${c} ${m}</option>`)).join('')}</select></div>
  <button type="button" id="f-clear" hidden>Clear filters</button>
  <span id="rx-status" class="small muted" role="status"></span>
  <span id="f-count" class="muted small" role="status"></span>
</div>
<div class="card scroll">
${rows.length ? `<table class="stack" id="rx-table" data-past="${PAST_STATUSES.join(' ')}">
<thead><tr>${RX_COLUMNS.map((c, i) => `<th${i === 9 ? ' class="no-print" title="The eCW notes this prescription was read from. The date on each is the day of that visit, not the day the prescription starts."' : i === 5 ? ` title="IVs in the last ${RECENT_DAYS} days: the visits that the site checks against this prescription."` : ''}><button type="button" class="sort" data-col="${i}">${c}</button></th>`).join('')}<th class="no-print"></th></tr></thead>
<tbody>${trs}</tbody></table>`
    : '<div class="empty">No prescriptions yet. They will appear here after the eCW sync, or add one by hand.</div>'}
</div>`;
}

/**
 * Add or edit a prescription. `row` is the prescription as the list shows it (status, count, eCW notes, what
 * staff set on it): shown at the top, with the buttons that ask for a renewal and archive it.
 */
export function rxFormPage({ rx = {}, row, prescriptions = [], appointments = [], today, errors, isNew }) {
  const f = (name, label, type = 'text', extra = '', cls = '') => `<div${cls ? ` class="${cls}"` : ''}><label for="${name}">${label}</label>
<input id="${name}" name="${name}" type="${type}" value="${esc(rx[name] ?? '')}" ${extra}></div>`;
  const found = row && today ? statusFinder(prescriptions, today, recentVisits(prescriptions, appointments, today))(row) : null;
  const qty = Number(row?.quantity) || 0;
  const hidden = `<input type="hidden" name="id" value="${esc(rx.id ?? '')}">`;
  const asked = markOf(row?.renewalRequest);
  const archived = markOf(row?.archived);
  const stillValid = found && ['active', 'expiring'].includes(found.own);
  const prn = row ? isPrn(row) : false;
  const prnBy = prn && markOf(row.prn) ? row.prn : null;
  const summary = found ? `<div class="card pad rx-head">
  <div class="who"><strong>${displayName(row.patientName)}</strong>
  <span class="muted">${esc(displayIv(row.ivName))}${qty ? ` · IV ${givenCount(row)} of ${qty}` : ''} · ${fmtDate(row.prescribedDate)} – ${fmtDate(row.expDate)}${row.prescriber ? ` · ${esc(row.prescriber)}` : ''}</span></div>
  <div class="state">${statusTag(row, found)}${asked ? ` <span class="tag asked">Renewal requested ${fmtDate(dayOf(asked.at))}</span>` : ''}</div>
  ${row.notes?.length ? `<div class="files"><span class="muted small">eCW notes it was read from</span>${noteLinks(row)}</div>` : ''}
  ${row.nameFrom === 'alert' ? `<div class="files"><span class="muted small">Read from the patient’s Global Alert in eCW${row.undated ? ' (it gives no dates)' : row.yearGuessed ? ' (it gives no year)' : row.startGuessed ? ' (it gives no start date: 20 weeks before its end were taken)' : ''}</span><span class="small">${esc(row.alertText || '')}</span></div>` : ''}
</div>` : '';
  const acts = found ? `<div class="card rx-acts">
  <div class="act"><div><strong>Renewal request</strong>
    <div class="muted small">${asked ? `Requested ${fmtDate(dayOf(asked.at))} ${byWhom(asked)}.` : 'Not requested yet. Press when the doctor has been asked to renew it, so nobody asks twice.'}</div></div>
    <form method="post" action="/rx/renewal">${hidden}<input type="hidden" name="on" value="${asked ? '0' : '1'}"><button type="submit" class="${asked ? '' : 'strong'}">${asked ? 'Undo request' : 'Request IV renewal'}</button></form></div>
  ${row.requested ? `<div class="act"><div><strong>Signed by the provider</strong>
    <div class="muted small">${markOf(row.confirmed) ? `Marked as signed ${fmtDate(dayOf(row.confirmed.at))} ${byWhom(row.confirmed)}. It counts as a prescription.`
    : `The robot read this order in a telephone or web encounter${row.requestedOn ? ` of ${fmtDate(row.requestedOn)}` : ''} and found no answer from the provider there, so it is shown as Requested. Press only if the provider did sign it.`}</div></div>
    <form method="post" action="/rx/confirm">${hidden}<input type="hidden" name="on" value="${markOf(row.confirmed) ? '0' : '1'}"><button type="submit">${markOf(row.confirmed) ? 'Not signed' : 'Mark as signed'}</button></form></div>` : ''}
  <div class="act"><div><strong>PRN (as needed)</strong>
    <div class="muted small">${prn ? `${prnBy ? `Marked PRN ${fmtDate(dayOf(prnBy.at))} ${byWhom(prnBy)}.` : 'The order in eCW says PRN.'} It does not expire and is not renewed.`
    : 'For a prescription given only as needed. It stops counting as expired and is not renewed.'}</div></div>
    <form method="post" action="/rx/prn">${hidden}<input type="hidden" name="on" value="${prn ? '0' : '1'}"><button type="submit">${prn ? 'Not PRN' : 'Mark as PRN'}</button></form></div>
  <div class="act"><div><strong>Archive</strong>
    <div class="muted small">${archived ? `Archived ${fmtDate(dayOf(archived.at))} ${byWhom(archived)}. It is off the list; it shows under Status: Archived.`
    : 'For a prescription the doctor is not renewing. It leaves the list, and can be seen or put back under Status: Archived.'}</div></div>
    <form method="post" action="/rx/archive"${!archived && stillValid ? ` data-confirm="This prescription is still valid until ${fmtDate(row.expDate)}. Archive it anyway? It only leaves the list: visits are still checked against it."` : ''}>${hidden}<input type="hidden" name="on" value="${archived ? '0' : '1'}"><button type="submit">${archived ? 'Put back on the list' : 'Archive'}</button></form></div>
</div>` : '';
  return `<div class="bar"><h2>${isNew ? 'Add prescription' : 'Edit prescription'}</h2><span class="grow"></span><a class="btn no-print" href="/">Back to the list</a></div>
${errorBox(errors)}
${summary}
<form method="post" action="/rx" class="card pad rx-form">
${hidden}
${rx.source === 'ecw' ? '<p class="from-ecw"><strong>Read from eCW.</strong> The staff notes are yours to keep; anything else changed here is replaced at the next morning sync.</p>' : ''}
<div class="fields">
${f('patientName', 'Patient name', 'text', 'required autocomplete="off"', 'two')}
${f('ivName', 'IV prescribed', 'text', 'required placeholder="e.g. Mito Boost"')}
${f('prescriber', 'Prescribed by')}
${f('prescribedDate', 'Date prescribed', 'date', 'required')}
${f('expDate', 'Expiration date', 'date', 'required')}
${f('quantity', 'IVs prescribed', 'number', 'min="0" step="1" inputmode="numeric"')}
${f('used', 'IVs given so far', 'number', 'min="0" step="1" inputmode="numeric"')}
<div class="all"><label for="remarks">Staff notes</label><textarea id="remarks" name="remarks" rows="3" maxlength="1000" placeholder="Anything the team should know about this prescription">${esc(rx.remarks ?? '')}</textarea></div>
</div>
<p class="form-acts"><button class="primary" type="submit">Save</button> <a class="btn" href="/">Cancel</a></p>
</form>
${acts}
${isNew ? '' : `<form method="post" action="/rx/delete" data-confirm="Delete this prescription?">
${hidden}<p><button class="link danger" type="submit">Delete this prescription</button></p></form>`}`;
}

// ---- Visits without a valid Rx ------------------------------------------------

/**
 * The IV visits of the last weeks that no prescription covered on their day, one row per patient and IV: what staff
 * otherwise look for date by date in eCW, to ask the provider for a renewal that covers them. `rows`: uncoveredVisits().
 */
export function gapsPage({ rows, today, days }) {
  const from = addDays(today, -days);
  const visits = rows.reduce((n, r) => n + r.visits.length, 0);
  const patients = new Set(rows.map((r) => norm(r.patientName))).size;
  const trs = rows.map((r) => {
    const { rx, ask } = r;
    const first = r.visits[0].date;
    const dates = r.visits.map((v) => `<a href="/day?date=${v.date}"${v.date === today ? ' class="today"' : ''} title="${v.date === today ? 'Today. ' : ''}${v.given ? 'Marked as given in eCW' : 'Not closed out in eCW'}: open that day">${fmtDate(v.date)}</a>`).join(', ');
    const why = !rx ? `<span class="tag none">${r.unread ? 'Could not be read from eCW' : 'None found in eCW'}</span>`
      : rx.expDate && rx.expDate < first ? `<span class="tag expired">Expired ${fmtDate(rx.expDate)}</span>`
        : `<span class="tag pending">Starts ${fmtDate(rx.prescribedDate)}</span>`;
    const blocked = rx?.unread?.length ? `<span class="sub small unread" title="Its order may be in an encounter that eCW does not open (assigned to someone who has left). Once someone reassigns it in eCW, the next reading picks it up.">eCW does not open the ${rx.unread.map((u) => `${esc(u.type)} of ${fmtDate(u.date)}`).join(', ')}</span>` : '';
    const onFile = rx ? `<span class="sub muted small">${fmtDate(rx.prescribedDate)} – ${fmtDate(rx.expDate)}${rx.prescriber ? ` · ${esc(rx.prescriber)}` : ''}</span>` : '';
    // Asked for in eCW already: that is said, so nobody asks twice. Otherwise the same button as on the list.
    const renewal = ask ? `<span class="asked"><strong>Requested in eCW${ask.requestedOn ? ` ${fmtDate(ask.requestedOn)}` : ''}</strong> <span class="muted">from ${fmtDate(ask.prescribedDate)}, not signed yet</span></span>`
      : rx ? renewalCell(rx, true) : '<span class="muted small">No prescription to renew: a new one is needed</span>';
    return `<tr data-search="${esc(norm(`${r.patientName} ${r.ivName} ${displayIv(r.ivName)}`))}"${rx ? ` data-id="${esc(rx.id)}"` : ''}>
<td class="patient">${displayName(r.patientName)}</td>
<td data-label="IV" class="iv"><span class="name">${esc(displayIv(r.ivName))}</span></td>
<td data-label="Visits without a valid Rx" class="visits"><strong>${r.visits.length}</strong> <span class="muted">${r.visits.length > 1 ? 'visits' : 'visit'}:</span> ${dates}</td>
<td data-label="Renewal needed from" class="num">${fmtDate(first)}</td>
<td data-label="Prescription on file" class="iv">${why}${onFile}${blocked}</td>
<td data-label="Renewal request" class="ask-cell">${renewal}</td>
<td data-label="Staff notes" class="small">${esc(rx?.remarks ?? '')}</td>
<td class="num no-print links">${rx ? `<a href="/rx/edit?id=${encodeURIComponent(rx.id)}">Edit</a>` : ''}</td>
</tr>`;
  }).join('\n');
  const span = (n) => `<a href="/gaps?days=${n}"${n === days ? ' class="on" aria-current="true"' : ''}>${n} days</a>`;
  return `<div class="bar">
  <h2>IV visits without a valid Rx</h2>
  <span class="muted small" id="gaps-count">${visits} visit${visits === 1 ? '' : 's'} · ${patients} patient${patients === 1 ? '' : 's'}</span>
  <span class="grow"></span>
  <span id="gaps-status" class="small muted no-print" role="status"></span>
  <span class="spans no-print">Last ${[14, 30, 60].map(span).join(' ')}</span>
  <input id="gaps-filter" class="no-print" type="search" placeholder="Filter by patient or IV" size="26" aria-label="Filter">
</div>
<p class="small muted">Visits on the IV columns from ${fmtDate(from)} to today that no prescription covered on their day, as read from eCW: the prescription had ended, had not started, or none was found. Ask the provider for a renewal that starts on the first date. A visit leaves this list once a prescription that covers its date is read from eCW.</p>
${rows.length ? `<div class="card scroll"><table id="gaps-table">
<thead><tr><th>Patient</th><th>IV</th><th>Visits without a valid Rx</th><th>Renewal needed from</th><th>Prescription on file</th><th>Renewal request</th><th>Staff notes</th><th></th></tr></thead>
<tbody>
${trs}
</tbody></table></div>` : '<div class="card empty">Every IV visit in these days was covered by a prescription.</div>'}`;
}

// ---- Daily schedule ----------------------------------------------------------

const LIGHT = { red: 'Check before giving the IV', yellow: 'Needs attention soon', green: 'Prescription in order' };
const lightDot = (level) => (level ? `<span class="light ${level}" role="img" aria-label="${LIGHT[level]}" title="${LIGHT[level]}"></span>` : '');
const lightReason = (d) => (d.reason ? `<div class="reason ${d.level}">${d.level === 'red' ? '⚠ ' : ''}${esc(d.reason)}</div>` : '');
/** "2 red, 1 yellow, 9 green" for the top of the page. */
const lightCounts = (list) => {
  const n = (level) => list.filter((d) => d.level === level).length;
  return `<div class="lights">${Object.keys(LIGHT).map((l) => `<span>${lightDot(l)} <strong>${n(l)}</strong> ${LIGHT[l]}</span>`).join('')}</div>`;
};

function apptCard(appt, prescriptions) {
  const d = trafficLight(appt, prescriptions);
  const info = d.status === 'n/a'; // a draw, port access...: on the sheet for information only
  const given = !info && appt.status === 'given';
  const hidden = `<input type="hidden" name="id" value="${esc(appt.id)}"><input type="hidden" name="date" value="${esc(appt.date)}">`;
  return `<div class="appt${given ? ' given' : ''}${d.level ? ` is-${d.level}` : ''}">
<div>${lightDot(d.level)} <span class="time">${fmtTime(appt.time)}</span> ${given ? '<span class="tag active">Given</span>' : ''}</div>
<div class="name">${displayName(appt.patientName)}</div>
<div>${esc(appt.ivName)}${appt.ecwIvName ? ` <span class="muted small">(eCW: ${esc(appt.ecwIvName)})</span>` : ''}${info ? ' <span class="muted small">· information only, not an IV</span>' : ''}${d.status === 'cash' ? ' <span class="muted small">· cash visit: no prescription needed</span>' : ''}${d.dose ? ` · ${esc(d.dose)}` : ''}</div>
${d.rx ? `<div class="small muted">Rx ${canonIv(d.rx.ivName) === canonIv(appt.ivName) ? '' : `${esc(d.rx.ivName)} `}${fmtDate(d.rx.prescribedDate)} – ${fmtDate(d.rx.expDate)}${d.rx.prescriber ? ` · ${esc(d.rx.prescriber)}` : ''}</div>` : ''}
${lightReason(d)}
${appt.notes ? `<div class="small">${esc(appt.notes)}</div>` : ''}
<div class="acts no-print">
${d.rx?.notes?.length ? noteFile(d.rx, notesShown(d.rx)[0]) : ''}
${info ? '' : `<form class="inline" method="post" action="/appt/${given ? 'ungiven' : 'given'}">${hidden}<button class="link" type="submit">${given ? 'Undo given' : 'Mark as given'}</button></form>`}
<form class="inline" method="post" action="/appt/delete" data-confirm="Remove this appointment?">${hidden}<button class="link danger" type="submit">Remove</button></form>
</div>
</div>`;
}

/**
 * The day buttons. With scripts on, a change of day replaces only the page's contents (assets.mjs, "changing day"):
 * these buttons stay as they are, so the one in use keeps the focus; without scripts they are plain links.
 */
const dateNav = (path, date, today) => `<span class="no-print days" data-days="${esc(date)}" data-today="${esc(today)}" data-path="${path}">
    <span class="small bad" data-days-note role="status"></span>
    <a class="btn" href="${path}?date=${addDays(date, -1)}" aria-label="Previous day" data-step="-1">‹</a>
    <form class="inline" method="get" action="${path}"><input type="date" name="date" value="${esc(date)}" data-autosubmit aria-label="Date"></form>
    <a class="btn" href="${path}?date=${addDays(date, 1)}" aria-label="Next day" data-step="1">›</a>
    <a class="btn" href="${path}" data-day="${esc(today)}"${date === today ? ' hidden' : ''}>Today</a>
    <a class="btn primary" href="#" data-print>Print</a>
  </span>`;

/** The "Add an appointment" box; `from` is the page to come back to. */
function addAppointment({ date, prescriptions, errors, draft = {}, from = '' }) {
  const ivNames = [...new Set(prescriptions.map((r) => r.ivName).filter(Boolean))].sort();
  const patients = [...new Set(prescriptions.map((r) => r.patientName).filter(Boolean))].sort();
  return `<details class="no-print card pad" style="margin-top:20px" ${errors?.length ? 'open' : ''}>
<summary><strong>Add an appointment</strong></summary>
${errorBox(errors)}
<form method="post" action="/appt" style="margin-top:12px">
${from ? `<input type="hidden" name="from" value="${from}">` : ''}<input type="hidden" name="date" value="${esc(date)}">
<div class="grid">
<div><label for="time">Time</label><input id="time" name="time" type="time" value="${esc(draft.time ?? '')}" required></div>
<div><label for="column">IV column</label><select id="column" name="column">${IV_COLUMNS.map((c) => `<option value="${c}" ${Number(draft.column) === c ? 'selected' : ''}>IV ${c}</option>`).join('')}</select></div>
<div><label for="patientName">Patient name</label><input id="patientName" name="patientName" list="patients" value="${esc(draft.patientName ?? '')}" required autocomplete="off"></div>
<div><label for="ivName">IV</label><input id="ivName" name="ivName" list="ivs" value="${esc(draft.ivName ?? '')}" required autocomplete="off"></div>
<div class="wide"><label for="notes">Notes</label><input id="notes" name="notes" value="${esc(draft.notes ?? '')}"></div>
</div>
<datalist id="patients">${patients.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
<datalist id="ivs">${ivNames.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
<p><button class="primary" type="submit">Add appointment</button></p>
</form>
</details>`;
}

export function dayPage({ date, today, appointments, prescriptions, errors, draft = {} }) {
  const todays = appointments.filter((a) => a.date === date)
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const cols = IV_COLUMNS.map((c) => {
    const list = todays.filter((a) => Number(a.column) === c);
    return `<section class="card col"><h3>IV ${c} <span class="muted small">(${list.length})</span></h3>
${list.length ? list.map((a) => apptCard(a, prescriptions)).join('\n') : '<div class="empty">No appointments</div>'}
</section>`;
  }).join('\n');

  const lights = todays.map((a) => trafficLight(a, prescriptions));

  return `<div class="bar">
  <h2>${esc(fmtLongDate(date))}${date === today ? ' <span class="muted small">Today</span>' : ''}</h2>
  <span class="grow"></span>
  ${dateNav('/day', date, today)}
</div>
<p class="print-only small">IV appointments · ${todays.length} total</p>
${todays.length ? lightCounts(lights) : ''}
<div class="cols">${cols}</div>

${addAppointment({ date, prescriptions, errors, draft })}`;
}

// ---- Treatment log -----------------------------------------------------------

const GROUP_CLASS = { Vitals: 'g-vit', IV: 'g-iv', NAD: 'g-nad', Pushes: 'g-push', Piggybacks: 'g-pig', 'Pushes & Piggybacks': 'g-pig', 'Add-Ons': 'g-add', Glut: 'g-glut', 'Final Pull': 'g-pull' };

/** The "Valid IV?" answer for a row, as { level, html }. Recalculated when the IV is changed. */
export function validIv(row, prescriptions) {
  if (row.offSchedule) return { level: '', html: '', short: '' };
  const d = trafficLight(row.appt, prescriptions);
  const answer = d.status === 'cash' ? '<span class="muted" title="A visit paid in cash is given without an IV prescription on file: none is looked for.">Cash visit: no Rx needed</span>'
    : !d.level ? '<span class="muted">Not an IV</span>'
    : `${lightDot(d.level)} <strong>${d.level === 'red' ? 'No' : 'Yes'}</strong>`;
  const from = row.appt.ecwIvName ? `<div class="small muted">Changed. eCW says ${esc(row.appt.ecwIvName)}</div>` : '';
  // The same in a few words, for the patient's card in the day's list.
  const short = d.status === 'cash' ? 'Cash visit: no Rx needed' : !d.level ? 'Not an IV' : d.level === 'red' ? `No valid Rx${d.reason ? `: ${d.reason}` : ''}` : d.reason || 'Valid Rx';
  return { level: d.level, html: `${answer} ${lightReason(d)} ${from}`, short };
}

function visitTypeCell(row, date, prescriptions, allIvs = []) {
  const value = row.log.visitType;
  const own = validIvs(row.patientName, date, prescriptions).filter((n) => n !== value);
  const option = (o) => `<option>${esc(o)}</option>`;
  // Every IV the schedule knows can be chosen: the ones this patient has a valid prescription for come first.
  const others = allIvs.filter((n) => n !== value && n !== row.ivName && !own.includes(n));
  return `<td class="f-visitType" data-label="Visit type" data-ask="${esc(ASK.visitType)}" data-phase="0"><select data-log="visitType" data-saved="${esc(value)}" aria-label="${esc(`Visit type, ${row.patientName}`)}" autocomplete="off">
<option selected>${esc(value)}</option>${row.ivName && row.ivName !== value && !own.includes(row.ivName) ? option(row.ivName) : ''}${own.length ? `<optgroup label="Valid prescriptions">${own.map(option).join('')}</optgroup>` : ''}${others.length ? `<optgroup label="All IVs">${others.map(option).join('')}</optgroup>` : ''}<option value="__other">Other…</option></select></td>`;
}

/**
 * Several choices in one box (which pushes, which add-ons): a list of tick boxes that opens in the cell itself. What
 * is chosen is kept in the hidden box beside it. Left untouched, pushes and piggybacks are what the row's notes list
 * or, with none, the ones of the IV's own recipe (`data-usual`, `data-from`), shown as such.
 */
export const usualFor = (log, ivName) => {
  const u = usualGiven(log, ivName);
  const none = u.from === 'notes' ? NONE : ''; // notes that list what was given leave out what was not
  return { from: u.from, pushes: u.pushes.join(', ') || none, piggybacks: u.piggybacks.join(', ') || none, addOns: u.addOns.join(', ') };
};
function multiInput(row, f, label) {
  const value = row.log[f.key] ?? '';
  const all = f.usual ? usualFor(row.log, row.ivName) : null;
  const usual = all?.[f.usual] ?? '';
  const shown = value || usual;
  const picked = listOf(shown);
  const text = shown === NONE ? 'None' : picked.join(', ');
  const named = esc(`${label}, ${row.patientName}`);
  const choices = f.multi.map((g) => `${g.name ? `<span class="grp">${esc(g.name)}</span>` : ''}${g.choices.map((c) => `<label><input type="checkbox" value="${esc(c)}"${picked.includes(c) ? ' checked' : ''}> ${esc(c)}</label>`).join('')}`).join('');
  return `<details class="multi${!value && usual ? ` usual${all.from === 'notes' ? ' noted' : ''}` : ''}" data-multi><summary aria-label="${named}"><span class="chosen">${text ? esc(text) : '<span class="muted">Choose…</span>'}</span></summary>
<div class="choices">${choices}<button type="button" class="link small" data-multi-done>Done</button></div></details><input type="hidden" data-log="${f.key}" data-saved="${esc(value)}" value="${esc(value)}"${f.usual ? ` data-usual="${esc(usual)}" data-from="${all.from}"` : ''} aria-label="${named}">`;
}

// The boxes a finished visit always has (see LOG_STEPS): the step-by-step screens say when one is still empty.
const NEEDED = new Set(LOG_STEPS.flatMap((s) => s.need));

/** The box for one value: a dropdown, a time with "Now", several choices, or a text box. */
function logInput(row, f, label, staff) {
  if (f.multi) return multiInput(row, f, label);
  const value = row.log[f.key] ?? '';
  const attrs = `data-log="${f.key}" data-saved="${esc(value)}" aria-label="${esc(`${label}, ${row.patientName}`)}"${f.title ? ` title="${esc(f.title)}"` : ''}${NEEDED.has(f.key) ? ' data-need' : ''} autocomplete="off"`;
  const list = f.options === 'staff' ? staff : f.options;
  // Asked only when it applies: a tick opens the list, and taking the tick away clears it.
  const select = (more = '') => `<select ${attrs}${more}><option value=""></option>${[...new Set([...list, value].filter(Boolean))].map((o) => `<option${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}${f.strict ? '' : '<option value="__other">Other…</option>'}</select>`;
  if (f.toggle) return `<label class="tick"><input type="checkbox" data-toggle${value ? ' checked' : ''}> ${esc(f.label)}</label>${select(value ? '' : ' hidden')}`;
  return list
    ? select()
    : f.type === 'time'
    ? `<input type="time" value="${esc(value)}" ${attrs}><button type="button" class="now no-print" data-now tabindex="-1">Now</button>`
    : ['pushNotes', 'notes'].includes(f.key)
      ? `<textarea rows="1" ${attrs}>${esc(value)}</textarea>`
      : `<input type="text" value="${esc(value)}" ${f.mode === 'decimal' ? 'inputmode="decimal"' : ''}${f.bp ? 'data-bp placeholder="e.g. 120/80"' : ''} ${attrs}>`;
}

function logCell(row, f, first, staff) {
  const label = f.group ? `${f.group}: ${f.label}` : f.label;
  const input = logInput(row, f, label, staff);
  // What belongs to a choice of this box shows in the same cell once that choice is made (Rocephin: its dose and time).
  const within = LOG_FIELDS.filter((x) => x.within === f.key);
  const more = within.length ? `<div class="with" data-with="Rocephin"${listOf(row.log[f.key]).includes('Rocephin') ? '' : ' hidden'}>${within.map((x) => `<div class="fld" data-ask="${esc(ASK[x.key] ?? x.label)}"><span>${esc(x.label)}</span>${logInput(row, x, x.label, staff)}</div>`).join('')}</div>` : '';
  return `<td class="${GROUP_CLASS[f.group] ?? ''}${first ? ' start' : ''} f-${f.key}" data-label="${esc(label)}" data-ask="${esc(ASK[f.key] ?? label)}"${UNIT[f.key] ? ` data-unit="${UNIT[f.key]}"` : ''} data-phase="${stepOf(f.key)}">${input}${more}</td>`;
}

const PANEL_CLASS = { IV: 'g-iv', Oxygen: 'g-vit', 'Mast cell IV': 'g-glut' };

/**
 * Where sending a row's note to eCW stands: its wording, and whether it can be sent (again). With the visit's IV
 * (`ivName`), a note that cannot be sent from here says so from the start, and no button is offered for it.
 */
export function noteSection(log, ivName) {
  const s = noteState(log?.ecwNote);
  const why = s.kind === 'none' && ivName !== undefined ? cannotSend(ivName) : '';
  if (why) return { canSend: false, busy: false, html: `<span class="reason cannot">${esc(why)}</span>` };
  return { canSend: s.canSend, busy: s.kind === 'busy', html: `<span class="${['failed', 'check'].includes(s.kind) ? 'reason red' : s.kind === 'sent' ? 'ecw-sent' : 'muted'}">${esc(s.text)}</span>` };
}

const SEND_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V5M7.5 9.5 12 5l4.5 4.5M5 19h14"/></svg>';
/**
 * The end of a row: where its eCW note stands, and the button that sends it. It is in the row itself, in sight,
 * and not folded under it. Empty for a row whose note cannot be sent from here.
 */
function sendCell(row, sendable) {
  if (!sendable) return `<td class="f-ecw no-print" data-phase="${LOG_STEPS.length}"></td>`;
  const note = noteSection(row.log, row.log?.visitType || row.ivName || '');
  return `<td class="f-ecw ecw no-print" data-label="eCW note" data-phase="${LOG_STEPS.length}" data-ecw><span class="ecw-badge" aria-hidden="true">eCW</span><div class="ecw-state" role="status">${note.html}</div>
<button type="button" class="ecw-go send" data-send${note.canSend ? '' : ' hidden'} aria-label="${esc(`Send to eCW: the note of ${row.patientName}`)}">${SEND_ICON}Send to eCW</button><ul class="ecw-problems reason red" hidden></ul></td>`;
}

/** Mast cell IVs, by the names the schedule and the staff use for them: their own medicines show without being asked for. */
const isMastCell = (name) => /\bmast|\bmcas\b/i.test(String(name ?? ''));

/** What the eCW note asks for beyond the sheet's columns, folded under the patient's row. */
function noteDetails(row, columns, staff) {
  const panels = Map.groupBy(LOG_FIELDS.filter((f) => f.panel), (f) => f.panel);
  const html = [...panels].map(([name, fields]) => {
    const boxes = `<div class="flds">${fields.map((f) => `<div class="fld${f.toggle ? ' tog' : ''}" data-ask="${esc(ASK[f.key] ?? f.label)}" data-phase="${stepOf(f.key)}">${f.toggle ? '' : `<span>${esc(f.label)}${f.note ? ` <i>${esc(f.note)}</i>` : ''}</span>`}${logInput(row, f, `${name}: ${f.label}`, staff)}</div>`).join('')}</div>`;
    if (name !== 'Mast cell IV') return `<section class="${PANEL_CLASS[name]}"><h4>${esc(name)}</h4>${boxes}</section>`;
    const open = isMastCell(row.log.visitType) || fields.some((f) => row.log[f.key]);
    return `<details class="${PANEL_CLASS[name]}" data-mast${open ? ' open' : ''}><summary>${esc(name)} medicines</summary>${boxes}</details>`;
  }).join('');
  const head = `<div class="panel-head"><strong>${displayName(row.patientName)}</strong><span class="muted">Note details: asked only when it applies. Each box saves by itself.</span>
<button type="button" class="link small" data-noshow="1" title="The visit did not take place: it leaves the list, and can be put back.">No-show or cancelled</button><button type="button" class="link small" data-close>Close</button></div>`;
  return `<tr class="more no-print" id="more-${esc(row.id)}" data-of="${esc(row.id)}" hidden><td colspan="${columns}"><div class="panel">${head}${html}</div></td></tr>`;
}

/** How a visit stands, in a word or two, from how far its steps are and whether its note is in eCW. */
export function visitState(log) {
  const states = stepStates(log);
  if (noteState(log?.ecwNote).kind === 'sent') return { states, text: 'Note in eCW', cls: 'sent' };
  if (states.every((x) => !x)) return { states, text: 'Not started', cls: '' };
  return LOG_STEPS.every((st, i) => !st.need.length || states[i] === 'done') ? { states, text: 'Finished', cls: 'fin' } : { states, text: 'In progress', cls: 'going' };
}

/**
 * The day as the nurse works it: each patient a card that says how far the visit is, under its IV column. A card
 * opens that patient alone, one step on screen at a time. (The whole sheet is one press away, and is what prints.)
 */
function visitList(here, away, lights) {
  const card = (r) => {
    const light = lights[here.indexOf(r)];
    const v = visitState(r.log);
    return `<button type="button" class="visit${light.level ? ` is-${light.level}` : ''}" data-visit="${esc(r.id)}">
<span class="vtime">${fmtTime(r.time)}</span><span class="vname">${displayName(r.patientName)}</span>
<span class="viv"><b>${esc(r.log.visitType)}</b><span class="vrx">${lightDot(light.level)}<span>${esc(light.short)}</span></span></span>
<span class="vsteps">${LOG_STEPS.map((st, k) => `<i class="${v.states[k]}">${esc(st.short)}</i>`).join('')}</span>
<span class="tag vstate ${v.cls}">${v.text}</span><span class="vgo" aria-hidden="true">Open ›</span></button>`;
  };
  const groups = Map.groupBy(here, (r) => (r.offSchedule ? 'No longer on the schedule' : `IV ${r.column}`));
  const gone = away.length ? `<div class="vaway"><h3>No-show or cancelled</h3>${away.map((r) => `<div class="gone" data-gone="${esc(r.id)}"><strong>${displayName(r.patientName)}</strong> <span class="muted">${fmtTime(r.time)} · ${esc(r.log.visitType || r.ivName)}</span> <button type="button" class="link small" data-noshow="0">Put back</button></div>`).join('')}</div>` : '';
  // The same columns and cards as the Daily schedule.
  return `<div class="visits no-print" id="log-visits"><p class="vhint muted">Press a patient to begin or to carry on. Each visit goes step by step: vital signs, IV start, what was given, glutathione, final pull, then a review.</p><div class="cols">${[...groups].map(([name, list]) => `<section class="card col vcol"><h3>${name} <span class="muted small">(${list.length})</span></h3>${list.map(card).join('\n')}</section>`).join('')}</div>${gone}</div>`;
}

export function logPage({ date, today, rows, prescriptions = [], staff = [], allIvs = [], noteSettings, errors, draft }) {
  const rest = LOG_FIELDS.filter((f) => !f.iv && !f.panel && !f.within);
  const groups = [];
  for (const f of rest) {
    if (f.group && groups.at(-1)?.name === f.group) groups.at(-1).span++;
    else groups.push({ name: f.group, span: 1 });
  }
  const starts = new Set(rest.filter((f, i) => i === 0 || !f.group || f.group !== rest[i - 1].group).map((f) => f.key));
  // A visit marked as a no-show or cancelled is out of the way, at the end, where it can be put back.
  const here = rows.filter((r) => !r.noShow);
  const away = rows.filter((r) => r.noShow);
  const lights = here.map((r) => validIv(r, prescriptions));
  // Whose note can be sent to eCW from here. The column for it is there only when some row can.
  const sendable = here.map((r) => !r.offSchedule && mayWrite(r.patientName, noteSettings ?? {}));
  const sends = sendable.some(Boolean);
  const width = 5 + rest.length + (sends ? 1 : 0);
  let column = null;
  const body = here.map((r, i) => {
    const section = r.offSchedule ? 'No longer on the schedule' : `IV ${r.column}`;
    const head = section === column ? '' : `${column === null ? '' : '</tbody>'}<tbody${r.offSchedule ? '' : ' class="iv"'}><tr class="sec"><th colspan="${width}"><span>${section}</span></th></tr>`;
    column = section;
    return `${head}<tr data-row="${esc(r.id)}"${lights[i].level ? ` class="is-${lights[i].level}"` : ''}>
<td class="n">${i + 1}</td><td class="patient"><button type="button" class="pt" data-open title="Open this patient alone, to fill in box by box">${displayName(r.patientName)}</button><button type="button" class="more-btn no-print" data-more aria-expanded="false" aria-controls="more-${esc(r.id)}">Note details<span></span></button></td><td class="num" data-label="Appt time">${fmtTime(r.time)}</td>
${visitTypeCell(r, date, prescriptions, allIvs)}<td class="valid" data-label="Valid IV?" data-ask="Valid prescription?" data-phase="0">${lights[i].html}</td>${rest.map((f) => logCell(r, f, starts.has(f.key), staff)).join('')}${sends ? sendCell(r, sendable[i]) : ''}</tr>${noteDetails(r, width, staff)}`;
  }).join('\n');
  const gone = away.length ? `${column === null ? '' : '</tbody>'}<tbody class="away no-print"><tr class="sec"><th colspan="${width}"><span>No-show or cancelled</span></th></tr>${away.map((r) => `<tr data-gone="${esc(r.id)}">
<td class="n"></td><td class="patient">${displayName(r.patientName)}</td><td class="num">${fmtTime(r.time)}</td><td colspan="${width - 3}"><span class="muted">${esc(r.log.visitType || r.ivName)} · marked ${fmtDate(todayPT(new Date(r.noShow.at)))} by ${esc(String(r.noShow.by ?? '').split('@')[0])}</span> <button type="button" class="link small" data-noshow="0">Put back</button></td></tr>`).join('\n')}` : '';
  return `<div class="bar no-print">
  <h2>${esc(fmtLongDate(date))}${date === today ? ' <span class="muted small">Today</span>' : ''}</h2>
  <span class="grow"></span>
  ${rows.length ? `<span class="seg no-print" id="log-view" role="group" aria-label="How the day is shown"><button type="button" data-view="steps" aria-pressed="true">Step by step</button><button type="button" data-view="sheet" aria-pressed="false">Whole sheet</button></span>` : ''}
  <span id="log-people" class="people no-print" aria-label="Who else has this day open"></span>
  <button type="button" id="log-undo" class="no-print" hidden>Undo</button>
  <span id="log-status" class="small muted no-print" role="status">Saves as you type</span>
  ${dateNav('/log', date, today)}
</div>
${rows.length ? `${visitList(here, away, lights)}<div class="card scroll logwrap"><table class="log" data-date="${esc(date)}" data-steps="${esc(JSON.stringify(LOG_STEPS.map((st) => ({ name: st.name, title: st.title, lead: st.lead, icon: st.icon, go: st.go, need: st.need.length > 0 }))))}">
<colgroup><col class="c-n"><col class="c-patient"><col class="c-time"><col class="c-visitType"><col class="c-valid">${rest.map((f) => `<col class="c-${f.key}">`).join('')}</colgroup>
<thead><tr><th colspan="5"><span class="log-date">${esc(fmtLongDate(date))}</span></th>${groups.map((g) => `<th colspan="${g.span}" class="start ${GROUP_CLASS[g.name] ?? ''}">${esc(g.name).replace('/', '/<wbr>')}</th>`).join('')}${sends ? '<th class="start g-ecw no-print">eCW</th>' : ''}</tr>
<tr><th></th><th>Patient Name</th><th>Appt Time</th><th>Visit Type</th><th>Valid IV?</th>${rest.map((f) => `<th class="${GROUP_CLASS[f.group] ?? ''}${starts.has(f.key) ? ' start' : ''}"${f.title ? ` title="${esc(f.title)}"` : ''}>${esc(f.label)}</th>`).join('')}${sends ? '<th class="start g-ecw no-print">Note</th>' : ''}</tr></thead>
${body}${gone}</tbody></table></div>` : '<div class="card empty">No appointments on this day.</div>'}
<p class="small muted no-print">Patients come from the eCW schedule. What you type here is saved in IV Schedule; it goes to eCW only when someone presses “Send to eCW”.</p>
${addAppointment({ date, prescriptions, errors, draft, from: 'log' })}`;
}

export const simplePage = (title, html) => layout({ title, body: `<div class="card pad">${html}</div>` });
