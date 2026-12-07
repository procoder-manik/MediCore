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
import { flagFor, pickRange } from '../dist/lab/ranges.js';

const env = readEnv();
const run = randomUUID().slice(0, 8);
const mail = (name) => `${name}-${run}@example.test`;
const PASSWORD = 'correct horse battery';
let app, base, a, b, branch2, cbc, rbs, hb, glucose, patient;
const people = {};

async function call(method, path, { as = people.tech, tenant = a.tenantId, branch, body } = {}) {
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

/** A new bill, and its order as the laboratory sees it. */
async function newOrder(testIds = [cbc]) {
  const { invoiceId } = ok(await call('POST', '/orders', { as: people.desk, body: { patientId: patient, testIds, idempotencyKey: randomUUID() } }));
  const invoice = ok(await call('GET', `/invoices/${invoiceId}`, { as: people.desk }));
  return { invoiceId, ...(await find(invoice.orderNumber)) };
}
const find = async (q, options) => ok(await call('GET', `/lab/worklist?q=${q}`, options))[0];
const sample = (id, status, extra = {}, options = {}) => call('PUT', `/lab/samples/${id}/status`, { ...options, body: { status, ...extra } });
const receive = async (id) => {
  ok(await sample(id, 'collected'));
  ok(await sample(id, 'received'));
};
const item = async (id, options) => ok(await call('GET', `/lab/items/${id}`, options));
const enter = (id, parameterId, value, options = {}) => call('PUT', `/lab/items/${id}/result`, { ...options, body: { values: [{ parameterId, value }] } });
const move = async (id, to, options = {}) =>
  call('POST', `/lab/items/${id}/result/status`, { ...options, body: { to, reason: 'check', seen: options.seen ?? (await item(id)).seen } });

before(async () => {
  app = await NestFactory.create(AppModule.register(env), { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  a = await createTenant({ name: `Iota ${run}`, slug: `iota-${run}`, email: mail('owner-a'), owner: 'Owner A' });
  b = await createTenant({ name: `Kappa ${run}`, slug: `kappa-${run}`, email: mail('owner-b'), owner: 'Owner B' });
  people.owner = await activate('owner-a');
  await enrolMfa(people.owner);
  people.ownerB = await activate('owner-b');
  await enrolMfa(people.ownerB);
  const owner = { as: people.owner };
  branch2 = ok(await call('POST', '/branches', { ...owner, body: { code: 'TWO', name: 'Second' } }), 201).id;
  for (const [name, role, branchId] of [['desk', 'reception', a.branchId], ['tech', 'lab_tech', a.branchId], ['path', 'lab_approver', a.branchId], ['tech2', 'lab_tech', branch2]]) {
    ok(await call('POST', '/staff', { ...owner, body: { email: mail(name), fullName: name, branchId, role } }), 201);
    people[name] = await activate(name);
  }
  const department = ok(await call('POST', '/departments', { ...owner, body: { code: 'PATH', nameEn: 'Pathology' } }), 201).id;
  const add = async (code, specimen) =>
    ok(await call('POST', '/catalog/tests', { ...owner, body: { code, nameEn: code, departmentId: department, specimen, price: '100' } }), 201).id;
  cbc = await add('CBC', 'Blood');
  rbs = await add('RBS', 'Blood');
  const parameter = async (testId, code) =>
    ok(await call('POST', `/catalog/tests/${testId}/parameters`, { ...owner, body: { code, name: code, valueType: 'numeric', unit: 'u' } }), 201).id;
  hb = await parameter(cbc, 'HB');
  glucose = await parameter(rbs, 'GLU');
  const range = (id, body) => call('PUT', `/catalog/parameters/${id}/range`, { as: people.path, body });
  ok(await range(hb, { low: '11', high: '16', criticalLow: '7' }));
  ok(await range(hb, { sex: 'female', low: '12', high: '15', criticalLow: '7' }));
  patient = ok(await call('POST', '/patients', { as: people.desk, body: { nameEn: `Lab ${run}`, sex: 'female', ageYears: 30 } })).created.id;
});
after(() => app?.close());

test('the most specific range applies, and unknown age or sex narrows what may be used', () => {
  const r = (extra) => ({ sex: null, ageMinDays: 0, ageMaxDays: 55000, low: 1, high: 2, criticalLow: null, criticalHigh: 5, textRange: null, effectiveFrom: '2026-01-01', ...extra });
  const ranges = [r({}), r({ sex: 'male', low: 3 }), r({ ageMaxDays: 30, low: 4 }), r({ effectiveFrom: '2099-01-01', low: 9 })];
  assert.equal(pickRange(ranges, 'male', 9000, '2026-06-01').low, 3);
  assert.equal(pickRange(ranges, 'female', 10, '2026-06-01').low, 4);
  assert.equal(pickRange(ranges, 'unknown', null, '2026-06-01').low, 1);
  assert.deepEqual([0.5, 1.5, 3, 6].map((v) => flagFor(v, r({}))), ['low', 'normal', 'high', 'critical']);
  assert.equal(flagFor(3, null), 'none');
});

test('one tube serves tests of the same specimen, and results wait for it', async () => {
  const order = await newOrder([cbc, rbs]);
  assert.equal(order.samples.length, 1);
  assert.match(order.samples[0].barcode, /^S-\d{6}$/);
  const id = order.items.find((i) => i.code === 'CBC').id;
  assert.equal((await enter(id, hb, '13')).body.code, 'SAMPLE_NOT_RECEIVED');
  assert.equal((await sample(order.samples[0].id, 'received')).body.code, 'BAD_STATE');
  assert.equal((await sample(order.samples[0].id, 'collected', {}, { as: people.desk })).body.code, 'FORBIDDEN');
  assert.equal((await find(order.samples[0].barcode)).id, order.id);
});

test('a rejected sample needs a reason, gets a replacement and loses its typed values', async () => {
  const order = await newOrder();
  const first = order.samples[0];
  const id = order.items[0].id;
  await receive(first.id);
  ok(await enter(id, hb, '13'));
  assert.equal((await sample(first.id, 'rejected')).status, 400);
  const { replacement } = ok(await sample(first.id, 'rejected', { reason: 'clotted' }));
  const view = await item(id);
  assert.equal(view.samplesReceived, false);
  assert.equal(view.parameters[0].value, null);
  const next = (await find(order.number)).samples.find((s) => s.barcode === replacement);
  await receive(next.id);
  ok(await enter(id, hb, '14'));
});

test('only the approver role verifies and approves; an approved result is final', async () => {
  const order = await newOrder();
  const id = order.items[0].id;
  await receive(order.samples[0].id);
  assert.equal(ok(await enter(id, hb, '১২.৫')).critical, false);
  assert.deepEqual([(await item(id)).parameters[0].range, (await item(id)).parameters[0].flag], ['12 - 15', 'normal']);
  assert.equal((await enter(id, hb, 'abc')).status, 400);

  assert.equal((await move(id, 'approved', { as: people.path })).body.code, 'BAD_STATE');
  ok(await move(id, 'submitted'));
  assert.equal((await move(id, 'verified')).body.code, 'FORBIDDEN');
  const owner = { as: people.owner, branch: a.branchId };
  assert.equal((await move(id, 'verified', owner)).body.code, 'FORBIDDEN');
  assert.equal((await move(id, 'verified', { as: people.desk })).body.code, 'FORBIDDEN');
  assert.equal((await move(id, 'verified', { as: people.path, seen: 'stale' })).body.code, 'RESULT_CHANGED');
  ok(await move(id, 'verified', { as: people.path }));
  assert.equal((await move(id, 'approved')).body.code, 'FORBIDDEN');
  ok(await move(id, 'approved', { as: people.path }));

  assert.equal((await item(id)).status, 'completed');
  assert.equal((await enter(id, hb, '9', { as: people.path })).body.code, 'BAD_STATE');
  assert.equal((await move(id, 'draft', { as: people.path })).body.code, 'BAD_STATE');
  assert.equal((await sample(order.samples[0].id, 'rejected', { reason: 'late' })).body.code, 'BAD_STATE');
  const refused = await call('POST', `/invoices/${order.invoiceId}/void`, { ...owner, body: { reason: 'mistake' } });
  assert.equal(refused.body.code, 'HAS_RESULTS');
});

test('critical values are flagged and the notification is recorded', async () => {
  const order = await newOrder();
  const id = order.items[0].id;
  await receive(order.samples[0].id);
  assert.equal((await call('POST', `/lab/items/${id}/critical-ack`, { body: { notifiedPerson: 'Dr X', outcome: 'told' } })).body.code, 'BAD_STATE');
  assert.equal(ok(await enter(id, hb, '5')).critical, true);
  ok(await call('POST', `/lab/items/${id}/critical-ack`, { body: { notifiedPerson: 'Dr X', outcome: 'told by phone' } }));
  assert.equal((await item(id)).acknowledgements.length, 1);
});

test('reference ranges need the approver role, even for the owner', async () => {
  const body = { low: '1', high: '2' };
  for (const as of [people.tech, people.owner]) {
    assert.equal((await call('PUT', `/catalog/parameters/${glucose}/range`, { as, branch: a.branchId, body })).body.code, 'FORBIDDEN');
  }
});

test('laboratory work stays inside its organization and branch', async () => {
  const order = await newOrder();
  const id = order.items[0].id;
  const elsewhere = { as: people.tech2 };
  assert.equal(await find(order.number, elsewhere), undefined);
  assert.equal((await call('GET', `/lab/items/${id}`, elsewhere)).status, 404);
  assert.equal((await sample(order.samples[0].id, 'collected', {}, elsewhere)).status, 404);
  const other = { as: people.ownerB, tenant: b.tenantId, branch: b.branchId };
  assert.equal((await call('GET', `/lab/items/${id}`, other)).status, 404);
  assert.equal((await call('GET', '/lab/worklist', { as: people.desk })).body.code, 'FORBIDDEN');
});
