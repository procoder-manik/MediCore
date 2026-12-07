// Needs a migrated database, the app login and Redis. Run `pnpm build` first.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import pg from 'pg';
import { AppModule } from '../dist/app.module.js';
import { assertRestrictedRole } from '../dist/database.js';
import { readEnv } from '../dist/env.js';

test('environment errors name the variable but not the value', () => {
  assert.throws(() => readEnv({ DATABASE_URL: 'secret-value', REDIS_URL: 'redis://x' }), (e) =>
    e.message.includes('DATABASE_URL') && !e.message.includes('secret-value'));
});

test('health reports database and redis as up', async () => {
  const app = await NestFactory.create(AppModule.register(readEnv()), { logger: false });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  try {
    const res = await fetch(`${await app.getUrl()}/api/v1/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { database: 'up', redis: 'up' });
  } finally {
    await app.close();
  }
});

test('the app login is restricted and sees no tenant without context', async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await assertRestrictedRole(pool);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM tenants');
    assert.equal(rows[0].n, 0);
    await assert.rejects(pool.query('SELECT * FROM _prisma_migrations'), /permission denied/);
  } finally {
    await pool.end();
  }
});

test('the owner connection is refused', async () => {
  const pool = new pg.Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
  try {
    await assert.rejects(assertRestrictedRole(pool), /restricted member/);
  } finally {
    await pool.end();
  }
});
