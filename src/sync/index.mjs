// Runs every morning at 6:00 AM America/Los_Angeles (see template.yaml).
import { getStore } from '../shared/store.mjs';
import { todayPT } from '../shared/logic.mjs';
import { fetchEcwData, EcwNotConfiguredError } from './ecw.mjs';
import { applySync } from './apply.mjs';

async function loadCredentials() {
  if (!process.env.ECW_SECRET_ARN) return null;
  const { SecretsManagerClient, GetSecretValueCommand } = await import('@aws-sdk/client-secrets-manager');
  const out = await new SecretsManagerClient({}).send(
    new GetSecretValueCommand({ SecretId: process.env.ECW_SECRET_ARN }),
  );
  return JSON.parse(out.SecretString || '{}');
}

export async function runSync({ store, fetch = fetchEcwData, credentials } = {}) {
  store ??= await getStore();
  const startedAt = new Date().toISOString();
  try {
    credentials ??= await loadCredentials();
    const data = await fetch({ credentials, today: todayPT() });
    const result = { ...await applySync(store, data), unreadPatients: data.unreadPatients ?? 0, problems: data.problems ?? {} };
    await store.put('meta', { id: 'lastSync', at: startedAt, ok: true, result });
    return { ok: true, result };
  } catch (err) {
    const notConfigured = err instanceof EcwNotConfiguredError;
    // Never store or log record contents here - only the error message.
    await store.put('meta', {
      id: 'lastSync', at: startedAt, ok: false, notConfigured,
      error: notConfigured || err.safe ? err.message : 'The eCW sync failed. See the sync function logs.',
    });
    throw err;
  }
}

export const handler = async () => {
  const out = await runSync();
  console.log(JSON.stringify({ msg: 'sync complete', ...out }));
  return out;
};
