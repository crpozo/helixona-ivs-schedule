// Naming an order from its contents with a recipe book. The book here is made up: the clinic's own is
// not in the repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ivFromRecipes, loadBook, readBook, substancesIn } from '../src/sync/recipes.mjs';
import { nameOrder, parseIvOrders, stableId, UNNAMED_IV } from '../src/sync/ecw-parse.mjs';
import { applySync } from '../src/sync/apply.mjs';
import { fileStore } from '../src/shared/store.mjs';

const RAW = {
  substances: [
    { name: 'water', also: ['sterile water'] }, { name: 'salt', also: ['sodium chloride', 'normal saline'] },
    { name: 'lemon', also: ['citrus (lemon)'] }, { name: 'mint' }, { name: 'honey' }, { name: 'ginger' },
    { name: 'clove' }, { name: 'sage' }, { name: 'calcium gluconate', also: ['calcium chloride'] }, { name: 'edta', also: ['calcium edta'] },
  ],
  recipes: [
    { iv: 'Cellular Boost', contains: ['water', 'lemon', 'honey', 'ginger', 'mint'] },   // the schedule says "Cell Boost"
    { iv: 'Mito Boost', contains: ['water', 'lemon', 'honey', 'ginger', 'mint', 'clove'] }, // the same and one more
    { iv: 'Flow 5-25', contains: ['salt', 'lemon', 'honey'], may: ['sage'] },
    { iv: 'Flow 50', contains: ['salt', 'lemon', 'honey'] },                               // same contents: only the dose differs
    { iv: 'MegaC', contains: ['water', 'sage', 'clove', 'calcium gluconate'] },
    { iv: 'MegaC', contains: ['water', 'sage', 'clove', 'calcium gluconate', 'salt', 'mint'] },      // one IV, a recipe per dose
    { iv: 'Chelation', contains: ['water', 'edta', 'sage'] },
  ],
};
const book = readBook(RAW);

test('a book is read only if it has substances and recipes; what it does not know is left out', () => {
  assert.equal(readBook(null), null);
  assert.equal(readBook({ substances: [], recipes: [] }), null);
  assert.equal(readBook({ substances: [{ name: 'water' }], recipes: [{ iv: 'X', contains: ['wine'] }] }), null); // nothing known in its only recipe
  assert.deepEqual(book.recipes.map((r) => r.iv).slice(0, 2), ['Cell Boost', 'Mito Boost']); // the schedule's names
  assert.deepEqual([...readBook({ substances: [{ name: 'water' }], recipes: [{ iv: 'X', contains: ['water', 'wine'], may: 'x' }] }).recipes[0].contains], ['water']);
});

test('substances are found under any spelling, whole words only', () => {
  assert.deepEqual([...substancesIn('IV infusion of Sterile  Water with Sodium-Chloride 0.9%, Citrus (Lemon) 5mg/mL and HONEY.', book)].sort(), ['honey', 'lemon', 'salt', 'water']);
  assert.deepEqual([...substancesIn('peppermint, honeydew, waterfall', book)], []);
  // "Calcium EDTA" is not calcium gluconate
  assert.deepEqual([...substancesIn('with Calcium EDTA 1500mg', book)], ['edta']);
  assert.deepEqual([...substancesIn('with Calcium Gluconate 100mg/mL', book)], ['calcium gluconate']);
  assert.deepEqual([...substancesIn('or Calcium Chloride 100mg/mL', book)], ['calcium gluconate']);
});

test('the IV is the one whose recipe has all the order names, and the closest among several', () => {
  // All of Cell Boost: Mito Boost has it all too, but one thing more than the order names.
  assert.equal(ivFromRecipes('Sterile water with lemon, honey, ginger and mint', book), 'Cell Boost');
  assert.equal(ivFromRecipes('Sterile water with lemon, honey, ginger, mint and clove', book), 'Mito Boost');
  // Most of it is enough (an order rarely names everything)...
  assert.equal(ivFromRecipes('water, lemon, honey, ginger', book), 'Cell Boost');
  // ...but not when another IV is about as close, or the order names little of any.
  assert.equal(ivFromRecipes('water, lemon, honey', book), '');
  assert.equal(ivFromRecipes('Normal saline with lemon and honey', book), ''); // Flow 5-25 or Flow 50: the contents cannot tell
  assert.equal(ivFromRecipes('water and honey', book), '');
  assert.equal(ivFromRecipes('honey', book), '');
  // Something no recipe has together: no name.
  assert.equal(ivFromRecipes('water, lemon, honey, ginger, mint and sage', book), '');
  // What a recipe may have does not rule it out, and is not expected either.
  assert.equal(ivFromRecipes('salt, lemon, honey, sage', book), 'Flow 5-25');
  // Several recipes of one IV are not a tie.
  assert.equal(ivFromRecipes('water, sage, clove, calcium gluconate', book), 'MegaC');
  assert.equal(ivFromRecipes('water, sage, clove, calcium gluconate, salt, mint', book), 'MegaC');
  assert.equal(ivFromRecipes('water, sage, calcium edta', book), 'Chelation');
  assert.equal(ivFromRecipes('water, lemon, honey, ginger and mint', null), ''); // no book: no name
});

