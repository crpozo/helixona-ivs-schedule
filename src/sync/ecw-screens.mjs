// The eCW-specific steps: where to click and what to read.
//
// Written from two descriptions of the eCW web (V12) screens (2026-12-21, and a point-by-point
// check on 2026-12-22). Everything below "login" follows them; it has been exercised against a stand-in page
// (test/fixtures/ecw-mock.html). `login` follows the practice's existing eCW bots.
//
// Ground rules, because this drives a live medical record:
//   - read only: never type into or click anything that edits (Room field, patient-name links,
//     calendar appointments, "View Orders" - opening that window makes eCW save by itself);
//   - never log URLs (eCW puts patient details in some of them) or anything read from a screen.
import { addDays, isNonInfusion } from '../shared/logic.mjs';
import { fmtDate } from '../shared/logic.mjs';
import { EcwError } from './ecw.mjs';
import { copyVisibleNote, pdfMaker } from './note-pdf.mjs';
import {
  isAdministeredStatus, isCancelledStatus, isGivenStatus, isIvResource, nameMatch, parseIvNote, stableId, time12To24, usDateToIso,
} from './ecw-parse.mjs';

export const SCREENS_MAPPED = true;

const IV_RESOURCES = [{ label: 'IV-1', column: 1 }, { label: 'IV-2', column: 2 }, { label: 'IV - 3', column: 3 }];
const squash = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();

// Column positions (0-based) in the two eCW tables.
const OV = { visitType: 6, time: 7, patient: 8, status: 14 };
const ENC = { date: 4, type: 7, status: 11, resource: 14 };

const settle = async (page) => {
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(500);
};

// eCW keeps talking to its server in the background, so "network idle" never comes. Instead, wait
// for the specific answer a click asks for, then until the text on screen stops changing.
let answerMs = 20_000;
const answer = (page, part) =>
  page.waitForResponse((r) => r.url().includes(part), { timeout: answerMs }).then((r) => r.finished()).catch(() => {});

async function steady(page, selector, minMs = 1200, maxMs = 12_000) {
  await page.waitForTimeout(minMs);
  const read = () => page.locator(selector).first().innerText().catch(() => '');
  const until = Date.now() + maxMs;
  let before = await read();
  while (Date.now() < until) {
    await page.waitForTimeout(400);
    const now = await read();
    if (now === before) return;
    before = now;
  }
}

const TURNSTILE = '[name="cf-turnstile-response"]';

/** The frame that holds `selector` (eCW sometimes puts the sign-in form in a frame), else the page. */
async function frameWith(page, selector, timeout = 30_000) {
  const until = Date.now() + timeout;
  for (;;) {
    for (const f of page.frames()) {
      if (await f.locator(selector).first().isVisible().catch(() => false)) return f;
    }
    if (Date.now() > until) return null;
    await page.waitForTimeout(500);
  }
}

/** eCW's sign-in has a Cloudflare check that fills in a token by itself in an ordinary browser. */
async function waitForCloudflareCheck(frame, timeout = 45_000) {
  if (!(await frame.locator(TURNSTILE).count())) return true; // no check on this page
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await frame.locator(TURNSTILE).first().inputValue().catch(() => '')) return true;
    await frame.waitForTimeout(1000);
  }
  return false;
}

async function typePassword(frame, username, password) {
  await frame.locator('#passwordField, input[type="password"]').first().fill(password);
  // The form posts these hidden copies, as the page's own script would fill them.
  await frame.evaluate(([u, p]) => {
    const user = document.querySelector('#doctorIDVal');
    const pass = document.querySelector('#password');
    if (user && u) user.value = u;
    if (pass) pass.value = p;
  }, [username, password]);
}

/**
 * Sign in with the saved eCW login. Same steps as the practice's existing eCW bots
 * (helixona-billing): user name -> Next -> password -> Log In, then the "verify your security
 * image" re-entry and the plug-in notice if they appear. Not yet seen working from this job.
 */
