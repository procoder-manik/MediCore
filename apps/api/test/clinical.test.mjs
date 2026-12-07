// Needs a migrated database, the app login and Redis. Run `pnpm build` first.
// Creates throwaway organizations with unique names in the development database.
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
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
const phone = `018${randomInt(10_000_000, 99_999_999)}`;
let app, base, a, patient, appointment, doctorOne, doctorTwo;
const people = {};

async function call(method, path, { as = people.doc, tenant = a.tenantId, branch, body } = {}) {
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
const code = async (promise) => (await promise).body.code;

async function activate(login) {
  const lines = (await readFile(env.MAIL_FILE, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  const token = lines.filter((l) => l.to === login).at(-1).link.split('#')[1];
  await call('POST', '/auth/password/set', { as: null, body: { token, password: PASSWORD } });
  const res = await call('POST', '/auth/login', { as: null, body: { login, password: PASSWORD } });
  assert.equal(res.status, 204, JSON.stringify(res.body));
  return res.cookie;
}
async function enrolMfa(cookie) {
  const setup = await call('POST', '/auth/mfa/setup', { as: cookie });
  const bits = [...setup.body.secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const secret = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  ok(await call('POST', '/auth/mfa/enable', { as: cookie, body: { code: totp(secret, Math.floor(Date.now() / 30_000)) } }), 201);
}
const medicine = (name) => ({ medicine: name, dose: '1 tablet', frequency: '1+0+1', duration: '5 days' });
const read = async (id, options) => ok(await call('GET', `/encounters/${id}`, options));
const move = (status, options) => call('PUT', `/appointments/${appointment}/status`, { ...options, body: { status } });

before(async () => {
  app = await NestFactory.create(AppModule.register(env), { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  a = await createTenant({ name: `Mu ${run}`, slug: `mu-${run}`, email: mail('owner'), owner: 'Owner' });
  people.owner = await activate(mail('owner'));
  await enrolMfa(people.owner);
  const owner = { as: people.owner };
  for (const [name, role] of [['desk', 'reception'], ['doc', 'doctor'], ['doc2', 'doctor']]) {
    ok(await call('POST', '/staff', { ...owner, body: { email: mail(name), fullName: name, branchId: a.branchId, role } }), 201);
    people[name] = await activate(mail(name));
  }
  doctorOne = ok(await call('POST', '/doctors', { ...owner, body: { name: 'Dr One', qualifications: 'MBBS', consultationFee: '500' } }), 201).id;
  doctorTwo = ok(await call('POST', '/doctors', { ...owner, body: { name: 'Dr Two', consultationFee: '500' } }), 201).id;
  patient = ok(await call('POST', '/patients', { as: people.desk, body: { nameEn: `Visit ${run}`, sex: 'female', phone } })).created.id;
  const session = ok(await call('POST', '/doctor-sessions', {
    as: people.desk, body: { doctorId: doctorOne, date: todayInDhaka(), startTime: '00:01', endTime: '23:59', capacity: 5 },
  }), 201).id;
  appointment = ok(await call('POST', '/appointments', { as: people.desk, body: { sessionId: session, patientId: patient } }), 201).id;
  ok(await move('checked_in', { as: people.desk }));
});
after(() => app?.close());

test('only the linked doctor reaches the consultation', async () => {
  assert.equal(await code(call('GET', '/clinic/queue')), 'DOCTOR_NOT_LINKED');
  const link = (id, email, as = people.owner) => call('PUT', `/doctors/${id}/account`, { as, body: { email } });
  assert.equal((await link(doctorOne, mail('doc'), people.doc)).status, 403);
  assert.equal((await link(doctorOne, 'nobody@example.test')).status, 400);
  ok(await link(doctorOne, mail('doc')));
  assert.equal(await code(link(doctorTwo, mail('doc'))), 'DUPLICATE');
  ok(await link(doctorTwo, mail('doc2')));

  assert.equal(await code(move('in_consultation', { as: people.doc2 })), 'FORBIDDEN');
  assert.equal(await code(call('POST', '/encounters', { body: { appointmentId: appointment } })), 'BAD_STATE');
  ok(await move('in_consultation'));
  assert.equal(await code(call('GET', '/clinic/queue', { as: people.desk })), 'FORBIDDEN');
  assert.equal(await code(call('GET', '/clinic/queue', { as: people.owner, branch: a.branchId })), 'FORBIDDEN');
  assert.equal((await call('POST', '/encounters', { as: people.doc2, body: { appointmentId: appointment } })).status, 404);
  assert.equal(ok(await call('GET', '/clinic/queue')).length, 1);
  assert.equal(ok(await call('GET', '/clinic/queue', { as: people.doc2 })).length, 0);
});

test('a signed record cannot change', async () => {
  const { id } = ok(await call('POST', '/encounters', { body: { appointmentId: appointment } }));
  assert.equal(ok(await call('POST', '/encounters', { body: { appointmentId: appointment } })).id, id);
  assert.equal((await call('GET', `/encounters/${id}`, { as: people.doc2 })).status, 404);
  const sign = (seen) => call('POST', `/encounters/${id}/sign`, { body: { seen } });
  assert.equal(await code(sign((await read(id)).seen)), 'EMPTY_RECORD');

  const stale = (await read(id)).seen;
  ok(await call('PUT', `/encounters/${id}`, { body: { chiefComplaint: 'Fever', history: 'Two days', vitals: { pulse: '88' } } }));
  assert.equal(await code(sign(stale)), 'RECORD_CHANGED');
  ok(await sign((await read(id)).seen));
  assert.equal(await code(call('PUT', `/encounters/${id}`, { body: { chiefComplaint: 'Changed' } })), 'BAD_STATE');
  assert.equal(await code(sign((await read(id)).seen)), 'BAD_STATE');
  ok(await call('POST', `/encounters/${id}/addenda`, { body: { note: 'Cough too', reason: 'missed' } }));
  const signed = await read(id);
  assert.deepEqual([signed.chiefComplaint, signed.history, signed.vitals.pulse, signed.addenda.length], ['Fever', 'Two days', '88', 1]);

  const prescribe = (name) => call('PUT', `/encounters/${id}/prescription`, { body: { items: [medicine(name)] } });
  const signRx = (p) => call('POST', `/prescriptions/${p.id}/sign`, { body: { seen: p.seen } });
  const first = ok(await prescribe('Testamol'));
  ok(await signRx((await read(id)).prescriptions[0]));
  assert.equal(await code(signRx((await read(id)).prescriptions[0])), 'BAD_STATE');

  // A correction is a new prescription; the signed one stays in force until the new one is signed.
  const second = ok(await prescribe('Otheramol'));
  assert.notEqual(second.id, first.id);
  assert.deepEqual((await read(id)).prescriptions.map((p) => p.status).sort(), ['draft', 'signed']);
  ok(await call('PUT', `/doctors/${doctorOne}`, { as: people.owner, body: { name: 'Dr Renamed', consultationFee: '500' } }));
  ok(await signRx((await read(id)).prescriptions.find((p) => p.status === 'draft')));
  const old = (await read(id)).prescriptions.find((p) => p.id === first.id);
  assert.deepEqual([old.status, old.items[0].medicine, old.header.doctor], ['superseded', 'Testamol', 'Dr One']);

  // The patient sees only the current signed prescription.
  ok(await call('POST', `/patients/${patient}/portal`, { as: people.desk, body: { relationship: 'self' } }));
  const cookie = await activate(phone);
  ok(await prescribe('Draftonly'));
  const [mine] = ok(await call('GET', '/portal', { as: cookie, tenant: null }));
  assert.deepEqual(mine.prescriptions.map((p) => p.items[0].medicine), ['Otheramol']);
  assert.equal((await call('GET', `/encounters/${id}`, { as: cookie })).body.code, 'NO_ACCESS');
});
