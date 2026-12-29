// The sign-in screen. Same design, wording and steps as Helixona Assistant (ai.helixona.com),
// because it is the same login: one Helixona account opens every system.
import fs from 'node:fs';
import * as auth from './auth.mjs';
import { otpauthUrl, SignInError } from './cognito.mjs';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const HUB_URL = 'https://platforms.helixona.com/';
const PASSWORD_HINT = 'At least 12 characters with upper and lower case letters, a number and a symbol.';

// ---- files served with the page (logo and the heading font) ----------------------
const FILES = {
  '/brand/helixona-logo.png': ['helixona-logo.png', 'image/png'],
  // Same icons as Helixona Assistant.
  '/favicon-32.png': ['favicon-32.png', 'image/png'],
  '/favicon-192.png': ['favicon-192.png', 'image/png'],
  '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
  '/favicon.ico': ['favicon-32.png', 'image/png'],
  '/fonts/playfair-display-400.woff2': ['playfair-display-latin-400-normal.woff2', 'font/woff2'],
  '/fonts/inter.woff2': ['inter-latin-wght-normal.woff2', 'font/woff2'], // the site's text font (not used by the sign-in screen)
  '/img/chevron.svg': ['chevron.svg', 'image/svg+xml'],                  // the arrow of the site's dropdowns (not used by the sign-in screen)
};
const fileCache = new Map();
export function loginAsset(path) {
  const entry = FILES[path];
  if (!entry) return null;
  if (!fileCache.has(path)) fileCache.set(path, fs.readFileSync(new URL(`./assets/${entry[0]}`, import.meta.url)).toString('base64'));
  return {
    statusCode: 200, isBase64Encoded: true, body: fileCache.get(path),
    headers: { 'content-type': entry[1], 'cache-control': 'public, max-age=604800', 'x-content-type-options': 'nosniff' },
  };
}

export const ICON_LINKS = `<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">`;

