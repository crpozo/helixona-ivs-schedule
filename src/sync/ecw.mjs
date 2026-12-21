// eClinicalWorks connector.
//
// NOT IMPLEMENTED YET. Reading eCW needs things that are not available to this project yet:
//   1. the practice's eCW address and a dedicated login for this job (and how MFA is handled), and
//   2. a look at the real screens (Patient Encounters -> last page -> IV prescriptions, and the
//      IV 1 / IV 2 / IV 3 schedule columns) or an agreed API/report export.
//
// Whatever method is chosen, this function is the only thing that has to change. It must return:
//
//   prescriptions: [{ ecwId, patientName, ivName, prescribedDate, expDate, quantity, used, prescriber }]
//   appointments:  [{ ecwId, date, time, column, patientName, ivName, status }]
//
// with dates as YYYY-MM-DD, time as HH:MM (24h), column 1-3, status 'scheduled' | 'given'.
// `ecwId` must be stable from one day to the next (it is how records are updated, not duplicated).

export class EcwNotConfiguredError extends Error {
  constructor(msg = 'The eCW connection has not been set up yet.') {
    super(msg);
    this.name = 'EcwNotConfiguredError';
  }
}

// eslint-disable-next-line no-unused-vars
export async function fetchEcwData({ credentials, today }) {
  if (!credentials?.url || !credentials?.username || !credentials?.password) {
    throw new EcwNotConfiguredError('eCW address and login have not been saved in the eCW secret yet.');
  }
  throw new EcwNotConfiguredError('eCW login is saved, but reading the eCW screens has not been built yet.');
}
