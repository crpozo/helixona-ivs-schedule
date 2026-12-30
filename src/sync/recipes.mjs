// Naming an order from what it contains, with the clinic's recipe book.
//
// The book is the clinic's own and is not in this repository: the robot reads it when it runs, from the
// private storage it already uses (README, "The recipe book"). What is here is only how to compare.
//   { substances: [{ name, also: [other spellings] }],
//     recipes:    [{ iv, contains: [substance names], may: [substance names] }] }
// `iv` is the name the schedule uses. `may`: what a recipe can have in place of something else, or only
// sometimes. One IV can have several recipes (one per dose).
import fs from 'node:fs';
import { canonIv } from '../shared/logic.mjs';

export const RECIPES_KEY = 'reference/iv-recipes.json';
// An order names most of what its IV has, never all of it (the bags' own saline, for one).
const MIN_SHARE = 0.7;
// Two IVs about as close: no name, rather than a guess.
const MIN_LEAD = 0.04;

const flat = (s) => ` ${String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** The book as read from its file, made ready to compare with. null when there is nothing usable in it. */
export function readBook(raw) {
  const substances = (Array.isArray(raw?.substances) ? raw.substances : [])
    .filter((s) => s?.name)
    .map((s) => ({ name: String(s.name), spellings: [s.name, ...(Array.isArray(s.also) ? s.also : [])].map(flat).filter((x) => x.trim().length > 1) }));
  const known = new Set(substances.map((s) => s.name));
  const names = (list) => new Set((Array.isArray(list) ? list : []).map(String).filter((n) => known.has(n)));
  const recipes = (Array.isArray(raw?.recipes) ? raw.recipes : [])
    .map((r) => ({ iv: canonIv(r?.iv), contains: names(r?.contains), may: names(r?.may) }))
    .filter((r) => r.iv && r.contains.size);
  return substances.length && recipes.length ? { substances, recipes } : null;
}

/** Which of the book's substances a text mentions, under any of their spellings. */
export function substancesIn(text, book) {
  const t = flat(text);
  return new Set(book.substances.filter((s) => s.spellings.some((sp) => t.includes(sp))).map((s) => s.name));
}

/**
 * The IV whose recipe has everything these contents name. Among several, the one the contents cover best
 * (a recipe with more in it than the order names is a worse fit). '' when none has it all, when the best
 * is still far from what the order names, or when two IVs fit about as well: never a guess.
 */
export function ivFromRecipes(contents, book) {
  if (!book) return '';
  const named = [...substancesIn(contents, book)];
  if (named.length < 2) return '';
  const best = new Map();
  for (const r of book.recipes) {
    if (!named.every((s) => r.contains.has(s) || r.may.has(s))) continue;
    const share = named.filter((s) => r.contains.has(s)).length / r.contains.size;
    if (share > (best.get(r.iv) ?? 0)) best.set(r.iv, share);
  }
  const [first, second] = [...best].sort((a, b) => b[1] - a[1]);
  if (!first || first[1] < MIN_SHARE) return '';
  return second && first[1] - second[1] < MIN_LEAD ? '' : first[0];
}

/**
 * The book, from the private bucket (NOTES_BUCKET) or, for development, from the file RECIPES_FILE.
 * null when it is not there or cannot be read: orders are then named as far as the notes' own texts go.
 */
export async function loadBook() {
  try {
    if (process.env.RECIPES_FILE) return readBook(JSON.parse(fs.readFileSync(process.env.RECIPES_FILE, 'utf8')));
    if (!process.env.NOTES_BUCKET) return null;
    const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
    const out = await new S3Client({}).send(new GetObjectCommand({ Bucket: process.env.NOTES_BUCKET, Key: RECIPES_KEY }));
    return readBook(JSON.parse(await out.Body.transformToString()));
  } catch {
    return null;
  }
}
