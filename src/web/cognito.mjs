// Password sign-in against the shared Helixona login (the same accounts as Helixona Assistant).
// Mirrors that app's flow: email + password, then whatever Cognito asks for next - a new password
// for a temporary one, authenticator enrollment, or the 6-digit authenticator code.
import { createHmac } from 'node:crypto';

export class SignInError extends Error {
  constructor(code, message) { super(message); this.code = code; this.name = 'SignInError'; }
}

/** Cognito exceptions -> messages that are safe to show. Same wording as Helixona Assistant. */
export function mapCognitoError(e) {
  if (e instanceof SignInError) return e;
  const name = e?.name ?? '';
  const message = String(e?.message ?? '');
  switch (name) {
    case 'NotAuthorizedException':
      if (/session/i.test(message)) return new SignInError('session_expired', 'Your sign-in session has expired. Please start again.');
      if (/temporary password has expired/i.test(message)) return new SignInError('temporary_password_expired', 'Your temporary password has expired. Ask an administrator for a new invitation or a new temporary password.');
      return new SignInError('invalid_credentials', 'Incorrect email or password.');
    case 'UserNotFoundException':
      return new SignInError('invalid_credentials', 'Incorrect email or password.');
    case 'PasswordResetRequiredException':
      return new SignInError('password_reset_required', 'You need to reset your password. Use “Forgot your password?” below.');
    case 'UserNotConfirmedException':
      return new SignInError('user_not_confirmed', 'This account is not confirmed. Please contact an administrator.');
    case 'InvalidPasswordException':
      return new SignInError('password_policy', 'Use at least 12 characters with upper and lower case letters, a number and a symbol.');
    case 'CodeMismatchException':
    case 'ExpiredCodeException':
    case 'EnableSoftwareTokenMFAException':
      return new SignInError('invalid_code', 'The code is incorrect or has expired.');
    case 'LimitExceededException':
    case 'TooManyRequestsException':
    case 'TooManyFailedAttemptsException':
      return new SignInError('too_many_attempts', 'Too many attempts. Please wait a few minutes and try again.');
    default:
      console.error(JSON.stringify({ msg: 'sign-in error', error: name }));
      return new SignInError('unavailable', 'Sign-in could not be completed. Please try again.');
  }
}

export const otpauthUrl = (issuer, account, secret) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

/**
 * Results: { ok: true, user: { email, groups } }
 *       or { challenge: 'new-password' | 'mfa' | 'mfa-setup', session, secret? }
 */
export async function cognitoBackend({ region, poolId, clientId }) {
  const sdk = await import('@aws-sdk/client-cognito-identity-provider');
  const client = new sdk.CognitoIdentityProviderClient({ region });
  // The app client's secret stays in Cognito; it is read once per cold start, never stored elsewhere.
  const described = await client.send(new sdk.DescribeUserPoolClientCommand({ UserPoolId: poolId, ClientId: clientId }));
  const clientSecret = described.UserPoolClient?.ClientSecret;
  const hash = (username) =>
    clientSecret ? { SECRET_HASH: createHmac('sha256', clientSecret).update(username + clientId).digest('base64') } : {};

  async function outcome(email, r) {
    const idToken = r.AuthenticationResult?.IdToken;
    if (idToken) {
      // Received directly from Cognito over TLS in answer to our own request.
      const claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString());
      return { ok: true, user: { email: String(claims.email || email), groups: claims['cognito:groups'] ?? [] } };
    }
    if (r.ChallengeName === 'NEW_PASSWORD_REQUIRED' && r.Session) return { challenge: 'new-password', session: r.Session };
    if (r.ChallengeName === 'SOFTWARE_TOKEN_MFA' && r.Session) return { challenge: 'mfa', session: r.Session };
    if (r.ChallengeName === 'MFA_SETUP' && r.Session) {
      const a = await client.send(new sdk.AssociateSoftwareTokenCommand({ Session: r.Session }));
      if (a.SecretCode && a.Session) return { challenge: 'mfa-setup', session: a.Session, secret: a.SecretCode };
    }
    throw new SignInError('unsupported_challenge', 'Sign-in could not be completed.');
  }
  const guard = (fn) => async (...args) => { try { return await fn(...args); } catch (e) { throw mapCognitoError(e); } };

  return {
    signIn: guard(async (email, password) => outcome(email, await client.send(new sdk.InitiateAuthCommand({
      AuthFlow: 'USER_PASSWORD_AUTH', ClientId: clientId,
      AuthParameters: { USERNAME: email, PASSWORD: password, ...hash(email) },
    })))),

    respond: guard(async (email, session, challenge, { code = '', newPassword = '' }) => {
      let Session = session;
      let ChallengeName = { mfa: 'SOFTWARE_TOKEN_MFA', 'new-password': 'NEW_PASSWORD_REQUIRED', 'mfa-setup': 'MFA_SETUP' }[challenge];
      if (!ChallengeName) throw new SignInError('unsupported_challenge', 'Sign-in could not be completed.');
      const ChallengeResponses = { USERNAME: email, ...hash(email) };
      if (challenge === 'mfa') ChallengeResponses.SOFTWARE_TOKEN_MFA_CODE = code;
      if (challenge === 'new-password') ChallengeResponses.NEW_PASSWORD = newPassword;
      if (challenge === 'mfa-setup') {
        // The first code proves the authenticator captured the key; then the challenge is answered.
        const v = await client.send(new sdk.VerifySoftwareTokenCommand({ Session, UserCode: code, FriendlyDeviceName: 'Authenticator app' }));
        if (v.Status !== 'SUCCESS' || !v.Session) throw new SignInError('invalid_code', 'The code is incorrect or has expired.');
        Session = v.Session;
      }
      return outcome(email, await client.send(new sdk.RespondToAuthChallengeCommand({ ClientId: clientId, ChallengeName, Session, ChallengeResponses })));
    }),

    /** The account's current groups (used when a remembered browser skips the authenticator code). */
    groups: guard(async (email) => {
      const r = await client.send(new sdk.AdminListGroupsForUserCommand({ UserPoolId: poolId, Username: email }));
      return (r.Groups ?? []).map((g) => g.GroupName);
    }),

    /** Never reveals whether the account exists. */
    forgotPassword: async (email) => {
      try {
        await client.send(new sdk.ForgotPasswordCommand({ ClientId: clientId, Username: email, ...(hash(email).SECRET_HASH && { SecretHash: hash(email).SECRET_HASH }) }));
      } catch (e) {
        const mapped = mapCognitoError(e);
        if (!['invalid_credentials', 'unavailable'].includes(mapped.code)) throw mapped;
      }
    },

    resetPassword: guard(async (email, code, newPassword) => {
      await client.send(new sdk.ConfirmForgotPasswordCommand({
        ClientId: clientId, Username: email, ConfirmationCode: code, Password: newPassword,
        ...(hash(email).SECRET_HASH && { SecretHash: hash(email).SECRET_HASH }),
      }));
    }),
  };
}
