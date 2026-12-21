// Sign-in with the shared Helixona login (Amazon Cognito hosted page, authorization-code flow with PKCE)
// and a signed session cookie. Set AUTH_DISABLED=1 for local development only.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const SESSION_HOURS = 8;
const b64u = (buf) => Buffer.from(buf).toString('base64url');

let configPromise;
async function loadConfig() {
  const { SecretsManagerClient, GetSecretValueCommand } = await import('@aws-sdk/client-secrets-manager');
  const secret = await new SecretsManagerClient({}).send(
    new GetSecretValueCommand({ SecretId: process.env.SESSION_SECRET_ARN }),
  );
  return {
    clientId: process.env.COGNITO_CLIENT_ID,
    sessionSecret: secret.SecretString,
    cognitoBase: `https://${process.env.COGNITO_DOMAIN}`,
    // Which groups of the shared Helixona login may open this site.
    allowedGroups: String(process.env.ALLOWED_GROUPS || '').split(',').map((g) => g.trim()).filter(Boolean),
  };
}
export function getAuthConfig() {
  if (process.env.AUTH_TEST_CONFIG) return Promise.resolve(JSON.parse(process.env.AUTH_TEST_CONFIG));
  configPromise ??= loadConfig().catch((e) => { configPromise = undefined; throw e; });
  return configPromise;
}

export const authDisabled = () => process.env.AUTH_DISABLED === '1' && !process.env.AWS_LAMBDA_FUNCTION_NAME;

const sign = (payload, secret) => createHmac('sha256', secret).update(payload).digest('base64url');

export function makeSession(user, secret, now = Date.now()) {
  const payload = b64u(JSON.stringify({ email: user.email, exp: now + SESSION_HOURS * 3600e3 }));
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

export function startLogin(cfg, baseUrl) {
  const state = b64u(randomBytes(16));
  const verifier = b64u(randomBytes(32));
  const challenge = b64u(createHash('sha256').update(verifier).digest());
  const q = new URLSearchParams({
    response_type: 'code', client_id: cfg.clientId, redirect_uri: `${baseUrl}/auth/callback`,
    scope: 'openid email', state, code_challenge: challenge, code_challenge_method: 'S256',
  });
  return {
    location: `${cfg.cognitoBase}/oauth2/authorize?${q}`,
    cookies: [cookie('oauth', `${state}.${verifier}`, 600)],
  };
}

export async function finishLogin(cfg, baseUrl, { code, state, oauthCookie }) {
  const [wantState, verifier] = String(oauthCookie || '').split('.');
  if (!code || !state || !verifier || state !== wantState) return null;
  const res = await fetch(`${cfg.cognitoBase}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: cfg.clientId, code,
      redirect_uri: `${baseUrl}/auth/callback`, code_verifier: verifier,
    }),
  });
  if (!res.ok) return null;
  // The ID token comes straight from Cognito over TLS in exchange for our one-time code,
  // so its claims can be read directly.
  const { id_token: idToken } = await res.json();
  const claims = JSON.parse(Buffer.from(String(idToken).split('.')[1] || '', 'base64url').toString() || '{}');
  if (!claims.email) return null;
  const groups = Array.isArray(claims['cognito:groups']) ? claims['cognito:groups'] : [];
  return { email: claims.email, groups };
}

export const logoutUrl = (cfg, baseUrl) =>
  `${cfg.cognitoBase}/logout?${new URLSearchParams({ client_id: cfg.clientId, logout_uri: `${baseUrl}/signed-out` })}`;

/** A signed-in person may use the site only if they are in one of its allowed groups. */
export const isAllowed = (cfg, who) =>
  !cfg.allowedGroups?.length || (who.groups || []).some((g) => cfg.allowedGroups.includes(g));