export async function login(page, { url, username, password }) {
  const fail = (why) => { throw new EcwError(`Could not sign in to eCW: ${why}`); };
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await settle(page);

  let form = await frameWith(page, '#doctorID');
  if (!form) fail('the sign-in page did not show the user name field.');
  await form.locator('#doctorID').fill(username);
  await form.locator('#nextStep, input[type="submit"]').first().click();

  form = await frameWith(page, '#passwordField, input[type="password"]');
  if (!form) fail('the password step did not appear after the user name.');
  await typePassword(form, username, password);
  if (!(await waitForCloudflareCheck(form))) {
    fail('eCW\'s Cloudflare check (“verify you are human”) did not clear for the automated browser.');
  }
  await form.locator('#Login, input[value="Log In"], input[type="submit"], button:has-text("Log In")').first().click();
  await page.waitForTimeout(3000);
  await settle(page);

  // "Verify your security image": eCW asks for the password once more.
  if (/error=24|getPwdPage/.test(page.url())) {
    const again = await frameWith(page, '#passwordField, input[type="password"]', 15_000);
    if (again) {
      await typePassword(again, '', password);
      if (!(await waitForCloudflareCheck(again))) fail('eCW\'s Cloudflare check did not clear on the security-image step.');
      await again.locator('#Login, input[type="submit"], button:has-text("Log In"), button:has-text("Continue"), input[value="Log In"]').first().click();
      await page.waitForTimeout(3000);
      await settle(page);
    }
  }
  // "V12 plug-in" notice.
  for (const f of page.frames()) {
    const ignore = f.getByText('Ignore and continue', { exact: true });
    if (await ignore.first().isVisible().catch(() => false)) await ignore.first().click().catch(() => {});
  }
  // "Building your user experience" takes 20-25 seconds before the main menu appears.
  try {
    await page.locator('#jellybean-panelLink4').waitFor({ timeout: 120_000 });
  } catch {
    const code = /[?&]error=(\d+)/.exec(page.url())?.[1];
    fail(code ? `eCW returned to the sign-in page (eCW error ${code}).` : 'the eCW home screen did not load after signing in.');
  }
}

async function openOfficeVisits(page) {
  await page.locator('#jellybean-panelLink4').click();
  await page.locator('#leftnavApp a.cursor').filter({ hasText: /^\s*Practice\s*$/ }).first().click();
  await page.locator('#OFFICE_VISITS_PRACTICE').click();
  await page.locator('#resourceTab a').first().click();
  await page.locator('#this-tableOV').waitFor();
  await settle(page);
}

async function showResource(page, label, today) {
  const select = page.locator('#officeVisitsSel3');
  const options = await select.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent })));
  const option = options.find((o) => squash(o.text) === squash(label));
  if (!option) throw new Error(`eCW resource list has no "${label}"`);
  await select.selectOption(option.value);
  await page.locator('#officeVisitsBtn6').click();
  await steady(page, '#officeVisitListWrapper');
  const shown = usDateToIso(await page.locator('#officeVisitsIpt3').inputValue().catch(() => ''));
  if (shown && shown !== today) throw new Error('eCW Office Visits is not showing today\'s date');
}

const readRows = (page, selector) =>
  page.locator(selector).evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.innerText.trim())));

async function closePatientWindows(page) {
  for (const sel of [
    '#encounterPreviewApp button.close',
    '[id^="patientEncounter"] #Encounter-lookupBtn1',
    '#patient-hubBtn1',
  ]) {
    const btn = page.locator(sel).first();
    if (await btn.isVisible().catch(() => false)) await btn.click().catch(() => {});
    await page.waitForTimeout(300);
  }
  return !(await page.locator('#phub_dialog').isVisible().catch(() => false));
}

const ENC_ROWS = '#enc-modal .encounter-table-container tr'; // NOT tr.fontcss: that class is only on today's and future visits
// Recent notes often lack the prescription dates, so look further back for the IV the patient is
// here for today, and spend less time on their other IVs.
const MAX_NOTES_TODAYS_IV = 8;
const MAX_NOTES_OTHER_IV = 2;
// IVs the patient is not here for today and has not had for this long are skipped: prescriptions
// run about 140 days, so theirs has expired, and reading them all does not fit in the time limit.
const RECENT_DAYS = 180;

/** Opens Hub -> Encounters for a row of Office Visits. Returns its rows, newest first. */
async function openEncounters(page, rowIndex, at) {
  at('hub');
  const row = page.locator('#this-tableOV tbody tr').nth(rowIndex);
  await row.locator('td').nth(OV.visitType).click(); // a plain cell: selects the row without opening anything
  await page.locator('#officeVisitsBtnPH1').click(); // "Hub" (button.hub-btn also exists but is hidden)
  await page.locator('#phub_dialog').waitFor();
  at('encounters');
  const listed = answer(page, 'getPtEncounters');
  await page.locator('#patient-hubLinkEncounters').click();
  await listed;
  await page.locator(`${ENC_ROWS} td`).first().waitFor();
  await steady(page, '#enc-modal .encounter-table-container');
  // First page: the 200 most recent visits. Data rows have 20 cells.
  return page.locator(ENC_ROWS).evaluateAll((trs) =>
    trs.map((tr) => [...tr.children].filter((c) => c.tagName === 'TD').map((td) => td.innerText.trim())));
}

