// eClinicalWorks connector: signs in to eCW with an automated browser and reads the IV
// prescriptions and the day's IV appointments.
//
// Returns:
//   prescriptions: [{ ecwId, patientName, ivName, prescribedDate, expDate, quantity, used, prescriber }]
//   appointments:  [{ ecwId, date, time, column, patientName, ivName, status }]
// Dates are YYYY-MM-DD, time HH:MM (24h), column 1-3, status 'scheduled' | 'given'.
// `ecwId` must stay the same from day to day (it is how records are updated, not duplicated).
import * as defaultScreens from './ecw-screens.mjs';

export class EcwNotConfiguredError extends Error {
  constructor(msg = 'The eCW connection has not been set up yet.') {
    super(msg);
    this.name = 'EcwNotConfiguredError';
  }
}

export async function fetchEcwData({ credentials, today, screens = defaultScreens, launch }) {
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
    await screens.login(page, credentials);
    const prescriptions = await screens.readPrescriptions(page);
    const appointments = await screens.readAppointments(page, today);
    return { prescriptions, appointments };
  } finally {
    await browser.close(); // always sign the browser session off, even after an error
  }
}
