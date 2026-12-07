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
import { paisa, share, taka } from '../dist/common/money.js';
import { readEnv } from '../dist/env.js';

const env = readEnv();
const run = randomUUID().slice(0, 8);
const mail = (name) => `${name}-${run}@example.test`;
const PASSWORD = 'correct horse battery';
let app, base, a, b, branch2, department, cbc, rbs, lipid, pack, patient;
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

const order = (extra = {}, options = {}) =>
  call('POST', '/orders', { ...options, body: { patientId: patient, testIds: [cbc], idempotencyKey: randomUUID(), ...extra } });
const bill = async (extra, options) => ok(await order(extra, options)).invoiceId;
const read = async (id, options = {}) => ok(await call('GET', `/invoices/${id}`, options));
const pay = (id, amount, extra = {}, options = {}) =>
  call('POST', `/invoices/${id}/payments`, { as: people.cashier, ...options, body: { method: 'cash', amount, idempotencyKey: randomUUID(), ...extra } });
const testBody = (code, price) => ({ code, nameEn: `${code} test`, departmentId: department, specimen: 'Blood', price });

before(async () => {
  app = await NestFactory.create(AppModule.register(env), { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  a = await createTenant({ name: `Eta ${run}`, slug: `eta-${run}`, email: mail('owner-a'), owner: 'Owner A' });
  b = await createTenant({ name: `Theta ${run}`, slug: `theta-${run}`, email: mail('owner-b'), owner: 'Owner B' });
  people.owner = await activate('owner-a');
  await enrolMfa(people.owner);
  people.ownerB = await activate('owner-b');
  await enrolMfa(people.ownerB);
  const owner = { as: people.owner };
  branch2 = ok(await call('POST', '/branches', { ...owner, body: { code: 'TWO', name: 'Second' } }), 201).id;
  for (const [name, role, branchId] of [['desk', 'reception', a.branchId], ['desk2', 'reception', branch2], ['cashier', 'cashier', a.branchId]]) {
    ok(await call('POST', '/staff', { ...owner, body: { email: mail(name), fullName: name, branchId, role } }), 201);
    people[name] = await activate(name);
  }
  department = ok(await call('POST', '/departments', { ...owner, body: { code: 'PATH', nameEn: 'Pathology' } }), 201).id;
  cbc = ok(await call('POST', '/catalog/tests', { ...owner, body: testBody('CBC', '400') }), 201).id;
  rbs = ok(await call('POST', '/catalog/tests', { ...owner, body: testBody('RBS', '150.50') }), 201).id;
  lipid = ok(await call('POST', '/catalog/tests', { ...owner, body: testBody('LIPID', '900') }), 201).id;
  pack = ok(await call('POST', '/catalog/packages', { ...owner, body: { code: 'SUGAR', nameEn: 'Sugar profile', price: '800', testIds: [rbs, lipid] } }), 201).id;
  patient = ok(await call('POST', '/patients', { body: { nameEn: `Bill ${run}`, sex: 'other' } })).created.id;
});
after(() => app?.close());

test('money is exact and package shares add up', () => {
  assert.equal(paisa('150.5'), 15050);
  assert.equal(taka(5), '0.05');
  assert.deepEqual(share(100, [1, 1, 1]), [33, 33, 34]);
  assert.deepEqual(share(80000, [0, 0]), [40000, 40000]);
});

test('the server prices the bill and ignores amounts sent by the client', async () => {
  const id = await bill({ testIds: [cbc], packageIds: [pack], price: '1', total: '1' });
  const invoice = await read(id);
  assert.equal(invoice.status, 'issued');
  assert.deepEqual([invoice.subtotal, invoice.total, invoice.due], ['1200.00', '1200.00', '1200.00']);
  assert.deepEqual(invoice.items.map((i) => i.total).sort(), ['400.00', '800.00']);
  assert.equal((await order({ testIds: [rbs], packageIds: [pack] })).body.code, 'DUPLICATE_TEST');
});

test('changing a price leaves old bills unchanged, and a branch price applies only to that branch', async () => {
  const old = await bill();
  const owner = { as: people.owner };
  ok(await call('PUT', `/catalog/tests/${cbc}`, { ...owner, body: testBody('CBC', '450') }));
  assert.equal((await read(old)).total, '400.00');
  assert.equal((await read(await bill())).total, '450.00');

  ok(await call('PUT', `/catalog/tests/${cbc}/branch-price`, { ...owner, branch: branch2, body: { price: '500' } }));
  assert.equal((await read(await bill())).total, '450.00');
  const elsewhere = ok(await call('GET', '/catalog/tests', { as: people.desk2 })).find((t) => t.id === cbc);
  assert.equal(elsewhere.branchPrice, '500.00');
  ok(await call('PUT', `/catalog/tests/${cbc}/branch-price`, { ...owner, branch: branch2, body: { price: null } }));
  ok(await call('PUT', `/catalog/tests/${cbc}`, { ...owner, body: testBody('CBC', '400') }));
});

test('parallel payments cannot overpay', async () => {
  const id = await bill();
  const results = await Promise.all(Array.from({ length: 6 }, () => pay(id, '150')));
  assert.equal(results.filter((r) => r.status === 200).length, 2, JSON.stringify(results.map((r) => r.body)));
  assert.ok(results.filter((r) => r.status !== 200).every((r) => r.body.code === 'OVERPAYMENT'));
  const invoice = await read(id);
  assert.deepEqual([invoice.paid, invoice.due], ['300.00', '100.00']);
});

test('a retried order or payment is stored once', async () => {
  const idempotencyKey = randomUUID();
  const orders = await Promise.all([1, 2, 3].map(() => order({ idempotencyKey })));
  assert.equal(new Set(orders.map((r) => ok(r).invoiceId)).size, 1);
  const id = orders[0].body.invoiceId;

  const key = randomUUID();
  const paid = await Promise.all([1, 2, 3].map(() => pay(id, '400', { idempotencyKey: key })));
  assert.equal(new Set(paid.map((r) => ok(r).id)).size, 1);
  assert.equal((await read(id)).due, '0.00');
  assert.equal((await pay(id, '1', { idempotencyKey: key })).body.code, 'IDEMPOTENCY_CONFLICT');
});

test('discount, payment and void follow permissions', async () => {
  assert.equal((await order({ discount: '10', discountReason: 'staff' })).body.code, 'FORBIDDEN');
  const owner = { as: people.owner, branch: a.branchId };
  assert.equal((await order({ discount: '10' }, owner)).status, 400);
  assert.equal((await order({ discount: '401', discountReason: 'too much' }, owner)).status, 400);
  const id = await bill({ discount: '50.25', discountReason: 'staff' }, owner);
  assert.equal((await read(id)).total, '349.75');

  assert.equal((await pay(id, '10', {}, { as: people.desk })).body.code, 'FORBIDDEN');
  assert.equal((await order({}, { as: people.cashier })).body.code, 'FORBIDDEN');
  assert.equal((await call('POST', `/invoices/${id}/void`, { as: people.cashier, body: { reason: 'mistake' } })).body.code, 'FORBIDDEN');
  assert.equal((await call('POST', '/catalog/tests', { body: testBody('NEW', '1') })).body.code, 'FORBIDDEN');

  ok(await call('POST', `/invoices/${id}/void`, { ...owner, body: { reason: 'wrong patient' } }));
  assert.equal((await read(id)).status, 'void');
  assert.equal((await pay(id, '10')).body.code, 'BAD_STATE');

  const taken = await bill();
  ok(await pay(taken, '1'));
  assert.equal((await call('POST', `/invoices/${taken}/void`, { ...owner, body: { reason: 'mistake' } })).body.code, 'HAS_PAYMENTS');
});

test('bills stay inside their organization and branch', async () => {
  const id = await bill();
  assert.equal((await call('GET', `/invoices/${id}`, { as: people.desk2 })).status, 404);
  assert.equal((await call('GET', `/invoices/${id}`, { as: people.ownerB, tenant: b.tenantId, branch: b.branchId })).status, 404);
  const search = async (options) => ok(await call('POST', '/invoices/search', { ...options, body: {} })).items;
  assert.equal((await search({ as: people.desk2 })).length, 0);
  assert.ok((await search()).some((i) => i.id === id));
  // Another organization's test or patient is simply unknown.
  assert.equal((await order({}, { as: people.ownerB, tenant: b.tenantId, branch: b.branchId })).status, 400);
});
