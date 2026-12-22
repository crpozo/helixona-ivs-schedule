// The eCW-specific steps: where to click and what to read.
//
// Written from two descriptions of the eCW web (V12) screens (2026-12-21, and a point-by-point
// check on 2026-12-22). Everything below "login" follows them; it has been exercised against a stand-in page
// (test/fixtures/ecw-mock.html) but NOT yet against eCW itself. The login page was not part of
// the description, so `login` is a best guess and must be checked on the first supervised run.
//
// Ground rules, because this drives a live medical record:
//   - read only: never type into or click anything that edits (Room field, patient-name links,
//     calendar appointments, "View Orders" - opening that window makes eCW save by itself);
//   - never log URLs (eCW puts patient details in some of them) or anything read from a screen.
import { isNonInfusion } from '../shared/logic.mjs';
import {
  isAdministeredStatus, isCancelledStatus, isGivenStatus, isIvResource, parseIvNote, stableId, time12To24, usDateToIso,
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

/** Sign in with the saved eCW login. UNVERIFIED - see the note at the top of this file. */
export async function login(page, { url, username, password }) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const pass = page.locator('input[type="password"]');
  await page.locator('input[type="text"]:visible, input[type="email"]:visible').first().fill(username);
  if (!(await pass.first().isVisible().catch(() => false))) {
    await page.keyboard.press('Enter'); // user name and password are on separate steps
  }
  await pass.first().fill(password);
  await page.keyboard.press('Enter');
  // "Building your user experience" takes 20-25 seconds before the main menu appears.
  await page.locator('#jellybean-panelLink4').waitFor({ timeout: 120_000 });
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
  await settle(page);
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
const MAX_NOTES_PER_IV = 3;

/** Opens the patient's encounter list from a row of Office Visits and reads their IV prescriptions. */
async function readPatientPrescriptions(page, rowIndex, patientName, today) {
  const row = page.locator('#this-tableOV tbody tr').nth(rowIndex);
  await row.locator('td').nth(OV.visitType).click(); // a plain cell: selects the row without opening anything
  await page.locator('#officeVisitsBtnPH1').click(); // "Hub" (button.hub-btn also exists but is hidden)
  await page.locator('#phub_dialog').waitFor();
  await page.locator('#patient-hubLinkEncounters').click();
  await page.locator(`${ENC_ROWS} td`).first().waitFor();
  await settle(page);

  // Newest first (first page: the 200 most recent visits). Data rows have 20 cells.
  const rows = await page.locator(ENC_ROWS).evaluateAll((trs) =>
    trs.map((tr) => [...tr.children].filter((c) => c.tagName === 'TD').map((td) => td.innerText.trim())));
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

  const viewNote = async (dom) => {
    const box = page.locator(ENC_ROWS).nth(dom).locator('td').first().locator('input');
    await box.click();
    await page.locator('#enc-modal #Encounter-lookupBtn5').click(); // "View" (never "View Orders")
    const content = page.locator('#encounterPreviewContent');
    await content.waitFor();
    await settle(page);
    const note = parseIvNote(await content.innerText());
    await page.locator('#encounterPreviewApp button.close').first().click();
    await content.waitFor({ state: 'hidden' }).catch(() => {});
    await box.click(); // untick, so the next "View" opens only the next visit
    return note;
  };

  const found = [];
  for (const visits of byIv.values()) {
    // The newest note that has prescription dates gives the prescription. The treatment number is
    // typed by hand and often missing, so take it from the newest note of that same prescription
    // that has one, and remember that note's date. Nothing is calculated.
    let rx = null;
    let number = null;
    for (const visit of visits.slice(0, MAX_NOTES_PER_IV)) {
      const note = await viewNote(visit.dom);
      if (!note) continue;
      rx ??= { ...note, type: visit.type, date: visit.date };
      if (note.used !== null && note.prescribedDate === rx.prescribedDate) {
        number = { used: note.used, quantity: note.quantity, asOf: visit.date };
        break;
      }
    }
    if (!rx) continue;
    found.push({
      ecwId: stableId(rx.accountNumber || patientName, rx.type, rx.prescribedDate),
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
 */
export async function readAll(page, today, { budgetMs = 11 * 60_000 } = {}) {
  const started = Date.now();
  const appointments = [];
  const prescriptions = [];
  const done = new Set();
  let unread = 0;

  await openOfficeVisits(page);
  for (const { label, column } of IV_RESOURCES) {
    await showResource(page, label, today);
    const rows = (await readRows(page, '#this-tableOV tbody tr'))
      .map((cells, index) => ({ cells, index }))
      .filter(({ cells }) => cells.length > OV.status && cells[OV.patient] && time12To24(cells[OV.time]));

    for (const { cells, index } of rows) {
      const patientName = cells[OV.patient];
      if (isCancelledStatus(cells[OV.status])) continue;
      {
        appointments.push({
          ecwId: stableId(today, label, cells[OV.time], patientName),
          date: today, time: time12To24(cells[OV.time]), column, patientName,
          ivName: cells[OV.visitType],
          status: isGivenStatus(cells[OV.status]) ? 'given' : 'scheduled',
        });
      }
      if (isNonInfusion(cells[OV.visitType])) continue; // lab draw / port access: no IV prescription to read
      if (done.has(squash(patientName))) continue;
      done.add(squash(patientName));
      if (Date.now() - started > budgetMs) { unread++; continue; }
      try {
        // "Filter" clears every selected row; eCW refuses the Hub unless exactly one is selected.
        await showResource(page, label, today);
        const now = await readRows(page, '#this-tableOV tbody tr');
        const at = now.findIndex((c) => c[OV.patient] === patientName && c[OV.time] === cells[OV.time]);
        if (at < 0) throw new Error('row moved');
        prescriptions.push(...await readPatientPrescriptions(page, at, patientName, today));
      } catch {
        unread++; // deliberately not logged: the error text could contain what was on screen
      }
      if (!(await closePatientWindows(page))) {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#jellybean-panelLink4').waitFor({ timeout: 120_000 });
        await openOfficeVisits(page);
        await showResource(page, label, today);
      }
    }
  }
  return { prescriptions, appointments, unreadPatients: unread };
}
