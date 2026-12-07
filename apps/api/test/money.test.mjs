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
import { csv } from '../dist/analytics/analytics.service.js';
import { readEnv } from '../dist/env.js';
import { todayInDhaka } from '../dist/patients/patients.input.js';

const env = readEnv();
const run = randomUUID().slice(0, 8);
const mail = (name) => `${name}-${run}@example.test`;
const PASSWORD = 'correct horse battery';
let app, base, a, branch2, department, cbc, rbs, patient, referrer;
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

const bill = async (extra = {}) =>
  ok(await call('POST', '/orders', { body: { patientId: patient, testIds: [cbc, rbs], idempotencyKey: randomUUID(), ...extra } })).invoiceId;
const read = async (id) => ok(await call('GET', `/invoices/${id}`));
const pay = async (id, amount, method = 'cash') =>
  ok(await call('POST', `/invoices/${id}/payments`, { as: people.cashier, body: { method, amount, idempotencyKey: randomUUID() } })).id;
const refund = (payment, amount, extra = {}, as = people.admin) =>
  call('POST', `/payments/${payment}/refunds`, { as, body: { amount, reason: 'test refund', idempotencyKey: randomUUID(), ...extra } });
const ledger = async () => ok(await call('GET', '/commission', { as: people.owner })).referrers[0];
const board = async (options = {}) => ok(await call('GET', '/dashboard', { as: people.admin, ...options }));

