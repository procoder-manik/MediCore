// Needs a migrated database, the app login and Redis. Run `pnpm build` first.
// Creates throwaway organizations with unique names in the development database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import pg from 'pg';
import { createTenant } from '../../../scripts/create-tenant.mjs';
import { AppModule } from '../dist/app.module.js';
import { matchTotp, totp } from '../dist/common/crypto.js';
import { readEnv } from '../dist/env.js';

const env = readEnv();
const run = randomUUID().slice(0, 8);
const mail = (name) => `${name}-${run}@example.test`;
const PASSWORD = 'correct horse battery';
let app, base, a, b, branch2;
const people = {};

before(async () => {
  app = await NestFactory.create(AppModule.register(env), { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  a = await createTenant({ name: `Alpha ${run}`, slug: `alpha-${run}`, email: mail('owner-a'), owner: 'Owner A' });
  b = await createTenant({ name: `Beta ${run}`, slug: `beta-${run}`, email: mail('owner-b'), owner: 'Owner B' });
});
after(() => app?.close());

async function call(method, path, { as, tenant, branch, body, origin = env.APP_ORIGIN } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (origin) headers.origin = origin;
  if (as?.cookie) headers.cookie = as.cookie;
  if (tenant) headers['x-tenant-id'] = tenant;
  if (branch) headers['x-branch-id'] = branch;
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, cookie: res.headers.get('set-cookie') };
}

async function linkFor(email) {
  const lines = (await readFile(env.MAIL_FILE, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  return lines.filter((l) => l.to === email).at(-1)?.link.split('#')[1];
}

async function signIn(name, code) {
  const res = await call('POST', '/auth/login', { body: { login: mail(name), password: PASSWORD, code } });
  assert.equal(res.status, 204, JSON.stringify(res.body));
  return { cookie: res.cookie.split(';')[0], setCookie: res.cookie };
}

async function activate(name) {
  const res = await call('POST', '/auth/password/set', { body: { token: await linkFor(mail(name)), password: PASSWORD } });
  assert.equal(res.status, 204, JSON.stringify(res.body));
  return signIn(name);
}

function secretFrom(base32) {
  const bits = [...base32].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
}

async function enrolMfa(person) {
  const setup = await call('POST', '/auth/mfa/setup', { as: person });
  person.secret = secretFrom(setup.body.secret);
  const done = await call('POST', '/auth/mfa/enable', { as: person, body: { code: totp(person.secret, Math.floor(Date.now() / 30_000)) } });
  assert.equal(done.status, 201, JSON.stringify(done.body));
  person.recovery = done.body.recoveryCodes;
}

test('TOTP matches the RFC 6238 SHA-1 test vector', () => {
  const secret = Buffer.from('12345678901234567890');
  assert.equal(totp(secret, 1), '287082');
  assert.equal(matchTotp(secret, '287082', 59_000), 1);
  assert.equal(matchTotp(secret, '287082', 600_000), null);
});

test('invited owner sets a password; the link works once and the cookie is protected', async () => {
  const token = await linkFor(mail('owner-a'));
  people.ownerA = await activate('owner-a');
  assert.match(people.ownerA.setCookie, /HttpOnly/i);
  assert.match(people.ownerA.setCookie, /SameSite=Lax/i);
  const again = await call('POST', '/auth/password/set', { body: { token, password: PASSWORD } });
  assert.equal(again.body.code, 'BAD_TOKEN');
  people.ownerB = await activate('owner-b');
});

test('requests without a session or from a foreign origin are refused', async () => {
  assert.equal((await call('GET', '/me')).status, 401);
  assert.equal((await call('GET', '/staff', { tenant: a.tenantId })).status, 401);
  const csrf = await call('POST', '/auth/logout', { as: people.ownerA, origin: 'https://evil.example' });
  assert.equal(csrf.body.code, 'BAD_ORIGIN');
});

test('an owner must set up MFA before using the organization', async () => {
  const blocked = await call('GET', '/context', { as: people.ownerA, tenant: a.tenantId });
  assert.equal(blocked.body.code, 'MFA_SETUP_REQUIRED');
  await enrolMfa(people.ownerA);
  await enrolMfa(people.ownerB);
  assert.equal((await call('GET', '/context', { as: people.ownerA, tenant: a.tenantId })).status, 200);
});

test('with MFA on, a password alone is not enough and a recovery code works once', async () => {
  const login = (code) => call('POST', '/auth/login', { body: { login: mail('owner-a'), password: PASSWORD, code } });
  assert.equal((await login()).body.code, 'MFA_REQUIRED');
  assert.equal((await login('000000x')).body.code, 'BAD_MFA_CODE');
  assert.equal((await login(people.ownerA.recovery[0])).status, 204);
  assert.equal((await login(people.ownerA.recovery[0])).body.code, 'BAD_MFA_CODE');
});

test('cross-tenant: one owner cannot see or touch another organization', async () => {
  for (const [method, path, body] of [
    ['GET', '/context'],
    ['GET', '/staff'],
    ['POST', '/branches', { code: 'X', name: 'Intruder' }],
    ['POST', '/staff', { email: mail('x'), fullName: 'Xx', branchId: b.branchId, role: 'admin' }],
  ]) {
    const res = await call(method, path, { as: people.ownerA, tenant: b.tenantId, body });
    assert.equal(res.status, 403, `${method} ${path}`);
    assert.equal(res.body.code, 'NO_ACCESS');
  }
  // Own tenant header, other tenant's branch id.
  const wrongBranch = await call('GET', '/staff', { as: people.ownerA, tenant: a.tenantId, branch: b.branchId });
  assert.equal(wrongBranch.body.code, 'NO_ACCESS');
  const foreign = await call('POST', '/staff', {
    as: people.ownerA, tenant: a.tenantId, body: { email: mail('y'), fullName: 'Yy', branchId: b.branchId, role: 'reception' },
  });
  assert.equal(foreign.status, 400);
  const bStaff = (await call('GET', '/staff', { as: people.ownerB, tenant: b.tenantId })).body;
  const target = await call('PUT', `/staff/${bStaff[0].id}/status`, { as: people.ownerA, tenant: a.tenantId, body: { status: 'suspended' } });
  assert.equal(target.status, 404);
});

test('owner adds a branch and invites staff; the link goes to mail, not to the inviter', async () => {
  const created = await call('POST', '/branches', { as: people.ownerA, tenant: a.tenantId, body: { code: 'two', name: 'Second' } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.code, 'TWO');
  branch2 = created.body.id;

  for (const [name, role, branchId] of [['manager', 'admin', a.branchId], ['desk', 'reception', a.branchId], ['other', 'reception', branch2]]) {
    const res = await call('POST', '/staff', { as: people.ownerA, tenant: a.tenantId, body: { email: mail(name), fullName: name, branchId, role } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(Object.keys(res.body), ['id']);
    people[name] = { ...(await activate(name)), id: res.body.id };
  }
});

test('a receptionist cannot manage staff or create branches', async () => {
  const opts = { as: people.desk, tenant: a.tenantId };
  assert.equal((await call('GET', '/context', opts)).body.branches.length, 1);
  assert.equal((await call('GET', '/staff', opts)).body.code, 'FORBIDDEN');
  assert.equal((await call('POST', '/branches', { ...opts, body: { code: 'N', name: 'New one' } })).body.code, 'FORBIDDEN');
});

test('cross-branch: a branch administrator stays inside their branch', async () => {
  await enrolMfa(people.manager);
  const opts = { as: people.manager, tenant: a.tenantId };
  const list = await call('GET', '/staff', opts);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.map((s) => s.fullName).sort(), ['desk', 'manager']);
  assert.equal((await call('GET', '/staff', { ...opts, branch: branch2 })).body.code, 'NO_ACCESS');
  const invite = await call('POST', '/staff', { ...opts, body: { email: mail('z'), fullName: 'Zz', branchId: branch2, role: 'reception' } });
  assert.equal(invite.body.code, 'FORBIDDEN');
  const suspend = await call('PUT', `/staff/${people.other.id}/status`, { ...opts, body: { status: 'suspended' } });
  assert.equal(suspend.body.code, 'FORBIDDEN');
});

test('a branch administrator cannot grant more than they hold', async () => {
  const res = await call('POST', '/staff', {
    as: people.manager, tenant: a.tenantId, body: { email: mail('lab'), fullName: 'Lab', branchId: a.branchId, role: 'lab_approver' },
  });
  assert.equal(res.body.code, 'FORBIDDEN');
});

test('suspension takes effect on the next request', async () => {
  const done = await call('PUT', `/staff/${people.desk.id}/status`, { as: people.manager, tenant: a.tenantId, body: { status: 'suspended' } });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal((await call('GET', '/context', { as: people.desk, tenant: a.tenantId })).body.code, 'NO_ACCESS');
});

test('an existing account joining another organization keeps its password and gets no new link', async () => {
  const before = await linkFor(mail('other'));
  const res = await call('POST', '/staff', {
    as: people.ownerB, tenant: b.tenantId, body: { email: mail('other'), fullName: 'Renamed', branchId: b.branchId, role: 'doctor' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(await linkFor(mail('other')), before);
  assert.equal((await call('GET', '/me', { as: people.other })).body.tenants.length, 2);
});

test('password reset signs out every session and does not reveal unknown accounts', async () => {
  assert.equal((await call('POST', '/auth/password/forgot', { body: { email: mail('nobody') } })).status, 204);
  assert.equal((await call('POST', '/auth/password/forgot', { body: { email: mail('other') } })).status, 204);
  const res = await call('POST', '/auth/password/set', { body: { token: await linkFor(mail('other')), password: PASSWORD } });
  assert.equal(res.status, 204, JSON.stringify(res.body));
  assert.equal((await call('GET', '/me', { as: people.other })).status, 401);
});

test('logout ends the session', async () => {
  const person = await signIn('other');
  assert.equal((await call('POST', '/auth/logout', { as: person, body: {} })).status, 204);
  assert.equal((await call('GET', '/me', { as: person })).status, 401);
});

test('repeated wrong passwords are rate limited', async () => {
  let last;
  for (let i = 0; i < 11; i++) last = await call('POST', '/auth/login', { body: { login: mail('ghost'), password: 'wrong' } });
  assert.equal(last.status, 429);
});

test('the plan limit stops extra branches', async () => {
  const add = (n) => call('POST', '/branches', { as: people.ownerB, tenant: b.tenantId, body: { code: `B${n}`, name: `Branch ${n}` } });
  const results = await Promise.all([1, 2, 3, 4, 5, 6].map(add));
  assert.equal(results.filter((r) => r.status === 201).length, 4); // plan allows 5, one exists
  assert.ok(results.filter((r) => r.status !== 201).every((r) => r.body.code === 'PLAN_LIMIT'));
});

test('stored expiry times are not shifted by the server timezone', async () => {
  const client = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
  await client.connect();
  try {
    await signIn('other');
    const { rows } = await client.query(`
      SELECT extract(epoch FROM s.expires_at - s.created_at) / 3600 AS hours
      FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE u.email = $1 ORDER BY s.created_at DESC LIMIT 1`, [mail('other')]);
    assert.ok(Math.abs(Number(rows[0].hours) - 12) < 0.1, `session lasts ${rows[0].hours} hours`);
  } finally {
    await client.end();
  }
});
