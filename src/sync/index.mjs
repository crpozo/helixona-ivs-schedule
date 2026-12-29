// Runs every morning at 6:00 AM America/Los_Angeles (see template.yaml), once per IV column:
// reading all three in one run does not leave room inside Lambda's 15-minute limit.
import { createHash } from 'node:crypto';
import { getStore } from '../shared/store.mjs';
import { IV_COLUMNS, mergeSameOrders, norm, todayPT } from '../shared/logic.mjs';
import { putNote } from '../shared/notes.mjs';
import { fetchEcwData, writeEcwNote, EcwNotConfiguredError } from './ecw.mjs';
import { buildNote, mayWrite } from '../shared/ecw-note.mjs';
import { withChosenIv } from '../shared/log.mjs';
import { applySync } from './apply.mjs';
import { FIRST_READ_DAYS, MAX_PROVIDER_NOTES_FIRST } from './ecw-screens.mjs';

async function loadCredentials() {
  if (!process.env.ECW_SECRET_ARN) return null;
  const { SecretsManagerClient, GetSecretValueCommand } = await import('@aws-sdk/client-secrets-manager');
  const out = await new SecretsManagerClient({}).send(
    new GetSecretValueCommand({ SecretId: process.env.ECW_SECRET_ARN }),
  );
  return JSON.parse(out.SecretString || '{}');
}

export async function runSync({ store, fetch = fetchEcwData, credentials, column, daysBack = 0, readSince = '', saveNote = putNote, deadline } = {}) {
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
    const history = new Set(appts.filter((a) => a.fullRead).map((a) => norm(a.patientName)).filter((p) => !cutShort.has(p) && reach(p) >= FIRST_READ_DAYS));
    const known = new Set(daysBack ? appts.filter((a) => a.rxReadAt > (readSince || weekAgo) && (!readSince || history.has(norm(a.patientName)))).map((a) => norm(a.patientName)) : []);
    const cache = new Map(readItems.map((r) => [r.patient, r.visits ?? {}]));
    const data = await fetch({ credentials, today: todayPT(), only: column, saveNote, daysBack, known, history, cache, deadline });
    const result = { ...await applySync(store, data), unreadPatients: data.unreadPatients ?? 0, problems: data.problems ?? {} };
    for (const [patient, { visits, blocked }] of Object.entries(data.reads ?? {})) {
      const full = data.appointments.some((a) => a.fullRead && norm(a.patientName) === patient);
      await store.put('read', { id: createHash('sha256').update(patient).digest('hex').slice(0, 24), patient, visits: { ...cache.get(patient), ...visits }, blocked,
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
    const { problems, plan } = buildNote({ appt: withChosenIv(appt, log), log, prescriptions: mergeSameOrders(prescriptions) }); // as the site shows them
    if (problems.length) return await failed(problems.join(' '));
    const out = await write({ credentials: credentials ?? await loadCredentials(), today, plan, realPatients, at: (step) => console.log(JSON.stringify({ note: step })) });
    await set({ status: 'sent', at: now(), form: out.form, cptCodes: out.cptCodes });
    return { ok: true };
  } catch (err) {
    // A stop explains itself in words that can be shown. Anything else (a broken step, the network) cannot.
    return failed(err?.safe ? err.message : 'The robot could not get into eCW. Nothing was written. Try again in a few minutes.', err?.saved === true);
  }
}

export const handler = async (event = {}, context) => {
  if (event.write) {
    const out = await runWrite(event.write);
    console.log(JSON.stringify({ msg: 'note', ...out })); // the outcome only: the row holds the reason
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
  const out = await runSync({ column, deadline, daysBack: Math.min(Math.max(Number.parseInt(event.daysBack, 10) || 0, 0), 120), readSince: /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(event.readSince) ? event.readSince : '' });
  console.log(JSON.stringify({ msg: 'sync complete', ...out }));
  return out;
};
