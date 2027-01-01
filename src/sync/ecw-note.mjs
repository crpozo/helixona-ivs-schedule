// Writes one IV infusion note into eCW. This is the only code in the project that changes
// anything there; everything else only reads. It does what the clinic's training videos do, in the
// same order (docs/ecw-iv-note.md), from a plan made by src/shared/ecw-note.mjs.
//
// Ground rules, because this writes into a medical record:
//   - one visit only, named by date, IV column, time and patient. The chart that opens must show
//     the same patient, date and time, or nothing is typed;
//   - unless the clinic has allowed real patients, only eCW's test charts ("Test, ...");
//   - never into a locked note or one that already has an IV infusion form;
//   - every box is read back after it is set. If one is not right the browser is closed without
//     closing the form, which saves nothing;
//   - it never locks: a nurse reviews the note and locks it;
//   - steps are logged by name only, never what is on the screen.
import { addDays, norm } from '../shared/logic.mjs';
import { clock12, formFor, isTestChart, mayWrite } from '../shared/ecw-note.mjs';
import { nameMatch, time12To24 } from './ecw-parse.mjs';
import { openOfficeVisits, showResource, previousDay, jumpToDay, JUMP_FROM_DAYS, readRows, OV, IV_RESOURCES } from './ecw-screens.mjs';

/**
 * Why a note was not written, in words for the nurse. `saved`: part of it may already be in eCW. The reason goes to
 * the visit's own row and nowhere else (never to the log): it may quote a notice of eCW's, as the nurse would read it there.
 */
export class NoteStop extends Error {
  constructor(reason, { saved = false } = {}) { super(reason); this.name = 'NoteStop'; this.safe = true; this.saved = saved; }
}

export const MAX_DAYS_BACK = 45;
const HEAD = '#pnController .patient-identifier-span:visible'; // there are two; the one in the sticky bar is hidden until the note is scrolled
const WIN = '.modal.in#pn'; // the window a section of the note opens in; its x saves
const CLOSE = `${WIN} #pnModalBtn1`;
const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const usDate = (iso) => `${iso.slice(5, 7)}/${iso.slice(8)}/${iso.slice(0, 4)}`;
const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400e3);

let pause = 1; // tests run the same steps without eCW's waits
const wait = (page, ms) => page.waitForTimeout(Math.max(20, ms * pause));

/** Any notice eCW has put on top of the page, as text. */
const notices = (page) => page.evaluate(() => [...document.querySelectorAll('.bootstrap-dialog,.bootbox,.modal.in:not(#pn)')]
  .filter((e) => e.getBoundingClientRect().width > 0 && e.innerText.trim()).map((e) => e.innerText.trim().replace(/\s+/g, ' ')));