export const LOGIN_CSS = `
@font-face{font-family:"Playfair Display";font-style:normal;font-weight:400;font-display:swap;src:url("/fonts/playfair-display-400.woff2") format("woff2")}
.lg{--black:#000;--primary:#d6b981;--primary-hover:#e6cc98;--soft:#f1d6a0;--muted:#a9a394;--line:#2a2823;--line-gold:rgba(214,185,129,.35);
 --heading:"Playfair Display",Georgia,"Times New Roman",serif;--tracking:.18em;
 margin:0;min-height:100vh;display:flex;flex-direction:column;color:#fff;background:var(--black);
 background-image:radial-gradient(ellipse 70% 55% at 50% 62%,rgba(201,162,39,.34),rgba(201,162,39,.08) 45%,transparent 72%);
 font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,"Helvetica Neue",Arial,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.lg *{box-sizing:border-box}
.lg a{color:var(--primary)}
.lg-bar{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:1.4rem 2rem;border-bottom:1px solid rgba(255,255,255,.08)}
.lg-bar img{height:46px;width:auto;display:block}
.lg-bar-right{display:flex;align-items:center;gap:1.5rem}
.lg-bar-note{font-size:.7rem;letter-spacing:var(--tracking);text-transform:uppercase;color:var(--muted)}
.lg-bar-link{font-size:.7rem;letter-spacing:var(--tracking);text-transform:uppercase;color:var(--primary);text-decoration:none;border-bottom:1px solid var(--line-gold);padding-bottom:2px;white-space:nowrap}
.lg-bar-link:hover{color:var(--primary-hover);border-color:var(--primary-hover)}
.lg-hero{flex:1;display:flex;justify-content:center;align-items:center;gap:3rem;width:100%;max-width:1180px;margin:0 auto;padding:3rem 2rem 4rem}
.lg-copy{flex:1 1 380px;min-width:0}
.lg-eyebrow{margin:0 0 .75rem;font-size:.72rem;font-weight:500;letter-spacing:var(--tracking);text-transform:uppercase;color:var(--primary)}
.lg-title{font-family:var(--heading);font-size:clamp(2.4rem,6vw,4rem);font-weight:400;line-height:1.08;color:#fff;margin:0 0 1.25rem}
.lg-sub{color:#d9d4c8;font-size:1.05rem;line-height:1.6;max-width:560px;margin:0 0 1.75rem}
.lg-foot{margin:1.25rem 0 0;font-size:.8rem;color:var(--muted)}
.lg-foot a{text-underline-offset:3px}
.lg-panel{flex:0 1 440px;width:100%;background:rgba(21,21,21,.92);border:1px solid var(--line-gold);border-radius:6px;padding:1.75rem;box-shadow:0 1px 2px rgba(0,0,0,.6),0 16px 40px rgba(0,0,0,.5)}
.lg-panel h2{font-family:var(--heading);font-weight:500;font-size:1.4rem;line-height:1.25;color:#fff;margin:0 0 1rem}
.lg-panel label{display:block;text-transform:uppercase;letter-spacing:.12em;font-size:.68rem;color:var(--muted);margin:.85rem 0 .25rem}
.lg-panel input{font:inherit;color:#f4f1ea;background:#0f0f0f;border:1px solid var(--line);border-radius:8px;padding:.5rem .7rem;min-height:40px;width:100%;max-width:none}
.lg-panel input:focus{border-color:var(--primary);outline:none}
.lg-pw{position:relative}
.lg-pw input{padding-right:4.4rem}
.lg-pw button{position:absolute;right:.55rem;top:50%;transform:translateY(-50%);background:none;border:0;padding:.35rem .4rem;font:inherit;font-size:.68rem;letter-spacing:.12em;text-transform:uppercase;color:var(--primary);cursor:pointer}
.lg-pw button:hover{color:var(--soft)}
.lg-cta{appearance:none;display:flex;align-items:center;justify-content:center;width:100%;margin-top:1.25rem;padding:.95rem 1.75rem;min-height:50px;
 border:1px solid var(--primary);border-radius:2px;background:var(--primary);color:#121212;font:inherit;font-size:.78rem;font-weight:600;letter-spacing:var(--tracking);text-transform:uppercase;cursor:pointer;
 box-shadow:0 0 0 3px var(--black),0 0 0 4px var(--primary)}
.lg-cta:hover{background:var(--primary-hover);box-shadow:0 0 0 3px var(--black),0 0 0 4px var(--primary-hover)}
.lg-links{display:flex;justify-content:space-between;flex-wrap:wrap;gap:.75rem;margin-top:1rem;font-size:.85rem}
.lg-links a{text-underline-offset:3px}
.lg-links a:hover{color:var(--soft)}
.lg-notice{display:block;padding:.3rem .6rem;border-radius:6px;background:#2b2413;color:#f1d6a0;font-size:.85rem;margin:0 0 1rem}
.lg-notice.err{background:#2a1210;color:#f0a39b;margin:.75rem 0 0}
.lg-muted{color:var(--muted);font-size:.85rem;margin:0 0 .5rem}
.lg-hint{margin:.4rem 0 0;font-size:.78rem;color:var(--muted)}
.lg-qr{width:176px;height:176px;margin:.9rem auto;padding:10px;background:#fff;border-radius:6px;box-sizing:content-box}
.lg-qr svg{display:block;width:100%;height:100%}
.lg-manual{margin:.25rem 0 .5rem;font-size:.85rem}
.lg-manual summary{cursor:pointer;color:var(--primary)}
.lg-key{font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;font-size:.95rem;letter-spacing:.08em;word-break:break-all;user-select:all;margin:.5rem 0 .25rem;color:#f4f1ea}
@media (max-width:860px){.lg-hero{flex-direction:column;align-items:stretch;gap:2rem;padding:2rem 1.25rem 3rem}.lg-panel{flex-basis:auto}.lg-bar-note{display:none}}
`;

// ---- page ---------------------------------------------------------------------------
const field = (id, label, attrs, value = '') =>
  `<label for="${id}">${label}</label><input id="${id}" name="${id}" value="${esc(value)}" ${attrs}>`;
const pwField = (id, label, attrs) =>
  `<label for="${id}">${label}</label><div class="lg-pw"><input id="${id}" name="${id}" type="password" ${attrs}><button type="button" data-pw="${id}" aria-label="Show password">Show</button></div>`;
const hidden = (o) => Object.entries(o).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('');
const notice = (text, err) => (text ? `<p class="lg-notice${err ? ' err' : ''}" role="${err ? 'alert' : 'status'}">${esc(text)}</p>` : '');
const newPasswordFields = () =>
  pwField('newPassword', 'New password', 'autocomplete="new-password" required minlength="12"') +
  pwField('confirm', 'Confirm new password', 'autocomplete="new-password" required minlength="12"') +
  `<p class="lg-hint">${PASSWORD_HINT}</p>`;
const backLink = '<a href="/login">Back to sign in</a>';