/** Opens one visit's note with "View", hands its element to `use`, and closes it again. */
async function withNote(page, dom, use) {
  const box = page.locator(ENC_ROWS).nth(dom).locator('td').first().locator('input');
  await box.click();
  const loaded = answer(page, 'printChartOptions');
  await page.locator('#enc-modal #Encounter-lookupBtn5').click(); // "View" (never "View Orders")
  await loaded;
  const content = page.locator('#encounterPreviewContent');
  await content.waitFor();
  await steady(page, '#encounterPreviewContent', 600);
  const result = await use(content);
  await page.locator('#encounterPreviewApp button.close').first().click();
  await content.waitFor({ state: 'hidden' }).catch(() => {});
  await box.click(); // untick, so the next "View" opens only the next visit
  return result;
}

/** Reads a patient's IV prescriptions, starting from their row of Office Visits. */
async function readPatientPrescriptions(page, rowIndex, patientName, today, todaysIvs, at, problem, savePdf) {
  const rows = await openEncounters(page, rowIndex, at);
  const byIv = new Map();
  rows.forEach((cells, dom) => {
    if (cells.length !== 20) return;
    const type = cells[ENC.type];
    const status = cells[ENC.status];
    const date = usDateToIso(cells[ENC.date]);
    if (!isIvResource(cells[ENC.resource]) || !type || isNonInfusion(type) || isCancelledStatus(status)) return;
    // A visit where the IV was given, or a past visit left in an arrival status (some whole days
    // were never closed out, and their notes still carry the prescription).
    const past = date && date < today && !/^PEN$/i.test(status);
    if (!isAdministeredStatus(status) && !past) return;
    const key = squash(type);
    if (!byIv.has(key)) byIv.set(key, []);
    byIv.get(key).push({ dom, type, date, administered: isAdministeredStatus(status) });
  });

  const viewNote = (dom) => withNote(page, dom, async (content) => {
    const note = parseIvNote(await content.innerText());
    const html = note && savePdf ? await content.evaluate(copyVisibleNote).catch(() => '') : '';
    const match = note ? nameMatch(patientName, note.patient) : 'same';
    if (match !== 'same') { at(`wrong-patient:${match}`); throw new Error('note is not for this patient'); }
    return note && { ...note, html };
  });

  at('notes');
  const found = [];
  const isToday = (key) => todaysIvs.includes(key);
  for (const key of todaysIvs) if (!byIv.has(key)) problem('todays-iv:never-given-before');
  const wanted = [...byIv].filter(([key, visits]) => isToday(key) || visits[0].date >= addDays(today, -RECENT_DAYS));
  for (const [key, visits] of wanted) {
    // The newest note that has prescription dates gives the prescription. The treatment number is
    // typed by hand and often missing, so take it from the newest note of that same prescription
    // that has one, and remember that note's date. Nothing is calculated.
    let rx = null;
    let number = null;
    const sources = []; // the notes this prescription was read from
    for (const visit of visits.slice(0, isToday(key) ? MAX_NOTES_TODAYS_IV : MAX_NOTES_OTHER_IV)) {
      const note = await viewNote(visit.dom);
      if (!note) continue;
      if (!rx) { rx = { ...note, type: visit.type, date: visit.date }; sources.push({ html: note.html, date: visit.date }); }
      if (note.used !== null && note.prescribedDate === rx.prescribedDate) {
        number = { used: note.used, quantity: note.quantity, asOf: visit.date };
        if (visit.date !== rx.date) sources.push({ html: note.html, date: visit.date });
        break;
      }
    }
    if (!rx) { if (isToday(key)) problem('todays-iv:notes-have-no-rx-dates'); continue; }
    const ecwId = stableId(rx.accountNumber || patientName, rx.type, rx.prescribedDate);
    const notes = [];
    for (const { html, date } of savePdf ? sources : []) {
      try {
        if (!html) throw new Error('empty');
        notes.push({ key: await savePdf(ecwId, html, date), date });
      } catch { problem('pdf-not-saved'); } // the prescription itself is still good
    }
    found.push({
      ecwId, notes,
      patientName,
      ivName: rx.type, // the visit type, so it matches the name on the schedule
      prescribedDate: rx.prescribedDate, expDate: rx.expDate, prescriber: rx.prescriber,
      used: number?.used ?? 0, quantity: number?.quantity ?? rx.quantity ?? 0,
      usedUnknown: !number, usedAsOf: number?.asOf ?? '',
      // A cross-check only, shown when the notes carry no number: visits of this IV that were
      // given since the prescription started (within the 200 most recent encounters).
      visitCount: visits.filter((v) => v.administered && v.date >= rx.prescribedDate).length,
    });
  }
  return found;
}

