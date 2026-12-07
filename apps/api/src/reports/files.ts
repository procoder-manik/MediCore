import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const hash = (body: Buffer) => createHash('sha256').update(body).digest('hex');

/** Private files outside the web root, reachable only through an authorised download.
 *  A directory in development; swap for S3-compatible storage before production. */
export class Files {
  constructor(private readonly root: string) {}

  async put(tenantId: string, body: Buffer) {
    const objectKey = `${tenantId}/${randomUUID()}.pdf`;
    const path = join(this.root, objectKey);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body, { flag: 'wx' });
    return { object_key: objectKey, mime_type: 'application/pdf', size_bytes: body.length, sha256: hash(body) };
  }

  /** The key comes from our own database row; the digest proves the file was not swapped. */
  async get(file: { object_key: string; sha256: string }) {
    const body = await readFile(join(this.root, file.object_key));
    if (hash(body) !== file.sha256) throw new Error(`Stored file does not match its record: ${file.object_key}`);
    return body;
  }
}
