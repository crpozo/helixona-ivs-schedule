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
  isCancelledStatus, isGivenStatus, isIvResource, parseIvNote, stableId, time12To24, usDateToIso,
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

/** Opens the patient's encounter list from a row of Office Visits and reads their IV prescriptions. */
async function readPatientPrescriptions(page, rowIndex, patientName) {
  const row = page.locator('#this-tableOV tbody tr').nth(rowIndex);
  await row.locator('td').nth(OV.visitType).click(); // a plain cell: selects the row without opening anything
  await page.locator('#officeVisitsBtnPH1').click(); // "Hub" (button.hub-btn also exists but is hidden)
  await page.locator('#phub_dialog').waitFor();
  await page.locator('#patient-hubLinkEncounters').click();
  const modal = page.locator('#enc-modal');
  await modal.locator('tr.fontcss').first().waitFor();
  await settle(page);

  // Newest first. For each kind of IV, the latest visit where it was actually given holds
  // the current prescription and the running count.
  const encounters = await readRows(page, '#enc-modal tr.fontcss');
  const given = encounters
    .map((cells, index) => ({ index, type: cells[ENC.type], date: usDateToIso(cells[ENC.date]), cells }))
    .filter((e) => isIvResource(e.cells[ENC.resource]) && isGivenStatus(e.cells[ENC.status]) && !isNonInfusion(e.type));
  const latestByIv = new Map();
  for (const e of given) {
    const key = squash(e.type);
    if (key && !latestByIv.has(key)) latestByIv.set(key, e);
  }

  const found = [];
  for (const { index, type } of latestByIv.values()) {
    const box = modal.locator('tr.fontcss').nth(index).locator('td').first().locator('input');
    await box.click();
    await modal.locator('#Encounter-lookupBtn5').click(); // "View" (never "View Orders")
    const content = page.locator('#encounterPreviewContent');
    await content.waitFor();
    await settle(page);
    const note = parseIvNote(await content.innerText());
    await page.locator('#encounterPreviewApp button.close').first().click();
    await content.waitFor({ state: 'hidden' }).catch(() => {});
    await box.click(); // untick, so the next "View" opens only the next visit
    if (!note) continue;
    const ivName = note.ivName || type;
    // Some notes say "Treatment #: tbd". Then count the visits where this IV was given under
    // this prescription (between its start and end dates).
    const used = note.used ?? given.filter((e) => squash(e.type) === squash(type) && e.date >= note.prescribedDate && e.date <= note.expDate).length;
    found.push({
      ecwId: stableId(note.accountNumber || patientName, ivName, note.prescribedDate),
      patientName, ivName,
      prescribedDate: note.prescribedDate, expDate: note.expDate,
      quantity: note.quantity, used, prescriber: note.prescriber,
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
        prescriptions.push(...await readPatientPrescriptions(page, at, patientName));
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
