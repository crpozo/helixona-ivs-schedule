// Runs every morning at 6:00 AM America/Los_Angeles (see template.yaml), once per IV column:
// reading all three in one run does not leave room inside Lambda's 15-minute limit.
import { createHash } from 'node:crypto';
import { getStore } from '../shared/store.mjs';
import { IV_COLUMNS, mergeSameOrders, norm, todayPT } from '../shared/logic.mjs';
import { putNote } from '../shared/notes.mjs';
import { fetchEcwData, lookEcwForm, readEcwNote, writeEcwNote, EcwNotConfiguredError } from './ecw.mjs';
import { buildNote, isTestChart, mayWrite, useFormBook } from '../shared/ecw-note.mjs';
import { useRecipeBook, withChosenIv } from '../shared/log.mjs';
import { applySync } from './apply.mjs';
import { FIRST_READ_DAYS, MAX_PROVIDER_NOTES_FIRST } from './ecw-screens.mjs';
import { loadBook } from './recipes.mjs';

async function loadCredentials() {
  if (!process.env.ECW_SECRET_ARN) return null;
  const { SecretsManagerClient, GetSecretValueCommand } = await import('@aws-sdk/client-secrets-manager');
  const out = await new SecretsManagerClient({}).send(
    new GetSecretValueCommand({ SecretId: process.env.ECW_SECRET_ARN }),
  );
  return JSON.parse(out.SecretString || '{}');
}

// Visits older than this are not kept on the site: a day that far back is read only to find its patients and
// their prescriptions. What was read of each patient, and when, is kept with the patient (`read` records).
export const KEEP_VISITS_DAYS = 75; // a little more than the 60 days over which the site counts a prescription's use

export async function runSync({ store, fetch = fetchEcwData, credentials, column, daysBack = 0, readSince = '', saveNote = putNote, deadline, book } = {}) {
  const id = column ? `lastSync-${column}` : 'lastSync';
  store ??= await getStore();
  const startedAt = new Date().toISOString();
  try {
    credentials ??= await loadCredentials();
    // Going through past days is for finding patients the site does not have yet, so anyone read in
    // the last week (or fully read since `readSince`, to read everyone again once) is skipped. The morning run always reads everyone on the day's schedule.
    const weekAgo = new Date(Date.now() - 7 * 86400e3).toISOString();
    const appts = await store.list('appt');
    const readItems = await store.list('read');
    // A full read used to stop at 8 provider notes; whoever reached that is read in full again.
    const cutShort = new Set(readItems.filter((r) => !r.limit
      && Object.keys(r.visits ?? {}).filter((k) => !/^(web|tel)$/i.test(k.split('|')[2])).length >= 8).map((r) => r.patient));
    // A full read used to go back one year; whoever was read that far is read in full again, to the present reach.
    const readOf = new Map(readItems.map((r) => [r.patient, r]));
    const reach = (patient) => readOf.get(patient)?.days ?? 365;
    const fullyRead = new Set([...appts.filter((a) => a.fullRead).map((a) => norm(a.patientName)), ...readItems.filter((r) => r.fullAt).map((r) => r.patient)]);
    const history = new Set([...fullyRead].filter((p) => !cutShort.has(p) && reach(p) >= FIRST_READ_DAYS));
    // When each patient was last read: said by their visits on file, or, where those are too old to be kept, by what was read of them.
    const lastRead = new Map();
    const readAt = (patient, at) => { if (at && at > (lastRead.get(patient) ?? '')) lastRead.set(patient, at); };
    for (const a of appts) readAt(norm(a.patientName), a.rxReadAt);
    for (const r of readItems) readAt(r.patient, r.readAt);
    const known = new Set(daysBack ? [...lastRead].filter(([patient, at]) => at > (readSince || weekAgo) && (!readSince || history.has(patient))).map(([patient]) => patient) : []);
    const cache = new Map(readItems.map((r) => [r.patient, r.visits ?? {}]));
    // Prescriptions saved from each patient's Global Alerts on earlier runs, so one whose alert was corrected can give way.
    const alertsBefore = new Map(readItems.map((r) => [r.patient, r.alerts ?? []]));
    // The telephone and web encounters eCW would not open for each patient (assigned to someone who has left), to try again.
    const blockedBefore = new Map(readItems.map((r) => [r.patient, r.blocked ?? []]));
    // The clinic's recipe book names orders whose note leaves the IV's name blank. Without it the run goes on, and those stay unnamed.
    book = book === undefined ? await loadBook() : book;
    const data = await fetch({ credentials, today: todayPT(), only: column, saveNote, daysBack, known, history, cache, deadline, book, alertsBefore, blockedBefore });
    const fullNow = new Set(data.appointments.filter((a) => a.fullRead).map((a) => norm(a.patientName)));
    const tooOld = daysBack > KEEP_VISITS_DAYS;
    const result = { ...await applySync(store, tooOld ? { ...data, appointments: [], covered: undefined } : data), unreadPatients: data.unreadPatients ?? 0, problems: { ...data.problems, ...(book || !(process.env.NOTES_BUCKET || process.env.RECIPES_FILE) ? {} : { 'recipe-book-not-read': 1 }) } };
    for (const [patient, { visits, blocked, alerts }] of Object.entries(data.reads ?? {})) {
      const full = fullNow.has(patient);
      await store.put('read', { id: createHash('sha256').update(patient).digest('hex').slice(0, 24), patient, visits: { ...cache.get(patient), ...visits }, blocked,
        alerts: alerts ?? alertsBefore.get(patient) ?? [], // kept as they were when the alerts could not be read
        readAt: startedAt, fullAt: full ? startedAt : readOf.get(patient)?.fullAt,
        // How far back this patient's last full read went: only a full read moves it.
        days: full ? FIRST_READ_DAYS : reach(patient),
        // Only a full read lifts the mark.
        ...(full || !cutShort.has(patient) ? { limit: MAX_PROVIDER_NOTES_FIRST } : {}) });
    }
    // Re-reading a past day is a manual repair; it must not pass for this morning's sync.
    if (!daysBack) await store.put('meta', { id, at: startedAt, ok: true, result });
    return { ok: true, result };
  } catch (err) {
    const notConfigured = err instanceof EcwNotConfiguredError;
    // Never store or log record contents here - only the error message.
    if (!daysBack) await store.put('meta', {
      id, at: startedAt, ok: false, notConfigured,
      error: notConfigured || err.safe ? err.message : 'The eCW sync failed. See the sync function logs.',
    });
    throw err;
  }
}

