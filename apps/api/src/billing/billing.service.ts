import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { audit } from '../common/audit.js';
import { Db, type Tx } from '../common/db.js';
import { seesEveryPatient, visiblePatients } from '../patients/visibility.js';
import { AppError } from '../common/errors.js';
import { paisa, share, taka } from '../common/money.js';
import { Prisma } from '../generated/client.js';
import type { OrderInput, PaymentInput, RefundInput } from './billing.controller.js';
import { openDrawer } from './cash.service.js';
import { earnCommission, syncCommission } from './commission.js';

const PAGE = 20;
const forbidden = () => new AppError(403, 'FORBIDDEN', 'You do not have permission');
const invalid = (field: string, code = 'VALIDATION') => new AppError(400, code, `Check ${field}`, [field]);
const duplicateKey = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

interface Line {
  description: string;
  unitPrice: number;
  items: { testId: string; packageId: string | null; code: string; name: string; price: number; specimen: string }[];
}

@Injectable()
export class BillingService {
  constructor(@Inject(Db) private readonly db: Db) {}

  /** Bills and money belong to one branch. */
  private run<T>(ctx: TenantContext, work: (tx: Tx, branchId: string) => Promise<T>) {
    const branchId = ctx.branchId;
    if (!branchId) throw new AppError(400, 'BRANCH_REQUIRED', 'Choose a branch');
    return this.db.run({ ...ctx, branchIds: branchId }, (tx) => work(tx, branchId));
  }

  private mayRead(ctx: TenantContext) {
    if (!(ctx.isOwner || ctx.permissions.has('order.create') || ctx.permissions.has('payment.take'))) throw forbidden();
  }

  private async number(tx: Tx, type: 'order' | 'invoice' | 'sample', prefix: string) {
    const [row] = await tx.$queryRaw<{ value: bigint }[]>`SELECT next_number(${type}) AS value`;
    return `${prefix}-${String(row!.value).padStart(6, '0')}`;
  }

  /** Every price comes from the catalogue, with the branch's own price where it has one. */
  private async price(tx: Tx, branchId: string, input: OrderInput): Promise<Line[]> {
    const packages = await tx.test_packages.findMany({
      where: { id: { in: input.packageIds }, is_active: true },
      include: { test_package_items: true },
    });
    if (packages.length !== new Set(input.packageIds).size) throw invalid('packageIds');
    const wanted = [...input.testIds, ...packages.flatMap((p) => p.test_package_items.map((i) => i.test_id))];
    if (new Set(wanted).size !== wanted.length) throw invalid('testIds', 'DUPLICATE_TEST');

    const tests = await tx.tests.findMany({ where: { id: { in: wanted }, is_active: true } });
    if (tests.length !== wanted.length) throw invalid('testIds');
    const overrides = await tx.branch_test_prices.findMany({ where: { branch_id: branchId, test_id: { in: wanted } } });
    const local = new Map(overrides.map((o) => [o.test_id, paisa(o.price)]));
    const byId = new Map(tests.map((t) => [t.id, { ...t, cost: local.get(t.id) ?? paisa(t.price) }]));
    const item = (id: string, packageId: string | null, price: number) => {
      const t = byId.get(id)!;
      return { testId: id, packageId, code: t.code, name: t.name_en, price, specimen: t.specimen };
    };

    return [
      ...input.testIds.map((id) => {
        const t = byId.get(id)!;
        return { description: t.name_en, unitPrice: t.cost, items: [item(id, null, t.cost)] };
      }),
      ...packages.map((p) => {
        const ids = p.test_package_items.map((i) => i.test_id);
        const parts = share(paisa(p.price), ids.map((id) => byId.get(id)!.cost));
        return { description: p.name_en, unitPrice: paisa(p.price), items: ids.map((id, i) => item(id, p.id, parts[i]!)) };
      }),
    ];
  }

  private async existingOrder(tx: Tx, input: OrderInput) {
    const order = await tx.lab_orders.findFirst({ where: { idempotency_key: input.idempotencyKey }, include: { invoices: true } });
    if (!order) return null;
    if (order.patient_id !== input.patientId) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This key was used for another order');
    return { orderId: order.id, invoiceId: order.invoices[0]!.id };
  }

