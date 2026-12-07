// Creates the restricted login used by the API and worker, from DATABASE_URL.
import pg from 'pg';

const app = new URL(process.env.DATABASE_URL);
const user = decodeURIComponent(app.username);
const password = decodeURIComponent(app.password);
if (!user || !password) throw new Error('DATABASE_URL needs a user and a password');

const owner = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
await owner.connect();
try {
  const found = await owner.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [user]);
  const verb = found.rowCount ? 'ALTER' : 'CREATE';
  const ident = owner.escapeIdentifier(user);
  await owner.query(`${verb} ROLE ${ident} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD ${owner.escapeLiteral(password)}`);
  await owner.query(`GRANT medicore_app TO ${ident}`);
  console.log(`app login "${user}" is ready`);
} finally {
  await owner.end();
}