/**
 * Sends one visit's IV note to eCW and records on its Treatment Log row how it went.
 * The site asks for it by setting the row's `ecwNote` to "sending" with a token; only that request
 * is acted on, and only once, so a retried or repeated event cannot write a second time.
 * It does not throw: whatever happens ends up on the row, in words for the nurse.
 */
export async function runWrite({ id, token } = {}, { store, write = writeEcwNote, credentials, today = todayPT(), now = () => new Date().toISOString() } = {}) {
  store ??= await getStore();
  const log = id ? await store.get('log', id) : null;
  const asked = log?.ecwNote;
  if (!asked || asked.status !== 'sending' || !token || asked.token !== token) return { ok: false, skipped: true };
  const set = (fields) => store.patch('log', id, { ecwNote: { by: asked.by, askedAt: asked.askedAt, ...fields } });
  await set({ status: 'writing', startedAt: now() });
  const failed = (reason, saved = false) => set({ status: saved ? 'check' : 'failed', reason, at: now() }).then(() => ({ ok: false, saved }));
  try {
    const [appt, prescriptions, settings] = await Promise.all([store.get('appt', id), store.list('rx'), store.get('meta', 'ecwNote')]);
    if (!appt) return await failed('This visit is no longer on the schedule.');
    const realPatients = settings?.realPatients === true;
    if (!mayWrite(appt.patientName, { realPatients })) return await failed('Notes are sent only for eCW test patients for now.');
    useRecipeBook((await store.get('meta', 'recipeGiven'))?.ivs); // what each IV's recipe gives, as the site shows it
    useFormBook((await store.get('meta', 'ecwForms'))?.ivs); // and how each IV is said in the eCW form
    const { problems, plan } = buildNote({ appt: withChosenIv(appt, log), log, prescriptions: mergeSameOrders(prescriptions) }); // as the site shows them
    if (problems.length) return await failed(problems.join(' '));
    const out = await write({ credentials: credentials ?? await loadCredentials(), today, plan, realPatients, at: (step) => console.log(JSON.stringify({ note: step })) });
    await set({ status: 'sent', at: now(), form: out.form, cptCodes: out.cptCodes, ...(plan.remarks?.length ? { remarks: plan.remarks } : {}) }); // what the reviewer must know goes with it
    return { ok: true };
  } catch (err) {
    // A stop explains itself in words that can be shown. Anything else (a broken step, the network) cannot.
    return failed(err?.safe ? err.message : 'The robot could not get into eCW. Nothing was written. Try again in a few minutes.', err?.saved === true);
  }
}

// What a note that is in eCW does not say yet, in words for the nurse (from the kinds `checkNote` names).
const KINDS = { vitals: 'the vitals', assessment: 'the assessments', cpt: 'the procedure codes', form: 'the IV form', treatment: 'the treatment', site: 'the IV site', start: 'the start time', stop: 'the stop time',
  total: 'the total time', push: 'a push', 'push-time': 'a push time', 'push-count': 'the pushes', rocephin: 'Rocephin', extra: 'an add-on', 'extra-count': 'the add-ons', oxygen: 'oxygen', glutathione: 'glutathione',
  material: 'a material', port: 'the port flush', nurse: 'who gave it' };

/**
 * For a row whose sending stopped part-way ("check"): the robot opens the note in eCW and reads it, changing nothing,
 * and the row then says how it stands. With no IV form in the note, nothing was saved: the row goes back to "not
 * sent" and can be sent again. With the form there, the row says what the note still lacks. Run by hand (`{ check: { id } }`).
 */