async function openVisit(page, today, plan, { realPatients, look = false, at = () => {} }) {
  const back = dayDiff(today, plan.date);
  if (back < 0 || back > MAX_DAYS_BACK) throw new NoteStop(`Notes can be sent for visits of the last ${MAX_DAYS_BACK} days only.`);
  const resource = IV_RESOURCES.find((r) => r.column === plan.column);
  if (!resource) throw new NoteStop('The visit is not in an IV column.');
  await openOfficeVisits(page);
  const day = addDays(today, -back);
  // A day far back is reached through the calendar, as the reading robot reaches it. One "previous day" at a time,
  // eCW is asked for a list at every step: they come back late, and the list on screen is then not that day's.
  if (back >= JUMP_FROM_DAYS) {
    if (!(await jumpToDay(page, day))) throw new NoteStop('eCW did not go to the day of the visit. Nothing was written. Try again in a few minutes.');
  } else for (let i = 0; i < back; i++) await previousDay(page);
  // A list that is late shows the one before it, or nothing: it is looked at more than once before the visit is said
  // not to be there. (What is logged: how many visits the list has, how many of this patient, how many at this time.)
  let same = [];
  for (let look2 = 0; look2 < 3; look2++) {
    if (look2) await wait(page, 4000);
    await showResource(page, resource.label, day);
    const all = (await readRows(page, '#this-tableOV tbody tr')).map((c, i) => ({ c, i })).filter(({ c }) => c.length > OV.patient);
    const hers = all.filter(({ c }) => norm(c[OV.patient]) === norm(plan.patientName));
    const rows = hers.filter(({ c }) => time12To24(c[OV.time]) === plan.time);
    same = rows.length > 1 ? rows.filter(({ c }) => norm(c[OV.visitType]) === norm(plan.visitType)) : rows;
    at(`visit:list:${all.length}:${hers.length}:${rows.length}:${same.length}`);
    if (same.length) break;
  }
  if (same.length !== 1) throw new NoteStop(same.length ? 'eCW has more than one visit like this one. Write the note in eCW by hand.' : 'The visit is no longer on the eCW schedule at that time.');

  await page.locator('#this-tableOV tbody tr').nth(same[0].i).locator('td').nth(OV.patient).locator('.spanName').click();
  const opened = await page.locator(HEAD).first().waitFor({ timeout: 90_000 * pause }).then(() => true, () => false);
  if (!opened) throw new NoteStop('The note did not open for editing. It may already be locked.');
  await wait(page, 5000);
  const name = (await page.locator(HEAD).first().innerText()).split(/\s{2,}|[^\p{L}\p{N}\s,.'"()-]/u)[0].trim();
  if (nameMatch(plan.patientName, name) !== 'same') throw new NoteStop('eCW opened another patient\'s chart. Nothing was written.');
  if (!mayWrite(name, { realPatients }) || !mayWrite(plan.patientName, { realPatients })) throw new NoteStop('Notes are sent only for eCW test patients for now.');
  const text = await page.locator('#pnController').first().innerText();
  const visit = /Date:\s*(\d\d\/\d\d\/\d{4})\s*Time:\s*(\d\d?:\d\d\s*[AP]M)/i.exec(text);
  if (!visit || visit[1] !== usDate(plan.date) || time12To24(visit[2]) !== plan.time) throw new NoteStop('eCW opened a different visit. Nothing was written.');
  const section = (label, next) => new RegExp(`${label}:([\\s\\S]*?)${next}:`).exec(text)?.[1] ?? '';
  const hasForm = /IV\s+Infusion\s+-/i.test(section('Procedures', 'Immunizations'));
  if (hasForm && !look) throw new NoteStop('This visit already has an IV infusion note in eCW.');
  const insurance = /Primary Insurance:\s*([^\n]*)/i.exec(text)?.[1] ?? '';
  const form = formFor(/^(Payer ID|Case Manager)/i.test(insurance) ? '' : insurance);
  if (look) return { form, hasForm };
  if (!form) throw new NoteStop('The insurance in eCW does not tell which IV form to use (cash, or both Medicare and Anthem). Write the note in eCW by hand.');
  return { form };
}

async function openSection(page, name) {
  await page.locator('#pnController a', { hasText: new RegExp(`^\\s*${name}:\\s*$`) }).first().click();
  const shown = await page.locator(WIN).waitFor({ timeout: 30_000 * pause }).then(() => true, () => false);
  if (!shown) {
    const said = (await notices(page)).join(' ');
    throw new NoteStop(/permission denied/i.test(said) ? `The robot's eCW user has no permission to edit ${name}.` : `${name} did not open in eCW.`);
  }
  await wait(page, 2500);
}

/** The ids of the radio buttons or tick boxes with this label, in the order they are on the form. */
const controls = (page, label, { loose = false } = {}) => page.evaluate(([want, any]) => {
  const flat = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const text = (e) => (e.labels?.[0]?.innerText || e.closest('label')?.innerText || e.parentElement.innerText || '').trim().replace(/\s+/g, ' ');
  const all = [...document.querySelectorAll('.modal.in#pn input[type=radio], .modal.in#pn input[type=checkbox]')].filter((e) => e.id && e.getBoundingClientRect().width > 0);
  const exact = all.filter((e) => (any ? flat(text(e)) === flat(want) : text(e) === want));
  return (exact.length ? exact : all.filter((e) => text(e).startsWith(want))).map((e) => e.id);
}, [label, loose]);

async function writeForm(page, plan, form, at) {
  const wrong = [];
  const flag = (what) => { wrong.push(what); at(`not-set:${what}`); };
  await openSection(page, 'Procedures');
  at('form:open');
  await page.locator(WIN).getByText('Dynamic', { exact: true }).first().click();
  await wait(page, 3000);
  await page.locator(WIN).getByText(form, { exact: true }).locator('visible=true').first().click();
  const byId = (id) => page.locator(`[id="${id}"]`);
  const one = async (label, nth = 0, opts) => {
    const ids = await controls(page, label, opts);
    if (!ids[nth]) throw new NoteStop(`The eCW form "${form}" has no "${label}".`);
    return ids[nth];
  };
  await page.waitForFunction((want) => [...document.querySelectorAll('.modal.in#pn input[type=radio]')].some((e) => (e.labels?.[0]?.innerText || e.parentElement.innerText || '').trim() === want), plan.treatment, { timeout: 45_000 * pause })
    .catch(() => { throw new NoteStop(`The eCW form "${form}" did not open.`); });
  await wait(page, 2500);
  if ((await page.locator(`${WIN} input[type=radio]:checked, ${WIN} input[type=checkbox]:checked`).count()) > 0) throw new NoteStop('The eCW form already has entries. Nothing was changed.');

  const tick = async (label, nth, opts) => {
    const box = byId(await one(label, nth, opts));
    await box.scrollIntoViewIfNeeded();
    if (!(await box.isChecked())) await box.click({ force: true });
    await wait(page, 120);
    if (!(await box.isChecked())) flag(opts?.person ? 'tick:nurse' : `tick:${squash(label).slice(0, 14)}`); // never part of a person's name
    return box;
  };
  // The n-th time box after a control; its date box is the one just before it.
  const when = async (control, n, time, what) => {
    at(`time:${what}`);
    const box = control.locator('xpath=following::input[starts-with(@id,"TimePicker")]').nth(n);
    await box.scrollIntoViewIfNeeded();
    const date = box.locator('xpath=preceding::input[@type="date"][1]');
    await date.fill(plan.date);
    await box.click(); await box.fill(clock12(time)); await box.press('Tab');
    await wait(page, 200);
    if ((await date.inputValue()) !== plan.date || squash(await box.inputValue()) !== squash(clock12(time))) flag(`time:${what}`);
  };
  // Marks the first of `selector` that comes after a piece of the form's own wording, or after a control.
  const after = async (where, selector, key) => {
    const found = await page.evaluate(([text, id, sel, mark]) => {
      const win = document.querySelector('.modal.in#pn');
      let anchor = id ? document.getElementById(id) : null;
      for (const w = document.createTreeWalker(win, NodeFilter.SHOW_TEXT); !anchor && w.nextNode();) {
        if (w.currentNode.textContent.replace(/\s+/g, ' ').includes(text) && w.currentNode.parentElement.getBoundingClientRect().width > 0) anchor = w.currentNode;
      }
      const hit = anchor && [...win.querySelectorAll(sel)].find((d) => d.getBoundingClientRect().width > 0 && (anchor.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING));
      if (hit) hit.setAttribute('data-ivs', mark);
      return Boolean(hit);
    }, [typeof where === 'string' ? where : '', typeof where === 'string' ? '' : where.id, selector, key]);
    if (!found) throw new NoteStop(`The eCW form "${form}" has no place for ${key}.`);
    return page.locator(`${WIN} [data-ivs="${key}"]`);
  };
  // A drop-down: its button opens a list of rows named by their title; the choice then shows as a badge.
  const choose = async (where, key, value, pickFrom) => {
    at(`list:${key.replace(/\s/g, '-')}`);
    const box = await after(where, '.display-drop-down', key);
    const rows = box.locator('ul.list-multiSelect-search tr[title]');
    for (let i = 0; i < 3 && !(await rows.count()); i++) {
      await box.scrollIntoViewIfNeeded();
      await box.locator('button.btnDD').first().click();
      await rows.first().waitFor({ timeout: 2500 * Math.max(pause, 0.2) }).catch(() => {});
    }
    const titles = await rows.evaluateAll((trs) => trs.map((tr) => tr.getAttribute('title').trim()));
    const want = pickFrom ? pickFrom(titles) : value;
    const i = want ? titles.indexOf(want) : -1;
    if (i < 0) throw new NoteStop(pickFrom ? `The eCW form does not offer this ${key}. Write the note in eCW by hand.` : `The eCW form has no "${value}" for ${key}.`);
    // Long lists scroll inside a small box of eCW's own; if the pointer cannot reach the row, the row is clicked directly.
    await rows.nth(i).evaluate((tr) => tr.scrollIntoView({ block: 'center' }));
    await rows.nth(i).getByText(want, { exact: true }).first().click({ timeout: 5000 })
      .catch(() => rows.nth(i).evaluate((tr) => (tr.querySelector('span span') ?? tr.querySelector('td') ?? tr).click()));
    await wait(page, 600);
    const shown = await box.locator('.badges-text').evaluateAll((es) => es.map((e) => (e.getAttribute('title') || e.textContent).trim()));
    if (shown.length !== 1 || shown[0] !== want) flag(`list:${key.replace(/\s/g, '-')}`);
    return box;
  };

  at('form:fill');
  const expected = [];
  const set = async (label, nth, opts) => { const box = await tick(label, nth, opts); expected.push(await box.getAttribute('id')); return box; };
  await set(plan.treatment);
  await choose('Ordering Provider', 'ordering provider', '', (texts) => orderingProvider(plan.prescriber, texts));
  await choose('After informed consent was obtained', 'IV site', plan.site);
  if (plan.portFlushed) await set('Port flushed?');
  // The three forms (by insurance) are not worded alike everywhere: "1 Gram" is "1 gram" in one, "B Complex 100" is
  // "B-Complex 100" in another. Such boxes are found by their letters and digits alone.
  const alike = { loose: true };
  if (plan.rocephin) {
    const r = await set('Rocephin');
    await set(plan.rocephin.dose, 0, alike);
    await when(r, 0, plan.rocephin.time, 'rocephin');
  }
  const section = `Primary Infusion - ${plan.ascorbic ? 'Ascorbic Acid' : 'Non-Ascorbic Acid'}`;
  const primary = await choose(section, 'primary infusion', plan.primary);
  // With some IVs the form then asks how much NAD (a line of its own appears). An amount that nobody recorded is not made up.
  const asksNad = await page.evaluate(() => {
    for (const w = document.createTreeWalker(document.querySelector('.modal.in#pn'), NodeFilter.SHOW_TEXT); w.nextNode();) {
      const said = w.currentNode.textContent; // "Concurrent Infusion:" opens the line that asks; the list of materials has a heading that ends with it
      if (/Concurrent Infusion\s*:/.test(said) && !/Materials/i.test(said) && w.currentNode.parentElement.getBoundingClientRect().width > 0) return true;
    }
    return false;
  });
  if (asksNad && !plan.nad) throw new NoteStop('eCW asks how much NAD was given with this IV. Record "NAD (mg)" in the Treatment Log, then send again.');
  if (plan.nad) await choose('Concurrent Infusion', 'NAD amount', plan.nad);
  const first = primary.locator('input').first();
  await when(first, 0, plan.start, 'start');
  await when(first, 1, plan.stop, 'stop');
  await set(plan.total, plan.ascorbic ? 0 : 1);
  for (const p of plan.pushes) await when(await set(p.name, 0, alike), 0, p.time, 'push');
  for (const e of plan.extras) await when(await set(e.dose, e.nth), 0, e.time, 'extra');
  if (plan.glutathione) {
    const g = await set('Glutathione');
    await when(g, 0, plan.glutathione.start, 'glut-start');
    await when(g, 1, plan.glutathione.stop, 'glut-stop');
    // How much: a list of amounts ("1,000mg") in one form, of volumes ("5mL (1000mg)") in another, and boxes with those volumes in the third.
    const mg = Number(plan.glutathione.amount.replace(/\D/g, ''));
    const volume = `${mg / 200}mL (${mg}mg)`;
    if ((await controls(page, volume)).length) await set(volume);
    else await choose({ id: await g.getAttribute('id') }, 'glutathione amount', '', (titles) => titles.find((t) => Number((/\(([\d,]+)\s*mg\)/i.exec(t)?.[1] ?? t).replace(/\D/g, '')) === mg));
  }
  if (plan.oxygen) {
    for (const [label, time] of [['Oxygen Start:', plan.oxygen.start], ['Oxygen Stop:', plan.oxygen.stop]]) {
      const date = await after(label, 'input[type="date"]', label.toLowerCase().replace(/\W+/g, '-'));
      await when(date, 0, time, 'oxygen');
    }
  }
  for (const m of plan.materials) await set(m);
  // "Administered by" and "Note verified by" must be the same person (the clinic's rule).
  const nurse = await controls(page, plan.nurse, { loose: true });
  if (nurse.length !== 2) throw new NoteStop(`The eCW form does not list ${plan.nurse} under "Administered by". Ask for the name to be added in eCW.`);
  for (const nth of [0, 1]) await set(plan.nurse, nth, { loose: true, person: true });

  // Nothing but what the plan says may be ticked.
  const ticked = await page.locator(`${WIN} input[type=radio]:checked, ${WIN} input[type=checkbox]:checked`).evaluateAll((es) => es.filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.id));
  if (ticked.length !== expected.length || ticked.some((id) => !expected.includes(id))) flag('ticks-differ');
  if (wrong.length) throw new NoteStop('eCW did not take every entry, so the note was not saved. Try again, or write it in eCW by hand.');
  return expected.length;
}

/**
 * The form's option for whoever prescribed: the one with the same name (eCW spells some names two
 * ways, so one letter may differ), or "NP/PA" when the prescriber's title says so. Else undefined.
 */
export function orderingProvider(prescriber, options) {
  const words = (s) => (String(s || '').toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !/^(fnp|dnp|aprn|pac)$/.test(w));
  const near = (a, b) => {
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
    const [s, l] = a.length <= b.length ? [a, b] : [b, a];
    let i = 0;
    while (i < s.length && s[i] === l[i]) i++;
    return s.length === l.length ? s.slice(i + 1) === l.slice(i + 1) : s.slice(i) === l.slice(i + 1);
  };
  const mine = words(prescriber);
  const named = options.filter((o) => { const w = words(o); return w.length >= 2 && w.every((x) => mine.some((y) => near(x, y))); });
  if (named.length === 1) return named[0];
  return /\b(F?NP|PA|PA-C|FNP-C|DNP)\b/.test(String(prescriber || '')) ? options.find((o) => /^NP\s*\/\s*PA$/i.test(o)) : undefined;
}

/**
 * What a notice the robot does not know looks like from outside: its heading and the words on its buttons, which are
 * eCW's own. Never what it says (that can name the patient): a heading with a comma, a digit or a word of the
 * patient's name is left out too.
 */
async function noticeShape(page, patientName) {
  const { title, buttons, text } = await page.evaluate(() => {
    const top = [...document.querySelectorAll('.bootstrap-dialog,.bootbox,.modal.in:not(#pn)')].filter((e) => e.getBoundingClientRect().width > 0 && e.innerText.trim()).at(-1);
    const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ');
    const head = clean(top?.querySelector('.bootstrap-dialog-title, .modal-title, .modal-header h4, .modal-header h3')?.innerText);
    const buttons = top ? [...top.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => clean(b.innerText).slice(0, 20)).filter((t) => /^[A-Za-z' ]+$/.test(t)).slice(0, 5) : [];
    // What it says: its own message where eCW marks one, else everything but the heading and the buttons.
    let text = clean(top?.querySelector('.bootstrap-dialog-message, .bootbox-body, .modal-body')?.innerText) || clean(top?.innerText);
    if (head && text.startsWith(head)) text = text.slice(head.length).trim();
    for (const b of [...buttons].reverse()) if (text.endsWith(b)) text = text.slice(0, -b.length).trim();
    return { title: head.slice(0, 60), buttons, text: text.slice(0, 240) };
  });
  const hers = (String(patientName || '').toLowerCase().match(/\p{L}{3,}/gu) ?? []);
  const safe = title && !/[,\d]/.test(title) && !hers.some((w) => title.toLowerCase().includes(w));
  return { shape: `${safe ? `“${title}”` : 'a window'}${buttons.length ? ` with ${buttons.map((b) => `“${b}”`).join(', ')}` : ''}`, buttons, text };
}

/**
 * Closing the form saves it. eCW then asks up to three things; any other question stops the robot. A notice with
 * nothing to choose (one button, "OK" or "Close") only tells something: it is closed, as a person would close it,
 * and what it said is kept. That is how eCW says why it will not save a form: the row then says it in eCW's words.
 */
async function saveForm(page, at, plan) {
  at('form:save');
  let closes = 0, told = 0, why = ''; // how often the form's x was pressed, how often eCW told something, and what
  const refused = () => new NoteStop(`eCW would not save the IV form. It said: “${why}” Nothing was saved. Correct it and send again, or write the note in eCW by hand.`);
  for (let step = 0; step < 12; step++) {
    const ack = page.getByRole('button', { name: 'Acknowledge', exact: true }).locator('visible=true');
    if (await ack.count()) { await ack.first().click(); await wait(page, 4000); continue; } // "Formatting Issues": information only
    const said = await notices(page);
    const top = said.at(-1) ?? '';
    const press = /want to continue/i.test(top) ? /^\s*yes\s*$/i : /ICD\s*-\s*CPT/i.test(top) ? /^\s*ok\s*$/i : null;
    if (press) {
      await page.locator('.bootbox:visible button:visible, .bootstrap-dialog:visible button:visible, .modal.in:not(#pn) button:visible', { hasText: press }).last().click();
      await wait(page, 4000);
      continue;
    }
    if (top) {
      const notice = await noticeShape(page, plan?.patientName).catch(() => ({ shape: 'a window', buttons: [], text: '' }));
      at(`asked:${notice.shape}`); // what it looked like, never what it said: that is for the row alone
      if (notice.buttons.length === 1 && /^(ok|close)$/i.test(notice.buttons[0])) {
        why = notice.text || why;
        if (told++ >= 2) throw refused();
        await page.locator('.bootbox:visible button:visible, .bootstrap-dialog:visible button:visible, .modal.in:not(#pn) button:visible', { hasText: /^\s*(ok|close)\s*$/i }).last().click();
        await wait(page, 3000);
        continue;
      }
      // A question is never answered. The row says what it looked like and what it asked.
      throw new NoteStop(`eCW asked something the robot does not know while saving (${notice.shape})${notice.text ? `: “${notice.text}”` : ''}. Open the note in eCW and check it.`, { saved: closes > 0 });
    }
    if (!(await page.locator(WIN).isVisible())) return;
    if (closes++ >= 2 + told) { // (once more after each thing eCW told)
      if (why) throw refused(); // the form is still open: eCW kept none of it
      throw new NoteStop('The eCW form would not close. Open the note in eCW and check it.', { saved: true });
    }
    await page.locator(CLOSE).first().click();
    await wait(page, 5000);
  }
  throw new NoteStop('Saving the eCW form did not finish. Open the note in eCW and check it.', { saved: true });
}

async function closeSection(page, name) {
  await page.locator(CLOSE).first().click();
  await page.locator(WIN).waitFor({ state: 'hidden', timeout: 30_000 * pause }).catch(() => { throw new NoteStop(`${name} would not close in eCW. Open the note and check it.`, { saved: true }); });
  await wait(page, 2500);
}

/** Rows of the Assessment window's left side: search results above "Selected Assessment(s)", chosen ones below. */
const assessmentRows = (page) => page.evaluate(() => {
  const win = document.querySelector('.modal.in#pn');
  const box = win.getBoundingClientRect();
  const mark = [...win.querySelectorAll('*')].find((e) => e.children.length === 0 && /^Selected Assessment\(s\)$/.test(e.textContent.trim()))?.getBoundingClientRect().y ?? 0;
  return [...win.querySelectorAll('tr')].map((tr, i) => ({ i, b: tr.getBoundingClientRect(), text: tr.innerText.trim().replace(/\s+/g, ' ') }))
    .filter((r) => r.b.width > 0 && r.b.x < box.x + box.width * 0.3 && /^[A-Z]\d/.test(r.text.replace(/^\d+\s+/, '')))
    .map((r) => ({ i: r.i, text: r.text.replace(/^\d+\s+/, ''), chosen: r.b.y > mark }));
});

async function addAssessments(page, plan, at) {
  at('assessment');
  await openSection(page, 'Assessment');
  const flat = (s) => squash(String(s).replace(/\([^)]*\)/g, ''));
  for (const d of plan.diagnoses) {
    if ((await assessmentRows(page)).some((r) => r.chosen && r.text.startsWith(`${d.code} `))) continue;
    const search = page.locator(`${WIN} input.v2-assessment-search-box`).first();
    await search.click(); await search.fill(''); await search.pressSequentially(d.code, { delay: 60 * pause });
    await wait(page, 3000);
    const found = (await assessmentRows(page)).filter((r) => !r.chosen && r.text.startsWith(`${d.code} `));
    const name = (r) => r.text.slice(d.code.length + 1);
    // One code can have several names. Take the prescription's own; if the prescription's runs on
    // into other words, the longest it starts with; if eCW's only adds to it (", unspecified"), that one.
    const exact = found.filter((r) => flat(name(r)) === flat(d.name));
    const within = found.filter((r) => d.name && flat(d.name).startsWith(flat(name(r)))).sort((x, y) => y.text.length - x.text.length);
    const longer = found.filter((r) => d.name && flat(name(r)).startsWith(flat(d.name)));
    const row = found.length === 1 ? found[0] : exact[0] ?? within[0] ?? (longer.length === 1 ? longer[0] : undefined);
    if (!row) throw new NoteStop(`eCW ${found.length ? 'has several diagnoses' : 'found nothing'} for ${d.code}. The IV form is saved: add the assessments in eCW by hand.`, { saved: true });
    await page.locator(`${WIN} tr`).nth(row.i).getByText(d.code, { exact: true }).first().click();
    await wait(page, 2000);
    if (!(await assessmentRows(page)).some((r) => r.chosen && r.text.startsWith(`${d.code} `))) throw new NoteStop(`eCW did not add ${d.code}. The IV form is saved: finish the assessments in eCW by hand.`, { saved: true });
  }
  await closeSection(page, 'Assessment');
}

const VITALS = [['bp', '*BP'], ['hr', '*HR'], ['rr', '*RR'], ['temp', '*Temp'], ['o2', '*Oxygen']];
async function addVitals(page, plan, at) {
  at('vitals');
  await openSection(page, 'Vitals');
  const row = page.locator(`${WIN} tr[id^="vital"]`).filter({ hasText: /\d\d-\d\d-\d{4}\s*\*/ }).first(); // the star marks this visit
  if (!(await row.innerText().catch(() => '')).includes(`${usDate(plan.date).replace(/\//g, '-')}*`)) throw new NoteStop('The vitals row of this visit was not found. The IV form is saved: add the vitals in eCW by hand.', { saved: true });
  for (const [key, label] of VITALS) {
    const input = row.locator(`input[data-fieldlabel^="${label}"]`).first();
    const there = (await input.inputValue()).trim();
    if (there === plan.vitals[key]) continue;
    if (there) throw new NoteStop('eCW already has different vitals for this visit. They were left as they are: check them in eCW.', { saved: true });
    await input.locator('xpath=ancestor::td[1]').click();
    await input.waitFor({ state: 'visible', timeout: 5000 });
    await input.fill(plan.vitals[key]); await input.press('Tab');
    await wait(page, 700);
    if ((await input.inputValue()).trim() !== plan.vitals[key]) throw new NoteStop('eCW did not take the vitals. The IV form is saved: add the vitals in eCW by hand.', { saved: true });
  }
  await closeSection(page, 'Vitals');
}

/**
 * Is everything the plan says in the finished note's text? Returns { missing, cptCodes }, `missing`
 * naming the kinds of thing not found (never their content). The wording is eCW's own.
 */
export function checkNote(noteText, plan, form) {
  const text = String(noteText).replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ');
  const day = usDate(plan.date);
  const stamp = (t) => `${day} ${clock12(t)}`;
  const v = plan.vitals;
  const must = [
    // Each one that was taken (temperature and oxygen may not have been).
    ...[`BP: ${v.bp} mm Hg`, `HR: ${v.hr} /min`, `RR: ${v.rr} /min`, v.temp && `Temp: ${v.temp} F`, v.o2 && `Oxygen sat %: ${v.o2} %`].filter(Boolean).map((want) => ['vitals', want]),
    ...plan.diagnoses.map((d) => ['assessment', `- ${d.code}`]),
    ['form', form], ['treatment', `Treatment: ${plan.treatment}`], ['site', `the ${plan.site} was cleaned`],
    ['start', `Start Date/Time: ${stamp(plan.start)}`], ['stop', `Stop Date/Time: ${stamp(plan.stop)}`], ['total', `Total Infusion Time: ${plan.total}`],
    ...plan.pushes.flatMap((p) => [['push', p.name], ['push-time', `Push Time: ${stamp(p.time)}`]]),
    ...(plan.rocephin ? [['rocephin', `Dosage: ${plan.rocephin.dose}`], ['rocephin', `Push Time: ${stamp(plan.rocephin.time)}`]] : []),
    ...plan.extras.map((e) => ['extra', `: ${e.dose} ${stamp(e.time)}`]),
    ...(plan.oxygen ? [['oxygen', `Oxygen Start: ${stamp(plan.oxygen.start)}`], ['oxygen', `Oxygen Stop: ${stamp(plan.oxygen.stop)}`]] : []),
    ...(plan.glutathione ? [['glutathione', `Start Time: ${stamp(plan.glutathione.start)}`], ['glutathione', `Stop Time: ${stamp(plan.glutathione.stop)}`]] : []),
    ...plan.materials.map((m) => ['material', m]),
  ];
  // A push's name and Rocephin's dose are worded a little differently from form to form ("B-Complex 100", "1 gram").
  const flat = squash(text);
  const missing = must.filter(([what, want]) => !(what === 'push' || what === 'rocephin' ? flat.includes(squash(want)) : text.includes(want))).map(([what]) => what);
  const count = (re) => (text.match(re) ?? []).length;
  if (count(/Push Time:/g) !== plan.pushes.length + (plan.rocephin ? 1 : 0)) missing.push('push-count');
  if (count(/^\s*(Zofran|Toradol|Benadryl): \d+mg \d\d\//gm) !== plan.extras.length) missing.push('extra-count');
  if (/Port flushed/i.test(text) !== plan.portFlushed) missing.push('port');
  const names = [...text.matchAll(/(Administered by|Note verified by):\s*([^\n]+)/g)].map((m) => squash(m[2]));
  if (names.length !== 2 || names.some((n) => n !== squash(plan.nurse))) missing.push('nurse');
  const cptCodes = count(/^\s*[0-9A-Z]{5} /gm) ? (/Procedure Codes:([\s\S]*)$/.exec(text)?.[1].match(/^\s*[0-9A-Z]{5} /gm) ?? []).length : 0;
  if (!cptCodes) missing.push('cpt');
  return { missing: [...new Set(missing)], cptCodes };
}

/** Reads the finished note back. Returns the number of CPT codes. */
async function readBack(page, plan, form, at) {
  at('read-back');
  const { missing, cptCodes } = checkNote(await page.locator('#pnController').first().innerText(), plan, form);
  for (const what of missing) at(`read-back-missing:${what}`);
  if (missing.length) throw new NoteStop('The note is in eCW but does not read back as expected. Review it in eCW before locking it.', { saved: true });
  return cptCodes;
}

/**
 * Diagnostic, run by hand: what one IV infusion form offers. Its boxes to tick in the order they stand, with the
 * form's own wording before each, and every drop-down's choices. Only on one of eCW's own test charts. Nothing is
 * ticked, chosen or typed; each drop-down's own button is pressed so that its list fills. The form is never closed
 * (closing is what saves), so eCW keeps nothing. People's names (who orders, who gives) are counted, not copied.
 */
export async function lookAtForm(page, today, visit, { form = 'IV Infusion - OVC/ONVC', at = () => {}, waits = 1 } = {}) {
  pause = waits;
  if (!isTestChart(visit.patientName)) throw new NoteStop('The forms are looked at on eCW test charts only.');
  at('visit');
  const { hasForm } = await openVisit(page, today, visit, { realPatients: false, look: true, at });
  await openSection(page, 'Procedures');
  at('form:open');
  await page.locator(WIN).getByText('Dynamic', { exact: true }).first().click();
  await wait(page, 9000); // a form already saved in the note loads by itself: let it, before choosing one
  const link = page.locator(WIN).getByText(form, { exact: true }).locator('visible=true').first();
  if (!(await link.count())) throw new NoteStop(`eCW offers no form "${form}".`);
  await link.click();
  await page.waitForFunction(() => document.querySelectorAll('.modal.in#pn input[type=radio]').length > 5, null, { timeout: 45_000 * pause })
    .catch(() => { throw new NoteStop(`The eCW form "${form}" did not open.`); });
  await wait(page, 4000);
  at('form:read');
  const boxes = page.locator(`${WIN} .display-drop-down`);
  const lists = [];
  for (let i = 0, n = await boxes.count(); i < n; i++) {
    const rows = boxes.nth(i).locator('ul.list-multiSelect-search tr[title]');
    for (let tries = 0; tries < 3 && !(await rows.count()); tries++) {
      await boxes.nth(i).locator('button.btnDD').first().evaluate((b) => b.click()).catch(() => {}); // the button itself, wherever the page is scrolled
      await rows.first().waitFor({ state: 'attached', timeout: 2500 * Math.max(pause, 0.2) }).catch(() => {});
    }
    lists.push(await rows.evaluateAll((trs) => trs.map((tr) => tr.getAttribute('title').trim())));
  }
  const items = await page.evaluate(() => {
    const win = document.querySelector('.modal.in#pn');
    const shown = (e) => e.getBoundingClientRect().width > 0;
    const clean = (s) => String(s || '').trim().replace(/\s+/g, ' ');
    const label = (e) => clean(e.labels?.[0]?.innerText || e.closest('label')?.innerText || e.parentElement.innerText).slice(0, 90);
    const out = [];
    let words = '', people = false, list = 0;
    for (const w = document.createTreeWalker(win, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT); w.nextNode();) {
      const e = w.currentNode;
      if (e.nodeType === 3) {
        if (!e.parentElement.closest('ul.list-multiSelect-search, script, style')) words = clean(`${words} ${e.textContent}`).slice(-200);
        if (/(Administered|verified) by/i.test(e.textContent)) people = true;
      } else if (e.matches('.section-header')) { out.push({ kind: 'section', text: clean(e.innerText).slice(0, 90) }); words = ''; people = false; }
      else if (e.matches('input[type=radio], input[type=checkbox]')) out.push({ kind: e.type === 'radio' ? 'radio' : 'tick', ...(people ? { person: true } : { text: label(e) }), shown: shown(e), before: people ? '' : words.slice(-70) });
      else if (e.matches('.display-drop-down')) { out.push({ kind: 'list', list: list++, shown: shown(e), before: words.slice(-110) }); words = ''; }
      else if (e.matches('input[id^="TimePicker"]')) { out.push({ kind: 'time', shown: shown(e), before: words.slice(-50) }); words = ''; }
    }
    return out;
  });
  // Whoever may order is a list of people: how many, and whether "NP/PA" is among them, is all that is kept.
  let n = 0;
  for (const item of items) {
    if (item.kind !== 'list') continue;
    const options = lists[n++] ?? [];
    item.options = /Ordering Provider/i.test(item.before) ? [`(${options.length} people)`, ...options.filter((o) => /^NP\s*\/\s*PA$/i.test(o))] : options;
  }
  return { form, hasForm, items };
}

/**
 * Read only: how a visit's note stands in eCW against what was to be written. It opens the note and reads it, and
 * presses nothing in it. For a row whose sending stopped part-way ("check"): is the IV form there, and what of the
 * plan does the note not say yet? Returns { hasForm, form, missing, cptCodes }; `missing` names kinds of thing
 * (as `checkNote` does), never what the note says.
 */
export async function readVisitNote(page, today, plan, { realPatients = false, at = () => {}, waits = 1 } = {}) {
  pause = waits;
  if (!mayWrite(plan.patientName, { realPatients })) throw new NoteStop('Notes are sent only for eCW test patients for now.');
  at('visit');
  const { form, hasForm } = await openVisit(page, today, plan, { realPatients, look: true, at });
  at('read-back');
  const { missing, cptCodes } = checkNote(await page.locator('#pnController').first().innerText(), plan, form || 'IV Infusion - ');
  return { hasForm, form, missing, cptCodes };
}

/**
 * Writes the note for `plan` into the visit's progress note and leaves it unlocked.
 * Returns { form, cptCodes }. Throws NoteStop with the reason when it stops.
 */
export async function writeIvNote(page, today, plan, { realPatients = false, at = () => {}, waits = 1, dryRun = false } = {}) {
  pause = waits;
  if (!mayWrite(plan.patientName, { realPatients })) throw new NoteStop('Notes are sent only for eCW test patients for now.');
  at('visit');
  const { form } = await openVisit(page, today, plan, { realPatients, at });
  let saved = false;
  try {
    const ticks = await writeForm(page, plan, form, at);
    // A trial fills and checks the form, then leaves without closing it: eCW keeps nothing.
    if (dryRun) return { form, ticks, dryRun: true };
    saved = true; // from here on the form may be in eCW
    await saveForm(page, at, plan);
    await addAssessments(page, plan, at);
    await addVitals(page, plan, at);
    return { form, cptCodes: await readBack(page, plan, form, at) };
  } catch (err) {
    if (err instanceof NoteStop) throw err;
    // A step that broke in the browser: its message can quote the screen, so it is not passed on.
    at(`failed:${err?.name ?? 'Error'}`);
    throw new NoteStop(saved ? 'The robot stopped part-way. Part of the note may be in eCW: open it and check it.' : 'The robot could not fill the eCW form. Nothing was saved.', { saved });
  }
}
