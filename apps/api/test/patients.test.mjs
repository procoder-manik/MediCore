// Needs a migrated database, the app login and Redis. Run `pnpm build` first.
// Creates throwaway organizations with unique names in the development database.
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import pg from 'pg';
import { createTenant } from '../../../scripts/create-tenant.mjs';
import { AppModule } from '../dist/app.module.js';
import { totp } from '../dist/common/crypto.js';
import { readEnv } from '../dist/env.js';
import { normalizePhone, todayInDhaka } from '../dist/patients/patients.input.js';

const env = readEnv();
const run = randomUUID().slice(0, 8);
const mail = (name) => `${name}-${run}@example.test`;
const PASSWORD = 'correct horse battery';
const PHONE = `017${randomInt(10_000_000, 99_999_999)}`;
let app, base, a, b, patient;
const people = {};

async function call(method, path, { as, tenant = a.tenantId, branch, body } = {}) {
  const headers = { 'content-type': 'application/json', origin: env.APP_ORIGIN };
  if (as) headers.cookie = as;
  if (tenant) headers['x-tenant-id'] = tenant;
  if (branch) headers['x-branch-id'] = branch;
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

async function activate(name) {
  const lines = (await readFile(env.MAIL_FILE, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  const token = lines.filter((l) => l.to === mail(name)).at(-1).link.split('#')[1];
  await call('POST', '/auth/password/set', { body: { token, password: PASSWORD } });
  const res = await call('POST', '/auth/login', { body: { login: mail(name), password: PASSWORD } });
  assert.equal(res.status, 204, JSON.stringify(res.body));
  return res.cookie;
}

async function enrolMfa(cookie) {
  const setup = await call('POST', '/auth/mfa/setup', { as: cookie });
  const bits = [...setup.body.secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const secret = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const done = await call('POST', '/auth/mfa/enable', { as: cookie, body: { code: totp(secret, Math.floor(Date.now() / 30_000)) } });
  assert.equal(done.status, 201, JSON.stringify(done.body));
}

async function sql(query, values) {
  const client = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(query, values)).rows;
  } finally {
    await client.end();
  }
}

before(async () => {
  app = await NestFactory.create(AppModule.register(env), { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  a = await createTenant({ name: `Gamma ${run}`, slug: `gamma-${run}`, email: mail('owner-a'), owner: 'Owner A' });
  b = await createTenant({ name: `Delta ${run}`, slug: `delta-${run}`, email: mail('owner-b'), owner: 'Owner B' });
  people.owner = await activate('owner-a');
  await enrolMfa(people.owner);
  people.ownerB = await activate('owner-b');
  await enrolMfa(people.ownerB);
  const second = await call('POST', '/branches', { as: people.owner, body: { code: 'TWO', name: 'Second' } });
  people.branch2 = second.body.id;
  for (const [name, role, branchId] of [['desk', 'reception', a.branchId], ['desk2', 'reception', people.branch2], ['cash', 'cashier', a.branchId], ['admin', 'admin', a.branchId]]) {
    const res = await call('POST', '/staff', { as: people.owner, body: { email: mail(name), fullName: name, branchId, role } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    people[name] = await activate(name);
  }
  await enrolMfa(people.admin);
});
after(() => app?.close());

test('phone numbers are stored in one form', () => {
  for (const input of ['01712345678', '+8801712-345678', '8801712345678', '০১৭১২৩৪৫৬৭৮']) {
    assert.equal(normalizePhone(input), '01712345678', input);
  }
});

test('reception registers a patient and the server assigns the number', async () => {
  const res = await call('POST', '/patients', {
    as: people.desk,
    body: { nameBn: 'রহিমা খাতুন', nameEn: 'Rahima Khatun', phone: `+88${PHONE}`, sex: 'female', ageYears: 40, consentRecords: true, patientNumber: 'FAKE', tenant_id: b.tenantId },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  patient = res.body.created;
  assert.equal(patient.patientNumber, 'P-000001');
  assert.equal(patient.phone, PHONE);
  assert.equal(patient.dobIsEstimated, true);
  assert.equal(Number(todayInDhaka().slice(0, 4)) - Number(patient.dateOfBirth.slice(0, 4)), 40);
  const consents = (await call('GET', `/patients/${patient.id}`, { as: people.desk })).body.consents;
  assert.deepEqual(Object.fromEntries(consents.map((c) => [c.purpose, c.granted])), { records: true, sms: false });
});

test('reception finds the patient by phone, Bangla digits, either name and number', async () => {
  const bangla = PHONE.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
  for (const q of [PHONE, `+88${PHONE}`, bangla, 'rahima', 'রহিমা', 'p-000001']) {
    const res = await call('POST', '/patients/search', { as: people.desk, body: { q } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.items.map((p) => p.id), [patient.id], q);
  }
});

test('a patient registered at one branch is found at another, with no duplicate number', async () => {
  const res = await call('POST', '/patients/search', { as: people.desk2, body: { q: PHONE } });
  assert.equal(res.body.items.length, 1);
});

test('a likely duplicate is shown first and created only after confirmation', async () => {
  const body = { nameEn: 'Karim', phone: PHONE, sex: 'male' };
  const warned = await call('POST', '/patients', { as: people.desk, body });
  assert.equal(warned.body.created, null);
  assert.deepEqual(warned.body.duplicates.map((p) => p.id), [patient.id]);
  const forced = await call('POST', '/patients', { as: people.desk, body: { ...body, confirmNew: true } });
  assert.equal(forced.body.created.patientNumber, 'P-000002');
});

test('parallel registrations never share a patient number', async () => {
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => call('POST', '/patients', { as: people.desk, body: { nameEn: `Parallel ${i}`, sex: 'other' } })));
  const numbers = results.map((r) => r.body.created?.patientNumber);
  assert.equal(new Set(numbers).size, 8, JSON.stringify(results.map((r) => r.body)));
});

test('bad patient input is rejected', async () => {
  for (const body of [{ sex: 'female' }, { nameEn: 'X', sex: 'robot' }, { nameEn: 'X', sex: 'male', phone: 'abc' }, { nameEn: 'X', sex: 'male', dateOfBirth: '2999-01-01' }]) {
    const res = await call('POST', '/patients', { as: people.desk, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test('a role without patient.write can look but not register or edit', async () => {
  assert.equal((await call('POST', '/patients/search', { as: people.cash, body: {} })).status, 200);
  assert.equal((await call('POST', '/patients', { as: people.cash, body: { nameEn: 'No', sex: 'male' } })).body.code, 'FORBIDDEN');
  assert.equal((await call('PUT', `/patients/${patient.id}`, { as: people.cash, body: { nameEn: 'No', sex: 'male' } })).body.code, 'FORBIDDEN');
});

test('cross-tenant: another organization cannot find, read or change the patient', async () => {
  const own = { as: people.ownerB, tenant: b.tenantId };
  assert.deepEqual((await call('POST', '/patients/search', { ...own, body: { q: PHONE } })).body.items, []);
  assert.equal((await call('GET', `/patients/${patient.id}`, own)).status, 404);
  assert.equal((await call('PUT', `/patients/${patient.id}`, { ...own, body: { nameEn: 'Stolen', sex: 'male' } })).status, 404);
  assert.equal((await call('POST', '/patients/search', { as: people.ownerB, body: {} })).body.code, 'NO_ACCESS');
});

test('edits are audited by field name only, and an untouched estimate stays estimated', async () => {
  const current = (await call('GET', `/patients/${patient.id}`, { as: people.desk })).body;
  const res = await call('PUT', `/patients/${patient.id}`, {
    as: people.desk, body: { nameBn: current.nameBn, nameEn: current.nameEn, phone: current.phone, sex: current.sex, dateOfBirth: current.dateOfBirth, address: 'Mirpur' },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.dobIsEstimated, true);
  const rows = await sql(`SELECT action, metadata FROM audit_events WHERE resource_id = $1`, [patient.id]);
  assert.deepEqual([...new Set(rows.map((r) => r.action))].sort(), ['patient.create', 'patient.update', 'patient.view']);
  assert.deepEqual(rows.find((r) => r.action === 'patient.update').metadata, { fields: 'address' });
});

test('departments and doctors: admins change them, others only read', async () => {
  const doctor = { name: 'Dr Demo', specialty: 'Medicine', consultationFee: '500.50' };
  assert.equal((await call('POST', '/doctors', { as: people.desk, body: doctor })).body.code, 'FORBIDDEN');
  const added = await call('POST', '/doctors', { as: people.admin, body: doctor });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.equal(added.body.consultationFee, '500.50');
  assert.equal((await call('POST', '/doctors', { as: people.admin, body: { ...doctor, consultationFee: '-5' } })).status, 400);
  assert.equal((await call('GET', '/doctors', { as: people.desk })).body.length, 1);

  const dept = { code: 'hem', nameEn: 'Haematology', nameBn: 'রক্তবিদ্যা' };
  assert.equal((await call('POST', '/departments', { as: people.admin, body: dept })).status, 201);
  assert.equal((await call('POST', '/departments', { as: people.admin, body: dept })).body.code, 'DUPLICATE');
  assert.equal((await call('GET', '/departments', { as: people.desk })).body[0].code, 'HEM');

  const other = { as: people.ownerB, tenant: b.tenantId };
  assert.deepEqual((await call('GET', '/doctors', other)).body, []);
  assert.deepEqual((await call('GET', '/departments', other)).body, []);
  assert.equal((await call('PUT', `/doctors/${added.body.id}`, { ...other, body: doctor })).status, 404);
  const off = await call('PUT', `/doctors/${added.body.id}`, { as: people.admin, body: { ...doctor, isActive: false } });
  assert.equal(off.body.isActive, false);
});
