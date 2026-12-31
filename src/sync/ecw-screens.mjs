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
import { addDays, canonIv, isNonInfusion, norm, sameIv, sameLine, titrateOf } from '../shared/logic.mjs';
import { fmtDate } from '../shared/logic.mjs';
import { EcwError, scrubbed } from './ecw.mjs';
import { isTestChart } from '../shared/ecw-note.mjs';
import { copyVisibleNote, orderHtml, pdfMaker } from './note-pdf.mjs';
import {
  alertsHeader, hasOrderText, isAdministeredStatus, isCancelledStatus, isGivenStatus, isIvResource, isIvReason, isPhoneVisit, isProviderVisit, ivsNamedIn, listedIvs, nameMatch, nameOrder, noteMatch, noteHeader, parseIvAlerts, parseIvNote, parseIvOrders,
  PARSER_VERSION, providerAnswered, stableId, UNNAMED_IV, time12To24, usDateToIso,
} from './ecw-parse.mjs';

export const SCREENS_MAPPED = true;

const IV_RESOURCES = [{ label: 'IV-1', column: 1 }, { label: 'IV-2', column: 2 }, { label: 'IV - 3', column: 3 }];
const squash = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();

// Column positions (0-based) in the two eCW tables.
const OV = { visitType: 6, time: 7, patient: 8, status: 14 };
const ENC = { date: 4, type: 7, status: 11, provider: 12, resource: 14 };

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
    await page.waitForTimeout(Math.min(400, answerMs * 4));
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
  const field = frame.locator('#passwordField, input[type="password"]').first();
  // eCW keeps the field locked for a moment, and now and then for good.
  for (let i = 0; !(await field.isEnabled()); i++) {
    if (i >= 40) throw new EcwError('Could not sign in to eCW: the password field stayed locked.');
    await frame.waitForTimeout(1000);
  }
  try { await field.fill(password); } catch { throw new EcwError('Could not sign in to eCW: the password could not be entered.'); } // the browser's own message quotes it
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
export async function login(page, credentials) {
  try { return await signIn(page, credentials); } catch (err) {
    if (!/password field stayed locked/.test(err.message)) throw err;
    return signIn(page, credentials); // from the start, once
  }
}

async function signIn(page, { url, username, password }) {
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

async function previousDay(page) {
  await page.locator('#officeVisitsLink9').locator('i, img, span').first().click(); // the icon, not the link
  await steady(page, '#officeVisitListWrapper');
}

/**
 * Goes straight to a day far back, instead of one "previous day" at a time (a day a year back is 365 of
 * those, each a list to load). eCW's date box cannot be typed in: it opens a calendar. The day after the
 * wanted one is chosen there (year, month, day), and the last step is eCW's own "previous day". If the
 * box then shows the wanted day, eCW really was on the day chosen: its own step moved from there.
 * Says whether it got there; if not, the list is on an unknown day.
 */
async function jumpToDay(page, day) {
  try {
    const box = page.locator('#officeVisitsIpt3');
    const [y, m, d] = addDays(day, 1).split('-').map(Number);
    await box.click({ timeout: 5000 });
    const calendar = page.locator('#ui-datepicker-div');
    await calendar.waitFor({ timeout: 5000 });
    // By value, never by what the list shows. The calendar is drawn again after each choice.
    await calendar.locator('select.ui-datepicker-year').selectOption({ value: String(y) }, { timeout: 5000 });
    await calendar.locator('select.ui-datepicker-month').selectOption({ value: String(m - 1) }, { timeout: 5000 });
    await calendar.locator(`td[data-handler="selectDay"][data-month="${m - 1}"][data-year="${y}"] a`).filter({ hasText: new RegExp(`^${d}$`) }).first().click({ timeout: 5000 });
    await steady(page, '#officeVisitListWrapper');
    await previousDay(page);
    return usDateToIso(await box.inputValue()) === day;
  } catch { return false; }
}
const JUMP_FROM_DAYS = 5; // nearer days are as quick one at a time
const MAX_DAYS_ONE_BY_ONE = 120;

const readRows = (page, selector) =>
  page.locator(selector).evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.innerText.trim())));

const ALERTS = '#global-alert-config'; // the Global Alerts window
const ALERTS_CANCEL = '#billingGlobalDetailsBtn13';

/**
 * A notice eCW has left on top of the screen ("Please select one Encounter"...). While it is there nothing under
 * it can be clicked. One with a single button, "OK" or "Close", is closed with it: that is all such a button does.
 * One that asks something (two buttons or more) is never answered: the caller reloads the page instead.
 */
async function dismissNotices(page) {
  for (let i = 0; i < 3; i++) {
    const box = page.locator('.bootbox.modal.in:visible').last();
    if (!(await box.count().catch(() => 0))) return;
    const buttons = box.locator('.modal-footer button:visible');
    if (await buttons.count() !== 1 || !/^\s*(ok|close)\s*$/i.test(await buttons.first().innerText().catch(() => ''))) return;
    await buttons.first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
}
const noticeOpen = (page) => page.locator(`${ALERTS}:visible, .bootbox.modal.in:visible`).count().then((n) => n > 0, () => false);

async function closeAlerts(page) {
  const cancel = page.locator(`${ALERTS} ${ALERTS_CANCEL}`);
  if (await cancel.isVisible().catch(() => false)) await cancel.click();
  await page.locator(ALERTS).waitFor({ state: 'hidden', timeout: 10_000 });
}

/**
 * The patient's Global Alerts: "Global Alert" on the visits screen, with the patient's row selected. Staff keep
 * the current IV prescription there ("IV Rx", the IV and its dates). The window is also where alerts are added and
 * taken away, so only "Cancel" is ever pressed in it: never "OK" (it saves), never the practice's list at its left
 * (a click there adds that alert to the patient), never the pencils, the bins or "New".
 * `read` is false when the window is for someone else or could not be read: the rest of the chart is still read.
 * `selected`: the row is left selected, so the Hub opens for it without another click.
 */
async function readGlobalAlerts(page, rowIndex, patientName, at, problem) {
  at('alerts');
  try {
    await page.locator('#this-tableOV tbody tr').nth(rowIndex).locator('td').nth(OV.visitType).click();
    const listed = answer(page, 'getGlobalAlertDetail');
    await page.locator('#officeVisitsLink39').click(); // "Global Alert"
    const table = page.locator(`${ALERTS} #billingGlobalDetailsTbl2`);
    await table.waitFor({ timeout: Math.min(15_000, Math.max(2_000, answerMs * 3)) });
    await listed;
    await steady(page, `${ALERTS} #billingGlobalDetailsTbl2`, 300, 4000);
    // The patient is in a part of its own inside the heading: the heading's words run straight into the surname.
    const heading = await page.locator(`${ALERTS} .modal-title span`).first().innerText();
    const { heads, rows } = await table.evaluate((t) => ({
      heads: [...t.querySelectorAll('thead th')].map((th) => th.innerText.trim()),
      rows: [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.innerText.trim())),
    }));
    await closeAlerts(page);
    const who = alertsHeader(heading);
    if (!who.patient || nameMatch(patientName, who.patient) !== 'same') {
      problem('alerts:patient-not-confirmed');
      return { read: false, selected: true, alerts: [], accountNumber: '' };
    }
    const column = (re, usual) => { const i = heads.findIndex((h) => re.test(h)); return i >= 0 ? i : usual; };
    const [name, notes, expiry] = [column(/^(alert\s*)?name$/i, 3), column(/^notes?$/i, 4), column(/expir/i, 5)];
    return { read: true, selected: true, accountNumber: who.accountNumber, alerts: rows.map((c) => ({ name: c[name] ?? '', notes: c[notes] ?? '', expiry: c[expiry] ?? '' })) };
  } catch (err) {
    problem('alerts-not-read');
    // What was on top when it failed, by its id and classes only: so the log can say why.
    const windows = await page.locator('.modal.in:visible').evaluateAll((ms) => ms.map((m) => `${m.id}.${m.className}`.slice(0, 90))).catch(() => []);
    console.log(JSON.stringify({ alerts: 'not-read', windows }));
    await closeAlerts(page).catch(() => {});
    await dismissNotices(page);
    // Something is still on top: the patient is left unread, and the caller starts again from a reloaded page.
    if (await noticeOpen(page)) throw err;
    return { read: false, selected: false, alerts: [], accountNumber: '' };
  }
}