test('an order with a blank name is named from the book, after what the note itself says', () => {
  const note = (name, contents) => `IV Prescription: ${name}\n${contents}\nGlutathione: with mint and clove\nIV Rx Start Date: 12/07/2026\nDuration: 20 weeks\nTotal number of IVs: 60`;
  const named = (text, b) => parseIvOrders(text, { book: b }).map((o) => [o.ivName, o.nameFrom]);
  assert.deepEqual(named(note('', 'IV infusion of sterile water with lemon, honey, ginger'), book), [['Cell Boost', 'contents']]);
  assert.deepEqual(named(note('IV -', 'IV infusion of sterile water with lemon, honey, ginger'), book), [['Cell Boost', 'contents']]);
  assert.deepEqual(named(note('', 'IV infusion of sterile water with lemon, honey, ginger'), undefined), [[UNNAMED_IV, 'none']]);
  assert.deepEqual(named(note('', 'IV infusion of sterile water with lemon and honey'), book), [[UNNAMED_IV, 'none']]);
  // What is written wins, and so do the contents the notes always use.
  assert.deepEqual(named(note('Core Restore', 'IV infusion of sterile water with lemon, honey, ginger'), book), [['Core Restore', 'note']]);
  assert.deepEqual(named(note('', 'IV infusion with EDTA, sterile water, lemon, honey, ginger'), book), [['Chelation', 'contents']]);
  // The newer form: its own texts first, then the book.
  const form = (contents) => `IV Prescription\nAscorbic Acid - IV Infusion - ${contents}\nPrimary Diagnoses: R53.83 Other fatigue\nFrequency/Duration: 2-3 IVs per week x 20 weeks (60 IVs)\nStart Date: 10/13/2026\n`;
  assert.deepEqual(named(form('IV Infusion of sterile water with lemon, honey, ginger and mint'), book), [['Cell Boost', 'contents']]);
  assert.deepEqual(named(form('IV Infusion of sterile water with lemon, honey, ginger and mint'), null), [[UNNAMED_IV, 'none']]);
});

test('an order kept without a name is named when it is looked at again', () => {
  const [kept] = parseIvOrders('IV Prescription: \nIV infusion of sterile water with lemon, honey, ginger\nGlutathione: NO GSH\nIV Rx Start Date: 12/07/2026\nDuration: 20 weeks');
  assert.equal(kept.nameFrom, 'none');
  const again = nameOrder({ ...kept, copies: [{ key: 'notes/x/2026-12-08-fu.pdf', date: '2026-12-08', kind: 'fu' }] }, book);
  assert.deepEqual([again.ivName, again.nameFrom, again.prescribedDate, again.copies.length], ['Cell Boost', 'contents', '2026-12-07', 1]);
  assert.equal(nameOrder(kept, null), kept);
  assert.equal(nameOrder(again, book), again); // one that has a name is left as it is
  const [form] = parseIvOrders('IV Prescription\nNon-Ascorbic Acid - IV Infusion: IV infusion of sterile water with lemon, honey, ginger and mint\nFrequency/Duration: 1 IV per week x 20 weeks (20 IVs)\nStart Date: 11/02/2026\n');
  assert.equal(form.nameFrom, 'none');
  assert.equal(nameOrder(form, book).ivName, 'Cell Boost');
});

test('the unnamed prescription gives way to the named one, and what staff set on it goes over', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-recipes-'));
  const store = fileStore(path.join(dir, 'db.json'));
  const rx = (ecwId, ivName, more = {}) => ({ ecwId, patientName: 'Alpha, Ann', ivName, prescribedDate: '2026-12-07', expDate: '2027-04-26', quantity: 60, used: 0, ...more });
  const from = stableId('1001', UNNAMED_IV, '2026-12-07', 1);
  const to = stableId('1001', 'Cell Boost', '2026-12-07');
  await applySync(store, { prescriptions: [rx(from, UNNAMED_IV, { nameFrom: 'none' }), rx('other', 'Mito Boost', { nameFrom: 'note' })] });
  await store.patch('rx', `ecw-${from}`, { remarks: 'Ask Dr. Sample', renewalRequest: { at: '2026-12-20T10:00:00Z', by: 'nurse' } });

  // Not while the named one is not saved in the same run, and never one that has a name.
  let out = await applySync(store, { prescriptions: [], renamed: [{ from, to }, { from: 'other', to }] });
  assert.equal(out.rxRenamed, 0);
  assert.equal((await store.list('rx')).length, 2);

  out = await applySync(store, { prescriptions: [rx(to, 'Cell Boost', { nameFrom: 'contents' })], renamed: [{ from, to }, { from, to }] });
  assert.equal(out.rxRenamed, 1);
  const now = await store.list('rx');
  assert.deepEqual(now.map((r) => r.ivName).sort(), ['Cell Boost', 'Mito Boost']);
  const named = now.find((r) => r.ivName === 'Cell Boost');
  assert.deepEqual([named.remarks, named.renewalRequest.by, named.nameFrom], ['Ask Dr. Sample', 'nurse', 'contents']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the book is read from a file in development, and a missing or broken one stops nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-book-'));
  const file = path.join(dir, 'book.json');
  const before = { ...process.env };
  try {
    delete process.env.NOTES_BUCKET;
    delete process.env.RECIPES_FILE;
    assert.equal(await loadBook(), null);
    process.env.RECIPES_FILE = file;
    assert.equal(await loadBook(), null); // not there
    fs.writeFileSync(file, '{ not json');
    assert.equal(await loadBook(), null);
    fs.writeFileSync(file, JSON.stringify(RAW));
    assert.equal((await loadBook()).recipes.length, RAW.recipes.length);
  } finally {
    process.env = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
