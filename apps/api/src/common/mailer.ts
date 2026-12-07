import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Development delivery. Links go to the recipient's channel only, never back to the person who asked. */
export class Mailer {
  constructor(private readonly file: string, private readonly origin: string) {}

  /** Template name only: a message never carries a result or other patient data. */
  async sendNotice(to: string, template: string) {
    await mkdir(dirname(this.file), { recursive: true });
    await appendFile(`${this.file}.notices`, `${JSON.stringify({ to, template })}\n`);
  }

  async sendPasswordLink(to: string, purpose: 'invite' | 'password_reset' | 'portal_claim', token: string) {
    await mkdir(dirname(this.file), { recursive: true });
    // The token is in the fragment so it never reaches server access logs.
    await appendFile(this.file, `${JSON.stringify({ to, purpose, link: `${this.origin}/set-password#${token}` })}\n`);
  }
}
