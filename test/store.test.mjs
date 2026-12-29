// The lists kept in memory between requests, and the compression of what the site sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileStore, keepLists } from '../src/shared/store.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-store-'));

test('a list is read once and then only its stamp, until something in it is written', async () => {
  const store = fileStore(path.join(dir, 'a.json'));
  let reads = 0;
  const counted = { ...store, list: (...a) => { reads++; return store.list(...a); } };
  const list = keepLists(counted);
  await store.put('rx', { id: 'r1', patientName: 'Sample One', notes: [{ key: 'k' }] });
  const first = await list('rx');
  assert.equal(await list('rx'), first); // the very same list: nothing was read again
  assert.equal(reads, 1);
  // Kept records are shared by every later request, so they cannot be changed, at any depth.
  assert.throws(() => { first[0].patientName = 'x'; }, TypeError);
  assert.throws(() => { first[0].notes[0].key = 'x'; }, TypeError);
  assert.throws(() => { first.push({}); }, TypeError);

  // Every kind of write moves the stamp, whoever makes it (the robot writes through its own copy of the store).
  const robot = fileStore(path.join(dir, 'a.json'));
  await robot.put('rx', { id: 'r2', patientName: 'Sample Two' });
  assert.deepEqual((await list('rx')).map((r) => r.id), ['r1', 'r2']);
  await robot.patch('rx', 'r2', { used: 3 });
  assert.equal((await list('rx'))[1].used, 3);
  await robot.remove('rx', 'r1');
  assert.deepEqual((await list('rx')).map((r) => r.id), ['r2']);
  assert.equal(reads, 4);
  // A write to another list leaves this one alone, and the stamps never show up in a list.
  await store.put('appt', { id: 'a1' });
  await list('rx');
  assert.equal(reads, 4);
  assert.deepEqual((await list('appt')).map((r) => r.id), ['a1']);
  assert.deepEqual(await store.list('stamp').then((s) => s.map((x) => x.id).sort()), ['appt', 'rx']);

  // The treatment log is written with every box: it has no stamp and is read every time.
  await store.put('log', { id: 'l1' });
  const before = reads;
  await list('log'); await list('log');
  assert.equal(reads, before + 2);
});

test('a kept list is read again after a minute whatever its stamp says, and a file started over is noticed', async () => {
  const file = path.join(dir, 'b.json');
  const store = fileStore(file);
  let clock = 0;
  const list = keepLists(store, { now: () => clock });
  await store.put('rx', { id: 'r1' });
  assert.equal((await list('rx')).length, 1);
  // A writer that stopped between its write and moving the stamp: the list is wrong for a minute at most.
  const db = JSON.parse(fs.readFileSync(file, 'utf8'));
  db['rx#r9'] = { type: 'rx', id: 'r9' };
  fs.writeFileSync(file, JSON.stringify(db));
  clock = 59_000;
  assert.equal((await list('rx')).length, 1);
  clock = 60_000;
  assert.equal((await list('rx')).length, 2);
  // Stamps are never the same twice, so the same number of writes to a new file is not mistaken for the old one.
  fs.rmSync(file);
  await store.put('rx', { id: 'other' });
  assert.deepEqual((await list('rx')).map((r) => r.id), ['other']);
});

test('pages are sent compressed, and what is not text or is tiny goes as it is', async () => {
  process.env.DATA_FILE = path.join(dir, 'c.json');
  process.env.AUTH_DISABLED = '1';
  const { compressed, handler } = await import('../src/web/index.mjs');
  const page = { statusCode: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }, body: '<p>Señora Sample · 120/80</p>'.repeat(400) };
  const ask = (accept) => ({ headers: accept === undefined ? {} : { 'accept-encoding': accept } });
  const br = compressed(ask('gzip, deflate, br, zstd'), page);
  assert.deepEqual([br.headers['content-encoding'], br.headers.vary, br.isBase64Encoded, br.headers['cache-control'], br.statusCode], ['br', 'accept-encoding', true, 'no-store', 200]);
  assert.equal(zlib.brotliDecompressSync(Buffer.from(br.body, 'base64')).toString(), page.body);
  assert.ok(br.body.length < page.body.length / 20);
  const gz = compressed(ask('gzip;q=1.0, identity'), page);
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.equal(zlib.gunzipSync(Buffer.from(gz.body, 'base64')).toString(), page.body);
  for (const [event, res] of [
    [ask(undefined), page], [ask('identity'), page], [ask('zstd'), page], // a browser that takes neither
    [ask('br'), { ...page, body: '<p>short</p>' }],
    [ask('br'), { ...page, headers: { 'content-type': 'font/woff2' } }],
    [ask('br'), { ...page, isBase64Encoded: true }], // a picture
    [ask('br'), { statusCode: 303, headers: { location: '/login' }, body: '' }],
  ]) assert.equal(compressed(event, res), res); // left exactly as it was
  // Through the site's own entry point: a page, and a picture that stays as it is.
  const event = (rawPath) => ({ rawPath, rawQueryString: '', headers: { host: 'app.test', 'accept-encoding': 'br' }, requestContext: { http: { method: 'GET' }, domainName: 'app.test' } });
  const css = await handler(event('/app.css'));
  assert.equal(css.headers['content-encoding'], 'br');
  assert.match(zlib.brotliDecompressSync(Buffer.from(css.body, 'base64')).toString(), /font-family/);
  const log = await handler(event('/log'));
  assert.equal(log.headers['content-encoding'], 'br');
  assert.match(zlib.brotliDecompressSync(Buffer.from(log.body, 'base64')).toString(), /data-days=/);
  assert.equal((await handler(event('/favicon-32.png'))).headers['content-encoding'], undefined);
});
