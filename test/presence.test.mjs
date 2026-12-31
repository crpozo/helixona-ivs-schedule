import test from 'node:test';
import assert from 'node:assert/strict';
import { COLORS, HERE_SECONDS, nameOf, placeHere } from '../src/shared/presence.mjs';

const now = Date.parse('2031-03-04T18:00:00Z');
const ago = (seconds) => new Date(now - seconds * 1000).toISOString();
const day = '2031-03-04';
const said = (by, more = {}) => ({ by, date: day, row: 'r1', field: 'vitals', color: 0, at: ago(2), ...more });

test('who is where: each person on a day has a colour of their own, and only those still there are shown', () => {
  const records = [
    said('kathy@example.org', { field: 'ivStart' }),
    said('nick@example.org', { color: 1, row: '', field: '' }),                    // has the day open, in no box
    said('gone@example.org', { color: 2, at: ago(HERE_SECONDS + 1) }),              // not heard from: has left
    said('left@example.org', { color: 3, gone: true }),                             // said so on leaving
    said('other-day@example.org', { color: 4, date: '2031-03-03' }),
    { id: `day|${day}`, v: 'x' },                                                   // not a person
  ];
  const { mine, others } = placeHere(records, { by: 'me@example.org', date: day, row: 'r2', field: 'notes', now });
  assert.deepEqual(others, [{ name: 'kathy', color: COLORS[0], row: 'r1', field: 'ivStart' }, { name: 'nick', color: COLORS[1], row: '', field: '' }]);
  // A new arrival takes the first colour nobody on that day has, and is kept as being there now.
  assert.deepEqual(mine, { by: 'me@example.org', date: day, row: 'r2', field: 'notes', color: 2, at: new Date(now).toISOString(), gone: false });
  // Once given, a colour is kept for the day, even when a lower one comes free.
  assert.equal(placeHere([...records, { ...mine, at: ago(1) }].filter((r) => r.by !== 'kathy@example.org'), { by: 'me@example.org', date: day, now }).mine.color, 2);
  // Unless someone else has it by now (she was away, and it was given out), or the day is another one.
  assert.equal(placeHere([said('kathy@example.org', { color: 2 }), { ...mine, at: ago(600) }], { by: 'me@example.org', date: day, now }).mine.color, 0);
  assert.equal(placeHere([{ ...mine, color: 5 }], { by: 'me@example.org', date: '2031-03-05', now }).mine.color, 0);
  // Nobody sees themselves among the others; leaving is said, so the others stop seeing her at once.
  assert.deepEqual(placeHere([{ ...mine }], { by: 'me@example.org', date: day, now }).others, []);
  assert.equal(placeHere(records, { by: 'me@example.org', date: day, gone: true, now }).mine.gone, true);
  // More people than colours: one is shared, never an error.
  const crowd = COLORS.map((_, i) => said(`p${i}@example.org`, { color: i }));
  const extra = placeHere(crowd, { by: 'late@example.org', date: day, now });
  assert.ok(Number.isInteger(extra.mine.color) && extra.mine.color >= 0 && extra.mine.color < COLORS.length);
  assert.equal(new Set(extra.others.map((o) => o.color)).size, COLORS.length);
  assert.equal(nameOf('kathy.m@example.org'), 'kathy.m');
});
