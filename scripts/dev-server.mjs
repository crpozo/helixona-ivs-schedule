// Local preview: `npm run dev`, then open http://localhost:3000
// No sign-in, data kept in .data/db.json. Add `-- --seed` for made-up sample records.
import http from 'node:http';

// `-- --login` shows the sign-in screens with a pretend login (any email, password "demo",
// code 123456) instead of skipping sign-in.
const previewLogin = process.argv.includes('--login');
process.env.AUTH_DISABLED = previewLogin ? '0' : '1';
process.env.DATA_FILE ??= '.data/db.json';
const { handle, setRobotForTests } = await import('../src/web/app.mjs');
const { getStore } = await import('../src/shared/store.mjs');
const { todayPT, addDays } = await import('../src/shared/logic.mjs');

if (previewLogin) {
  const auth = await import('../src/web/auth.mjs');
  const { SignInError } = await import('../src/web/cognito.mjs');
  auth.setAuthConfigForTests({
    sessionSecret: 'local-preview', allowedGroups: ['staff'],
    backend: {
      async signIn(email, password) {
        if (password !== 'demo') throw new SignInError('invalid_credentials', 'Incorrect email or password.');
        return email.startsWith('new') ? { challenge: 'mfa-setup', session: 's', secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' } : { challenge: 'mfa', session: 's' };
      },
      async respond(email, _s, _c, { code }) {
        if (code !== '123456') throw new SignInError('invalid_code', 'The code is incorrect or has expired.');
        return { ok: true, user: { email, groups: ['staff'] } };
      },
      async groups() { return ['staff']; },
      async forgotPassword() {}, async resetPassword() {},
    },
  });
}

if (process.argv.includes('--seed')) {
  const store = await getStore();
  const t = todayPT();
  const rx = (id, patientName, ivName, start, exp, quantity, used, prescriber, remarks = '') =>
    store.put('rx', { id, patientName, ivName, prescribedDate: addDays(t, start), expDate: addDays(t, exp), quantity, used, prescriber, remarks, source: 'manual' });
  const appt = (id, time, column, patientName, ivName, status = 'scheduled') =>
    store.put('appt', { id, date: t, time, column, patientName, ivName, notes: '', status, source: 'manual' });
  // Entirely fictional people.
  await rx('s1', 'Sample Patient A', 'Mito Boost', -150, -10, 10, 6, 'Dr. Example', 'Sample remark');
  await rx('s2', 'Sample Patient A', 'Mito Boost', -5, 135, 10, 1, 'Dr. Example');
  await rx('s3', 'Sample Patient B', 'Vitamin C', -130, 8, 6, 4, 'Dr. Sample');
  await rx('s4', 'Sample Patient C', 'Cellular Boost', -200, -60, 8, 5, 'Dr. Example');
  await rx('s5', 'Sample Patient D', 'Mast Cell IV', -40, 100, 4, 4, 'Dr. Sample');
  await appt('a1', '09:00', 1, 'Sample Patient A', 'Mito Boost', 'given');
  await appt('a2', '10:30', 1, 'Sample Patient C', 'Cellular Boost');
  await appt('a3', '09:30', 2, 'Sample Patient B', 'Vitamin C');
  await appt('a4', '13:00', 2, 'Sample Patient D', 'Mast Cell IV');
  await appt('a5', '11:00', 3, 'Sample Patient E', 'Vitamin C');
  // A titrate, as eCW's notes come in: one row per dose and the doctor's order, then renewed as a Mega C titrate.
  const dose = (id, ivName, more) => store.put('rx', { id, patientName: 'Sample Patient F', ivName, prescribedDate: addDays(t, -140), expDate: addDays(t, -4), quantity: 60, used: 0, prescriber: 'Dr. Example', remarks: '',
    source: 'ecw', ecwId: id, nameFrom: '', usedUnknown: false, usedAsOf: '', usedSince: 0, visitCount: 0, notes: [], ...more });
  await dose('f5', 'Flow 5', { used: 2, usedAsOf: addDays(t, -130) });
  await dose('f15', 'Flow 15', { used: 6, usedAsOf: addDays(t, -100) });
  await dose('f25', 'Flow 25', { used: 17, usedAsOf: addDays(t, -40) });
  await dose('fo', 'Flow 5-25', { usedUnknown: true, visitCount: 16, nameFrom: 'note' });
  await dose('fm', 'MegaC', { prescribedDate: addDays(t, -45), expDate: addDays(t, 95), usedUnknown: true, visitCount: 3, nameFrom: 'contents' });
  await appt('a7', '14:00', 1, 'Sample Patient F', 'Flow 25');
  // A pretend eCW test chart: the only kind "Send to eCW" is offered for.
  await appt('a6', '08:00', 3, 'Test, Sample', 'Mito Boost');
  await store.put('rx', { id: 's6', patientName: 'Test, Sample', ivName: 'Mito Boost', prescribedDate: addDays(t, -20), expDate: addDays(t, 120), quantity: 20, used: 2, prescriber: 'Dr. Example', remarks: '', source: 'manual',
    diagnoses: [{ code: 'E88.40', name: 'Mitochondrial metabolism disorder, unspecified' }] });
  console.log('Seeded sample data.');
}

// "Send to eCW" here only pretends: after a few seconds the note counts as written. Nothing leaves this computer.
setRobotForTests(async ({ write }) => {
  const { runWrite } = await import('../src/sync/index.mjs');
  setTimeout(() => runWrite(write, { credentials: {}, write: async () => ({ form: 'IV Infusion - OVC/ONVC', cptCodes: 15 }) }), 4000);
});

const port = Number(process.env.PORT) || 3000;
http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const url = new URL(req.url, `http://${req.headers.host}`);
  const out = await handle({
    rawPath: url.pathname,
    rawQueryString: url.search.slice(1),
    headers: { ...req.headers, 'x-forwarded-proto': 'http' },
    body: Buffer.concat(chunks).toString(),
    cookies: (req.headers.cookie || '').split(/;\s*/).filter(Boolean),
    requestContext: { http: { method: req.method }, domainName: req.headers.host },
  }).catch((e) => { console.error(e); return { statusCode: 500, headers: {}, body: 'error' }; });
  const { 'strict-transport-security': _hsts, ...headers } = out.headers || {};
  if (out.cookies) headers['set-cookie'] = out.cookies.map((c) => c.replace(' Secure;', ''));
  res.writeHead(out.statusCode, headers);
  res.end(out.isBase64Encoded ? Buffer.from(out.body, 'base64') : out.body);
}).listen(port, () => console.log(`http://localhost:${port}`));