before(async () => {
  app = await NestFactory.create(AppModule.register(env), { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  a = await createTenant({ name: `Nu ${run}`, slug: `nu-${run}`, email: mail('owner'), owner: 'Owner' });
  people.owner = await activate('owner');
  await enrolMfa(people.owner);
  const owner = { as: people.owner };
  branch2 = ok(await call('POST', '/branches', { ...owner, body: { code: 'TWO', name: 'Second' } }), 201).id;
  for (const [name, role] of [['desk', 'reception'], ['cashier', 'cashier'], ['admin', 'admin']]) {
    ok(await call('POST', '/staff', { ...owner, body: { email: mail(name), fullName: name, branchId: a.branchId, role } }), 201);
    people[name] = await activate(name);
  }
  await enrolMfa(people.admin);
  department = ok(await call('POST', '/departments', { ...owner, body: { code: 'PATH', nameEn: 'Pathology' } }), 201).id;
  const add = async (code, price) =>
    ok(await call('POST', '/catalog/tests', { ...owner, body: { code, nameEn: `${code} test`, departmentId: department, specimen: 'Blood', price } }), 201).id;
  cbc = await add('CBC', '400');
  rbs = await add('RBS', '600');
  referrer = ok(await call('POST', '/referrers', { ...owner, body: { kind: 'agent', name: '=Formula Agent' } }), 201).id;
  patient = ok(await call('POST', '/patients', { body: { nameEn: `Money ${run}`, sex: 'other' } })).created.id;
});
after(() => app?.close());

test('a drawer closes against exactly what went in and out', async () => {
  const open = () => call('POST', '/cash-sessions', { as: people.cashier, body: { openingFloat: '500' } });
  const { id } = ok(await open());
  assert.equal((await open()).body.code, 'BAD_STATE');
  const invoice = await bill();
  const cash = await pay(invoice, '300');
  await pay(invoice, '200', 'mfs');

  assert.equal((await refund(cash, '10', {}, people.cashier)).status, 403);
  // The administrator has no drawer open, so this does not touch the cashier's.
  ok(await refund(cash, '50'));
  const key = randomUUID();
  const first = ok(await refund(cash, '20', { idempotencyKey: key }));
  assert.equal(ok(await refund(cash, '20', { idempotencyKey: key })).id, first.id);
  const both = await Promise.all([refund(cash, '200'), refund(cash, '200')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await read(invoice)).paid, '230.00');

  const close = (body) => call('POST', `/cash-sessions/${id}/close`, { as: people.cashier, body });
  assert.equal((await close({ countedCash: '790' })).status, 400);
  assert.equal(ok(await close({ countedCash: '790', reason: 'short by ten' })).expected, '800.00');
  assert.equal((await close({ countedCash: '800' })).body.code, 'BAD_STATE');
  const [row] = ok(await call('GET', '/cash-sessions', { as: people.cashier }));
  assert.deepEqual([row.taken, row.returned, row.expected, row.counted], ['300.00', '0.00', '800.00', '790.00']);
});

test('commission follows what was billed and kept', async () => {
  const rule = (body, as = people.owner) =>
    call('POST', '/commission-rules', { as, body: { referrerId: referrer, percent: '10', effectiveFrom: todayInDhaka(), ...body } });
  assert.equal((await rule({}, people.admin)).status, 403);
  assert.equal((await rule({ effectiveFrom: '2020-01-01' })).status, 400);
  ok(await rule({}));
  assert.equal((await rule({})).body.code, 'DUPLICATE');
  assert.equal((await call('GET', '/commission', { as: people.admin })).status, 403);

  // 1000 less 100 discount: 10% of 900.
  const invoice = ok(await call('POST', '/orders', { as: people.admin, body: {
    patientId: patient, testIds: [cbc, rbs], referrerId: referrer, discount: '100', discountReason: 'test', idempotencyKey: randomUUID() } })).invoiceId;
  assert.equal((await ledger()).net, '90.00');
  const payment = await pay(invoice, '900', 'card');
  ok(await refund(payment, '450'));
  assert.equal((await ledger()).net, '45.00');
  const again = await pay(invoice, '450', 'card');
  assert.equal((await ledger()).net, '90.00');
  ok(await refund(payment, '450'));
  ok(await refund(again, '450'));
  ok(await call('POST', `/invoices/${invoice}/void`, { as: people.admin, body: { reason: 'wrong patient' } }));
  const total = await ledger();
  assert.equal(total.net, '0.00');
  assert.equal(Number(total.earned) - Number(total.reversed), 0);
});

test('dashboard and exports reconcile with the records', async () => {
  assert.equal((await call('GET', '/dashboard', { as: people.cashier })).status, 403);
  const open = await bill();
  await pay(open, '100');
  const d = await board();
  const invoices = ok(await call('POST', '/invoices/search', { body: {} })).items.filter((i) => i.status === 'issued');
  const sum = (list, key) => list.reduce((total, x) => total + Number(x[key]), 0);
  assert.equal(Number(d.billed), sum(invoices, 'total'));
  assert.equal(Number(d.dueNow), sum(invoices, 'due'));
  assert.equal(Number(d.net), Number(d.collected) - Number(d.refunded));
  assert.equal(Number(d.net), sum(d.methods, 'collected') - sum(d.methods, 'refunded'));
  assert.equal(Number(d.net), Number(d.billed) - Number(d.dueNow));
  assert.equal(d.cashOutsideSession, '100.00');

  const file = async (kind, as = people.admin) =>
    fetch(`${base}/exports/${kind}`, { headers: { cookie: as, 'x-tenant-id': a.tenantId } });
  const rows = (await (await file('collections')).text()).trim().split('\r\n').slice(1).map((l) => l.split('","'));
  assert.equal(rows.reduce((total, r) => total + Number(r[4]), 0), Number(d.net));
  const due = (await (await file('dues')).text()).trim().split('\r\n').slice(1);
  assert.equal(due.reduce((total, l) => total + Number(l.split('","').at(-1).replace('"', '')), 0), Number(d.dueNow));
  assert.equal((await file('commission')).status, 403);
  assert.match(await (await file('commission', people.owner)).text(), /"'=Formula Agent"/);
  assert.equal(csv([{ a: '-5.00' }, { a: '-cmd' }], ['a']).slice(1), '"a"\r\n"-5.00"\r\n"\'-cmd"\r\n');

  // Another branch has none of this money.
  const other = await board({ as: people.owner, branch: branch2 });
  assert.deepEqual([other.billed, other.collected, other.dueNow], ['0.00', '0.00', '0.00']);
});
