// Storage. DynamoDB in AWS (TABLE_NAME set); a local JSON file for development and tests.
// Records are { type, id, ...fields }. Types: 'rx', 'appt', 'log', 'meta', 'trust'.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const newId = () => randomUUID();

export function fileStore(file) {
  const load = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
  const save = (db) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(db, null, 2));
  };
  const key = (type, id) => `${type}#${id}`;
  return {
    async list(type) { return Object.values(load()).filter((r) => r.type === type); },
    async get(type, id) { return load()[key(type, id)] ?? null; },
    async put(type, item) { const db = load(); db[key(type, item.id)] = { ...item, type }; save(db); },
    /** Sets only these fields, creating the record if needed, so two people can edit one record. */
    async patch(type, id, fields) { const db = load(); db[key(type, id)] = { ...db[key(type, id)], ...fields, id, type }; save(db); },
    async remove(type, id) { const db = load(); delete db[key(type, id)]; save(db); },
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
  return {
    async list(type) {
      const items = [];
      let ExclusiveStartKey;
      do {
        const out = await doc.send(new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: '#t = :t',
          ExpressionAttributeNames: { '#t': 'type' },
          ExpressionAttributeValues: { ':t': type },
          ExclusiveStartKey,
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
    },
    async patch(type, id, fields) {
      const names = Object.keys(fields);
      await doc.send(new UpdateCommand({
        TableName: tableName, Key: { type, id },
        UpdateExpression: `SET ${names.map((_, i) => `#f${i} = :v${i}`).join(', ')}`,
        ExpressionAttributeNames: Object.fromEntries(names.map((n, i) => [`#f${i}`, n])),
        ExpressionAttributeValues: Object.fromEntries(names.map((n, i) => [`:v${i}`, fields[n]])),
      }));
    },
    async remove(type, id) {
      await doc.send(new DeleteCommand({ TableName: tableName, Key: { type, id } }));
    },
  };
}

let cached;
export function getStore() {
  cached ??= process.env.TABLE_NAME
    ? dynamoStore(process.env.TABLE_NAME)
    : Promise.resolve(fileStore(process.env.DATA_FILE || '.data/db.json'));
  return cached;
}
