// Restore drill: back the database up, restore it into a new one, and prove the copy is complete.
//   pnpm db:restore-drill
// Needs pg_dump and pg_restore on PATH and an owner login in MIGRATION_DATABASE_URL.
// It creates and drops only its own database. Stop the application first: writes during the drill show as differences.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const source = new URL(process.env.MIGRATION_DATABASE_URL);
const copy = `restore_drill_${Date.now()}`;
const target = new URL(source);
target.pathname = `/${copy}`;
const root = fileURLToPath(new URL('..', import.meta.url));
const dir = process.env.FILES_DIR ?? '.local/files';
const files = isAbsolute(dir) ? dir : resolve(root, dir);

// The password goes through the environment, never on a command line.
const env = {
  ...process.env,
  PGHOST: source.hostname,
  PGPORT: source.port || '5432',
  PGUSER: decodeURIComponent(source.username),
  PGPASSWORD: decodeURIComponent(source.password),
};
const tool = (name, args) => execFileSync(name, args, { env, stdio: ['ignore', 'ignore', 'inherit'] });

async function query(url, work) {
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    return await work(async (sql) => (await client.query(sql)).rows);
  } finally {
    await client.end();
  }
}

/** Everything that has to survive: rows, and the rules that protect them. */
const inventory = (url) =>
  query(url, async (q) => {
    const out = {};
    for (const { tablename } of await q("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")) {
      out[`rows ${tablename}`] = (await q(`SELECT count(*)::int AS n FROM "${tablename}"`))[0].n;
    }
    const [rules] = await q(`
      SELECT (SELECT count(*) FROM pg_policies WHERE schemaname = 'public')::int AS policies,
             (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal)::int AS triggers,
             (SELECT count(*) FROM pg_class WHERE relforcerowsecurity)::int AS "forced row security",
             (SELECT count(*) FROM pg_constraint WHERE connamespace = 'public'::regnamespace)::int AS constraints,
             (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'medicore_app')::int AS grants`);
    return { ...out, ...rules };
  });

const work = await mkdtemp(join(tmpdir(), 'medicore-drill-'));
const dump = join(work, 'backup.dump');
const started = Date.now();
let created = false;
try {
  const before = await inventory(source);
  tool('pg_dump', ['--format=custom', '--file', dump, source.pathname.slice(1)]);
  tool('createdb', [copy]);
  created = true;
  tool('pg_restore', ['--exit-on-error', '--dbname', copy, dump]);
  const after = await inventory(target);
  const differences = Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k]);

  // Report PDFs live outside the database and need their own backup.
  const stored = await query(target, (q) => q('SELECT object_key, sha256 FROM files'));
  let broken = 0;
  for (const file of stored) {
    const body = await readFile(join(files, file.object_key)).catch(() => null);
    if (!body || createHash('sha256').update(body).digest('hex') !== file.sha256) broken += 1;
  }

  const rows = Object.entries(before).filter(([k]) => k.startsWith('rows ')).reduce((sum, [, n]) => sum + n, 0);
  console.log(`rows ${rows}, policies ${after.policies}, triggers ${after.triggers}, files ${stored.length}, seconds ${Math.round((Date.now() - started) / 1000)}`);
  for (const k of differences) console.error(`DIFFERENT ${k}: ${before[k]} -> ${after[k]}`);
  if (broken) console.error(`MISSING OR CHANGED FILES: ${broken} of ${stored.length}`);
  if (differences.length || broken) process.exitCode = 1;
  else console.log('RESTORE DRILL PASSED');
} finally {
  if (created) tool('dropdb', [copy]);
  await rm(work, { recursive: true, force: true });
}
