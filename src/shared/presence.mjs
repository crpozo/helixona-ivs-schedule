// Who is where on a day's treatment log, so two people do not type in the same box: each person's place shows to
// the others in that person's colour, as in a shared spreadsheet. Nothing here is about patients: a record says
// who (the signed-in email), which day, which row and which box, and when it was last heard from.

/** Someone not heard from for this long has left. Each open page says where it is every few seconds. */
export const HERE_SECONDS = 12;
/** One colour per person on the same day; they read well as a thin frame and behind white text. */
export const COLORS = ['#1a73e8', '#d93025', '#188038', '#b06000', '#9334e6', '#c2185b', '#00838f', '#6d4c41'];

const spread = (s) => [...String(s)].reduce((n, c) => (n * 31 + c.codePointAt(0)) >>> 0, 7);
/** The name the others see: the email up to the @, as elsewhere on the site. */
export const nameOf = (email) => String(email ?? '').split('@')[0];

/**
 * One page saying where it is. `records`: what everybody last said ({ by, date, row, field, color, at, gone }).
 * Returns `mine`, the record to keep for this person, and `others`: who else is on that day right now, each with
 * a colour of their own. A colour, once given, is kept for the day; a new arrival takes the first one that nobody
 * on that day has (with more people than colours, one is shared).
 */
export function placeHere(records, { by, date, row = '', field = '', gone = false, now = Date.now() }) {
  const here = (r) => r.date === date && !r.gone && now - Date.parse(r.at) < HERE_SECONDS * 1000;
  const others = records.filter((r) => r.by && r.by !== by && here(r));
  const before = records.find((r) => r.by === by);
  const taken = new Set(others.map((r) => r.color));
  const free = COLORS.map((_, i) => i).filter((i) => !taken.has(i));
  const color = before?.date === date && free.includes(before.color) ? before.color : free[0] ?? spread(by) % COLORS.length;
  return {
    mine: { by, date, row, field, color, at: new Date(now).toISOString(), gone: Boolean(gone) },
    others: others.map((r) => ({ name: nameOf(r.by), color: COLORS[r.color] ?? COLORS[spread(r.by) % COLORS.length], row: r.row ?? '', field: r.field ?? '' }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
