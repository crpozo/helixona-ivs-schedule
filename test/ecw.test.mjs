import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fetchEcwData, EcwNotConfiguredError } from '../src/sync/ecw.mjs';
import { redactDom } from '../src/sync/redact.mjs';

const fakeBrowser = () => {
  const b = { closed: false, newContext: async () => ({ setDefaultTimeout() {}, newPage: async () => ({}) }), close: async () => { b.closed = true; } };
  return b;
};
const creds = { url: 'https://ecw.test', username: 'u', password: 'p' };

test('connector is reported as not set up until the screens are mapped or the login is saved', async () => {
  await assert.rejects(fetchEcwData({ credentials: creds, today: '2026-01-01' }), EcwNotConfiguredError);
  await assert.rejects(
    fetchEcwData({ credentials: {}, today: '2026-01-01', screens: { SCREENS_MAPPED: true } }), /not been saved/);
});

test('connector logs in, reads both screens, and always closes the browser', async () => {
  const calls = [];
  const screens = {
    SCREENS_MAPPED: true,
    login: async (_p, c) => { calls.push(`login:${c.username}`); },
    readPrescriptions: async () => [{ ecwId: '1' }],
    readAppointments: async (_p, today) => { calls.push(`appts:${today}`); return [{ ecwId: 'a' }]; },
  };
  const b = fakeBrowser();
  const out = await fetchEcwData({ credentials: creds, today: '2026-03-02', screens, launch: async () => b });
  assert.deepEqual(calls, ['login:u', 'appts:2026-03-02']);
  assert.equal(out.prescriptions.length, 1);
  assert.equal(b.closed, true);

  const b2 = fakeBrowser();
  const failing = { ...screens, login: async () => { throw new Error('bad password'); } };
  await assert.rejects(fetchEcwData({ credentials: creds, today: 't', screens: failing, launch: async () => b2 }), /bad password/);
  assert.equal(b2.closed, true);
});

// Runs in a real browser when one is installed (it is not needed to run the site).
let chromium;
for (const from of [import.meta.url, '/opt/node-tools/']) {
  try { ({ chromium } = createRequire(from)('playwright')); break; } catch { /* not installed here */ }
}
test('screen capture masks every name, number and typed value', { skip: !chromium }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<body><script>var secret='Jane Roe'</script>
      <label for="pt7">Patient Name</label><input id="pt7" name="pt" value="Jane Roe">
      <table id="enc-4521"><thead><tr><th>IV Rx</th><th>Exp Date</th></tr></thead>
      <tbody>${'<tr class="row"><td><a href="/p?id=4521" title="Jane Roe">Jane Roe</a></td><td>7/13/2026</td></tr>'.repeat(9)}</tbody></table></body>`);
    const out = await page.evaluate(redactDom);
    assert.doesNotMatch(out, /Jane|Roe|4521|2026|7\/13/);
    assert.match(out, /Xxxx Xxx|xxxx xxx/i);       // the name, masked
    assert.match(out, /9\/99\/9999/);              // the date, masked but still recognisable as a date
    assert.match(out, /IV Rx/);                    // column headings kept
    assert.match(out, /Patient Name/);             // field labels kept
    assert.match(out, /id="enc-9999"/);
    assert.match(out, /5 more similar items not shown/);
  } finally { await browser.close(); }
});