async function qrSvg(value) {
  try {
    const { default: qrcode } = await import('qrcode-generator');
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch { return ''; } // library not installed: the manual key below still works
}

async function panel(step, s) {
  const email = s.email ?? '';
  switch (step) {
    case 'new-password':
      return `<form method="post" action="/login/challenge"><h2>Choose a new password</h2>
${notice(s.info ?? 'Your temporary password must be replaced before you continue.')}
${hidden({ email, session: s.session, challenge: 'new-password' })}${newPasswordFields()}${notice(s.error, true)}
<button class="lg-cta" type="submit">Save and continue</button><div class="lg-links">${backLink}</div></form>`;
    case 'mfa':
      return `<form method="post" action="/login/challenge"><h2>Authenticator code</h2>
<p class="lg-muted">Enter the 6-digit code from your authenticator app. Only this once: after this, this browser is remembered and you sign in with just your password.</p>
${hidden({ email, session: s.session, challenge: 'mfa' })}
${field('code', 'Code', 'inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required autofocus')}${notice(s.error, true)}
<button class="lg-cta" type="submit">Continue</button><div class="lg-links">${backLink}</div></form>`;
    case 'mfa-setup': {
      const svg = await qrSvg(otpauthUrl('Helixona', email, s.secret));
      return `<form method="post" action="/login/challenge"><h2>Set up your authenticator</h2>
<p class="lg-muted">Your account requires a second step at sign-in. Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password or Authy), scan this code, then enter the 6-digit code it shows.</p>
${svg ? `<div class="lg-qr" role="img" aria-label="QR code for your authenticator app">${svg}</div>` : ''}
<details class="lg-manual"${svg ? '' : ' open'}><summary>Can't scan? Enter the key manually</summary>
<p class="lg-key" aria-label="Setup key">${esc(String(s.secret).replace(/(.{4})/g, '$1 ').trim())}</p><p class="lg-muted">Choose "time-based" if the app asks.</p></details>
${hidden({ email, session: s.session, challenge: 'mfa-setup', secret: s.secret })}
${field('code', 'Code from the app', 'inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required')}${notice(s.error, true)}
<button class="lg-cta" type="submit">Finish setup</button><div class="lg-links">${backLink}</div></form>`;
    }
    case 'forgot':
      return `<form method="post" action="/login/forgot"><h2>Reset your password</h2>
<p class="lg-muted">We'll email you a code to choose a new password. Use the work email your account was created with. If you have never signed in, use the temporary password from your invitation email instead.</p>
${field('email', 'Work email', 'type="email" autocomplete="username" required', email)}${notice(s.error, true)}
<button class="lg-cta" type="submit">Send code</button><div class="lg-links">${backLink}<a href="/login/reset">I already have a code</a></div></form>`;
    case 'reset':
      return `<form method="post" action="/login/reset"><h2>Enter your code</h2>${notice(s.info)}
${field('email', 'Work email', 'type="email" autocomplete="username" required', email)}
${field('code', 'Code from the email', 'inputmode="numeric" autocomplete="one-time-code" required')}${newPasswordFields()}${notice(s.error, true)}
<button class="lg-cta" type="submit">Set new password</button><div class="lg-links">${backLink}</div></form>`;
    case 'denied':
      return `<h2>No access to IV Schedule</h2>
<p class="lg-muted">You signed in correctly, but this system has not been enabled for your account. Ask an administrator to add you to the IV Schedule group.</p>
<div class="lg-links">${backLink}<a href="${HUB_URL}">All Helixona systems</a></div>`;
    default:
      return `<form method="post" action="/login"><h2>Sign in</h2>${notice(s.info)}
${field('email', 'Work email', 'type="email" autocomplete="username" required autofocus', email)}
${pwField('password', 'Password', 'autocomplete="current-password" required')}${notice(s.error, true)}
<button class="lg-cta" type="submit">Sign in</button>
<div class="lg-links"><a href="/login/forgot">Forgot your password?</a></div></form>`;
  }
}

export async function loginPage(step = 'signin', state = {}) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Sign in · Helixona IV Schedule</title>
${ICON_LINKS}
<link rel="stylesheet" href="/login.css"></head>
<body class="lg">
<header class="lg-bar">
  <img src="/brand/helixona-logo.png" alt="Helixona">
  <nav class="lg-bar-right" aria-label="Site">
    <span class="lg-bar-note">Internal use · authorized staff only</span>
    <a class="lg-bar-link" href="${HUB_URL}">All systems</a>
  </nav>
</header>
<section class="lg-hero">
  <div class="lg-copy">
    <p class="lg-eyebrow">Clinic operations</p>
    <h1 class="lg-title">IV Schedule</h1>
    <p class="lg-sub">IV prescriptions and the daily IV sheet for the Helixona team: what each patient is prescribed, when it expires, which number they are on, and the day's appointments for IV 1, IV 2 and IV 3.</p>
    <p class="lg-foot">Restricted to authorized staff. Sign-in requires a password, and an authenticator code the first time on each browser; activity is logged for security and HIPAA compliance.</p>
    <p class="lg-foot">Use your Helixona account: the same email, password and authenticator as <a href="https://ai.helixona.com/">Helixona Assistant</a>.</p>
  </div>
  <div class="lg-panel" aria-live="polite">${await panel(step, state)}</div>
</section>
<script src="/app.js"></script>
</body></html>`;
}

// ---- requests -----------------------------------------------------------------------
/**
 * Handles every /login… request. `respond.html(body, status)` and `respond.redirect(to, cookies)`
 * come from the app. Returns null when the path is not a sign-in path.
 */
export async function handleLogin({ method, path, form, cfg, respond, store, rememberToken }) {
  const page = async (step, state, status = 200) => respond.html(await loginPage(step, state), status);
  const email = String(form.email || '').trim().toLowerCase();

  const finish = async (result, { codeChecked = false } = {}) => {
    // Cognito asks for the code only after accepting the password. On a browser this person has
    // already confirmed with a code, the password is enough.
    let remembered = false;
    if (result.challenge === 'mfa' && await auth.isRemembered(store, email, rememberToken)) {
      remembered = true;
      result = { ok: true, user: { email, groups: await cfg.backend.groups(email) } };
    }
    if (result.ok) {
      if (!auth.isAllowed(cfg, result.user)) {
        console.log(JSON.stringify({ audit: true, user: result.user.email, action: 'login.denied' }));
        return page('denied', {}, 403);
      }
      console.log(JSON.stringify({ audit: true, user: result.user.email, action: remembered ? 'login.remembered' : 'login' }));
      const cookies = [auth.cookie('session', auth.makeSession(result.user, cfg.sessionSecret), 8 * 3600)];
      const remember = codeChecked ? await auth.rememberBrowser(store, email) : null;
      if (remember) cookies.push(remember);
      return respond.redirect('/day', cookies);
    }
    return page(result.challenge, { email, session: result.session, secret: result.secret });
  };
  const attempt = async (fn, step, state) => {
    try { return await fn(); } catch (e) {
      if (!(e instanceof SignInError)) throw e;
      // An expired sign-in session cannot be continued: start over.
      if (e.code === 'session_expired') return page('signin', { email, error: e.message }, 401);
      return page(step, { ...state, email, error: e.message }, e.code === 'unavailable' ? 502 : 401);
    }
  };

  if (method === 'GET') {
    if (path === '/login') return page('signin');
    if (path === '/login/forgot') return page('forgot');
    if (path === '/login/reset') return page('reset');
    return null;
  }
  if (method !== 'POST') return null;

  if (path === '/login') {
    if (!email || !form.password) return page('signin', { email, error: 'Enter your email and password.' }, 400);
    return attempt(async () => finish(await cfg.backend.signIn(email, form.password)), 'signin', {});
  }
  if (path === '/login/challenge') {
    const { session, challenge, secret } = form;
    if (!email || !session || !['mfa', 'mfa-setup', 'new-password'].includes(challenge)) return respond.redirect('/login');
    const state = { session, secret };
    if (challenge === 'new-password' && form.newPassword !== form.confirm) {
      return page(challenge, { ...state, email, error: 'The passwords do not match.' }, 400);
    }
    return attempt(async () => finish(await cfg.backend.respond(email, session, challenge, {
      code: String(form.code || '').trim(), newPassword: form.newPassword,
    }), { codeChecked: challenge === 'mfa' || challenge === 'mfa-setup' }), challenge, state);
  }
  if (path === '/login/forgot') {
    if (!email) return page('forgot', { error: 'Enter your work email.' }, 400);
    return attempt(async () => {
      await cfg.backend.forgotPassword(email);
      return page('reset', { email, info: 'If that address has an account, a reset code is on its way from no-reply@verificationemail.com; check your junk folder. If you have never signed in, use the temporary password from your invitation email instead.' });
    }, 'forgot', {});
  }
  if (path === '/login/reset') {
    if (form.newPassword !== form.confirm) return page('reset', { email, error: 'The passwords do not match.' }, 400);
    return attempt(async () => {
      await cfg.backend.resetPassword(email, String(form.code || '').trim(), form.newPassword);
      await auth.forgetBrowsers(store, email);
      return page('signin', { email, info: 'Password updated. Sign in with your new password.' });
    }, 'reset', {});
  }
  return null;
}