  /** Order, price snapshot and issued invoice in one transaction. */
  async createOrder(ctx: TenantContext, input: OrderInput) {
    const discount = paisa(input.discount);
    if (discount > 0 && !(ctx.isOwner || ctx.permissions.has('discount.approve'))) throw forbidden();
    if (discount > 0 && !input.discountReason) throw invalid('discountReason');

    const create = () =>
      this.run(ctx, async (tx, branchId) => {
        const done = await this.existingOrder(tx, input);
        if (done) return done;
        if (!(await tx.patients.count({ where: { AND: [{ id: input.patientId, merged_into_id: null }, visiblePatients(ctx)] } }))) throw invalid('patientId');
        if (input.referrerId && !(await tx.referrers.count({ where: { id: input.referrerId, is_active: true } }))) throw invalid('referrerId');

        const lines = await this.price(tx, branchId, input);
        const subtotal = lines.reduce((sum, l) => sum + l.unitPrice, 0);
        if (discount > subtotal) throw invalid('discount');

        const order = await tx.lab_orders.create({
          data: {
            tenant_id: ctx.tenantId, branch_id: branchId, patient_id: input.patientId, referrer_id: input.referrerId,
            order_number: await this.number(tx, 'order', 'ORD'), idempotency_key: input.idempotencyKey, created_by: ctx.userId,
          },
        });
        const invoice = await tx.invoices.create({
          data: {
            tenant_id: ctx.tenantId, branch_id: branchId, patient_id: input.patientId, order_id: order.id,
            invoice_number: await this.number(tx, 'invoice', 'INV'), subtotal: taka(subtotal), discount: taka(discount),
            ...(discount > 0 ? { discount_by: ctx.userId, discount_reason: input.discountReason } : {}), created_by: ctx.userId,
          },
        });
        const tubes = new Map<string, string[]>();
        for (const line of lines) {
          const created: { id: string }[] = [];
          for (const i of line.items) {
            created.push(await tx.lab_order_items.create({
              data: { tenant_id: ctx.tenantId, order_id: order.id, test_id: i.testId, package_id: i.packageId, test_code: i.code, test_name: i.name, price: taka(i.price) },
            }));
          }
          line.items.forEach((i, n) => tubes.set(i.specimen, [...(tubes.get(i.specimen) ?? []), created[n]!.id]));
          await tx.invoice_items.createMany({
            data: [{
              tenant_id: ctx.tenantId, invoice_id: invoice.id, description: line.description, unit_price: taka(line.unitPrice),
              order_item_id: line.items[0]!.packageId ? null : created[0]!.id,
            }],
          });
        }
        for (const [specimen, itemIds] of tubes) {
          const sample = await tx.samples.create({
            data: { tenant_id: ctx.tenantId, branch_id: branchId, order_id: order.id, specimen, barcode: await this.number(tx, 'sample', 'S') },
          });
          await tx.sample_order_items.createMany({ data: itemIds.map((order_item_id) => ({ tenant_id: ctx.tenantId, sample_id: sample.id, order_item_id })) });
        }
        await tx.invoices.update({ where: { id: invoice.id }, data: { status: 'issued' } });
        await earnCommission(tx, ctx.tenantId, order.id);
        await audit(tx, ctx, 'order.create', 'lab_order', order.id, { total: taka(subtotal - discount), discount: taka(discount) });
        return { orderId: order.id, invoiceId: invoice.id };
      });

    try {
      return await create();
    } catch (error) {
      // Two copies of the same request arrived together; the other one won.
      if (!duplicateKey(error)) throw error;
      return create();
    }
  }

  async search(ctx: TenantContext, q: string, dueOnly: boolean, page: number) {
    this.mayRead(ctx);
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    return this.run(ctx, async (tx, branchId) => {
      // A cashier works with every bill of the branch; a doctor who only orders tests sees their own patients'.
      const every = seesEveryPatient(ctx) || ctx.permissions.has('payment.take');
      const own = every ? [] : (await tx.patients.findMany({ where: visiblePatients(ctx), select: { id: true } })).map((p) => p.id);
      const rows = await tx.$queryRaw<
        { id: string; invoice_number: string; status: string; created_at: Date; total: Prisma.Decimal; due: Prisma.Decimal; patient_number: string; name: string }[]
      >`
        SELECT i.id, i.invoice_number, i.status, i.created_at, i.total, b.due, p.patient_number, COALESCE(p.name_bn, p.name_en) AS name
        FROM invoices i
        JOIN invoice_balances b ON b.invoice_id = i.id
        JOIN patients p ON p.id = i.patient_id
        WHERE i.branch_id = ${branchId}::uuid
          AND (${every} OR i.patient_id = ANY(${own}::uuid[]))
          AND (${q} = '' OR i.invoice_number ILIKE ${like} OR p.patient_number ILIKE ${like} OR p.phone LIKE ${like}
               OR p.name_en ILIKE ${like} OR p.name_bn LIKE ${like})
          AND (NOT ${dueOnly} OR b.due > 0)
        ORDER BY i.created_at DESC, i.id
        LIMIT ${PAGE + 1} OFFSET ${(page - 1) * PAGE}`;
      return {
        items: rows.slice(0, PAGE).map((r) => ({
          id: r.id, number: r.invoice_number, status: r.status, createdAt: r.created_at, total: r.total.toFixed(2), due: r.due.toFixed(2),
          patientNumber: r.patient_number, patient: r.name,
        })),
        page,
        hasMore: rows.length > PAGE,
      };
    });
  }

