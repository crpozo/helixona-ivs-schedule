// Sessions for the website. People sign in with the shared Helixona login (see cognito.mjs and
// login.mjs); after that a signed cookie keeps them signed in for 8 hours.
// Set AUTH_DISABLED=1 for local development only.
import { createHmac, timingSafeEqual } from 'node:crypto';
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
