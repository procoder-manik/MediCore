// pnpm platform:create-tenant --name "Demo Diagnostics" --slug demo --type both --email owner@example.test --owner "Owner Name"
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import pg from 'pg';

const root = fileURLToPath(new URL('..', import.meta.url));

export async function createTenant({ name, slug, type = 'both', email, owner }) {
  if (!name || !slug || !email || !owner) throw new Error('name, slug, email and owner are required');
  email = email.toLowerCase();
  const client = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
  await client.connect();
  const q = async (sql, values) => (await client.query(sql, values)).rows[0];
  try {
    await client.query('BEGIN');
    const tenantId = randomUUID();
    await q("SELECT set_config('app.tenant_id', $1, true), set_config('app.branch_ids', '*', true)", [tenantId]);
    await q('INSERT INTO tenants (id, name, slug, organization_type) VALUES ($1,$2,$3,$4)', [tenantId, name, slug, type]);
    await q(`INSERT INTO subscriptions (tenant_id, plan_id, status, period_start, period_end)
             SELECT $1, id, 'trial', current_date, current_date + 30 FROM plans WHERE code = 'standard'`, [tenantId]);
    await q('SELECT seed_tenant_roles()');
    const { id: branchId } = await q("INSERT INTO branches (tenant_id, code, name) VALUES ($1,'MAIN','Main branch') RETURNING id", [tenantId]);

    let user = await q('SELECT id, status FROM users WHERE lower(email) = $1', [email]);
    user ??= await q('INSERT INTO users (email, full_name) VALUES ($1,$2) RETURNING id, status', [email, owner]);
    await q('INSERT INTO memberships (tenant_id, user_id, is_owner, status) VALUES ($1,$2,true,$3)',
      [tenantId, user.id, user.status === 'active' ? 'active' : 'invited']);

    let token;
    if (user.status === 'invited') {
      token = randomBytes(32).toString('base64url');
      await q(`INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
               VALUES ($1,'invite',$2, now() + interval '72 hours')`, [user.id, createHash('sha256').update(token).digest('hex')]);
    }
    await q(`INSERT INTO audit_events (tenant_id, action, resource_type, resource_id) VALUES ($1,'tenant.create','tenant',$1)`, [tenantId]);
    await client.query('COMMIT');

    if (token) {
      const file = resolve(root, process.env.MAIL_FILE ?? '.local/mail.log');
      await mkdir(dirname(file), { recursive: true });
      await appendFile(file, `${JSON.stringify({ to: email, purpose: 'invite', link: `${process.env.APP_ORIGIN}/set-password#${token}` })}\n`);
    }
    return { tenantId, branchId };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: Object.fromEntries(['name', 'slug', 'type', 'email', 'owner'].map((k) => [k, { type: 'string' }])),
  });
  const { tenantId } = await createTenant(values);
  console.log(`Created organization ${tenantId}. The owner's sign-in link is in ${process.env.MAIL_FILE ?? '.local/mail.log'}`);
}