/**
 * Today's appointments on IV-1 / IV-2 / IV - 3, plus the current IV prescriptions of every
 * patient on that list. `budgetMs` leaves room to finish inside the job's 15-minute limit.
 * `only`: one IV column (1-3), so three runs can share the day; by default all of them.
 * `saveNote(key, pdf)`: where to keep PDF copies of the notes the prescriptions were read from.
 * Each appointment carries `rxRead`: whether that patient's prescriptions could be read, so the
 * site never presents "could not read" as "has no prescription".
 */
export async function readAll(page, today, { budgetMs = 11.5 * 60_000, answerTimeoutMs = 20_000, only, saveNote } = {}) {
  answerMs = answerTimeoutMs;
  const started = Date.now();
  const appointments = [];
  const prescriptions = [];
  const outcome = new Map(); // patient -> read successfully?
  const problems = {}; // step name -> count; step names only, never anything from the screen
  const problem = (step) => { problems[step] = (problems[step] || 0) + 1; };
  const seenIds = new Map();

  await openOfficeVisits(page);
  // The whole day's schedule first: it is quick, and the sheet needs it even if time runs out.
  for (const { label, column } of IV_RESOURCES) {
    await showResource(page, label, today);
    for (const cells of await readRows(page, '#this-tableOV tbody tr')) {
      if (cells.length <= OV.status || !cells[OV.patient] || !time12To24(cells[OV.time])) continue;
      if (isCancelledStatus(cells[OV.status])) continue;
      // The same patient can have two visits at the same time in the same column.
      const base = stableId(today, label, cells[OV.time], cells[OV.patient], cells[OV.visitType]);
      const n = (seenIds.get(base) || 0) + 1;
      seenIds.set(base, n);
      appointments.push({
        ecwId: n > 1 ? `${base}-${n}` : base,
        date: today, time: time12To24(cells[OV.time]), column, patientName: cells[OV.patient],
        ivName: cells[OV.visitType],
        status: isGivenStatus(cells[OV.status]) ? 'given' : 'scheduled',
      });
    }
  }

  const pdf = saveNote ? await pdfMaker(page.context().browser()) : null;
  const savePdf = pdf && (async (ecwId, html, date) => {
    const key = `notes/${ecwId}/${date}.pdf`;
    await saveNote(key, await pdf.make(html, { visitDate: fmtDate(date), capturedAt: fmtDate(today) }));
    return key;
  });
  const mine = appointments.filter((a) => !only || a.column === only);

  for (const appt of mine) {
    const { patientName } = appt;
    if (isNonInfusion(appt.ivName) || outcome.has(squash(patientName))) continue;
    outcome.set(squash(patientName), false);
    if (Date.now() - started > budgetMs) { problem('out-of-time'); continue; }
    const { label } = IV_RESOURCES.find((x) => x.column === appt.column);
    let step = 'schedule-row';
    try {
      // "Filter" clears every selected row; eCW refuses the Hub unless exactly one is selected.
      await showResource(page, label, today);
      const rows = await readRows(page, '#this-tableOV tbody tr');
      const at = rows.findIndex((c) => c[OV.patient] === patientName && time12To24(c[OV.time]) === appt.time);
      if (at < 0) throw new Error('row moved');
      const todaysIvs = [...new Set(appointments
        .filter((a) => a.patientName === patientName && !isNonInfusion(a.ivName)).map((a) => squash(a.ivName)))];
      const found = await readPatientPrescriptions(page, at, patientName, today, todaysIvs, (s) => { step = s; }, problem, savePdf);
      prescriptions.push(...found);
      outcome.set(squash(patientName), true);
      if (!found.length) problem('read-but-no-prescription');
    } catch {
      problem(step); // the error itself is not logged: its text could contain what was on screen
    }
    if (!(await closePatientWindows(page))) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#jellybean-panelLink4').waitFor({ timeout: 120_000 });
      await openOfficeVisits(page);
    }
  }
  await pdf?.close();
  for (const a of mine) a.rxRead = outcome.get(squash(a.patientName)) ?? null;
  return {
    prescriptions, appointments: mine, problems, covered: { date: today, columns: only ? [only] : IV_RESOURCES.map((x) => x.column) },
    unreadPatients: [...outcome.values()].filter((ok) => !ok).length,
  };
}

