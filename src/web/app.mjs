// Request routing. Input/outputs use the Lambda Function URL (payload v2) shapes.
import { getStore, newId } from '../shared/store.mjs';
import { describeAppt, isIsoDate, parseAppt, parseRx, todayPT } from '../shared/logic.mjs';
import { CSS, JS } from './assets.mjs';
import * as auth from './auth.mjs';
import * as views from './views.mjs';

const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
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

// Audit trail: who did what to which record. Never log names or other record contents.
const audit = (user, action, id) => console.log(JSON.stringify({ audit: true, user: user.email, action, id }));

export async function handle(event) {
  const method = event.requestContext?.http?.method || 'GET';
  const path = event.rawPath || '/';
  const query = Object.fromEntries(new URLSearchParams(event.rawQueryString || ''));
  // Plain http is only ever used by the local dev server.
  const proto = auth.authDisabled() ? event.headers?.['x-forwarded-proto'] || 'https' : 'https';
  const baseUrl = `${proto}://${event.requestContext?.domainName || event.headers?.host}`;
  const cookies = parseCookies(event);

  if (path === '/app.css') return asset(CSS, 'text/css; charset=utf-8');
  if (path === '/app.js') return asset(JS, 'text/javascript; charset=utf-8');
  if (path === '/signed-out') {
    return html(views.simplePage('Signed out', '<h2>You are signed out</h2><p><a class="btn primary" href="/login">Sign in</a></p>'));
  }

  // ---- sign-in ----
  let user;
  if (auth.authDisabled()) {
    user = { email: 'local-dev' };
  } else {
    const cfg = await auth.getAuthConfig();
    if (path === '/login') {
      const { location, cookies: set } = auth.startLogin(cfg, baseUrl);
      return redirect(location, set);
    }
    if (path === '/auth/callback') {
      const who = await auth.finishLogin(cfg, baseUrl, { code: query.code, state: query.state, oauthCookie: cookies.oauth });
      if (!who) return html(views.simplePage('Sign-in failed', '<h2>Sign-in did not complete</h2><p><a class="btn primary" href="/login">Try again</a></p>'), 401);
      if (!auth.isAllowed(cfg, who)) {
        console.log(JSON.stringify({ audit: true, user: who.email, action: 'login.denied' }));
        return html(views.simplePage('No access', `<h2>Your account does not have access to the IV Schedule</h2>
<p>You signed in correctly, but this system has not been enabled for your account. Ask an administrator to add you to the IV Schedule group.</p>
<p><a class="btn" href="/logout">Sign out</a></p>`), 403);
      }
      console.log(JSON.stringify({ audit: true, user: who.email, action: 'login' }));
      return redirect('/day', [auth.cookie('session', auth.makeSession(who, cfg.sessionSecret), 8 * 3600), auth.cookie('oauth', '', 0)]);
    }
    if (path === '/logout') return redirect(auth.logoutUrl(cfg, baseUrl), [auth.cookie('session', '', 0)]);
    user = auth.readSession(cookies.session, cfg.sessionSecret);
    if (!user) return method === 'GET' ? redirect('/login') : html(views.simplePage('Signed out', '<p>Your session ended. <a href="/login">Sign in again</a>.</p>'), 401);
  }

  // ---- cross-site request protection for anything that changes data ----
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = event.headers?.origin;
    if (method !== 'POST' || !origin || origin !== baseUrl) {
      return html(views.simplePage('Not allowed', '<p>That request was not accepted.</p>'), 403);
    }
  }

  const store = await getStore();
  const today = todayPT();
  const page = async (title, active, body, status = 200) =>
    html(views.layout({ title, active, user, lastSync: await store.get('meta', 'lastSync'), body }), status);

  // ---- prescriptions ----
  if (method === 'GET' && path === '/') {
    return page('Prescriptions', 'rx', views.rxListPage({ prescriptions: await store.list('rx'), today }));
  }
  if (method === 'GET' && path === '/rx/new') return page('Add prescription', 'rx', views.rxFormPage({ isNew: true }));
  if (method === 'GET' && path === '/rx/edit') {
    const rx = await store.get('rx', query.id || '');
    return rx ? page('Edit prescription', 'rx', views.rxFormPage({ rx })) : page('Not found', 'rx', '<p>That prescription no longer exists.</p>', 404);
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
    await store.put('rx', { ...prev, ...rx, id, source: prev?.source ?? 'manual' });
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
    const [appointments, prescriptions] = await Promise.all([store.list('appt'), store.list('rx')]);
    return page('Daily schedule', 'day', views.dayPage({ date, today, appointments, prescriptions }));
  }
  if (method === 'POST' && path === '/appt') {
    const form = parseForm(event);
    const { appt, errors } = parseAppt(form);
    if (errors.length) {
      const date = isIsoDate(form.date) ? form.date : today;
      const [appointments, prescriptions] = await Promise.all([store.list('appt'), store.list('rx')]);
      return page('Daily schedule', 'day', views.dayPage({ date, today, appointments, prescriptions, errors, draft: appt }), 400);
    }
    const id = newId();
    await store.put('appt', { ...appt, id, status: 'scheduled', source: 'manual' });
    audit(user, 'appt.create', id);
    return redirect(`/day?date=${appt.date}`);
  }
  if (method === 'POST' && ['/appt/given', '/appt/ungiven', '/appt/delete'].includes(path)) {
    const { id } = parseForm(event);
    const appt = id ? await store.get('appt', id) : null;
    if (!appt) return redirect('/day');
    if (path === '/appt/delete') {
      await store.remove('appt', id);
    } else if (path === '/appt/given' && appt.status !== 'given') {
      // Count this IV against the prescription it was given under.
      const { rx } = describeAppt(appt, await store.list('rx'));
      if (rx) await store.put('rx', { ...rx, used: (Number(rx.used) || 0) + 1 });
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

  return page('Not found', '', '<p>Page not found.</p>', 404);
}
