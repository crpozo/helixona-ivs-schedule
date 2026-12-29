// Storage. DynamoDB in AWS (TABLE_NAME set); a local JSON file for development and tests.
// Records are { type, id, ...fields }. Types: 'rx', 'appt', 'log', 'meta', 'trust', 'read', 'stamp'.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const newId = () => randomUUID();

/**
 * The lists every page reads whole (prescriptions, visits). Each has a stamp, one small record that
 * every write to the list replaces, so a reader can tell with one tiny read whether the copy of the
 * list it already holds is still the list (keepLists).
 */
const STAMPED = new Set(['rx', 'appt']);

export function fileStore(file) {
  const load = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
  const save = (db) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(db, null, 2));
  };
  const key = (type, id) => `${type}#${id}`;
  const write = (type, change) => {
    const db = load();
    change(db);
    if (STAMPED.has(type)) db[key('stamp', type)] = { type: 'stamp', id: type, v: randomUUID() };
    save(db);
  };
  return {
    async list(type) { return Object.values(load()).filter((r) => r.type === type); },
    async get(type, id) { return load()[key(type, id)] ?? null; },
    async put(type, item) { write(type, (db) => { db[key(type, item.id)] = { ...item, type }; }); },
    /** Sets only these fields, creating the record if needed, so two people can edit one record. */
    async patch(type, id, fields) { write(type, (db) => { db[key(type, id)] = { ...db[key(type, id)], ...fields, id, type }; }); },
    async remove(type, id) { write(type, (db) => { delete db[key(type, id)]; }); },
    /** Changes whenever a record of this type is written. */
    async stamp(type) { return load()[key('stamp', type)]?.v ?? ''; },
  };
}

export async function dynamoStore(tableName) {
  // Provided by the Lambda Node.js runtime; not needed for local development.
  const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
  const { DynamoDBDocumentClient, QueryCommand, GetCommand, PutCommand, UpdateCommand, DeleteCommand } =
    await import('@aws-sdk/lib-dynamodb');
  const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  });
  // After the write, never before: a reader that sees the new stamp must also find the new record.
  const moved = async (type) => {
    if (STAMPED.has(type)) await doc.send(new PutCommand({ TableName: tableName, Item: { type: 'stamp', id: type, v: randomUUID() } }));
  };
  return {
    /** `current`: nothing written before this call is missed (a strongly consistent read). */
    async list(type, { current = false } = {}) {
      const items = [];
      let ExclusiveStartKey;
      do {
        const out = await doc.send(new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: '#t = :t',
          ExpressionAttributeNames: { '#t': 'type' },
          ExpressionAttributeValues: { ':t': type },
          ExclusiveStartKey,
          ConsistentRead: current,
        }));
        items.push(...(out.Items ?? []));
        ExclusiveStartKey = out.LastEvaluatedKey;
      } while (ExclusiveStartKey);
      return items;
    },
    async get(type, id) {
      const out = await doc.send(new GetCommand({ TableName: tableName, Key: { type, id } }));
      return out.Item ?? null;
    },
    async put(type, item) {
      await doc.send(new PutCommand({ TableName: tableName, Item: { ...item, type } }));
      await moved(type);
    },
    async patch(type, id, fields) {
      const names = Object.keys(fields);
      await doc.send(new UpdateCommand({
        TableName: tableName, Key: { type, id },
        UpdateExpression: `SET ${names.map((_, i) => `#f${i} = :v${i}`).join(', ')}`,
        ExpressionAttributeNames: Object.fromEntries(names.map((n, i) => [`#f${i}`, n])),
        ExpressionAttributeValues: Object.fromEntries(names.map((n, i) => [`:v${i}`, fields[n]])),
      }));
      await moved(type);
    },
    async remove(type, id) {
      await doc.send(new DeleteCommand({ TableName: tableName, Key: { type, id } }));
      await moved(type);
    },
    async stamp(type) {
      const out = await doc.send(new GetCommand({ TableName: tableName, Key: { type: 'stamp', id: type }, ConsistentRead: true }));
      return out.Item?.v ?? '';
    },
  };
}

/** Freezes a record or a list of them, all the way down. */
export const freeze = (x) => {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); for (const v of Object.values(x)) freeze(v); }
  return x;
};

/**
 * The site reads the whole list of prescriptions and of visits for every page, and they change a few
 * times a day. So the list is read once and kept in memory, and each later request only reads its
 * stamp: the same stamp, the same list. Returns `list(type)`; types without a stamp are read each time.
 *
 * The kept records are shared by every request that follows, so they are frozen: code that tried to
 * change one would fail at once instead of quietly changing what the next person sees.
 * `maxAgeMs` is the backstop for a writer that stopped between its write and moving the stamp.
 */
export function keepLists(store, { maxAgeMs = 60_000, now = Date.now } = {}) {
  const kept = new Map();
  return async (type) => {
    if (!STAMPED.has(type) || !store.stamp) return store.list(type);
    // The stamp first: if a write lands between the two reads, this copy is filed under the old stamp and read again next time.
    const stamp = await store.stamp(type);
    const have = kept.get(type);
    if (have && have.stamp === stamp && now() - have.at < maxAgeMs) return have.items;
    const items = freeze(await store.list(type, { current: true }));
    kept.set(type, { stamp, items, at: now() });
    return items;
  };
}

let cached;
export function getStore() {
  cached ??= process.env.TABLE_NAME
    ? dynamoStore(process.env.TABLE_NAME)
    : Promise.resolve(fileStore(process.env.DATA_FILE || '.data/db.json'));
  return cached;
}
