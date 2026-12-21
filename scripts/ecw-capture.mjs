// One-time helper for mapping the eCW screens. Run it on a computer that can reach eCW:
//
//   npm install --no-save playwright && npx playwright install chromium
//   node scripts/ecw-capture.mjs https://<your eCW address>
//
// A browser window opens. Log in yourself (the password is never seen or saved by this tool),
// go to a screen, then come back to this window, type a short name for it and press Enter.
// Each capture is saved to .data/ecw-capture/<name>.txt as an outline with every letter and
// digit masked. Look the files over before sharing them.
import fs from 'node:fs';
import readline from 'node:readline/promises';
import { redactDom } from '../src/sync/redact.mjs';

const url = process.argv[2];
if (!url) { console.error('Usage: node scripts/ecw-capture.mjs https://<your eCW address>'); process.exit(1); }

const { chromium } = await import('playwright');
const browser = await chromium.launch({ headless: false });
const context = await browser.newContext({ viewport: null });
await (await context.newPage()).goto(url);

const outDir = '.data/ecw-capture';
fs.mkdirSync(outDir, { recursive: true });
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log('\nScreens worth capturing: the login page (before signing in), the page right after login,\nPatient Encounters (last page, showing the IV prescriptions), one opened IV prescription,\nand the schedule showing the IV 1 / IV 2 / IV 3 columns.\n');

for (;;) {
  const name = (await rl.question('Name for the screen now showing (or just Enter to finish): ')).trim();
  if (!name) break;
  let out = '';
  for (const page of context.pages()) {
    for (const frame of page.frames()) {
      try {
        const outline = await frame.evaluate(redactDom);
        const where = new URL(frame.url());
        out += `\n===== frame: ${where.origin}${where.pathname.replace(/\d/g, '9')} =====\n${outline}`;
      } catch { /* frame went away or is not readable */ }
    }
  }
  const file = `${outDir}/${name.replace(/[^a-z0-9-]+/gi, '-').toLowerCase()}.txt`;
  fs.writeFileSync(file, out);
  console.log(`  saved ${file} (${Math.round(out.length / 1024)} KB)`);
}
rl.close();
await browser.close();
