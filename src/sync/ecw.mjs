// eClinicalWorks connector: signs in to eCW with an automated browser and reads the IV
// prescriptions and the day's IV appointments.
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

export async function fetchEcwData({ credentials, today, only, saveNote, daysBack, known, history, probe, screens = defaultScreens, launch }) {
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
    return await screens.readAll(page, today, { only, saveNote, daysBack, known, history });
  } finally {
    await browser.close(); // always sign the browser session off, even after an error
  }
}