/**
 * For working out how a kind of note is written: the masked lines around IV prescriptions in recent
 * non-IV notes (follow-ups). Only a fixed list of prescription words survives; every other word
 * becomes "x" and every digit "9", so what is returned carries no patient information.
 */
export async function probeFollowUps(page, today, { column = 3, daysBack = 0, patients = 6 } = {}) {
  const KEEP = new Set(`iv ivs rx rxs ivrx start end date dates exp expires expiration expired valid through thru to from until total frequency duration per week weeks weekly month months day days
    x times time mito boost mini mb flow megac core rest ess amino eboo chelation migraine mastc treatment treatments plan prescription prescribed updated update renew renewed renewal new order orders ordered
    ordering provider infusion infusions therapy for continue the and of on is at no not notes note assessment procedures current medications started stop`.split(/\s+/));
  const mask = (t) => t.replace(/\p{L}+/gu, (w) => (KEEP.has(w.toLowerCase()) ? w : 'x')).replace(/\p{N}/gu, '9').replace(/(\bx\b[ ,.]*){3,}/g, 'x… ').slice(0, 260);
  await openOfficeVisits(page);
  for (let i = 0; i < daysBack; i++) {
    await page.locator('#officeVisitsLink9').locator('i, img, span').first().click();
    await steady(page, '#officeVisitListWrapper');
  }
  const day = addDays(today, -daysBack);
  const { label } = IV_RESOURCES.find((r) => r.column === column);
  const out = [];
  await showResource(page, label, day);
  const seen = new Set();
  const list = (await readRows(page, '#this-tableOV tbody tr')).filter((c) => c.length > OV.status && c[OV.patient]);
  for (const cells of list) {
    if (seen.has(cells[OV.patient]) || seen.size >= patients) continue;
    seen.add(cells[OV.patient]);
    try {
      await showResource(page, label, day);
      const at = (await readRows(page, '#this-tableOV tbody tr')).findIndex((c) => c[OV.patient] === cells[OV.patient]);
      const rows = await openEncounters(page, at, () => {});
      const visits = rows.map((c, dom) => ({ c, dom })).filter(({ c }) => c.length === 20 && !isIvResource(c[ENC.resource])
        && usDateToIso(c[ENC.date]) <= today && usDateToIso(c[ENC.date]) >= addDays(today, -150) && !isCancelledStatus(c[ENC.status]));
      const byType = {};
      for (const { c } of visits) byType[`${c[ENC.type]} [${c[ENC.status]}]`] = (byType[`${c[ENC.type]} [${c[ENC.status]}]`] || 0) + 1;
      const notes = [];
      for (const { c, dom } of visits.filter((v) => !/web|tel|draw|lab/i.test(v.c[ENC.type])).slice(0, 3)) {
        const lines = await withNote(page, dom, async (content) => (await content.innerText()).split('\n').map((l) => l.trim()).filter(Boolean));
        const hit = lines.map((l, i) => (/\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(l) && /\b(iv|rx|ivrx|mito|flow|mega|boost|infusion|mini)/i.test(l) ? i : -1)).filter((i) => i >= 0);
        const keep = [...new Set(hit.flatMap((i) => [i - 1, i, i + 1]))].filter((i) => lines[i]).slice(0, 36);
        notes.push({ type: c[ENC.type], daysAgo: Math.round((Date.parse(today) - Date.parse(usDateToIso(c[ENC.date]))) / 86400e3), lines: lines.length, near: keep.map((i) => (hit.includes(i) ? '>' : ' ') + mask(lines[i])) });
      }
      out.push({ byType, notes });
    } catch (e) { out.push({ failed: e.name }); }
    if (!(await closePatientWindows(page))) break;
  }
  return out;
}
