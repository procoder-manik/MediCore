import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const DEV_KEY = 'ZGV2LW9ubHktZGV2LW9ubHktZGV2LW9ubHktMTIzNCE=';
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  API_PORT: z.coerce.number().int().positive().default(3001),
  APP_ORIGIN: z.url(),
  APP_ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32),
  // Relative paths are from the repository root, whatever the working directory is.
  // Report PDFs. Never inside the web root.
  FILES_DIR: z.string().default('.local/files').transform((p) => (isAbsolute(p) ? p : resolve(repoRoot, p))),
  MAIL_FILE: z.string().default('.local/mail.log').transform((p) => (isAbsolute(p) ? p : resolve(repoRoot, p))),
});

export type Env = z.infer<typeof schema>;

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    // Names only: values can contain passwords.
    throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production') {
    if (env.APP_ENCRYPTION_KEY === DEV_KEY) throw new Error('Invalid environment: APP_ENCRYPTION_KEY');
    throw new Error('No real mail provider is configured yet; production start is not allowed');
  }
  return env;
}
