// The eCW-specific steps: where to click and what to read.
//
// NOT MAPPED YET. These need to be written against the real eCW screens (see
// scripts/ecw-capture.mjs for how to capture them safely). Set SCREENS_MAPPED to true once
// all three steps below are implemented.
export const SCREENS_MAPPED = false;

/** Sign in with the saved eCW login. */
// eslint-disable-next-line no-unused-vars
export async function login(page, { url, username, password }) {
  throw new Error('eCW login screen not mapped');
}

/**
 * Patient Encounters -> last page -> every IV prescription.
 * Returns [{ ecwId, patientName, ivName, prescribedDate, expDate, quantity, used, prescriber }]
 */
// eslint-disable-next-line no-unused-vars
export async function readPrescriptions(page) {
  throw new Error('eCW prescription screens not mapped');
}

/**
 * The schedule's IV 1 / IV 2 / IV 3 columns for `today` (YYYY-MM-DD).
 * Returns [{ ecwId, date, time, column, patientName, ivName, status }]
 */
// eslint-disable-next-line no-unused-vars
export async function readAppointments(page, today) {
  throw new Error('eCW schedule screen not mapped');
}
