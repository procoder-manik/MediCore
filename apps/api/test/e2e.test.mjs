// One visit from the front desk to the delivered report and the reconciled money, then an outsider tries every route.
// Needs a migrated database, the app login, Redis and Chrome or Edge. Run `pnpm build` first.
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
const phone = `017${randomInt(10_000_000, 99_999_999)}`;
let app, base, a, b, outsiderPatient;
const people = {};
const outsiders = {};
const ids = {};

async function call(method, path, { as = people.path, tenant = a?.tenantId, branch, body } = {}) {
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


const post = async (path, body, as, status = 200) => ok(await call('POST', path, { as, body }), status);
const put = async (path, body, as) => ok(await call('PUT', path, { as, body }));
const get = async (path, as, tenant) => ok(await call('GET', path, { as, tenant }));

async function organization(label, into) {
  const org = await createTenant({ name: `${label} ${run}`, slug: `${label}-${run}`, email: mail(label), owner: 'Owner' });
  const as = { tenant: org.tenantId };
  into.owner = await activate(mail(label));
  await enrolMfa(into.owner);
  for (const [name, role] of [['desk', 'reception'], ['doctor', 'doctor'], ['lab', 'lab_approver'], ['cashier', 'cashier'], ['admin', 'admin']]) {
    ok(await call('POST', '/staff', { ...as, as: into.owner, body: { email: mail(`${label}-${name}`), fullName: name, branchId: org.branchId, role } }), 201);
    into[name] = await activate(mail(`${label}-${name}`));
  }
  await enrolMfa(into.admin);
  const doctorId = ok(await call('POST', '/doctors', { ...as, as: into.owner, body: { name: 'Dr E2E', consultationFee: '500' } }), 201).id;
  ok(await call('PUT', `/doctors/${doctorId}/account`, { ...as, as: into.owner, body: { email: mail(`${label}-doctor`) } }));
  return { ...org, doctorId };
}

before(async () => {
  app = await NestFactory.create(AppModule.register(env), { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  a = await organization('visit', people);
  b = await organization('outside', outsiders);
  outsiderPatient = ok(await call('POST', '/patients', { as: outsiders.desk, tenant: b.tenantId, body: { nameEn: 'Outsider', sex: 'other' } })).created.id;
});
after(() => app?.close());

test('a visit runs from registration to the report and the money adds up', async () => {
  const { desk, doctor, lab, cashier, admin, owner } = people;
  const department = (await post('/departments', { code: 'PATH', nameEn: 'Pathology' }, owner, 201)).id;
  const cbc = (await post('/catalog/tests', { code: 'CBC', nameEn: 'Blood count', departmentId: department, specimen: 'Blood', price: '400' }, owner, 201)).id;
  const parameter = (await post(`/catalog/tests/${cbc}/parameters`, { code: 'HB', name: 'Haemoglobin', valueType: 'numeric' }, owner, 201)).id;
  const patient = (await post('/patients', { nameEn: 'Visit Patient', sex: 'female', phone }, desk)).created.id;
  const session = (await post('/doctor-sessions', { doctorId: a.doctorId, date: todayInDhaka(), startTime: '00:01', endTime: '23:59', capacity: 5 }, desk, 201)).id;
  const appointment = (await post('/appointments', { sessionId: session, patientId: patient }, desk, 201)).id;
  await put(`/appointments/${appointment}/status`, { status: 'checked_in' }, desk);
  await put(`/appointments/${appointment}/status`, { status: 'in_consultation' }, doctor);

  const encounter = (await post('/encounters', { appointmentId: appointment }, doctor)).id;
  await put(`/encounters/${encounter}`, { chiefComplaint: 'Fever' }, doctor);
  await post(`/encounters/${encounter}/sign`, { seen: (await get(`/encounters/${encounter}`, doctor)).seen }, doctor);
  await put(`/encounters/${encounter}/prescription`, { items: [{ medicine: 'Testamol', dose: '1', frequency: '1+0+1', duration: '3 days' }] }, doctor);
  const [draft] = (await get(`/encounters/${encounter}`, doctor)).prescriptions;
  await post(`/prescriptions/${draft.id}/sign`, { seen: draft.seen }, doctor);

  const drawer = (await post('/cash-sessions', { openingFloat: '100' }, cashier)).id;
  const { invoiceId } = await post('/orders', { patientId: patient, testIds: [cbc], idempotencyKey: randomUUID() }, desk);
  const payment = (await post(`/invoices/${invoiceId}/payments`, { method: 'cash', amount: '400', idempotencyKey: randomUUID() }, cashier)).id;

  const { orderNumber } = await get(`/invoices/${invoiceId}`, desk);
  const [order] = await get(`/lab/worklist?q=${orderNumber}`, lab);
  const sample = order.samples[0].id;
  const item = order.items[0].id;
  for (const status of ['collected', 'received']) await put(`/lab/samples/${sample}/status`, { status }, lab);
  await put(`/lab/items/${item}/result`, { values: [{ parameterId: parameter, value: '13' }] }, lab);
  for (const to of ['submitted', 'verified', 'approved']) {
    await post(`/lab/items/${item}/result/status`, { to, seen: (await get(`/lab/items/${item}`, lab)).seen }, lab);
  }
  const report = (await post(`/lab/orders/${order.id}/reports`, { lang: 'en' }, lab)).id;

  await post(`/patients/${patient}/portal`, { relationship: 'self' }, desk);
  const me = await activate(phone);
  const [mine] = await get('/portal', me, null);
  assert.deepEqual([mine.reports.length, mine.prescriptions.length, mine.bills.length], [1, 1, 1]);
  const pdf = await call('GET', `/portal/reports/${a.tenantId}/${report}/download`, { as: me, tenant: null });
  assert.equal(pdf.status, 200);

  // The cashier counts what was taken; the dashboard and the receipt say the same.
  assert.equal((await post(`/cash-sessions/${drawer}/close`, { countedCash: '500' }, cashier)).expected, '500.00');
  const board = await get('/dashboard', admin);
  assert.deepEqual([board.billed, board.collected, board.dueNow, board.cashOutsideSession], ['400.00', '400.00', '0.00', '0.00']);
  Object.assign(ids, { patient, doctor: a.doctorId, session, appointment, encounter, prescription: draft.id, test: cbc, parameter, sample, item,
    order: order.id, invoice: invoiceId, payment, report, drawer, me });
});

test('the audit log is for administrators and shows only their own organization', async () => {
  const log = await get('/audit-events?area=payment', people.owner);
  assert.deepEqual(log.events.map((e) => [e.action, e.actor]), [['payment.take', 'cashier']]);
  assert.ok((await get('/audit-events', people.admin)).events.length > 5);
  assert.equal((await call('GET', '/audit-events', { as: people.desk })).status, 403);
  const theirs = ok(await call('GET', '/audit-events?area=payment', { as: outsiders.owner, tenant: b.tenantId }));
  assert.deepEqual(theirs.events, []);
});

test('staff see only the patients their work involves', async () => {
  const { desk, doctor, lab, cashier, admin, owner } = people;
  const stranger = (await post('/patients', { nameEn: 'Visit Stranger', sex: 'male' }, desk)).created.id;
  const found = async (as) => (await post('/patients/search', { q: 'Visit' }, as)).items.map((p) => p.nameEn).sort();
  for (const as of [desk, admin, owner]) assert.deepEqual(await found(as), ['Visit Patient', 'Visit Stranger']);
  for (const as of [doctor, lab, cashier]) {
    assert.deepEqual(await found(as), ['Visit Patient']);
    assert.equal((await call('GET', `/patients/${stranger}`, { as })).status, 404);
    assert.equal((await call('GET', `/patients/${ids.patient}`, { as })).status, 200);
  }
  const order = await call('POST', '/orders', { as: doctor, body: { patientId: stranger, testIds: [ids.test], idempotencyKey: randomUUID() } });
  assert.equal(order.status, 400, JSON.stringify(order.body));
});

const SIGNED_OUT = new Set(['POST /auth/login', 'POST /auth/password/forgot', 'POST /auth/password/set', 'GET /health',
  'GET /public/queue/:tenantId/:branchId/:sessionId']);
const routes = () =>
  app.getHttpAdapter().getInstance().router.stack
    .filter((layer) => layer.route && Object.keys(layer.route.methods).length === 1) // the header middleware takes every method
    .flatMap((layer) => Object.keys(layer.route.methods).map((method) => ({ method: method.toUpperCase(), path: layer.route.path.replace('/api/v1', '') })));
const fill = (path) => path.replace(/:[A-Za-z]+/g, randomUUID());

test('every other route refuses someone who is not signed in', async () => {
  const all = routes();
  assert.ok(all.length > 60, `only ${all.length} routes found`);
  for (const { method, path } of all) {
    if (SIGNED_OUT.has(`${method} ${path}`)) continue;
    const res = await call(method, fill(path), { as: null, body: method === 'GET' ? undefined : {} });
    assert.equal(res.status, 401, `${method} ${path}`);
  }
});

test('answers are never cached', async () => {
  const res = await fetch(`${base}/health`);
  assert.deepEqual([res.headers.get('cache-control'), res.headers.get('x-content-type-options')], ['no-store', 'nosniff']);
});

test('another organization cannot reach this one, whatever it sends', async () => {
  // Valid bodies, so that a refusal comes from access control and not from a typing mistake.
  const doctorBody = { name: 'Changed', consultationFee: '1' };
  const testBody = { code: 'CBC', nameEn: 'Changed', departmentId: randomUUID(), specimen: 'Blood', price: '1' };
  const parameterBody = { code: 'HB', name: 'Changed', valueType: 'numeric' };
  const reason = { reason: 'outsider' };
  const byId = {
    'PUT /staff/:id/status': [randomUUID(), { status: 'suspended' }],
    'GET /patients/:id': [ids.patient],
    'PUT /patients/:id': [ids.patient, { nameEn: 'Changed', sex: 'other' }],
    'POST /patients/:id/portal': [ids.patient, { relationship: 'self' }],
    'PUT /doctors/:id': [ids.doctor, doctorBody],
    'PUT /doctors/:id/account': [ids.doctor, { email: '' }],
    'PUT /schedules/:id/remove': [randomUUID(), {}],
    'PUT /doctor-sessions/:id/status': [ids.session, { status: 'closed' }],
    'GET /doctor-sessions/:id/appointments': [ids.session],
    'PUT /appointments/:id/status': [ids.appointment, { status: 'completed' }],
    'PUT /catalog/tests/:id': [ids.test, testBody],
    'PUT /catalog/tests/:id/branch-price': [ids.test, { price: '1' }],
    'GET /catalog/tests/:id/parameters': [ids.test],
    'POST /catalog/tests/:id/parameters': [ids.test, { ...parameterBody, code: 'X' }],
    'PUT /catalog/parameters/:id': [ids.parameter, parameterBody],
    'PUT /catalog/parameters/:id/range': [ids.parameter, { low: 1, high: 2 }],
    'PUT /catalog/packages/:id': [randomUUID(), { code: 'P', nameEn: 'Changed', price: '1', testIds: [ids.test] }],
    'GET /invoices/:id': [ids.invoice],
    'POST /invoices/:id/payments': [ids.invoice, { method: 'cash', amount: '1', idempotencyKey: randomUUID() }],
    'POST /invoices/:id/void': [ids.invoice, reason],
    'POST /payments/:id/refunds': [ids.payment, { amount: '1', ...reason, idempotencyKey: randomUUID() }],
    'POST /cash-sessions/:id/close': [ids.drawer, { countedCash: '0', ...reason }],
    'GET /lab/items/:id': [ids.item],
    'PUT /lab/samples/:id/status': [ids.sample, { status: 'rejected', ...reason }],
    'PUT /lab/items/:id/result': [ids.item, { values: [{ parameterId: ids.parameter, value: '1' }] }],
    'POST /lab/items/:id/result/status': [ids.item, { to: 'draft', seen: 'x', ...reason }],
    'POST /lab/items/:id/critical-ack': [ids.item, { notifiedPerson: 'Someone', outcome: 'Told' }],
    'GET /lab/orders/:id/reports': [ids.order],
    'POST /lab/orders/:id/reports': [ids.order, { lang: 'en' }],
    'POST /lab/items/:id/amend': [ids.item, reason],
    'POST /reports/:id/revoke': [ids.report, reason],
    'POST /reports/:id/release': [ids.report, reason],
    'GET /reports/:id/download': [ids.report],
    'GET /encounters/:id': [ids.encounter],
    'PUT /encounters/:id': [ids.encounter, { chiefComplaint: 'Changed' }],
    'POST /encounters/:id/sign': [ids.encounter, { seen: 'x' }],
    'POST /encounters/:id/addenda': [ids.encounter, { note: 'x', ...reason }],
    'PUT /encounters/:id/prescription': [ids.encounter, { items: [] }],
    'POST /prescriptions/:id/sign': [ids.prescription, { seen: 'x' }],
    'POST /notifications/:id/retry': [randomUUID(), {}],
  };
  // These take no stored id, or are the patient's own routes tried below.
  const other = new Set(['GET /exports/:kind', 'GET /portal/reports/:tenantId/:id/download', 'GET /public/queue/:tenantId/:branchId/:sessionId']);
  const missing = routes().map((r) => `${r.method} ${r.path}`).filter((r) => r.includes(':') && !byId[r] && !other.has(r));
  assert.deepEqual(missing, [], 'add new routes with an id to this list');

  for (const [route, [id, body]] of Object.entries(byId)) {
    const [method, path] = route.split(' ');
    const url = path.replace(':id', id);
    for (const [who, as] of Object.entries(outsiders)) {
      // Inside their own organization, naming our record.
      const own = await call(method, url, { as, tenant: b.tenantId, body });
      const empty = own.status === 200 && Array.isArray(own.body) && own.body.length === 0;
      assert.ok(empty || (own.status >= 400 && own.status < 500), `${who} ${route}: ${own.status} ${JSON.stringify(own.body)}`);
      // Claiming to be in ours.
      const claimed = await call(method, url, { as, tenant: a.tenantId, body });
      assert.equal(claimed.body?.code, 'NO_ACCESS', `${who} ${route}`);
    }
  }
  assert.equal((await call('POST', '/orders', { as: outsiders.desk, tenant: b.tenantId, body: { patientId: ids.patient, testIds: [ids.test], idempotencyKey: randomUUID() } })).status, 400);
  assert.equal((await call('POST', '/appointments', { as: outsiders.desk, tenant: b.tenantId, body: { sessionId: ids.session, patientId: outsiderPatient } })).status, 404);
  for (const as of [outsiders.owner, outsiders.desk]) {
    assert.equal((await call('GET', `/portal/reports/${a.tenantId}/${ids.report}/download`, { as, tenant: null })).status, 404);
  }
  // Nothing of ours moved.
  assert.equal((await get(`/invoices/${ids.invoice}`, people.desk)).paid, '400.00');
  assert.equal((await get(`/patients/${ids.patient}`, people.desk)).nameEn, 'Visit Patient');
});
