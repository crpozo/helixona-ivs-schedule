// Request routing. Input/outputs use the Lambda Function URL (payload v2) shapes.
import { freeze, getStore, keepLists, newId } from '../shared/store.mjs';
import { addDays, givenCount, isNonInfusion, membersOf, mergeSameOrders, combineSyncs, describeAppt, isIsoDate, parseAppt, parseRx, todayPT, uncoveredVisits } from '../shared/logic.mjs';
import { LOG_FIELDS, logRows, parseLogValue, staffNames, useRecipeBook, withChosenIv } from '../shared/log.mjs';
import { buildNote, mayWrite, noteState, useFormBook } from '../shared/ecw-note.mjs';
import { placeHere } from '../shared/presence.mjs';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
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

// A name for the code that is running. It changes with every publish, so a page left open can tell that it is
// from before one and ask to be reloaded.
const VERSION = (() => {
  const hash = createHash('sha256');
  for (const dir of ['./', '../shared/']) {
    for (const f of fs.readdirSync(new URL(dir, import.meta.url)).sort()) if (f.endsWith('.mjs')) hash.update(fs.readFileSync(new URL(dir + f, import.meta.url)));
  }
  return hash.digest('hex').slice(0, 12);
})();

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
  if (path === '/version') return json({ v: VERSION });

  // ---- cross-site request protection for anything that changes data or signs in ----
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = event.headers?.origin;
    // Under its own address the site is reached through CloudFront, which hands the request on under AWS's name for it.
    const own = process.env.SITE_DOMAIN ? `https://${process.env.SITE_DOMAIN}` : '';
    if (method !== 'POST' || !origin || (origin !== baseUrl && origin !== own)) {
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
    if (!user) return path.startsWith('/log/') || path.startsWith('/rx/quick/') ? json({ error: 'Signed out' }, 401) : redirect('/login');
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
    // Every IV the schedule has had lately, by the names eCW uses: any of them can be chosen as the visit's type.
    const allIvs = [...new Set(appts.map((a) => a.ivName).filter((n) => n && !isNonInfusion(n)))].sort((a, b) => a.localeCompare(b));
    return page('Treatment log', 'log', views.logPage({
      date, today, noteSettings, rows: logRows(date, appts, logs), prescriptions, staff: staffNames(staff?.names ?? [], logs, addDays(today, -60)), allIvs, ...extra,
    }), extra ? 400 : 200);
  };
  const today = todayPT();
  const page = async (title, active, body, status = 200) =>
    html(views.layout({ title, active, user, lastSync: combineSyncs(await lastSyncs()), body, version: VERSION }), status);

  // ---- prescriptions ----
  if (method === 'GET' && path === '/') {
    const [prescriptions, appointments] = await Promise.all([listRx(), list('appt'), lastSyncs()]);
    return page('Prescriptions', 'rx', views.rxListPage({ prescriptions, appointments, today, done: query.done }));
  }
  // The IV visits of the last weeks that no prescription covered on their day, for staff to ask for renewals.
  if (method === 'GET' && path === '/gaps') {
    const days = [14, 30, 60].includes(Number(query.days)) ? Number(query.days) : 60;
    const [prescriptions, appointments, logs] = await Promise.all([listRx(), list('appt'), store.list('log'), lastSyncs()]);
    const logOf = new Map(logs.map((l) => [l.id, l]));
    // A visit that staff marked as a no-show or cancelled did not take place: no prescription is missed for it.
    const rows = uncoveredVisits(appointments.filter((a) => !logOf.get(a.id)?.noShow?.at).map((a) => withChosenIv(a, logOf.get(a.id))), prescriptions, { from: addDays(today, -days), to: today });
    return page('Visits without a valid Rx', 'gaps', views.gapsPage({ rows, today, days }));
  }
  // A row of the list can stand for several stored records (the same order read twice, the doses of one
  // prescription): what staff set on the row is set on each of them, so it holds whichever the row is named after.
  const rowOf = async (id) => (id && (await listRx()).find((r) => membersOf(r).includes(id))) || null;
  const setOnRow = async (row, fields) => { for (const id of membersOf(row)) await store.patch('rx', id, fields); };
  const mark = (on) => (on === '1' ? { at: new Date().toISOString(), by: user.email } : null);
  // The row's notes are one text: kept on the record the row is named after, so the others' are cleared.
  const setRemarks = async (row, text) => { for (const id of membersOf(row)) await store.patch('rx', id, { remarks: id === row.id ? text : '' }); };

  // From the list, without leaving it: the notes of a row save as they are typed, and one click asks for a renewal.
  if (method === 'POST' && path === '/rx/quick/remarks') {
    const { id, value } = parseForm(event);
    const row = await rowOf(id);
    if (!row) return json({ error: 'That prescription no longer exists. Load the page again.' }, 404);
    await setRemarks(row, String(value ?? '').trim().slice(0, 1000));
    audit(user, 'rx.remarks', row.id);
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/rx/quick/renewal') {
    const { id, on } = parseForm(event);
    const row = await rowOf(id);
    if (!row) return json({ error: 'That prescription no longer exists. Load the page again.' }, 404);
    const renewalRequest = mark(on);
    await setOnRow(row, { renewalRequest });
    audit(user, renewalRequest ? 'rx.renewal.request' : 'rx.renewal.undo', row.id);
    return json({ html: views.renewalCell({ ...row, renewalRequest }, true), asked: Boolean(renewalRequest), at: renewalRequest ? renewalRequest.at : '' });
  }
  // Archive, in the row: the page has asked "are you sure". The row's new state comes back, worked out as the list does.
  if (method === 'POST' && path === '/rx/quick/archive') {
    const { id, on } = parseForm(event);
    const row = await rowOf(id);
    if (!row) return json({ error: 'That prescription no longer exists. Load the page again.' }, 404);
    await setOnRow(row, { archived: mark(on) });
    audit(user, `rx.archive.${on === '1' ? 'set' : 'undo'}`, row.id);
    const now = await rowOf(id);
    return json(views.rxRowState(now, await listRx(), await list('appt'), today));
  }
  // The same, and archiving, from the Edit page.
  if (method === 'POST' && ['/rx/renewal', '/rx/archive', '/rx/prn', '/rx/confirm'].includes(path)) {
    const { id, on } = parseForm(event);
    const row = await rowOf(id);
    if (!row) return page('Not found', 'rx', '<p>That prescription no longer exists.</p>', 404);
    const what = { '/rx/archive': 'archived', '/rx/renewal': 'renewalRequest', '/rx/prn': 'prn', '/rx/confirm': 'confirmed' }[path];
    // "Not PRN" is staff's word too: it stands against what the robot read in the order, so it is kept, not cleared.
    await setOnRow(row, { [what]: what === 'prn' && on !== '1' ? { ...mark('1'), off: true } : mark(on) });
    audit(user, `rx.${path.slice(4)}.${on === '1' ? 'set' : 'undo'}`, row.id);
    return redirect(what === 'archived' && on === '1' ? '/?done=archived' : `/rx/edit?id=${encodeURIComponent(id)}`);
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
    if (!rx) return page('Not found', 'rx', '<p>That prescription no longer exists.</p>', 404);
    // The fields are those of the stored record; the notes, the count and what staff set are the row's, as the list shows them.
    const row = await rowOf(rx.id);
    return page('Edit prescription', 'rx', views.rxFormPage({ rx: { ...rx, used: givenCount(rx), remarks: row?.remarks ?? rx.remarks }, row, prescriptions: await listRx(), appointments: await list('appt'), today }));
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
    const row = prev && await rowOf(id);
    await store.put('rx', { ...prev, ...rx, id, source: prev?.source ?? 'manual', usedUnknown: false, usedAsOf: '', usedSince: 0 });
    if (row) for (const other of membersOf(row)) if (other !== id) await store.patch('rx', other, { remarks: '' }); // the notes typed are the row's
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
  // What each IV's recipe gives beside the bag, as the clinic's recipe book has it: kept privately, not in the code.
  if ((path === '/log' || path.startsWith('/log/')) && path !== '/log/here') {
    const [given, forms] = await Promise.all([store.get('meta', 'recipeGiven'), store.get('meta', 'ecwForms')]);
    useRecipeBook(given?.ivs); // what each IV's recipe gives beside the bag
    useFormBook(forms?.ivs); // and which IVs' notes can be sent: how each is said in the eCW form
  }
  if (method === 'GET' && path === '/log') return logView(isIsoDate(query.date) ? query.date : today);
  if (method === 'GET' && path === '/log/values') {
    const date = isIsoDate(query.date) ? query.date : today;
    const [appts, logs, prescriptions] = await Promise.all([list('appt'), store.list('log'), listRx()]);
    const rows = logRows(date, appts, logs);
    return json({ rows: Object.fromEntries(rows.map((r) => [r.id, { ...Object.fromEntries(LOG_FIELDS.map((f) => [f.key, r.log[f.key] ?? ''])), light: views.validIv(r, prescriptions), note: views.noteSection(r.log, r.log?.visitType || r.ivName || '') }])) });
  }
  if (method === 'POST' && path === '/log/save') {
    const { id, field, value: raw } = parseForm(event);
    const { value, error } = parseLogValue(field, raw);
    if (error) return json({ error }, 400);
    // The row must be a visit on the schedule, or one that already has entries.
    const row = id ? await store.get('appt', id) ?? await store.get('log', id) : null;
    if (!row) return json({ error: 'This visit is no longer on the schedule. Reload the page.' }, 404);
    const updatedAt = new Date().toISOString();
    const log = await store.patch('log', id, {
      date: row.date, column: Number(row.column), time: row.time ?? '', patientName: row.patientName, ivName: row.ivName ?? '',
      [field]: value, updatedAt, updatedBy: user.email,
    }) ?? await store.get('log', id);
    // The day's log has changed: the other pages open on it hear so at their next "where is everyone" and show it at once.
    await store.put('here', { id: `day|${row.date}`, v: `${updatedAt} ${id} ${field}` });
    audit(user, `log.${field}`, id);
    const appt = field === 'visitType' && await store.get('appt', id);
    // With another IV, or other notes about them, the pushes and piggybacks that go without saying are others.
    return json({ ok: true, value, ...(['visitType', 'pushNotes'].includes(field) && { usual: views.usualFor(log, row.ivName) }), ...(appt && { light: views.validIv({ appt: withChosenIv(appt, { visitType: value }) }, await listRx()) }) });
  }

  // The visit did not take place (a no-show, or cancelled after the schedule was read): it leaves the day's list, and can
  // be put back. Staff's word, kept with what was typed for the row; the visit itself still comes from eCW.
  if (method === 'POST' && path === '/log/noshow') {
    const { id, on } = parseForm(event);
    const row = id ? await store.get('appt', id) ?? await store.get('log', id) : null;
    if (!row) return json({ error: 'This visit is no longer on the schedule. Reload the page.' }, 404);
    await store.patch('log', id, { date: row.date, column: Number(row.column), time: row.time ?? '', patientName: row.patientName, ivName: row.ivName ?? '',
      noShow: on === '1' ? { at: new Date().toISOString(), by: user.email } : null });
    await store.put('here', { id: `day|${row.date}`, v: `${new Date().toISOString()} ${id} noShow` });
    audit(user, `log.noshow.${on === '1' ? 'set' : 'undo'}`, id);
    return json({ ok: true });
  }

  // Who is in which box of a day's log. Each open page says where it is every few seconds and hears where the others
  // are, each in a colour of their own, so two people do not type in the same box. It also hears whether anything on
  // that day was saved since (`v`), to show it right away. Nothing about a patient is kept: a row's id and a box's name.
  if (method === 'POST' && path === '/log/here') {
    const { date, row = '', field = '', gone = '' } = parseForm(event);
    if (!isIsoDate(date)) return json({ error: 'Which day?' }, 400);
    const all = await store.list('here');
    const { mine, others } = placeHere(all, { by: user.email, date, row: String(row).slice(0, 80), field: LOG_FIELDS.some((f) => f.key === field) ? field : '', gone: gone === '1' });
    await store.put('here', { id: createHash('sha256').update(`here ${user.email}`).digest('hex').slice(0, 24), ...mine });
    return json({ others, v: all.find((r) => r.id === `day|${date}`)?.v ?? '' });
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