  get(ctx: TenantContext, id: string) {
    this.mayRead(ctx);
    return this.run(ctx, async (tx) => {
      const invoice = await tx.invoices.findFirst({
        where: { id, ...(!ctx.permissions.has('payment.take') && { patients: visiblePatients(ctx) }) },
        include: {
          patients: true,
          branches: true,
          invoice_items: true,
          payments: { include: { refunds: true }, orderBy: { received_at: 'asc' } },
          lab_orders: { select: { order_number: true, referrers: { select: { name: true } }, samples: { where: { status: { not: 'rejected' } }, orderBy: { barcode: 'asc' } } } },
        },
      });
      if (!invoice) throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
      const tenant = await tx.tenants.findUniqueOrThrow({ where: { id: ctx.tenantId }, select: { name: true } });
      const paid = invoice.payments.reduce((sum, p) => sum + paisa(p.amount) - p.refunds.reduce((r, f) => r + paisa(f.amount), 0), 0);
      const total = paisa(invoice.total!);
      const p = invoice.patients;
      return {
        id: invoice.id,
        number: invoice.invoice_number,
        status: invoice.status,
        createdAt: invoice.created_at,
        organization: tenant.name,
        branch: { name: invoice.branches.name, address: invoice.branches.address, phone: invoice.branches.phone },
        patient: { number: p.patient_number, name: p.name_bn ?? p.name_en, phone: p.phone, sex: p.sex, dateOfBirth: p.date_of_birth?.toISOString().slice(0, 10) ?? null },
        orderNumber: invoice.lab_orders?.order_number ?? null,
        referrer: invoice.lab_orders?.referrers?.name ?? null,
        samples: invoice.lab_orders?.samples.map((s) => ({ barcode: s.barcode, specimen: s.specimen })) ?? [],
        items: invoice.invoice_items.map((i) => ({ description: i.description, quantity: i.quantity, unitPrice: i.unit_price.toFixed(2), total: i.line_total!.toFixed(2) })),
        subtotal: invoice.subtotal.toFixed(2),
        discount: invoice.discount.toFixed(2),
        tax: invoice.tax.toFixed(2),
        total: taka(total),
        paid: taka(paid),
        due: taka(invoice.status === 'void' ? 0 : total - paid),
        voidReason: invoice.void_reason,
        payments: invoice.payments.map((x) => ({ id: x.id, method: x.method, amount: x.amount.toFixed(2), reference: x.reference, receivedAt: x.received_at,
          refunds: x.refunds.map((f) => ({ id: f.id, amount: f.amount.toFixed(2), reason: f.reason, createdAt: f.created_at })),
        })),
      };
    });
  }

  /** The database locks the invoice and refuses anything above the amount due. */
  async pay(ctx: TenantContext, invoiceId: string, input: PaymentInput) {
    const attempt = () =>
      this.run(ctx, async (tx, branchId) => {
        const before = await tx.payments.findFirst({ where: { idempotency_key: input.idempotencyKey } });
        if (before) {
          if (before.invoice_id !== invoiceId || paisa(before.amount) !== paisa(input.amount)) {
            throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This key was used for another payment');
          }
          return { id: before.id };
        }
        const invoice = await tx.invoices.findFirst({ where: { id: invoiceId } });
        if (!invoice) throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
        if (invoice.status !== 'issued') throw new AppError(409, 'BAD_STATE', 'Only an issued invoice takes payment');
        const payment = await tx.payments.create({
          data: {
            tenant_id: ctx.tenantId, branch_id: branchId, invoice_id: invoiceId, method: input.method, amount: input.amount,
            reference: input.reference, idempotency_key: input.idempotencyKey, received_by: ctx.userId,
            cash_session_id: input.method === 'cash' ? await openDrawer(tx, ctx, branchId) : null,
          },
        });
        if (invoice.order_id) await syncCommission(tx, ctx.tenantId, invoice.order_id, 'paid again');
        await audit(tx, ctx, 'payment.take', 'payment', payment.id, { amount: input.amount, method: input.method });
        return { id: payment.id };
      });

    try {
      return await attempt();
    } catch (error) {
      if (duplicateKey(error)) return attempt();
      // A retry that lost the race can also meet the overpayment guard; the stored payment answers it.
      if (error instanceof Error && error.message.includes('exceeds due')) {
        const stored = await this.run(ctx, (tx) => tx.payments.count({ where: { idempotency_key: input.idempotencyKey } }));
        if (stored) return attempt();
        throw new AppError(409, 'OVERPAYMENT', 'The amount is more than what is due');
      }
      throw error;
    }
  }