async function closePatientWindows(page) {
  if (await page.locator(PHONE_CLOSE).first().isVisible().catch(() => false)) await closePhone(page).catch(() => {});
  for (const sel of [
    `${ALERTS} ${ALERTS_CANCEL}`,
    '#encounterPreviewApp button.close',
    '[id^="patientEncounter"] #Encounter-lookupBtn1',
    '#patient-hubBtn1',
  ]) {
    const btn = page.locator(sel).first();
    if (await btn.isVisible().catch(() => false)) await btn.click().catch(() => {});
    await page.waitForTimeout(300);
  }
  await dismissNotices(page);
  // Anything left on top would stop every click that follows: the caller reloads the page then.
  return !(await page.locator('#phub_dialog').first().isVisible().catch(() => false)) && !(await noticeOpen(page));
}

const PHONE = '#JellyBeanT-Telephone-Encounter-DetailView'; // telephone/web encounter window
// Once the encounter has been addressed, its note is in another table and "Cancel" becomes "Close".
// Both buttons only close the window.
const PHONE_NOTE = '#telEncSummary:visible, #telEncSummaryPreview:visible';
const PHONE_CLOSE = `${PHONE}Btn26:visible, ${PHONE}Btn27:visible`;
const ENC_ROWS = '#enc-modal .encounter-table-container tr'; // NOT tr.fontcss: that class is only on today's and future visits
// Recent notes often lack the prescription dates, so look further back for the IV the patient is
// here for today, and spend less time on their other IVs.
const MAX_NOTES_TODAYS_IV = 8;
// Doubled on a full read (see FIRST_READ_DAYS).
const MAX_NOTES_OTHER_IV = 2;
// IVs the patient is not here for today and has not had for this long are skipped: prescriptions
// run about 140 days, so theirs has expired, and reading them all does not fit in the time limit.
const RECENT_DAYS = 180;
// The first time a patient is read, and when loading past days, the last two years are read, so
// that prescriptions that ran out long ago are on file too, and an order written far back is still
// found ("search back to 2025 as well, just in case"). Later mornings only need what is new.
// Whoever was read in full with a shorter reach is read in full once more (index.mjs, `days`).
export const FIRST_READ_DAYS = 730;
const REREAD_DAYS = 14;
// Provider visits opened per patient to look for started or renewed prescriptions.
const MAX_PROVIDER_NOTES = 3;
export const MAX_PROVIDER_NOTES_FIRST = 60; // someone seen every two weeks has 52 in two years
// Telephone and web encounters with orders in them. Their "Reason" says so ("IV Script 12.01.26",
// "IVRx Only"); the others are questions and messages and are not opened.
const MAX_PHONE_ORDERS = 4;
const MAX_PHONE_ORDERS_FIRST = 20;
// A request the provider has not answered is opened again at each read, for the answer, for this long. After that
// no answer is coming, and opening it every day would only fill the encounter's own log with the robot's visits.
const REQUEST_ANSWER_DAYS = 60;
// An encounter eCW refused to open (assigned to someone who has left) is tried again this often: it opens once
// someone reassigns it.
const RETRY_BLOCKED_DAYS = 7;

