// Needs a migrated database, the app login, Redis and an installed Chrome or Edge. Run `pnpm build` first.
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
import { reportHtml } from '../dist/reports/pdf.js';

const env = readEnv();
const run = randomUUID().slice(0, 8);
const mail = (name) => `${name}-${run}@example.test`;
const phone = () => `019${randomInt(10_000_000, 99_999_999)}`;
const PASSWORD = 'correct horse battery';
let app, base, a, cbc, hb;
const people = {};

async function call(method, path, { as = people.path, tenant = a.tenantId, branch, body } = {}) {
  const headers = { 'content-type': 'application/json', origin: env.APP_ORIGIN };
  if (as) headers.cookie = as;
  if (tenant) headers['x-tenant-id'] = tenant;
  if (branch) headers['x-branch-id'] = branch;
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const raw = Buffer.from(await res.arrayBuffer());
  const pdf = res.headers.get('content-type')?.includes('application/pdf');
  return { status: res.status, body: pdf ? raw : raw.length ? JSON.parse(raw) : null, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

const mailed = async (to) => (await readFile(env.MAIL_FILE, 'utf8')).trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.to === to);
async function activate(login) {
  const token = (await mailed(login)).at(-1).link.split('#')[1];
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

/** Registers a patient with portal access, bills one test and takes it to an approved result. */
async function patientWithResult() {
  const number = phone();
  const patient = ok(await call('POST', '/patients', { as: people.desk, body: { nameEn: `Portal ${number}`, nameBn: 'রোগী', sex: 'female', phone: number } })).created.id;
  assert.deepEqual(ok(await call('POST', `/patients/${patient}/portal`, { as: people.desk, body: { relationship: 'self' } })), { sent: true });
  const cookie = await activate(number);
  const { invoiceId } = ok(await call('POST', '/orders', { as: people.desk, body: { patientId: patient, testIds: [cbc], idempotencyKey: randomUUID() } }));
  const { orderNumber } = ok(await call('GET', `/invoices/${invoiceId}`, { as: people.desk }));
  const [order] = ok(await call('GET', `/lab/worklist?q=${orderNumber}`));
  for (const status of ['collected', 'received']) ok(await call('PUT', `/lab/samples/${order.samples[0].id}/status`, { body: { status } }));
  const item = order.items[0].id;
  await result(item, '13');
  return { patient, cookie, number, invoiceId, orderId: order.id, item };
}
async function result(item, value) {
  ok(await call('PUT', `/lab/items/${item}/result`, { body: { values: [{ parameterId: hb, value }] } }));
  for (const to of ['submitted', 'verified', 'approved']) {
    const { seen } = ok(await call('GET', `/lab/items/${item}`));
    ok(await call('POST', `/lab/items/${item}/result/status`, { body: { to, seen } }));
  }
}
const publish = (orderId, extra = {}, options = {}) => call('POST', `/lab/orders/${orderId}/reports`, { ...options, body: { lang: 'bn', ...extra } });
const portal = async (cookie) => ok(await call('GET', '/portal', { as: cookie, tenant: null }));
const fetchReport = (cookie, id) => call('GET', `/portal/reports/${a.tenantId}/${id}/download`, { as: cookie, tenant: null });

before(async () => {
  app = await NestFactory.create(AppModule.register(env), { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  a = await createTenant({ name: `Lambda ${run}`, slug: `lam-${run}`, email: mail('owner'), owner: 'Owner' });
  people.owner = await activate(mail('owner'));
  await enrolMfa(people.owner);
  const owner = { as: people.owner };
  for (const [name, role] of [['desk', 'reception'], ['cashier', 'cashier'], ['path', 'lab_approver']]) {
    ok(await call('POST', '/staff', { ...owner, body: { email: mail(name), fullName: name, branchId: a.branchId, role } }), 201);
    people[name] = await activate(mail(name));
  }
  const department = ok(await call('POST', '/departments', { ...owner, body: { code: 'PATH', nameEn: 'Pathology' } }), 201).id;
  cbc = ok(await call('POST', '/catalog/tests', { ...owner, body: { code: 'CBC', nameEn: 'Blood count', departmentId: department, specimen: 'Blood', price: '400' } }), 201).id;
  hb = ok(await call('POST', `/catalog/tests/${cbc}/parameters`, { ...owner, body: { code: 'HB', name: 'Haemoglobin', valueType: 'numeric' } }), 201).id;
});
after(() => app?.close());

test('report text is escaped', () => {
  const html = reportHtml({
    lang: 'en', organization: '<img src=x>', branch: 'B', reportNumber: 'R-1', version: 1, amendmentReason: null, orderNumber: 'O', referrer: null,
    patient: { name: 'A & B', number: 'P', sex: 'other', ageYears: null }, publishedAt: 'now', tests: [],
  });
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('A &#38; B'));
});

test('a held or unpublished report is denied, and a patient reaches only their own', async () => {
  const mine = await patientWithResult();
  const other = await patientWithResult();
  assert.deepEqual((await portal(mine.cookie))[0].reports, []);

  assert.equal((await publish(mine.orderId, {}, { as: people.desk })).body.code, 'FORBIDDEN');
  assert.equal((await publish(mine.orderId, {}, { as: people.owner, branch: a.branchId })).body.code, 'FORBIDDEN');
  const report = ok(await publish(mine.orderId));
  // The patient is told that a report is ready, and nothing about what is in it.
  const notices = (await readFile(`${env.MAIL_FILE}.notices`, 'utf8')).trim().split(String.fromCharCode(10)).map((l) => JSON.parse(l));
  assert.deepEqual(notices.filter((n) => n.to === mine.number), [{ to: mine.number, template: 'report_ready' }]);
  assert.match(report.number, /^R-\d{6}$/);
  assert.equal((await publish(mine.orderId, { reason: 'again' })).body.code, 'BAD_STATE');
  const theirs = ok(await publish(other.orderId));

  // Money is due, so it is listed but cannot be downloaded.
  assert.equal((await portal(mine.cookie))[0].reports[0].held, true);
  assert.equal((await fetchReport(mine.cookie, report.id)).body.code, 'REPORT_HELD');
  ok(await call('POST', `/invoices/${mine.invoiceId}/payments`, { as: people.cashier, body: { method: 'cash', amount: '400', idempotencyKey: randomUUID() } }));
  const file = await fetchReport(mine.cookie, report.id);
  assert.equal(file.status, 200);
  assert.equal(file.body.subarray(0, 5).toString(), '%PDF-');

  assert.equal((await fetchReport(mine.cookie, theirs.id)).status, 404);
  assert.deepEqual((await portal(mine.cookie))[0].reports.map((r) => r.id), [report.id]);
  assert.equal((await portal(mine.cookie))[0].bills.length, 1);
  assert.equal((await fetchReport(null, report.id)).status, 401);
  // A patient account is not staff.
  assert.equal((await call('GET', `/reports/${report.id}/download`, { as: mine.cookie })).body.code, 'NO_ACCESS');
  assert.equal((await call('GET', '/lab/worklist', { as: mine.cookie })).body.code, 'NO_ACCESS');

  // The owner may release the other one despite the due, with a reason.
  assert.equal((await call('POST', `/reports/${theirs.id}/release`, { body: { reason: 'please' } })).body.code, 'FORBIDDEN');
  ok(await call('POST', `/reports/${theirs.id}/release`, { as: people.owner, branch: a.branchId, body: { reason: 'doctor waiting' } }));
  assert.equal((await fetchReport(other.cookie, theirs.id)).status, 200);

  ok(await call('POST', `/reports/${theirs.id}/revoke`, { body: { reason: 'wrong sample' } }));
  assert.equal((await fetchReport(other.cookie, theirs.id)).status, 404);
});

test('a correction makes a new version and the old report stays as it was', async () => {
  const mine = await patientWithResult();
  const first = ok(await publish(mine.orderId));
  const original = ok(await call('GET', `/reports/${first.id}/download`));
  ok(await call('POST', `/lab/items/${mine.item}/amend`, { body: { reason: 'typing mistake' } }));
  assert.equal((await publish(mine.orderId, { reason: 'typing mistake' })).body.code, 'NOT_APPROVED');
  await result(mine.item, '12');
  assert.equal((await publish(mine.orderId)).status, 400);
  const second = ok(await publish(mine.orderId, { reason: 'typing mistake' }));
  assert.deepEqual([second.number, second.version], [first.number, 2]);

  const versions = ok(await call('GET', `/lab/orders/${mine.orderId}/reports`));
  assert.deepEqual(versions.map((v) => v.status), ['published', 'superseded']);
  assert.ok(original.equals(ok(await call('GET', `/reports/${first.id}/download`))));
  assert.equal((await fetchReport(mine.cookie, first.id)).status, 404);
});

test('portal access goes to the phone on the record, never to the staff member', async () => {
  const number = phone();
  const body = { nameEn: `Family ${number}`, sex: 'other', phone: number };
  const parent = ok(await call('POST', '/patients', { as: people.desk, body })).created.id;
  const response = ok(await call('POST', `/patients/${parent}/portal`, { as: people.desk, body: { relationship: 'self' } }));
  assert.deepEqual(response, { sent: true });
  const cookie = await activate(number);

  // A child sharing the phone joins the same account without a new password link.
  const child = ok(await call('POST', '/patients', { as: people.desk, body: { ...body, nameEn: `Child ${number}`, confirmNew: true } })).created.id;
  assert.deepEqual(ok(await call('POST', `/patients/${child}/portal`, { as: people.desk, body: { relationship: 'guardian' } })), { sent: false });
  assert.equal((await mailed(number)).length, 1);
  assert.equal((await portal(cookie)).length, 1);

  const none = ok(await call('POST', '/patients', { as: people.desk, body: { nameEn: `No phone ${run}`, sex: 'other' } })).created.id;
  assert.equal((await call('POST', `/patients/${none}/portal`, { as: people.desk, body: { relationship: 'self' } })).body.code, 'PHONE_REQUIRED');
  assert.equal((await call('POST', `/patients/${parent}/portal`, { as: people.cashier, body: { relationship: 'self' } })).body.code, 'FORBIDDEN');
});
