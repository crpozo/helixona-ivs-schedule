// Request routing. Input/outputs use the Lambda Function URL (payload v2) shapes.
import { freeze, getStore, keepLists, newId } from '../shared/store.mjs';
import { addDays, givenCount, mergeSameOrders, combineSyncs, describeAppt, isIsoDate, parseAppt, parseRx, todayPT } from '../shared/logic.mjs';
import { LOG_FIELDS, logRows, parseLogValue, staffNames, withChosenIv } from '../shared/log.mjs';
import { buildNote, mayWrite, noteState } from '../shared/ecw-note.mjs';
import { randomUUID } from 'node:crypto';
import { getNote } from '../shared/notes.mjs';
import { CSS, JS } from './assets.mjs';
import * as auth from './auth.mjs';
import * as views from './views.mjs';
import { handleLogin, loginAsset, LOGIN_CSS } from './login.mjs';

// Prescriptions and visits are read for every page: they are kept in memory between requests (keepLists),
// and the prescriptions as the site shows them, one row per order, are worked out once per list read.
const kept = new WeakMap();
const listsOf = (store) => kept.get(store) ?? kept.set(store, keepLists(store)).get(store);
const shownOf = new WeakMap();
const asShown = (rx) => shownOf.get(rx) ?? shownOf.set(rx, freeze(mergeSameOrders(rx))).get(rx);

const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'strict-transport-security': 'max-age=31536000',
};

