// eClinicalWorks connector: signs in to eCW with an automated browser and reads the IV
// prescriptions and the day's IV appointments. `writeEcwNote`, at the end, is the one thing that writes.
//
// Returns:
//   prescriptions: [{ ecwId, patientName, ivName, prescribedDate, expDate, quantity, used, prescriber }]
//   appointments:  [{ ecwId, date, time, column, patientName, ivName, status }]
//   unreadPatients: how many patients' prescriptions could not be read this run
// Dates are YYYY-MM-DD, time HH:MM (24h), column 1-3, status 'scheduled' | 'given'.
// `ecwId` must stay the same from day to day (it is how records are updated, not duplicated).
import * as defaultScreens from './ecw-screens.mjs';

export class EcwNotConfiguredError extends Error {
  constructor(msg = 'The eCW connection has not been set up yet.') {
    super(msg);
    this.name = 'EcwNotConfiguredError';
  }
}

/** A failure whose message is safe to show on the website (never contains anything read from eCW). */
export class EcwError extends Error {
  constructor(msg) { super(msg); this.name = 'EcwError'; this.safe = true; }
}

/**
 * A browser error quotes what it was doing, which can include the password being typed or what was
 * on screen, and whatever leaves here ends up in the logs. Keep only its kind and our own code lines.
 */
export function scrubbed(err) {
  if (err?.safe) return err;
  const at = String(err?.stack || '').split('\n').filter((l) => /^\s*at .*sync\/[\w-]+\.mjs:\d+/.test(l)).slice(0, 4).map((l) => l.trim().replace(/\(.*sync\//, '(sync/')).join(' < ');
  const kind = /^\w+$/.test(err?.name) ? err.name : 'Error';
  const step = /^([\w.]+): Timeout/.exec(err?.message)?.[1];
  const clean = new Error(`${kind}${step ? ` in ${step}` : ''} ${at}`.trim());
  clean.stack = clean.message;
  return clean;
}

export async function fetchEcwData({ credentials, today, only, saveNote, daysBack, known, history, cache, deadline, book, alertsBefore, blockedBefore, probe, screens = defaultScreens, launch }) {
  if (!screens.SCREENS_MAPPED) {
    throw new EcwNotConfiguredError('Reading the eCW screens has not been built yet.');
  }
  if (!credentials?.url || !credentials?.username || !credentials?.password) {
    throw new EcwNotConfiguredError('The eCW address and login have not been saved in the eCW secret yet.');
  }
  launch ??= (await import('./browser.mjs')).launchBrowser;
  const browser = await launch();
  try {
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles', locale: 'en-US' });
    context.setDefaultTimeout(60_000);
    const page = await context.newPage();
    // "Leave this page?" must be accepted or a reload never ends; leaving saves nothing. Any other question: no.
    page.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => {}));
    await screens.login(page, credentials);
    if (probe) return await (probe.view ? screens.probeView : probe.patient ? screens.probePatient : screens.probeFollowUps)(page, today, probe);
    return await screens.readAll(page, today, { only, saveNote, daysBack, known, history, cache, deadline, book, alertsBefore, blockedBefore });
  } catch (err) {
    throw scrubbed(err);
  } finally {
    await browser.close(); // always sign the browser session off, even after an error
  }
}

/**
 * Signs in and reads what one IV infusion form offers, on a test chart (`lookAtForm`). Changes nothing: the
 * browser is closed with the form still open, and eCW keeps nothing of it.
 */
export async function lookEcwForm({ credentials, today, visit, form, at, screens = defaultScreens, look, launch }) {
  if (!credentials?.url || !credentials?.username || !credentials?.password) {
    throw new EcwNotConfiguredError('The eCW address and login have not been saved in the eCW secret yet.');
  }
  look ??= (await import('./ecw-note.mjs')).lookAtForm;
  launch ??= (await import('./browser.mjs')).launchBrowser;
  const browser = await launch();
  try {
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles', locale: 'en-US', viewport: { width: 1640, height: 1080 } });
    context.setDefaultTimeout(30_000);
    const page = await context.newPage();
    page.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => {}));
    await screens.login(page, credentials);
    return await look(page, today, visit, { form, at });
  } catch (err) {
    throw scrubbed(err);
  } finally {
    await browser.close(); // the form is left open, so nothing of it is saved
  }
}

/** Signs in and reads how one visit's note stands against its plan (`readVisitNote`). Changes nothing. */
export async function readEcwNote({ credentials, today, plan, realPatients = false, at, screens = defaultScreens, read, launch }) {
  if (!credentials?.url || !credentials?.username || !credentials?.password) {
    throw new EcwNotConfiguredError('The eCW address and login have not been saved in the eCW secret yet.');
  }
  read ??= (await import('./ecw-note.mjs')).readVisitNote;
  launch ??= (await import('./browser.mjs')).launchBrowser;
  const browser = await launch();
  try {
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles', locale: 'en-US', viewport: { width: 1640, height: 1080 } });
    context.setDefaultTimeout(30_000);
    const page = await context.newPage();
    page.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => {}));
    await screens.login(page, credentials);
    return await read(page, today, plan, { realPatients, at });
  } catch (err) {
    throw scrubbed(err);
  } finally {
    await browser.close();
  }
}

/**
 * Signs in and writes one visit's IV infusion note (src/sync/ecw-note.mjs): the only call here
 * that changes anything in eCW. Resolves to what was written. Rejects with a NoteStop, whose
 * message is safe to show and whose `saved` says whether part of the note may be in eCW, or with
 * a scrubbed error when eCW could not even be reached.
 */
export async function writeEcwNote({ credentials, today, plan, realPatients = false, dryRun = false, at, screens = defaultScreens, write, launch }) {
  if (!credentials?.url || !credentials?.username || !credentials?.password) {
    throw new EcwNotConfiguredError('The eCW address and login have not been saved in the eCW secret yet.');
  }
  write ??= (await import('./ecw-note.mjs')).writeIvNote;
  launch ??= (await import('./browser.mjs')).launchBrowser;
  const browser = await launch();
  try {
    // The size the screens were worked out at: the Assessment window is read by where things are.
    const context = await browser.newContext({ timezoneId: 'America/Los_Angeles', locale: 'en-US', viewport: { width: 1640, height: 1080 } });
    context.setDefaultTimeout(30_000);
    const page = await context.newPage();
    page.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => {}));
    await screens.login(page, credentials);
    return await write(page, today, plan, { realPatients, dryRun, at });
  } catch (err) {
    throw scrubbed(err);
  } finally {
    await browser.close(); // a form left open is not saved: closing the browser is how a failed attempt is abandoned
  }
}