/** Opens Hub -> Encounters for a row of Office Visits. Returns its rows, newest first. */
async function openEncounters(page, rowIndex, at, selected = false) {
  at('hub');
  const row = page.locator('#this-tableOV tbody tr').nth(rowIndex);
  // A plain cell: selects the row without opening anything. A second click would take the selection away again.
  if (!selected) await row.locator('td').nth(OV.visitType).click();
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

/** Leaves a telephone/web encounter without saving, past eCW's "... will not be updated in the right panel" notice. */
async function closePhone(page) {
  const notice = page.locator('.bootbox:visible', { hasText: /will not be updated in the right panel/i });
  for (let i = 0; ; i++) {
    // Its other button, "Don't show this warning again", would change the user's settings.
    if (await notice.count()) await notice.last().locator('.modal-footer button, .btn-no').getByText('Close', { exact: true }).first().click({ timeout: 5000 });
    try { return await page.locator(PHONE_CLOSE).first().click({ timeout: 5000 }); } catch (e) { if (i >= 2) throw e; }
  }
}

/**
 * Telephone and web encounters: "View" opens the encounter itself, an editable window. The order is
 * in its "Virtual Visit" tab. Only that tab and "Cancel" are ever pressed there, never "Save".
 */
async function withPhoneNote(page, dom, use, at = () => {}) {
  const box = page.locator(ENC_ROWS).nth(dom).locator('td').first().locator('input');
  await box.click();
  await page.locator('#enc-modal #Encounter-lookupBtn5').click(); // "View"
  at('phone:opening');
  const tab = page.locator(`${PHONE}Link2`); // "Virtual Visit"
  await tab.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(Math.min(answerMs, 1500));
  // What staff asked and what the provider answered are on the window's first page: the message, and "Action Taken".
  const said = await page.evaluate(() => ({ message: document.querySelector('#messageTextArea')?.value ?? '', action: document.querySelector('#actionTextArea')?.value ?? '' })).catch(() => ({ message: '', action: '' }));
  await tab.click({ timeout: 15_000 });
  at('phone:virtual-visit');
  const content = page.locator(PHONE_NOTE).first();
  // Many telephone encounters have nothing under "Virtual Visit": then the result is null.
  const appears = (timeout) => content.waitFor({ timeout }).then(() => true, () => false);
  let result = null;
  let ready = await appears(Math.min(4000, answerMs * 10));
  if (!ready) {
    // Assigned to someone who has left: eCW says so before it opens the tab. "OK" only closes the notice.
    const notice = page.locator('.modal-dialog:visible', { hasText: /is inactive\. Please assign to another user/i });
    const inactive = await notice.count() > 0;
    if (inactive) {
      await notice.last().getByText('OK', { exact: true }).click({ timeout: 5000 });
      await notice.first().waitFor({ state: 'hidden', timeout: 5000 });
    }
    await tab.click({ timeout: 8000 });
    ready = await appears(Math.min(7000, answerMs * 10));
    if (!ready && await notice.count()) {
      await notice.last().getByText('OK', { exact: true }).click({ timeout: 5000 });
      await notice.first().waitFor({ state: 'hidden', timeout: 5000 });
    }
    if (inactive) at(ready ? 'phone:inactive-but-read' : 'phone:inactive-user');
  }
  if (ready) {
    await steady(page, PHONE_NOTE, 900);
    result = await use(content, said);
  }
  at('phone:closing');
  await closePhone(page);
  await tab.waitFor({ state: 'hidden', timeout: 20_000 });
  await box.click();
  return result;
}

/** Opens one visit's note with "View", hands its element to `use`, and closes it again. */
async function withNote(page, dom, use) {
  const box = page.locator(ENC_ROWS).nth(dom).locator('td').first().locator('input');
  await box.click();
  const loaded = answer(page, 'printChartOptions');
  await page.locator('#enc-modal #Encounter-lookupBtn5').click(); // "View" (never "View Orders")
  await loaded;
  const content = page.locator('#encounterPreviewContent');
  // A note with scanned papers attached opens under a notice that lists them. "Close" is its only button.
  const notice = page.locator('.bootbox:visible', { hasText: /TIFF\/PDF documents attached/i });
  await page.locator('#encounterPreviewContent:visible, .bootbox:visible:has-text("TIFF/PDF documents attached")').first().waitFor();
  await page.waitForTimeout(300);
  if (await notice.count()) {
    await notice.last().getByText('Close', { exact: true }).click({ timeout: 5000 });
    await notice.first().waitFor({ state: 'hidden', timeout: 5000 });
  }
  await content.waitFor();
  await steady(page, '#encounterPreviewContent', 600);
  const result = await use(content);
  await page.locator('#encounterPreviewApp button.close').first().click();
  await content.waitFor({ state: 'hidden' }).catch(() => {});
  await box.click(); // untick, so the next "View" opens only the next visit
  return result;
}

/** Reads a patient's IV prescriptions, starting from their row of Office Visits. */
async function readPatientPrescriptions(page, rowIndex, patientName, today, todaysIvs, at, problem, savePdf, deep = false, cache = {}, book = null, { noted = null, alertsBefore = [], blockedBefore = [] } = {}) {
  const rows = await openEncounters(page, rowIndex, at, Boolean(noted?.selected));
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

  // A note under another surname (a former one, say) is never used, but it does not cost the patient
  // the rest of the chart, as long as other notes in it do carry this name (checked at the end).
  let confirmed = 0;
  let otherSurname = 0;
  const usable = (match, accountNumber) => {
    if (match === 'same') { if (accountNumber) confirmed++; return true; }
    if (match === 'surname-differs') { otherSurname++; return false; }
    at(`wrong-patient:${match}`);
    throw new Error('note is not for this patient');
  };

  const viewNote = (dom) => withNote(page, dom, async (content) => {
    const text = await content.innerText();
    const note = parseIvNote(text);
    const html = note && savePdf ? await content.evaluate(copyVisibleNote).catch(() => '') : '';
    const match = note ? noteMatch(patientName, text) : 'same';
    if (!usable(match, note?.accountNumber)) return null;
    return note && { ...note, html };
  });

  at('notes');
  const found = [];
  const isToday = (key) => todaysIvs.includes(key);
  for (const key of todaysIvs) if (!byIv.has(key)) problem('todays-iv:never-given-before');
  // IV visits by day, whatever the IV: a prescription is often written or renewed in the note of the IV visit of the day it starts.
  const ivVisitOn = new Map();
  for (const v of [...byIv.values()].flat()) if (!ivVisitOn.has(v.date)) ivVisitOn.set(v.date, v);
  const wanted = [...byIv].filter(([key, visits]) => isToday(key) || visits[0].date >= addDays(today, deep ? -FIRST_READ_DAYS : -RECENT_DAYS));
  for (const [key, visits] of wanted) {
    // The newest note that has prescription dates gives the prescription. The treatment number is
    // typed by hand and often missing, so take it from the newest note of that same prescription
    // that has one, and remember that note's date: visits given after it are added (countVisits).
    let rx = null;
    let number = null;
    const sources = []; // the notes this prescription was read from
    for (const visit of visits.slice(0, isToday(key) ? MAX_NOTES_TODAYS_IV : MAX_NOTES_OTHER_IV * (deep ? 2 : 1))) {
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
    // Staff check a prescription against the note of the day it starts, where it was written or renewed. When that
    // day was an IV visit, its note is kept as the first of the sources, marked as the prescription's own ("rx").
    const first = sources.find((s) => s.date === rx.prescribedDate);
    if (first) first.kind = 'rx';
    else if (ivVisitOn.has(rx.prescribedDate)) {
      const note = await viewNote(ivVisitOn.get(rx.prescribedDate).dom);
      if (note?.prescribedDate === rx.prescribedDate) sources.unshift({ html: note.html, date: rx.prescribedDate, kind: 'rx' });
    }
    const ecwId = stableId(rx.accountNumber || patientName, canonIv(rx.type), rx.prescribedDate);
    const notes = [];
    for (const { html, date, kind } of savePdf ? sources : []) {
      try {
        if (!html) throw new Error('empty');
        notes.push({ key: await savePdf(ecwId, html, date, kind), date, ...(kind ? { kind } : {}) });
      } catch { problem('pdf-not-saved'); } // the prescription itself is still good
    }
    found.push({
      ecwId, notes,
      patientName,
      ivName: rx.type, // the visit type, so it matches the name on the schedule
      prescribedDate: rx.prescribedDate, expDate: rx.expDate, prescriber: rx.prescriber, diagnoses: rx.diagnoses ?? [], asNeeded: Boolean(rx.asNeeded),
      used: number?.used ?? 0, quantity: number?.quantity ?? rx.quantity ?? 0,
      usedUnknown: !number, usedAsOf: number?.asOf ?? '',
      visitDates: visits.filter((v) => v.administered).map((v) => v.date),
    });
  }

  // Orders in the provider's own notes. These start or renew a prescription, and the IV notes can
  // keep showing the old dates for a while. Past, non-pending visits only, newest first.
  at('provider-notes');
  const since = addDays(today, deep ? -FIRST_READ_DAYS : -RECENT_DAYS);
  // eCW's own test charts are used for training: their visits are never closed out, and a prescription
  // is written in whatever visit is at hand. So there every past visit that is not an IV is read.
  const testChart = isTestChart(patientName);
  const pastVisits = rows.map((cells, dom) => ({ cells, dom, date: cells.length === 20 ? usDateToIso(cells[ENC.date]) : '' }))
    .filter((v) => v.date && v.date <= today && v.date >= since
      && !isIvResource(v.cells[ENC.resource]) && !isCancelledStatus(v.cells[ENC.status]) && (testChart || !/^PEN$/i.test(v.cells[ENC.status])));
  const phone = pastVisits.filter((v) => isPhoneVisit(v.cells[ENC.type]) && isIvReason(v.cells.slice(ENC.resource + 1).join(' '))).map((v) => ({ ...v, phone: true }));
  const fewPhone = phone.slice(0, deep ? MAX_PHONE_ORDERS_FIRST : MAX_PHONE_ORDERS);
  // An encounter eCW would not open before is tried again now and then, wherever it stands in the list.
  const isSame = (b, v) => b.date === v.date && b.type === v.cells[ENC.type] && (!b.time || b.time === v.cells[ENC.date + 1]);
  const retry = phone.filter((v) => !fewPhone.includes(v) && blockedBefore.some((b) => isSame(b, v) && !(b.tried > addDays(today, -RETRY_BLOCKED_DAYS))));
  const toOpen = [
    ...pastVisits.filter((v) => isProviderVisit(v.cells[ENC.type]) || (testChart && !isPhoneVisit(v.cells[ENC.type]))).slice(0, deep ? MAX_PROVIDER_NOTES_FIRST : MAX_PROVIDER_NOTES),
    ...fewPhone, ...retry,
  ].sort((a, b) => a.dom - b.dom); // newest first
  // Orders in notes that are weeks old do not change, so those are opened only once.
  const reads = {};
  const blockedVisits = []; // encounters eCW does not open until someone reassigns them
  const tried = []; // the telephone and web encounters this run asked eCW for, opened or not
  const settled = addDays(today, -REREAD_DAYS);
  const near = (x, y, days) => Math.abs(Date.parse(x) - Date.parse(y)) <= days * 86400e3;
  // Does an IV note written under this order carry it? The provider did not answer the request in its encounter, but
  // the nurses' notes of the IVs given under it show the prescription they went by. The latest such IV within the
  // order's dates is looked at (and, if a later prescription had taken over by then, the last one before that).
  // `checkedTo` on the order says how far that has been done, so the same note is not opened at every read.
  const inIvNotes = async (o, given) => {
    let under = given.filter((x) => x.date >= o.prescribedDate && x.date <= o.expDate).sort((a, b) => b.date.localeCompare(a.date));
    if (!under.length || o.checkedTo === under[0].date) return false;
    o.checkedTo = under[0].date;
    for (let tries = 0; tries < 2 && under.length; tries++) {
      const note = await viewNote(under[0].dom);
      if (!note) return false;
      if (near(note.prescribedDate, o.prescribedDate, 3)) return true;
      if (!(note.prescribedDate > o.prescribedDate)) return false; // still the prescription before it
      under = under.filter((x) => x.date < note.prescribedDate);
    }
    return false;
  };
  const seenOrders = new Set();
  // Orders that had no name on an earlier run and have one now: the prescription saved then, and the one that replaces it.
  const renamed = [];
  const savedAs = new Map();
  let phoneFailed = false;
  for (const v of toOpen) {
    const visitKey = [v.date, v.cells[ENC.date + 1], v.cells[ENC.type], v.cells[ENC.provider]].join('|');
    // In a telephone or web encounter the order is staff's request until the provider answers there (`signed`).
    const read = async (content, said) => {
      const text = await content.innerText();
      const signed = v.phone ? providerAnswered(said?.message, said?.action) : true;
      return { header: noteHeader(text), orders: parseIvOrders(text, { book }).map((o) => (v.phone ? { ...o, signed } : o)), match: noteMatch(patientName, text),
        // What the provider's note still lists for the patient; whether the note holds anything that is read at all; and how it was read.
        listed: v.phone ? [] : listedIvs(text), maybe: hasOrderText(text), v: PARSER_VERSION };
    };
    let blockedNote = false;
    let got = v.date < settled ? cache[visitKey] : undefined;
    // Kept from when such notes were read another way: read again, unless the note holds nothing that is ever read.
    if (got && got.v !== PARSER_VERSION && !(got.v && got.maybe === false)) got = undefined;
    // A request the provider had not answered is opened again for the answer, while one may still come. (So is one
    // read before the answer was looked for at all.)
    if (got && v.phone && (got.orders ?? []).some((o) => o.signed === undefined || (o.signed === false && v.date >= addDays(today, -REQUEST_ANSWER_DAYS)))) got = undefined;
    // read before; what was left without a name is looked at again, for what has been learnt about contents since
    if (got) got = { ...got, orders: (got.orders ?? []).map((o) => nameOrder(o, book)) };
    else if (!v.phone) got = await withNote(page, v.dom, read);
    else {
      if (phoneFailed) continue;
      let step = '';
      let blocked = false;
      try { got = await withPhoneNote(page, v.dom, read, (s) => { step = s; blocked ||= s === 'phone:inactive-user'; }); } catch {
        // What the other notes say is still good. The patient gets a full read again next time.
        problem(step || 'phone');
        phoneFailed = true;
        if (await page.locator(PHONE_CLOSE).first().isVisible()) await closePhone(page);
        await page.locator(`${PHONE}Link2`).waitFor({ state: 'hidden', timeout: 20_000 });
        const box = page.locator(ENC_ROWS).nth(v.dom).locator('td').first().locator('input');
        if (await box.isChecked()) await box.click();
        continue;
      }
      blockedNote = blocked;
      tried.push(v);
    }
    if (!got) { problem(blockedNote ? 'phone:inactive-user' : 'phone:no-virtual-visit'); got = { header: {}, orders: [], match: 'same', listed: [], maybe: false, v: PARSER_VERSION }; }
    const { header, orders, match } = got;
    at('provider-notes');
    if (!usable(match, header.accountNumber)) continue;
    // What its "Reason" says it is about goes with it ("IV Rx - Mito Boost"), so the site can say which prescription lacks its note.
    if (blockedNote) blockedVisits.push({ date: v.date, time: v.cells[ENC.date + 1], type: v.cells[ENC.type], ivs: ivsNamedIn(v.cells.slice(ENC.resource + 1).join(' ')), tried: today });
    else reads[visitKey] = { header: { accountNumber: header.accountNumber ?? '' }, match, orders, listed: got.listed ?? [], maybe: got.maybe ?? true, v: got.v ?? PARSER_VERSION };
    for (const [i, o] of orders.entries()) {
      const id = stableId(header.accountNumber || patientName, o.ivName, o.prescribedDate, ...(o.nameFrom === 'none' ? [i] : []));
      // Named from its contents: while it had no name it was saved under this other id.
      const unnamedId = o.nameFrom === 'contents' ? stableId(header.accountNumber || patientName, UNNAMED_IV, o.prescribedDate, i) : '';
      let unsigned = Boolean(v.phone) && o.signed !== true; // asked for in a telephone or web encounter, not answered there
      if (seenOrders.has(id)) { // the same order copied forward into an older note
        if (unnamedId) renamed.push({ from: unnamedId, to: savedAs.get(id) ?? id });
        // Signed there, though the newer copy was only the request for it.
        const first = found.find((f) => f.ecwId === (savedAs.get(id) ?? id));
        if (first && !unsigned) Object.assign(first, { requested: false, requestedOn: '' });
        continue;
      }
      seenOrders.add(id);
      const copies = o.copies ?? [];
      if (savePdf && !copies.length) {
        try {
          // Only the order itself is kept, not the rest of the provider's note.
          copies.push({ key: await savePdf(id, o.text, v.date, v.phone ? 'tel' : 'fu'), date: v.date, kind: v.phone ? 'tel' : 'fu' });
          o.copies = copies;
        } catch { problem('pdf-not-saved'); }
      }
      const known = found.find((f) => f.ecwId === id
        || (o.nameFrom !== 'none' && f.prescribedDate === o.prescribedDate && norm(canonIv(f.ivName)) === norm(o.ivName)));
      savedAs.set(id, known?.ecwId ?? id);
      if (unnamedId) renamed.push({ from: unnamedId, to: known?.ecwId ?? id });
      const given = [...byIv.values()].flat().filter((x) => x.administered && sameIv(x.type, o.ivName));
      // Not answered in the encounter, yet in force: the notes carry it. Another note has this very prescription
      // (the IV notes, or the provider's own), or the IV notes written under it give its start date.
      if (unsigned && (known ? !known.requested : await inIvNotes(o, given))) {
        unsigned = false;
        Object.assign(o, { signed: true, signedBy: 'notes' });
        problem('order-requested:in-the-iv-notes');
      }
      if (known) { // already read from an IV note: the provider's order decides the end date, unless its own is only assumed (or only asked for)
        if (o.endFrom !== 'assumed' && !unsigned) known.expDate = o.expDate;
        if (!unsigned) known.asNeeded ||= Boolean(o.asNeeded);
        if (!unsigned && known.requested) Object.assign(known, { requested: false, requestedOn: '' });
        known.prescriber ||= v.cells[ENC.provider];
        if (o.diagnoses?.length) known.diagnoses = o.diagnoses;
        known.notes.push(...copies);
        continue;
      }
      found.push({
        ecwId: id, notes: copies, patientName, ivName: o.ivName, nameFrom: o.nameFrom,
        prescribedDate: o.prescribedDate, expDate: o.expDate, prescriber: v.cells[ENC.provider], diagnoses: o.diagnoses ?? [],
        quantity: o.quantity, used: 0, usedUnknown: true, usedAsOf: '', visitDates: given.map((x) => x.date),
        asNeeded: Boolean(o.asNeeded), endFrom: o.endFrom ?? '',
        requested: unsigned, requestedOn: unsigned ? v.date : '',
      });
      if (unsigned) problem('order-requested:not-answered');
      problem(`order-from-provider-note:name-from-${o.nameFrom}`);
    }
  }
  if (otherSurname) {
    if (!confirmed) { at('wrong-patient:surname-differs'); throw new Error('note is not for this patient'); }
    problem('note-under-another-surname');
  }
  // Prescriptions kept in the patient's Global Alerts. One that the notes show too adds nothing, except an end date
  // where the note's own was only assumed. One the notes do not show is a prescription of its own, marked as such.
  let alerts;
  if (noted?.read) {
    const { found: inAlerts, unread } = parseIvAlerts(noted.alerts, today);
    if (unread) problem('alert:not-made-out');
    const sameKind = (x, y) => sameIv(x, y) || sameIv(y, x) || Boolean(titrateOf(x) && titrateOf(x) === titrateOf(y));
    const now = [];
    const fromNotes = (a) => found.filter((f) => f.nameFrom !== 'none' && f.nameFrom !== 'alert' && sameKind(f.ivName, a.ivName));
    for (const a of inAlerts) {
      let id = stableId(noted.accountNumber || patientName, a.ivName, a.prescribedDate, 'alert');
      let same;
      if (a.undated) {
        // Only the IV is written. It is the latest prescription of that IV in the notes, if there is one. If not, it is
        // worth a prescription only when it is "as needed": that one has no dates to go by, so it counts from the day
        // the alert was first seen. Any other is left: nothing says when it starts or ends.
        same = fromNotes(a).sort((x, y) => y.prescribedDate.localeCompare(x.prescribedDate))[0];
        if (!same && !a.asNeeded) { problem('alert:no-dates'); continue; }
        id = stableId(noted.accountNumber || patientName, a.ivName, 'alert', 'no dates');
        const before = alertsBefore.find((p) => p.id === id);
        Object.assign(a, { prescribedDate: before?.prescribedDate ?? today, expDate: before?.expDate ?? addDays(today, 52 * 7), endFrom: 'assumed' });
      } else {
        // With only its end written, it is the one in the notes that ends then.
        same = fromNotes(a).find((f) => (!a.startGuessed && near(f.prescribedDate, a.prescribedDate, 10)) || near(f.expDate, a.expDate, 10));
      }
      if (same) {
        if (same.endFrom === 'assumed' && a.endFrom === 'alert') { same.expDate = a.expDate; same.endFrom = 'alert'; }
        same.asNeeded ||= a.asNeeded;
        now.push({ ...a, id: same.ecwId, own: false });
        problem('alert:same-as-note');
        continue;
      }
      if (now.some((n) => n.id === id)) continue; // written twice
      const given = [...byIv.values()].flat().filter((x) => x.administered && sameIv(x.type, a.ivName));
      found.push({
        ecwId: id, notes: [], patientName, ivName: a.ivName, nameFrom: 'alert', prescribedDate: a.prescribedDate, expDate: a.expDate,
        prescriber: '', diagnoses: [], quantity: 0, used: 0, usedUnknown: true, usedAsOf: '', visitDates: given.map((x) => x.date),
        asNeeded: a.asNeeded, endFrom: a.endFrom, yearGuessed: a.yearGuessed, startGuessed: a.startGuessed, undated: a.undated, alertText: a.text,
      });
      now.push({ ...a, id, own: true });
      problem('alert:prescription');
    }
    // A prescription saved from an alert on an earlier run that the alerts no longer give: the same one with its
    // dates put right, or one the notes show now. It gives way to that one. Any other stays as it was read.
    for (const p of alertsBefore) {
      if (now.some((n) => n.own && n.id === p.id)) continue;
      const heir = now.find((n) => sameKind(n.ivName, p.ivName) && (near(n.prescribedDate, p.prescribedDate, 31) || n.expDate === p.expDate));
      if (heir) renamed.push({ from: p.id, to: heir.id });
    }
    alerts = now.filter((n) => n.own).map(({ id, ivName, prescribedDate, expDate }) => ({ id, ivName, prescribedDate, expDate }));
  }
  // Encounters eCW still does not open: those of this run, and those of earlier runs that were not tried again now.
  const blocked = [...blockedVisits, ...blockedBefore.filter((b) => !tried.some((v) => isSame(b, v)))];
  const about = (ivName, names) => names.some((n) => sameIv(ivName, n) || sameIv(n, ivName));
  // What has been read of the provider's notes, now and on earlier runs.
  const everRead = Object.entries({ ...cache, ...reads });
  for (const f of found) {
    // The encounters that may hold this prescription's order: within its dates, or in the month before it starts.
    const mine = blocked.filter((b) => b.date >= addDays(f.prescribedDate, -30) && b.date <= (f.expDate || '9999') && (!b.ivs?.length || about(f.ivName, b.ivs)));
    if (mine.length) f.unread = mine.map(({ date, type }) => ({ date, type }));
    // The provider's latest note that still lists this IV for the patient ("Therapies prescribed").
    const listedOn = everRead.filter(([key, r]) => key.slice(0, 10) >= f.prescribedDate && about(f.ivName, r.listed ?? [])).map(([key]) => key.slice(0, 10)).sort().at(-1);
    if (listedOn) f.listedOn = listedOn;
  }
  return { found: found.map((f) => countVisits(f, found)), complete: !phoneFailed, reads, blockedVisits: blocked, renamed, alerts };
}

/**
 * Visits given under a prescription (until it expired or was renewed), among the 200 most recent
 * encounters: all of them, and those after the visit whose note has the latest treatment number.
 */
function countVisits({ visitDates, ...rx }, all) {
  const renewal = all.filter((o) => o.nameFrom !== 'none' && !o.requested && sameLine(o.ivName, rx.ivName) && o.prescribedDate > rx.prescribedDate)
    .map((o) => addDays(o.prescribedDate, -1)).sort()[0];
  const end = [rx.expDate, renewal].filter(Boolean).sort()[0] ?? '9999';
  const under = visitDates.filter((d) => d >= rx.prescribedDate && d <= end);
  return { ...rx, visitCount: under.length, usedSince: rx.usedUnknown ? 0 : under.filter((d) => d > rx.usedAsOf).length };
}

/**
 * Today's appointments on IV-1 / IV-2 / IV - 3, plus the current IV prescriptions of every
 * patient on that list. `budgetMs` leaves room to finish inside the job's 15-minute limit.
 * `only`: one IV column (1-3), so three runs can share the day; by default all of them.
 * `daysBack`: use an earlier day's schedule to find patients. `known`: patients (normalised names)
 * read recently, so not opened again.
 * `history`: patients whose last two years are already on file; the others get a full read.
 * They get it after everyone on a day's schedule has had the shorter read, if there is time.
 * `cache`: per patient, the orders found in older notes on earlier runs. `blockedBefore`: per patient, the encounters
 * eCW would not open then. `deadline`: the time by which
 * it must return with whatever it has.
 * `saveNote(key, pdf)`: where to keep PDF copies of the notes the prescriptions were read from.
 * Each appointment carries `rxRead`: whether that patient's prescriptions could be read, so the
 * site never presents "could not read" as "has no prescription".
 */
export async function readAll(page, today, { budgetMs = 11.5 * 60_000, answerTimeoutMs = 20_000, only, saveNote, daysBack = 0, known = new Set(), history = new Set(), cache = new Map(), deadline = Infinity, book = null, alertsBefore = new Map(), blockedBefore = new Map() } = {}) {
  const day = addDays(today, -daysBack); // whose schedule; prescriptions are always read as of today
  const openDay = async () => {
    await openOfficeVisits(page);
    if (daysBack >= JUMP_FROM_DAYS) {
      if (await jumpToDay(page, day)) return;
      problem('day-not-reached-directly'); // back to today, then the slow way
      // Not from very far: hundreds of lists, one by one, would not leave time to read anything.
      if (daysBack > MAX_DAYS_ONE_BY_ONE) throw Object.assign(new Error('eCW did not go to the day asked for'), { safe: true });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#jellybean-panelLink4').waitFor({ timeout: 120_000 });
      await openOfficeVisits(page);
    }
    for (let i = 0; i < daysBack; i++) await previousDay(page);
  };
  answerMs = answerTimeoutMs;
  const started = Date.now();
  const appointments = [];
  let prescriptions = [];
  const renamed = []; // unnamed orders that have a name now: { from, to } (ids)
  const outcome = new Map(); // patient -> read successfully?
  const problems = {}; // step name -> count; step names only, never anything from the screen
  const problem = (step) => { problems[step] = (problems[step] || 0) + 1; };
  const seenIds = new Map();
  const deepRead = new Set();

  await openDay();
  // The whole day's schedule first: it is quick, and the sheet needs it even if time runs out.
  for (const { label, column } of IV_RESOURCES) {
    await showResource(page, label, day);
    for (const cells of await readRows(page, '#this-tableOV tbody tr')) {
      if (cells.length <= OV.status || !cells[OV.patient] || !time12To24(cells[OV.time])) continue;
      if (isCancelledStatus(cells[OV.status])) continue;
      // The same patient can have two visits at the same time in the same column.
      const base = stableId(day, label, cells[OV.time], cells[OV.patient], cells[OV.visitType]);
      const n = (seenIds.get(base) || 0) + 1;
      seenIds.set(base, n);
      appointments.push({
        ecwId: n > 1 ? `${base}-${n}` : base,
        date: day, time: time12To24(cells[OV.time]), column, patientName: cells[OV.patient],
        ivName: cells[OV.visitType],
        status: isGivenStatus(cells[OV.status]) ? 'given' : 'scheduled',
      });
    }
  }

  const pdf = saveNote ? await pdfMaker(page.context().browser()) : null;
  const savePdf = pdf && (async (ecwId, content, date, kind) => {
    const key = `notes/${ecwId}/${date}${kind ? `-${kind}` : ''}.pdf`;
    // 'rx' is a whole IV note, as the plain ones are: the one of the day the prescription starts. 'fu' and 'tel' are the order alone.
    const whole = !kind || kind === 'rx';
    const html = whole ? content : orderHtml(content);
    await saveNote(key, await pdf.make(html, { part: whole ? 'note' : kind === 'tel' ? 'IV order in the telephone/web encounter' : 'IV order in the provider’s note', visitDate: fmtDate(date), capturedAt: fmtDate(today) }));
    return key;
  });
  const mine = appointments.filter((a) => !only || a.column === only);

  const reads = {};
  const timeUp = Symbol('time up');
  let stopped = false;
  const one = async (appt, deep) => {
    const { patientName } = appt;
    const { label } = IV_RESOURCES.find((x) => x.column === appt.column);
    let step = 'schedule-row';
    try {
      // "Filter" clears every selected row; eCW refuses the Hub unless exactly one is selected.
      await showResource(page, label, day);
      const rows = await readRows(page, '#this-tableOV tbody tr');
      const where = (list) => list.findIndex((c) => c[OV.patient] === patientName && time12To24(c[OV.time]) === appt.time);
      let at = where(rows);
      if (at < 0) throw new Error('row moved');
      const todaysIvs = [...new Set(appointments
        .filter((a) => a.patientName === patientName && !isNonInfusion(a.ivName)).map((a) => squash(a.ivName)))];
      const noted = await readGlobalAlerts(page, at, patientName, (s) => { step = s; }, problem);
      if (!noted.selected) { // the alerts window did not open: start again from a list with nothing selected
        await showResource(page, label, day);
        at = where(await readRows(page, '#this-tableOV tbody tr'));
        if (at < 0) throw new Error('row moved');
      }
      const { found, complete, reads: visits, blockedVisits, renamed: named, alerts } = await readPatientPrescriptions(page, at, patientName, today, todaysIvs, (s) => { step = s; }, problem, savePdf, deep, cache.get(norm(patientName)), book,
        { noted, alertsBefore: alertsBefore.get(norm(patientName)) ?? [], blockedBefore: blockedBefore.get(norm(patientName)) ?? [] });
      if (stopped) return;
      if (deep && complete) deepRead.add(squash(patientName));
      reads[norm(patientName)] = { visits, blocked: blockedVisits, alerts };
      renamed.push(...named);
      prescriptions = [...prescriptions.filter((p) => p.patientName !== patientName), ...found];
      outcome.set(squash(patientName), true);
      if (!found.length) problem('read-but-no-prescription');
    } catch (err) {
      if (stopped) return;
      problem(step);
      // Only where in the code it failed: the error's text could contain what was on screen.
      if (!err?.safe) console.log(JSON.stringify({ unread: step, where: scrubbed(err).message }));
    }
    if (!(await closePatientWindows(page))) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#jellybean-panelLink4').waitFor({ timeout: 120_000 });
      await openDay();
    }
  };
  // Whatever eCW is doing, return in time to save what has been read.
  let timer;
  const late = new Promise((resolve) => { if (deadline !== Infinity) timer = setTimeout(resolve, Math.max(0, deadline - Date.now()), timeUp); });
  const lastStart = Math.min(started + budgetMs, deadline - 120_000);
  const go = async (appt, deep) => {
    const task = one(appt, deep);
    task.catch(() => {});
    if (await Promise.race([task, late]) === timeUp) { stopped = true; problem('stopped-at-deadline'); }
  };

  for (const appt of mine) {
    const { patientName } = appt;
    if (isNonInfusion(appt.ivName) || outcome.has(squash(patientName))) continue;
    if (known.has(norm(patientName))) { outcome.set(squash(patientName), 'known'); continue; }
    outcome.set(squash(patientName), false);
    if (stopped || Date.now() > lastStart) { problem('out-of-time'); continue; }
    await go(appt, daysBack > 0);
  }
  const second = new Set();
  for (const appt of daysBack ? [] : mine) {
    const who = squash(appt.patientName);
    if (second.has(who) || outcome.get(who) !== true || history.has(norm(appt.patientName))) continue;
    second.add(who);
    if (stopped || Date.now() > lastStart) { problem('full-read-left-for-later'); continue; }
    await go(appt, true);
  }
  clearTimeout(timer);
  if (!stopped) await pdf?.close(); // else the page may still be using it; the browser is closing anyway
  for (const a of mine) {
    const o = outcome.get(squash(a.patientName));
    a.rxRead = o === undefined ? null : Boolean(o);
    a.justRead = o === true;
    a.fullRead = deepRead.has(squash(a.patientName));
  }
  return {
    prescriptions, appointments: mine, problems, reads, renamed, covered: { date: day, columns: only ? [only] : IV_RESOURCES.map((x) => x.column) },
    unreadPatients: [...outcome.values()].filter((ok) => !ok).length,
  };
}

/**
 * Diagnostic: what "View" opens for a kind of visit whose note does not appear in the usual preview.
 * Reports element ids, classes and request names only. In the telephone/web
 * encounter window it presses only the "Virtual Visit" tab and "Cancel", never "Save".
 */
export async function probeView(page, today, { column, daysBack = 0, patient, view }) {
  await openOfficeVisits(page);
  for (let i = 0; i < daysBack; i++) await previousDay(page);
  const { label } = IV_RESOURCES.find((r) => r.column === column);
  await showResource(page, label, addDays(today, -daysBack));
  const at = (await readRows(page, '#this-tableOV tbody tr')).findIndex((c) => norm(c[OV.patient]).startsWith(norm(patient)));
  const rows = await openEncounters(page, at, () => {});
  const dom = rows.findIndex((c) => c.length === 20 && new RegExp(view, 'i').test(c[ENC.type]) && /\bIV\b|script/i.test(c.slice(ENC.resource + 1).join(' ')));
  if (at < 0 || dom < 0) return [{ notes: `row ${at}, visit ${dom}` }];
  const shown = () => page.evaluate(() => [...document.querySelectorAll('[id]')].filter((e) => e.offsetParent && e.getBoundingClientRect().width > 300).map((e) => e.id));
  const before = new Set(await shown());
  const requests = [];
  page.on('request', (r) => requests.push(`${r.method()} ${new URL(r.url()).pathname.split('/').pop()}`));
  await page.locator(ENC_ROWS).nth(dom).locator('td').first().locator('input').click();
  await page.locator('#enc-modal #Encounter-lookupBtn5').click(); // "View"
  await page.waitForTimeout(12_000);
  const opened = (await shown()).filter((id) => !before.has(id));
  await page.locator('#JellyBeanT-Telephone-Encounter-DetailViewLink2').click(); // the "Virtual Visit" tab
  await page.waitForTimeout(6_000);
  const holders = [];
  for (const frame of page.frames()) {
    holders.push({ frame: new URL(frame.url() || 'about:blank').pathname.split('/').pop(), ...(await frame.evaluate(() => {
      const all = [...document.querySelectorAll('body *')].filter((e) => /IV\s*Rx\s*Start/i.test(e.textContent) || /IV\s*Rx\s*Start/i.test(e.value || ''));
      const path = (e) => { const p = []; for (; e && p.length < 8; e = e.parentElement) p.push(`${e.tagName}#${e.id}.${String(e.className).slice(0, 60)}`); return p; };
      return { count: all.length, inner: all.length ? path(all.at(-1)) : [], visible: all.length ? Boolean(all.at(-1).offsetParent) : null,
        buttons: [...document.querySelectorAll('button,[ng-click]')].filter((b) => b.offsetParent && b.closest('.modal')).map((b) => `${b.id}.${String(b.className).slice(0, 40)}|${b.getAttribute('ng-click') || ''}`.slice(0, 120)).slice(-40) };
    }).catch(() => ({ count: -1 }))) });
  }
  const mark = requests.length;
  await page.locator('#JellyBeanT-Telephone-Encounter-DetailViewBtn26').click(); // "Cancel"
  await page.waitForTimeout(3_000);
  const after = await page.evaluate(() => ({
    still: Boolean(document.querySelector('#telencrightpanel')?.offsetParent),
    prompts: [...document.querySelectorAll('.modal,.bootbox,[role=dialog]')].filter((e) => e.offsetParent).map((e) => `${e.id}.${e.className}`.slice(0, 100)),
    buttons: [...document.querySelectorAll('.modal button,.bootbox button')].filter((b) => b.offsetParent && /^(yes|no|ok|cancel|close|save|don.t save)$/i.test(b.innerText.trim())).map((b) => `${b.id}|${b.innerText.trim()}|${b.getAttribute('ng-click') || ''}`),
  }));
  return [{ after, late: requests.slice(mark) }, { opened: opened.slice(0, 60) }, { requests: requests.slice(0, 50) }, ...holders];
}

/**
 * Diagnostic for one patient whose prescriptions look incomplete: what each recent visit's note
 * yields. The result has visit types, statuses, dates and Rx dates, never the name or note text.
 */
export async function probePatient(page, today, { column, daysBack = 0, patient, days = 220, types = '' }) {
  await openOfficeVisits(page);
  for (let i = 0; i < daysBack; i++) await previousDay(page);
  const { label } = IV_RESOURCES.find((r) => r.column === column);
  await showResource(page, label, addDays(today, -daysBack));
  const at = (await readRows(page, '#this-tableOV tbody tr')).findIndex((c) => norm(c[OV.patient]).startsWith(norm(patient)));
  if (at < 0) return [{ notes: 'patient not on that schedule' }];
  const rows = await openEncounters(page, at, () => {});
  const visits = rows.map((c, dom) => ({ c, dom, date: c.length === 20 ? usDateToIso(c[ENC.date]) : '' }))
    .filter((v) => v.date && v.date <= today && v.date >= addDays(today, -days) && !isCancelledStatus(v.c[ENC.status]));
  const seen = {};
  let fails = 0;
  let t0 = Date.now();
  const out = [];
  for (const { c, dom, date } of visits) {
    const iv = isIvResource(c[ENC.resource]);
    // `types`: read only these visit types (a pattern), all of them.
    if (types && !new RegExp(types, 'i').test(c[ENC.type])) continue;
    const row = { date, type: c[ENC.type], status: c[ENC.status], iv, ivReason: c.slice(ENC.resource + 1).findIndex(isIvReason) };
    const skip = types ? false : iv ? isNonInfusion(row.type) || (seen[row.type] = (seen[row.type] || 0) + 1) > 4 : /web|^tel$|draw|vitals/i.test(row.type);
    if (!skip) {
      try {
        const phone = isPhoneVisit(c[ENC.type]);
        if (phone && !isIvReason(c.slice(ENC.resource + 1).join(' '))) { out.push(row); continue; }
        t0 = Date.now();
        row.found = await (phone ? withPhoneNote : withNote)(page, dom, async (content) => {
          row.ms = Date.now() - t0;
          const text = await content.innerText();
          const n = parseIvNote(text);
          return { length: text.length, match: noteMatch(patient, text), iv: n && [n.prescribedDate, n.expDate, n.used, n.quantity],
            orders: parseIvOrders(text).map((o) => [o.ivName, o.nameFrom, o.prescribedDate, o.expDate]),
            blocks: (text.match(/IV Prescription/gi) ?? []).length, rxDates: (text.match(/Rx\s*(Start|End)\s*Date/gi) ?? []).length,
            mentions: (text.match(/infusion|\bIV\b|IVRx/gi) ?? []).length };
        }, (s) => { row.step = `${row.step ?? ''} ${s}`; });
      } catch (e) { row.found = `${e.name} ${String(e.message).split('\n').filter((l) => /resolved to|intercepts|Timeout/.test(l)).join(' ').replace(/>[^<]*</g, '><').slice(0, 400)}`; row.ms = Date.now() - t0;
        // Ids, classes and sizes only.
        row.state = await page.evaluate((id) => {
          const box = (e) => { const b = e.getBoundingClientRect(); return `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}x${Math.round(b.height)}`; };
          const name = (e) => (e ? `${e.tagName}#${e.id}.${String(e.className).slice(0, 50)}` : '');
          const tabs = [...document.querySelectorAll(`[id="${id}Link2"]`)];
          return {
            tabs: tabs.map((t) => { const b = t.getBoundingClientRect(); return `${box(t)} li:${t.parentElement?.className} over:${name(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))}`; }),
            summaries: [...document.querySelectorAll('[id="telEncSummary"]')].map((e) => `${box(e)} chars:${e.textContent.length} display:${getComputedStyle(e).display} in:${name(e.offsetParent)}`),
            cancel: [...document.querySelectorAll(`[id="${id}Btn26"]`)].map(box),
            modals: [...document.querySelectorAll('.modal,.bootbox,[role=dialog],.modal-backdrop')].filter((e) => e.getBoundingClientRect().width).map(name),
          };
        }, PHONE.slice(1)).catch((x) => x.name);
        // The message eCW put on top, if any: its fixed wording and buttons, without names or numbers.
        const words = norm(patient).split(/[^a-z]+/).filter((w) => w.length > 2);
        row.dialog = await page.evaluate((names) => [...document.querySelectorAll('.modal-dialog')].filter((d) => d.getBoundingClientRect().width && !d.closest('#patient_hub,#TJellyDetailViewd,[id^=patientEncounter]'))
          .map((d) => ({ text: d.innerText.split(/\s+/).map((w) => (/\d/.test(w) || names.some((n) => w.toLowerCase().includes(n)) ? '#' : w)).join(' ').slice(0, 300),
            buttons: [...d.querySelectorAll('button,a,input[type=button]')].map((b) => `${b.id}|${(b.innerText || b.value || '').trim().slice(0, 20)}|${b.getAttribute('ng-click') || b.getAttribute('onclick') || ''}|${b.className}`.slice(0, 140)) })), words).catch((x) => x.name);
        row.where = [];
        for (const frame of page.frames()) {
          row.where.push(await frame.evaluate(() => {
            const name = (e) => `${e.tagName}#${e.id}.${String(e.className).slice(0, 40)}`;
            const shown = (e) => e.getBoundingClientRect().width > 0;
            const all = [...document.querySelectorAll('body *')].filter((e) => /IV\s*Rx\s*Start/i.test(e.textContent) || /IV\s*Rx\s*Start/i.test(e.value || ''));
            const path = []; for (let e = all.at(-1); e && path.length < 9; e = e.parentElement) path.push(name(e));
            const win = document.querySelector('#TJellyDetailViewd') || document.body;
            return { frame: location.pathname.split('/').pop(), count: all.length, visible: all.length ? shown(all.at(-1)) : null, path,
              panes: [...win.querySelectorAll('[id]')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 400 && b.height > 60; }).map(name).slice(0, 25),
              buttons: [...win.querySelectorAll('button,a[ng-click],input[type=button]')].filter(shown).map((b) => `${b.id.split('-').pop()}|${(b.innerText || b.value || b.title || '').trim().slice(0, 18)}|${(b.getAttribute('ng-click') || '').slice(0, 40)}|${b.getAttribute('data-dismiss') || ''}`).slice(-22) };
          }).catch((x) => x.name));
        }
        const cancel = page.locator(PHONE_CLOSE).first();
        if (await cancel.isVisible().catch(() => false)) await closePhone(page).catch(() => { row.stuck = true; });
        await page.waitForTimeout(2000);
        const tick = page.locator(ENC_ROWS).nth(dom).locator('td').first().locator('input');
        if (await tick.isChecked().catch(() => false)) await tick.click({ timeout: 5000 }).catch(() => { row.stuck = true; });
        out.push(row); if (row.stuck || ++fails > 3) break; }
    }
    out.push(row);
  }
  return out;
}