  /** Money goes back the way it came; the bill then owes that amount again unless it is voided. */
  async refund(ctx: TenantContext, paymentId: string, input: RefundInput) {
    const attempt = () =>
      this.run(ctx, async (tx, branchId) => {
        const before = await tx.refunds.findFirst({ where: { idempotency_key: input.idempotencyKey } });
        if (before) {
          if (before.payment_id !== paymentId || paisa(before.amount) !== paisa(input.amount)) {
            throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This key was used for another refund');
          }
          return { id: before.id };
        }
        const payment = await tx.payments.findFirst({ where: { id: paymentId, branch_id: branchId } });
        if (!payment) throw new AppError(404, 'NOT_FOUND', 'Payment not found');
        const refund = await tx.refunds.create({
          data: {
            tenant_id: ctx.tenantId, branch_id: branchId, payment_id: paymentId, amount: input.amount, reason: input.reason,
            approved_by: ctx.userId, idempotency_key: input.idempotencyKey,
            cash_session_id: payment.method === 'cash' ? await openDrawer(tx, ctx, branchId) : null,
          },
        });
        const invoice = await tx.invoices.findUniqueOrThrow({ where: { id: payment.invoice_id } });
        if (invoice.order_id) await syncCommission(tx, ctx.tenantId, invoice.order_id, 'refund');
        await audit(tx, ctx, 'payment.refund', 'refund', refund.id, { amount: input.amount, method: payment.method });
        return { id: refund.id };
      });

    try {
      return await attempt();
    } catch (error) {
      if (duplicateKey(error)) return attempt();
      if (error instanceof Error && error.message.includes('refund exceeds payment')) {
        const stored = await this.run(ctx, (tx) => tx.refunds.count({ where: { idempotency_key: input.idempotencyKey } }));
        if (stored) return attempt();
        throw new AppError(409, 'OVER_REFUND', 'More than what is left of this payment');
      }
      throw error;
    }
  }

  /** For a bill made by mistake. Money already taken must be refunded first. */
  void(ctx: TenantContext, id: string, reason: string) {
    return this.run(ctx, async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM invoices WHERE id = ${id}::uuid FOR UPDATE`;
      const invoice = await tx.invoices.findFirst({ where: { id }, include: { payments: { include: { refunds: true } } } });
      if (!invoice) throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
      if (invoice.status === 'void') throw new AppError(409, 'BAD_STATE', 'Already void');
      const held = invoice.payments.reduce((sum, p) => sum + paisa(p.amount) - p.refunds.reduce((r, f) => r + paisa(f.amount), 0), 0);
      if (held !== 0) throw new AppError(409, 'HAS_PAYMENTS', 'Refund the payments before voiding');
      if (invoice.order_id) {
        await tx.$queryRaw`SELECT 1 FROM lab_order_items WHERE order_id = ${invoice.order_id}::uuid ORDER BY id FOR UPDATE`;
        const approved = await tx.lab_results.count({ where: { status: 'approved', lab_order_items: { order_id: invoice.order_id } } });
        if (approved) throw new AppError(409, 'HAS_RESULTS', 'A test on this bill already has an approved result');
      }
      await tx.invoices.update({ where: { id }, data: { status: 'void', void_reason: reason } });
      if (invoice.order_id) {
        await tx.lab_orders.update({ where: { id: invoice.order_id }, data: { status: 'cancelled', cancel_reason: reason } });
        await tx.lab_order_items.updateMany({ where: { order_id: invoice.order_id }, data: { status: 'cancelled' } });
        await syncCommission(tx, ctx.tenantId, invoice.order_id, 'bill voided');
      }
      await audit(tx, ctx, 'invoice.void', 'invoice', id);
      return { id, status: 'void' };
    });
  }
}