export async function runCheck({ id } = {}, { store, read = readEcwNote, credentials, today = todayPT(), now = () => new Date().toISOString() } = {}) {
  store ??= await getStore();
  const [appt, log, prescriptions, settings] = await Promise.all([id ? store.get('appt', id) : null, id ? store.get('log', id) : null, store.list('rx'), store.get('meta', 'ecwNote')]);
  const was = log?.ecwNote;
  if (!appt || was?.status !== 'check') return { ok: false, skipped: true };
  const realPatients = settings?.realPatients === true;
  if (!mayWrite(appt.patientName, { realPatients })) return { ok: false, skipped: true };
  useRecipeBook((await store.get('meta', 'recipeGiven'))?.ivs);
  useFormBook((await store.get('meta', 'ecwForms'))?.ivs);
  const { plan } = buildNote({ appt: withChosenIv(appt, log), log, prescriptions: mergeSameOrders(prescriptions) });
  try {
    const seen = await read({ credentials: credentials ?? await loadCredentials(), today, plan, realPatients, at: (step) => console.log(JSON.stringify({ check: step })) });
    const lacks = [...new Set(seen.missing.map((k) => KINDS[k] ?? k))];
    const ecwNote = !seen.hasForm
      ? { status: 'failed', by: was.by, askedAt: was.askedAt, at: now(), reason: 'eCW was looked at again: the IV form is not in the note, so nothing was saved.' }
      : { ...was, at: now(), reason: lacks.length ? `The IV form is in the note in eCW. The note does not have yet: ${lacks.join(', ')}. Finish it in eCW by hand.` : 'The note is in eCW and reads as it should. Review it there and lock it.' };
    await store.patch('log', id, { ecwNote });
    return { ok: true, hasForm: seen.hasForm, missing: seen.missing, cptCodes: seen.cptCodes };
  } catch (err) {
    return { ok: false, reason: err?.safe ? err.message : 'The robot could not read the note.' };
  }
}

/**
 * Diagnostic, run by hand: what one of eCW's IV infusion forms offers (its boxes and the choices of its lists), read on
 * the visit `id` of one of eCW's test charts. Nothing is changed in eCW. The result goes to the log, a few lines at a
 * time: the form's own wording only, and no person's name.
 */
export async function runLook({ id, form } = {}, { store, look = lookEcwForm, credentials, today = todayPT(), say = (line) => console.log(JSON.stringify(line)) } = {}) {
  store ??= await getStore();
  const appt = id ? await store.get('appt', id) : null;
  if (!appt || !isTestChart(appt.patientName)) return { ok: false, reason: 'The forms are looked at on eCW test charts only.' };
  try {
    const seen = await look({ credentials: credentials ?? await loadCredentials(), today, form, at: (step) => say({ look: step }),
      visit: { date: appt.date, time: appt.time, column: Number(appt.column), patientName: appt.patientName, visitType: appt.ecwIvName ?? appt.ivName } });
    for (let i = 0; i < seen.items.length; i += 40) say({ seen: { form: seen.form, hasForm: seen.hasForm, from: i, items: seen.items.slice(i, i + 40) } });
    return { ok: true, form: seen.form, items: seen.items.length };
  } catch (err) {
    return { ok: false, reason: err?.safe ? err.message : 'The robot could not read the form.' };
  }
}

/**
 * How many days back a run may be asked to go: two years and a little, which is as far as a full read of a
 * patient reaches. (It was 120 while a day was reached one "previous day" at a time.)
 */
export const MAX_DAYS_BACK = 800;
export const daysBackOf = (asked) => Math.min(Math.max(Number.parseInt(asked, 10) || 0, 0), MAX_DAYS_BACK);

export const handler = async (event = {}, context) => {
  if (event.write) {
    const out = await runWrite(event.write);
    console.log(JSON.stringify({ msg: 'note', ...out })); // the outcome only: the row holds the reason
    return out;
  }
  if (event.check) {
    const out = await runCheck(event.check);
    console.log(JSON.stringify({ msg: 'check', ...out })); // kinds of thing only, never what the note says
    return out;
  }
  if (event.look) {
    const out = await runLook(event.look);
    console.log(JSON.stringify({ msg: 'look', ...out }));
    return out;
  }
  const left = context?.getRemainingTimeInMillis?.();
  const deadline = left ? Date.now() + left - 45_000 : undefined; // time to save and close
  // Diagnostic, run by hand: masked samples of how follow-up notes are written. Saves nothing.
  // The result goes to the log, one line per patient, because the run outlasts a waiting connection.
  if (event.probe) {
    const samples = await fetchEcwData({ credentials: await loadCredentials(), today: todayPT(), probe: event.probe });
    for (const sample of samples) console.log(JSON.stringify({ probe: sample }));
    return { samples: samples.length };
  }
  const column = IV_COLUMNS.includes(Number(event.column)) ? Number(event.column) : undefined;
  // Sign in one after another rather than all at the same instant.
  if (column > 1) await new Promise((r) => setTimeout(r, (column - 1) * 20_000));
  const out = await runSync({ column, deadline, daysBack: daysBackOf(event.daysBack), readSince: /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(event.readSince) ? event.readSince : '' });
  console.log(JSON.stringify({ msg: 'sync complete', ...out }));
  return out;
};
