// Sessions for the website. People sign in with the shared Helixona login (see cognito.mjs and
// login.mjs); after that a signed cookie keeps them signed in for 8 hours.
// Set AUTH_DISABLED=1 for local development only.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cognitoBackend } from './cognito.mjs';

const SESSION_HOURS = 8;

let configPromise;
async function loadConfig() {
  const { SecretsManagerClient, GetSecretValueCommand } = await import('@aws-sdk/client-secrets-manager');
  const [secret, backend] = await Promise.all([
    new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: process.env.SESSION_SECRET_ARN })),
    cognitoBackend({ region: process.env.COGNITO_REGION, poolId: process.env.COGNITO_POOL_ID, clientId: process.env.COGNITO_CLIENT_ID }),
  ]);
  return {
    sessionSecret: secret.SecretString,
    backend,
    // Which groups of the shared Helixona login may open this site.
    allowedGroups: String(process.env.ALLOWED_GROUPS || '').split(',').map((g) => g.trim()).filter(Boolean),
  };
}
let testConfig;
/** Tests supply a fake sign-in backend here. */
export function setAuthConfigForTests(cfg) { testConfig = cfg; }
export function getAuthConfig() {
  if (testConfig) return Promise.resolve(testConfig);
  configPromise ??= loadConfig().catch((e) => { configPromise = undefined; throw e; });
  return configPromise;
}

export const authDisabled = () => process.env.AUTH_DISABLED === '1' && !process.env.AWS_LAMBDA_FUNCTION_NAME;

const sign = (payload, secret) => createHmac('sha256', secret).update(payload).digest('base64url');

export function makeSession(user, secret, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ email: user.email, exp: now + SESSION_HOURS * 3600e3 })).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

export function readSession(token, secret, now = Date.now()) {
  const [payload, mac] = String(token || '').split('.');
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload, secret));
  const got = Buffer.from(mac);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > now ? data : null;
  } catch { return null; }
}

export const cookie = (name, value, maxAge) =>
  `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

/** A signed-in person may use the site only if they are in one of its allowed groups. */
export const isAllowed = (cfg, who) =>
  !cfg.allowedGroups?.length || (who.groups || []).some((g) => cfg.allowedGroups.includes(g));

// ---- remembered browsers ----
// After one full sign-in (password + authenticator code) the browser is remembered, and from then
// on that person needs only the password on it, as on the Helixona dashboard. The browser holds a
// random token; the database holds only its hash, tied to one account. REMEMBER_DAYS=0 turns it off.
const rememberDays = () => Number(process.env.REMEMBER_DAYS ?? 365);
const trustId = (token) => createHash('sha256').update(token).digest('hex');

/** Returns the cookie to set, or null when remembering is off. */
export async function rememberBrowser(store, email, now = Date.now()) {
  const days = rememberDays();
  if (!(days > 0)) return null;
  const token = randomBytes(32).toString('base64url');
  await store.put('trust', { id: trustId(token), email, exp: now + days * 86400e3 });
  return cookie('remember', token, days * 86400);
}

export async function isRemembered(store, email, token, now = Date.now()) {
  if (!token || !(rememberDays() > 0)) return false;
  const row = await store.get('trust', trustId(token));
  return Boolean(row && row.email === email && row.exp > now);
}

/** After a password reset, every browser must show the authenticator code again. */
export async function forgetBrowsers(store, email) {
  for (const t of await store.list('trust')) if (t.email === email) await store.remove('trust', t.id);
}