/**
 * For working out how follow-up notes record IV prescriptions: masked text around each
 * "IV Rx Start Date" in recent non-IV notes. A word survives only if it appears in at least three
 * different patients' samples (so it belongs to the template, not to a person); every other word
 * becomes "x" and every digit "9".
 */
export async function probeFollowUps(page, today, { column = 3, daysBack = 0, patients = 12 } = {}) {
  await openOfficeVisits(page);
  for (let i = 0; i < daysBack; i++) await previousDay(page);
  const day = addDays(today, -daysBack);
  const { label } = IV_RESOURCES.find((r) => r.column === column);
  const raw = [];
  await showResource(page, label, day);
  const seen = new Set();
  const list = (await readRows(page, '#this-tableOV tbody tr')).filter((c) => c.length > OV.status && c[OV.patient]);
  for (const cells of list) {
    if (seen.has(cells[OV.patient]) || seen.size >= patients) continue;
    seen.add(cells[OV.patient]);
    const notes = [];
    try {
      await showResource(page, label, day);
      const at = (await readRows(page, '#this-tableOV tbody tr')).findIndex((c) => c[OV.patient] === cells[OV.patient]);
      const rows = await openEncounters(page, at, () => {});
      const visits = rows.map((c, dom) => ({ c, dom })).filter(({ c }) => c.length === 20 && !isIvResource(c[ENC.resource])
        && usDateToIso(c[ENC.date]) <= today && usDateToIso(c[ENC.date]) >= addDays(today, -200)
        && !isCancelledStatus(c[ENC.status]) && !/web|^tel$|draw|lab|vitals|diag|scenar|prp|review/i.test(c[ENC.type]));
      for (const { c, dom } of visits.slice(0, 3)) {
        const lines = await withNote(page, dom, async (content) => (await content.innerText()).split('\n').map((l) => l.trim()).filter(Boolean));
        const hits = lines.map((l, i) => (/IV\s*Rx|Rx\s+(Start|End)/i.test(l) ? i : -1)).filter((i) => i >= 0);
        const keep = [...new Set(hits.flatMap((i) => Array.from({ length: 19 }, (_, k) => i - 10 + k)))].filter((i) => lines[i]).sort((x, y) => x - y).slice(0, 70);
        notes.push({ type: c[ENC.type], status: c[ENC.status], daysAgo: Math.round((Date.parse(today) - Date.parse(usDateToIso(c[ENC.date]))) / 86400e3), total: lines.length, near: keep.map((i) => (hits.includes(i) ? '>' : ' ') + lines[i]) });
      }
    } catch (e) { notes.push({ type: `failed ${e.name}`, near: [] }); }
    raw.push(notes);
    if (!(await closePatientWindows(page))) break;
  }
  const seenBy = new Map();
  raw.forEach((notes, who) => notes.forEach((n) => n.near.forEach((l) => (l.toLowerCase().match(/\p{L}+/gu) ?? []).forEach((w) => {
    if (!seenBy.has(w)) seenBy.set(w, new Set());
    seenBy.get(w).add(who);
  }))));
  const mask = (l) => l.replace(/\p{L}+/gu, (w) => ((seenBy.get(w.toLowerCase())?.size ?? 0) >= 3 ? w : 'x')).replace(/\p{N}/gu, '9').slice(0, 240);
  return raw.map((notes) => ({ notes: notes.map((n) => ({ ...n, near: n.near.map(mask) })) }));
}

// For src/sync/ecw-note.mjs, which finds the visit the same way before it writes its note.
export { openOfficeVisits, showResource, previousDay, jumpToDay, JUMP_FROM_DAYS, readRows, OV, IV_RESOURCES };
