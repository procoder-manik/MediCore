import type pg from 'pg';

/** Row level security is useless for a superuser, BYPASSRLS or table owner, so refuse those. */
export async function assertRestrictedRole(pool: pg.Pool): Promise<void> {
  const { rows } = await pool.query<{ safe: boolean }>(`
    SELECT NOT r.rolsuper AND NOT r.rolbypassrls
       AND pg_has_role(current_user, 'medicore_app', 'MEMBER')
       AND NOT EXISTS (SELECT 1 FROM pg_tables t WHERE t.schemaname = 'public'
                       AND pg_has_role(current_user, t.tableowner, 'MEMBER')) AS safe
    FROM pg_roles r WHERE r.rolname = current_user`);
  if (!rows[0]?.safe) {
    throw new Error('DATABASE_URL must use a restricted member of medicore_app (see pnpm db:app-login)');
  }
}