const html = (body, statusCode = 200, extra = {}) => ({
  statusCode, headers: { ...SECURITY_HEADERS, 'content-type': 'text/html; charset=utf-8' }, body, ...extra,
});
const redirect = (location, cookies) => ({
  statusCode: 303, headers: { ...SECURITY_HEADERS, location }, body: '', ...(cookies ? { cookies } : {}),
});
const asset = (body, type) => ({
  statusCode: 200, headers: { 'content-type': type, 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff' }, body,
});

function parseCookies(event) {
  const list = event.cookies ?? String(event.headers?.cookie || '').split(/;\s*/);
  return Object.fromEntries(list.filter(Boolean).map((c) => {
    const i = c.indexOf('=');
    return [c.slice(0, i), c.slice(i + 1)];
  }));
}

function parseForm(event) {
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString() : event.body || '';
  return Object.fromEntries(new URLSearchParams(raw));
}

const json = (body, statusCode = 200) => ({
  statusCode, body: JSON.stringify(body),
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});

// Audit trail: who did what to which record. Never log names or other record contents.
const audit = (user, action, id) => console.log(JSON.stringify({ audit: true, user: user.email, action, id }));

// Starts the eCW robot for one note (the sync function, called without waiting for it).
let startRobot = async (payload) => {
  if (!process.env.SYNC_FUNCTION) throw new Error('The robot is not connected to this site.');
  const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda');
  await new LambdaClient({}).send(new InvokeCommand({ FunctionName: process.env.SYNC_FUNCTION, InvocationType: 'Event', Payload: Buffer.from(JSON.stringify(payload)) }));
};
export const setRobotForTests = (start) => { startRobot = start; };

export async function handle(event) {
  const method = event.requestContext?.http?.method || 'GET';
  const path = event.rawPath || '/';
  const query = Object.fromEntries(new URLSearchParams(event.rawQueryString || ''));
  // Plain http is only ever used by the local dev server.
  const proto = process.env.AWS_LAMBDA_FUNCTION_NAME ? 'https' : event.headers?.['x-forwarded-proto'] || 'https';
  const baseUrl = `${proto}://${event.requestContext?.domainName || event.headers?.host}`;
  const cookies = parseCookies(event);

  if (path === '/app.css') return asset(CSS, 'text/css; charset=utf-8');
  if (path === '/app.js') return asset(JS, 'text/javascript; charset=utf-8');
  if (path === '/login.css') return asset(LOGIN_CSS, 'text/css; charset=utf-8');
  const file = loginAsset(path);
  if (file) return file;

  // ---- cross-site request protection for anything that changes data or signs in ----
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = event.headers?.origin;
    if (method !== 'POST' || !origin || origin !== baseUrl) {
      return html(views.simplePage('Not allowed', '<p>That request was not accepted.</p>'), 403);
    }
  }

  // ---- sign-in (the shared Helixona login) ----
  let user;
  if (auth.authDisabled()) {
    user = { email: 'local-dev' };
  } else {
    const cfg = await auth.getAuthConfig();
    if (path === '/logout') return redirect('/login', [auth.cookie('session', '', 0)]);
    if (path === '/login' || path.startsWith('/login/')) {
      const form = method === 'POST' ? parseForm(event) : {};
      const out = await handleLogin({ method, path, form, cfg, respond: { html, redirect }, store: await getStore(), rememberToken: cookies.remember });
      if (out) return out;
    }
    user = auth.readSession(cookies.session, cfg.sessionSecret);
    if (!user) return path.startsWith('/log/') ? json({ error: 'Signed out' }, 401) : redirect('/login');
  }

  const store = await getStore();
  const list = listsOf(store);
  const listRx = async () => asShown(await list('rx'));
  // `extra`: the errors and typed values of an appointment that could not be added.
  // When eCW was last read, for the foot of every page: asked for along with the page's own records, not after them.
  let syncs;
  const lastSyncs = () => (syncs ??= store.list('meta'));
  const dayView = async (date, extra) => {
    const [listed, prescriptions, logs] = await Promise.all([list('appt'), listRx(), store.list('log'), lastSyncs()]);
    const logOf = new Map(logs.map((l) => [l.id, l]));
    const appointments = listed.map((a) => withChosenIv(a, logOf.get(a.id)));
    return page('Daily schedule', 'day', views.dayPage({ date, today, appointments, prescriptions, ...extra }), extra ? 400 : 200);
  };
  const logView = async (date, extra) => {
    const [appts, logs, staff, prescriptions, noteSettings] = await Promise.all([list('appt'), store.list('log'), store.get('meta', 'staff'), listRx(), store.get('meta', 'ecwNote'), lastSyncs()]);
    return page('Treatment log', 'log', views.logPage({
      date, today, noteSettings, rows: logRows(date, appts, logs), prescriptions, staff: staffNames(staff?.names ?? [], logs, addDays(today, -60)), ...extra,
    }), extra ? 400 : 200);
  };
  const today = todayPT();
  const page = async (title, active, body, status = 200) =>
    html(views.layout({ title, active, user, lastSync: combineSyncs(await lastSyncs()), body }), status);

  // ---- prescriptions ----
  if (method === 'GET' && path === '/') {
    const [prescriptions, appointments] = await Promise.all([listRx(), list('appt'), lastSyncs()]);
    return page('Prescriptions', 'rx', views.rxListPage({ prescriptions, appointments, today }));
  }
  if (method === 'GET' && path === '/rx/note') {
    // PDF copy of the eCW note a prescription was read from. Only keys stored on the record are served.
    // One row can stand for several stored records (the same order read twice, the doses given under one
    // prescription) and lists the notes of all of them: the note is looked for on the row as shown, by its key.
    const rx = (await listRx()).find((r) => r.id === query.id) ?? await store.get('rx', query.id || '');
    const note = query.k ? rx?.notes?.find((n) => n.key === query.k) : rx?.notes?.[Number(query.n) || 0];
    const pdf = note && await getNote(note.key);
    if (!pdf) return page('Not found', 'rx', '<p>There is no saved copy of that eCW note.</p>', 404);
    audit(user, 'note.view', rx.id);
    return {
      statusCode: 200, isBase64Encoded: true, body: pdf.toString('base64'),
      headers: {
        'content-type': 'application/pdf', 'content-disposition': `${query.dl ? 'attachment' : 'inline'}; filename="ecw-note-${note.date}.pdf"`,
        'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=31536000',
      },
    };
  }
  if (method === 'GET' && path === '/rx/new') return page('Add prescription', 'rx', views.rxFormPage({ isNew: true }));
  if (method === 'GET' && path === '/rx/edit') {
    const rx = await store.get('rx', query.id || '');
    return rx ? page('Edit prescription', 'rx', views.rxFormPage({ rx: { ...rx, used: givenCount(rx) } })) : page('Not found', 'rx', '<p>That prescription no longer exists.</p>', 404);
  }
  if (method === 'POST' && path === '/rx') {
    const form = parseForm(event);
    const prev = form.id ? await store.get('rx', form.id) : null;
    if (form.id && !prev) return page('Not found', 'rx', '<p>That prescription no longer exists.</p>', 404);
    const { rx, errors } = parseRx(form);
    if (errors.length) {
      return page('Prescription', 'rx', views.rxFormPage({ rx: { ...prev, ...rx, id: form.id }, errors, isNew: !prev }), 400);
    }
    const id = prev?.id ?? newId();
    await store.put('rx', { ...prev, ...rx, id, source: prev?.source ?? 'manual', usedUnknown: false, usedAsOf: '', usedSince: 0 });
    audit(user, prev ? 'rx.update' : 'rx.create', id);
    return redirect('/');
  }
  if (method === 'POST' && path === '/rx/delete') {
    const { id } = parseForm(event);
    if (id) { await store.remove('rx', id); audit(user, 'rx.delete', id); }
    return redirect('/');
  }

  // ---- daily schedule ----
  if (method === 'GET' && path === '/day') {
    const date = isIsoDate(query.date) ? query.date : today;
    return dayView(date);
  }
  if (method === 'POST' && path === '/appt') {
    const form = parseForm(event);
    const { appt, errors } = parseAppt(form);
    if (errors.length) {
      const date = isIsoDate(form.date) ? form.date : today;
      return (form.from === 'log' ? logView : dayView)(date, { errors, draft: appt });
    }
    const id = newId();
    await store.put('appt', { ...appt, id, status: 'scheduled', source: 'manual' });
    audit(user, 'appt.create', id);
    return redirect(`/${form.from === 'log' ? 'log' : 'day'}?date=${appt.date}`);
  }
  if (method === 'POST' && ['/appt/given', '/appt/ungiven', '/appt/delete'].includes(path)) {
    const { id } = parseForm(event);
    const appt = id ? await store.get('appt', id) : null;
    if (!appt) return redirect('/day');
    if (path === '/appt/delete') {
      await store.remove('appt', id);
    } else if (path === '/appt/given' && appt.status !== 'given') {
      // Count this IV against the prescription it was given under.
      // `rx` may stand for several records shown as one (a titrate): the count goes up by one on the record that is kept.
      const { rx } = describeAppt(withChosenIv(appt, await store.get('log', id)), await listRx());
      const kept = rx && await store.get('rx', rx.id);
      if (kept) await store.put('rx', { ...kept, used: (Number(kept.used) || 0) + givenCount(rx) + 1 - givenCount(kept) });
      await store.put('appt', { ...appt, status: 'given', countedRxId: rx?.id });
    } else if (path === '/appt/ungiven' && appt.status === 'given') {
      const rx = appt.countedRxId ? await store.get('rx', appt.countedRxId) : null;
      if (rx) await store.put('rx', { ...rx, used: Math.max(0, (Number(rx.used) || 0) - 1) });
      const { countedRxId, ...rest } = appt;
      await store.put('appt', { ...rest, status: 'scheduled' });
    }
    audit(user, path.slice(1).replace('/', '.'), id);
    return redirect(`/day?date=${appt.date}`);
  }

  // ---- treatment log ----
  if (method === 'GET' && path === '/log') return logView(isIsoDate(query.date) ? query.date : today);
  if (method === 'GET' && path === '/log/values') {
    const date = isIsoDate(query.date) ? query.date : today;
    const [appts, logs, prescriptions] = await Promise.all([list('appt'), store.list('log'), listRx()]);
    const rows = logRows(date, appts, logs);
    return json({ rows: Object.fromEntries(rows.map((r) => [r.id, { ...Object.fromEntries(LOG_FIELDS.map((f) => [f.key, r.log[f.key] ?? ''])), light: views.validIv(r, prescriptions), note: views.noteSection(r.log) }])) });
  }
  if (method === 'POST' && path === '/log/save') {
    const { id, field, value: raw } = parseForm(event);
    const { value, error } = parseLogValue(field, raw);
    if (error) return json({ error }, 400);
    // The row must be a visit on the schedule, or one that already has entries.
    const row = id ? await store.get('appt', id) ?? await store.get('log', id) : null;
    if (!row) return json({ error: 'This visit is no longer on the schedule. Reload the page.' }, 404);
    await store.patch('log', id, {
      date: row.date, column: Number(row.column), time: row.time ?? '', patientName: row.patientName, ivName: row.ivName ?? '',
      [field]: value, updatedAt: new Date().toISOString(), updatedBy: user.email,
    });
    audit(user, `log.${field}`, id);
    const appt = field === 'visitType' && await store.get('appt', id);
    return json({ ok: true, value, ...(appt && { light: views.validIv({ appt: withChosenIv(appt, { visitType: value }) }, await listRx()) }) });
  }

  // Sends the row's IV note to eCW. Checked here first, so what is missing shows at once; the robot checks again.
  if (method === 'POST' && path === '/log/send') {
    const { id } = parseForm(event);
    const [appt, log, settings] = await Promise.all([id ? store.get('appt', id) : null, id ? store.get('log', id) : null, store.get('meta', 'ecwNote')]);
    if (!appt) return json({ error: 'This visit is no longer on the schedule. Reload the page.' }, 404);
    if (!mayWrite(appt.patientName, settings ?? {})) return json({ error: 'Notes are sent only for eCW test patients for now.' }, 403);
    if (!noteState(log?.ecwNote).canSend) return json({ error: 'This note is already being sent or is in eCW.', note: views.noteSection(log) }, 409);
    const { problems } = buildNote({ appt: withChosenIv(appt, log), log: log ?? {}, prescriptions: await listRx() });
    if (problems.length) return json({ error: 'Not sent. This is missing:', problems }, 400);
    const ecwNote = { status: 'sending', token: randomUUID(), by: user.email, askedAt: new Date().toISOString() };
    await store.patch('log', id, { date: appt.date, column: Number(appt.column), time: appt.time ?? '', patientName: appt.patientName, ivName: appt.ivName ?? '', ecwNote });
    audit(user, 'log.send', id);
    try { await startRobot({ write: { id, token: ecwNote.token } }); } catch {
      const failed = { status: 'failed', by: user.email, at: new Date().toISOString(), reason: 'The robot could not be started. Try again in a few minutes.' };
      await store.patch('log', id, { ecwNote: failed });
      return json({ error: failed.reason, note: views.noteSection({ ecwNote: failed }) }, 502);
    }
    return json({ ok: true, note: views.noteSection({ ecwNote }) });
  }

  return page('Not found', '', '<p>Page not found.</p>', 404);
}
