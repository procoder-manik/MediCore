// Needs a migrated database, the app login and Redis. Run `pnpm build` first.
// Creates throwaway organizations with unique names in the development database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { createTenant } from '../../../scripts/create-tenant.mjs';
import { AppModule } from '../dist/app.module.js';
import { totp } from '../dist/common/crypto.js';
import { readEnv } from '../dist/env.js';
import { todayInDhaka } from '../dist/patients/patients.input.js';

const env = readEnv();
const run = randomUUID().slice(0, 8);
const mail = (name) => `${name}-${run}@example.test`;
const PASSWORD = 'correct horse battery';
const TODAY = todayInDhaka();
const addDays = (n) => new Date(Date.parse(TODAY) + n * 86_400_000).toISOString().slice(0, 10);
let app, base, a, b, branch2, doctorId, sessionId, patients;
const people = {};

async function call(method, path, { as = people.desk, tenant = a.tenantId, branch, body } = {}) {
  const headers = { 'content-type': 'application/json', origin: env.APP_ORIGIN };
  if (as) headers.cookie = as;
  if (tenant) headers['x-tenant-id'] = tenant;
  if (branch) headers['x-branch-id'] = branch;
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

async function activate(name) {
  const lines = (await readFile(env.MAIL_FILE, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  const token = lines.filter((l) => l.to === mail(name)).at(-1).link.split('#')[1];
  await call('POST', '/auth/password/set', { as: null, body: { token, password: PASSWORD } });
  const res = await call('POST', '/auth/login', { as: null, body: { login: mail(name), password: PASSWORD } });
  assert.equal(res.status, 204, JSON.stringify(res.body));
  return res.cookie;
}

async function enrolMfa(cookie) {
  const setup = await call('POST', '/auth/mfa/setup', { as: cookie });
  const bits = [...setup.body.secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const secret = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  ok(await call('POST', '/auth/mfa/enable', { as: cookie, body: { code: totp(secret, Math.floor(Date.now() / 30_000)) } }), 201);
}

const newSession = async (startTime, capacity, extra = {}) =>
  ok(await call('POST', '/doctor-sessions', { body: { doctorId, date: TODAY, startTime, endTime: '23:59', capacity, ...extra } }), 201).id;
const book = (session, patientId, options = {}) => call('POST', '/appointments', { ...options, body: { sessionId: session, patientId } });
const move = (id, status, options = {}) => call('PUT', `/appointments/${id}/status`, { ...options, body: { status, reason: 'test' } });

before(async () => {
  app = await NestFactory.create(AppModule.register(env), { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  a = await createTenant({ name: `Epsilon ${run}`, slug: `eps-${run}`, email: mail('owner-a'), owner: 'Owner A' });
  b = await createTenant({ name: `Zeta ${run}`, slug: `zeta-${run}`, email: mail('owner-b'), owner: 'Owner B' });
  people.owner = await activate('owner-a');
  await enrolMfa(people.owner);
  people.ownerB = await activate('owner-b');
  await enrolMfa(people.ownerB);
  const owner = { as: people.owner };
  branch2 = ok(await call('POST', '/branches', { ...owner, body: { code: 'TWO', name: 'Second' } }), 201).id;
  for (const [name, role, branchId] of [['desk', 'reception', a.branchId], ['desk2', 'reception', branch2], ['doc', 'doctor', a.branchId]]) {
    ok(await call('POST', '/staff', { ...owner, body: { email: mail(name), fullName: name, branchId, role } }), 201);
    people[name] = await activate(name);
  }
  doctorId = ok(await call('POST', '/doctors', { ...owner, body: { name: 'Dr Queue', consultationFee: '500' } }), 201).id;
  ok(await call('PUT', `/doctors/${doctorId}/account`, { ...owner, body: { email: mail('doc') } }));
  patients = [];
  for (let i = 0; i < 12; i++) {
    patients.push(ok(await call('POST', '/patients', { body: { nameEn: `Patient ${run} ${i}`, sex: 'other' } })).created.id);
  }
});
after(() => app?.close());

test('parallel booking never exceeds capacity and serials do not repeat', async () => {
  sessionId = await newSession('00:01', 5);
  const results = await Promise.all(patients.map((id) => book(sessionId, id)));
  const done = results.filter((r) => r.status === 201);
  assert.equal(done.length, 5, JSON.stringify(results.map((r) => r.body)));
  assert.deepEqual(done.map((r) => r.body.serial).sort((x, y) => x - y), [1, 2, 3, 4, 5]);
  assert.ok(results.filter((r) => r.status !== 201).every((r) => r.body.code === 'SESSION_FULL'));
  const [session] = ok(await call('GET', `/doctor-sessions?date=${TODAY}`));
  assert.equal(session.booked, 5);
});

test('one patient gets one serial, even when the desk clicks twice at once', async () => {
  const id = await newSession('00:02', 10);
  const results = await Promise.all([1, 2, 3].map(() => book(id, patients[0])));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.ok(results.filter((r) => r.status !== 201).every((r) => r.body.code === 'ALREADY_BOOKED'));
});

test('cancelling frees a place but the old serial number is not reused', async () => {
  const rows = ok(await call('GET', `/doctor-sessions/${sessionId}/appointments`));
  assert.equal((await call('PUT', `/appointments/${rows[0].id}/status`, { body: { status: 'cancelled' } })).status, 400);
  ok(await move(rows[0].id, 'cancelled'));
  const waiting = patients.find((id) => !rows.some((r) => r.patientId === id));
  assert.equal(ok(await book(sessionId, waiting), 201).serial, 6);
});

test('queue steps: order is enforced, one patient with the doctor, role limits hold', async () => {
  const rows = ok(await call('GET', `/doctor-sessions/${sessionId}/appointments`)).filter((r) => r.status === 'booked');
  const [first, second] = rows;
  assert.equal((await move(first.id, 'completed')).body.code, 'BAD_STATE');
  assert.equal((await move(first.id, 'checked_in', { as: people.doc })).body.code, 'FORBIDDEN');
  ok(await move(first.id, 'checked_in'));
  ok(await move(second.id, 'checked_in'));
  ok(await move(first.id, 'in_consultation', { as: people.doc }));
  assert.equal((await move(second.id, 'in_consultation')).body.code, 'DOCTOR_BUSY');

  const screen = await call('GET', `/public/queue/${a.tenantId}/${a.branchId}/${sessionId}`, { as: null, tenant: null });
  assert.deepEqual(screen.body, { doctor: 'Dr Queue', current: first.serial, waiting: [second.serial] });
  ok(await move(first.id, 'completed', { as: people.doc }));
});

test('the public screen answers only for the exact organization, branch and session', async () => {
  for (const path of [`${b.tenantId}/${a.branchId}/${sessionId}`, `${a.tenantId}/${branch2}/${sessionId}`, `${a.tenantId}/${a.branchId}/${randomUUID()}`]) {
    assert.equal((await call('GET', `/public/queue/${path}`, { as: null, tenant: null })).status, 404, path);
  }
});

test('cross-branch and cross-tenant: nobody else sees or books this session', async () => {
  const other = { as: people.desk2 };
  assert.deepEqual(ok(await call('GET', `/doctor-sessions?date=${TODAY}`, other)), []);
  assert.equal((await call('GET', `/doctor-sessions/${sessionId}/appointments`, other)).status, 404);
  assert.equal((await book(sessionId, patients[11], other)).status, 404);
  assert.equal((await call('GET', `/doctor-sessions?date=${TODAY}`, { as: people.desk, branch: branch2 })).body.code, 'NO_ACCESS');
  assert.equal((await book(sessionId, patients[11], { as: people.ownerB, tenant: b.tenantId, branch: b.branchId })).status, 404);
  assert.equal((await call('GET', `/doctor-sessions?date=${TODAY}`, { as: people.owner })).body.code, 'BRANCH_REQUIRED');
});

test('closed and cancelled sessions take no bookings; cancelling cancels the serials', async () => {
  const id = await newSession('00:03', 5);
  ok(await book(id, patients[1]), 201);
  const status = (value, reason) => call('PUT', `/doctor-sessions/${id}/status`, { body: { status: value, reason } });
  ok(await status('closed'));
  assert.equal((await book(id, patients[2])).body.code, 'SESSION_CLOSED');
  assert.equal((await status('cancelled')).status, 400);
  ok(await status('cancelled', 'Doctor is away'));
  assert.deepEqual(ok(await call('GET', `/doctor-sessions/${id}/appointments`)).map((r) => r.status), ['cancelled']);
  assert.equal((await status('open')).body.code, 'BAD_STATE');
  assert.equal((await call('PUT', `/doctor-sessions/${sessionId}/status`, { body: { status: 'cancelled', reason: 'x' } })).body.code, 'BAD_STATE');
});

test('weekly schedule opens a day once; past dates and double sittings are refused', async () => {
  const date = addDays(7);
  const weekly = { doctorId, weekday: new Date(date).getUTCDay(), startTime: '17:00', endTime: '20:00', capacity: 20 };
  assert.equal((await call('POST', '/schedules', { body: weekly })).body.code, 'FORBIDDEN');
  ok(await call('POST', '/schedules', { as: people.owner, branch: a.branchId, body: weekly }), 201);
  const generate = () => call('POST', '/doctor-sessions/generate', { body: { date } });
  const both = await Promise.all([generate(), generate()]);
  assert.equal(both.reduce((n, r) => n + ok(r).created, 0), 1);
  const again = await call('POST', '/doctor-sessions', { body: { doctorId, date, startTime: '17:00', endTime: '18:00', capacity: 3 } });
  assert.equal(again.body.code, 'SESSION_TAKEN');
  assert.equal((await call('POST', '/doctor-sessions', { body: { doctorId, date: addDays(-1), startTime: '10:00', endTime: '11:00', capacity: 3 } })).status, 400);
  const [future] = ok(await call('GET', `/doctor-sessions?date=${date}`));
  const appointment = ok(await book(future.id, patients[3]), 201);
  assert.equal((await move(appointment.id, 'checked_in')).body.code, 'BAD_STATE');
});
