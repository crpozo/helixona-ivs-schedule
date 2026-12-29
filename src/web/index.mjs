import zlib from 'node:zlib';
import { handle } from './app.mjs';

/**
 * Text is sent compressed. Nothing in front of a Lambda function URL does it, and the Treatment log of
 * a full day is 440 KB of HTML: 15 KB compressed. Brotli where the browser takes it, else gzip.
 */
export function compressed(event, res) {
  const type = String(res.headers?.['content-type'] || '');
  if (res.isBase64Encoded || typeof res.body !== 'string' || res.body.length < 1024 || res.headers?.['content-encoding']
    || !/^(text\/|application\/(json|javascript))/.test(type)) return res;
  const accepts = String(event.headers?.['accept-encoding'] || '').toLowerCase().split(/\s*,\s*/).map((a) => a.split(';')[0]);
  const how = ['br', 'gzip'].find((a) => accepts.includes(a));
  if (!how) return res;
  const raw = Buffer.from(res.body);
  const body = how === 'br'
    ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
    : zlib.gzipSync(raw, { level: 6 });
  return { ...res, body: body.toString('base64'), isBase64Encoded: true, headers: { ...res.headers, 'content-encoding': how, vary: 'accept-encoding' } };
}

export const handler = async (event) => {
  try {
    return compressed(event, await handle(event));
  } catch (err) {
    console.error(JSON.stringify({ msg: 'request failed', error: err?.name, detail: err?.message }));
    return { statusCode: 500, headers: { 'content-type': 'text/plain' }, body: 'Something went wrong. Please try again.' };
  }
};
