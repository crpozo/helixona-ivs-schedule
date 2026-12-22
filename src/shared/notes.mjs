// PDF copies of the eCW notes that each prescription was read from, so staff can check the source.
// A private, encrypted S3 bucket in AWS (NOTES_BUCKET); a local folder for development and tests.
import fs from 'node:fs';
import path from 'node:path';

const s3 = async () => {
  const sdk = await import('@aws-sdk/client-s3');
  return { sdk, client: new sdk.S3Client({}) };
};
const localFile = (key) => path.join(process.env.NOTES_DIR || '.data', key);

export async function putNote(key, pdf) {
  if (process.env.NOTES_BUCKET) {
    const { sdk, client } = await s3();
    await client.send(new sdk.PutObjectCommand({ Bucket: process.env.NOTES_BUCKET, Key: key, Body: pdf, ContentType: 'application/pdf' }));
    return;
  }
  fs.mkdirSync(path.dirname(localFile(key)), { recursive: true });
  fs.writeFileSync(localFile(key), pdf);
}

/** The PDF as a Buffer, or null when there is none. */
export async function getNote(key) {
  if (process.env.NOTES_BUCKET) {
    const { sdk, client } = await s3();
    try {
      const out = await client.send(new sdk.GetObjectCommand({ Bucket: process.env.NOTES_BUCKET, Key: key }));
      return Buffer.from(await out.Body.transformToByteArray());
    } catch (e) {
      if (e.name === 'NoSuchKey') return null;
      throw e;
    }
  }
  return fs.existsSync(localFile(key)) ? fs.readFileSync(localFile(key)) : null;
}
