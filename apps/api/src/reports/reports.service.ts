import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { audit } from '../common/audit.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';
import { paisa } from '../common/money.js';
import { Notifier } from '../notifications/notifier.js';
import { Files } from './files.js';
import { renderPdf, reportHtml } from './pdf.js';
import type { PublishInput } from './reports.controller.js';

const forbidden = () => new AppError(403, 'FORBIDDEN', 'You do not have permission');
const badState = (message: string) => new AppError(409, 'BAD_STATE', message);
const missing = () => new AppError(404, 'NOT_FOUND', 'Not found');

/** Money still owed on the order's bill, and whether that keeps the report from the patient. */
export async function holdState(tx: Tx, tenantId: string, orderId: string, reportId: string) {
  const [row] = await tx.$queryRaw<{ due: string | null }[]>`
    SELECT sum(b.due)::text AS due FROM invoices i JOIN invoice_balances b ON b.invoice_id = i.id
    WHERE i.order_id = ${orderId}::uuid AND i.status = 'issued'`;
  const due = row?.due ? paisa(row.due) : 0;
  const tenant = await tx.tenants.findUniqueOrThrow({ where: { id: tenantId }, select: { report_release_policy: true } });
  const released = (await tx.report_releases.count({ where: { report_id: reportId } })) > 0;
  return { held: due > 0 && tenant.report_release_policy === 'hold_until_paid' && !released, released };
}

@Injectable()
export class ReportsService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(Files) private readonly files: Files,
    @Inject(Notifier) private readonly notifier: Notifier,
  ) {}

  private run<T>(ctx: TenantContext, work: (tx: Tx, branchId: string) => Promise<T>) {
    const branchId = ctx.branchId;
    if (!branchId) throw new AppError(400, 'BRANCH_REQUIRED', 'Choose a branch');
    return this.db.run({ ...ctx, branchIds: branchId }, (tx) => work(tx, branchId));
  }

  private mayRead(ctx: TenantContext) {
    if (!(ctx.isOwner || ['result.enter', 'result.approve', 'report.publish'].some((p) => ctx.permissions.has(p)))) throw forbidden();
  }

  private lockOrder(tx: Tx, orderId: string) {
    return tx.$queryRaw`SELECT 1 FROM lab_orders WHERE id = ${orderId}::uuid FOR UPDATE`;
  }

  list(ctx: TenantContext, orderId: string) {
    this.mayRead(ctx);
    return this.run(ctx, async (tx, branchId) => {
      const rows = await tx.report_versions.findMany({ where: { order_id: orderId, branch_id: branchId }, orderBy: { version: 'desc' } });
      const out = [];
      for (const r of rows) {
        const hold = await holdState(tx, ctx.tenantId, orderId, r.id);
        out.push({ id: r.id, number: r.report_number, version: r.version, status: r.status, reason: r.status_reason, publishedAt: r.published_at, ...hold });
      }
      return out;
    });
  }

  /** Everything the PDF says, read in one go. Only a fully approved order can be reported. */
  private async collect(tx: Tx, ctx: TenantContext, branchId: string, orderId: string, input: PublishInput) {
    const order = await tx.lab_orders.findFirst({
      where: { id: orderId, branch_id: branchId },
      include: {
        patients: true,
        referrers: true,
        branches: true,
        lab_order_items: {
          where: { status: { not: 'cancelled' } },
          orderBy: { test_code: 'asc' },
          include: { lab_results: { orderBy: { version: 'desc' }, take: 1, include: { lab_result_values: { include: { test_parameters: true } } } } },
        },
      },
    });
    if (!order) throw missing();
    if (order.status === 'cancelled') throw badState('The order was cancelled');
    const results = order.lab_order_items.map((i) => i.lab_results[0]);
    if (results.length === 0 || results.some((r) => r?.status !== 'approved')) {
      throw new AppError(409, 'NOT_APPROVED', 'Every test on the order must be approved first');
    }
    const resultIds = results.map((r) => r!.id).sort();

    const previous = await tx.report_versions.findFirst({
      where: { order_id: orderId },
      orderBy: { version: 'desc' },
      include: { report_results: true },
    });
    if (previous?.status === 'published' && previous.report_results.map((r) => r.result_id).sort().join() === resultIds.join()) {
      throw badState('These results are already published');
    }
    if (previous && !input.reason) throw new AppError(400, 'VALIDATION', 'Give the reason for the new version', ['reason']);

    const approvers = await tx.users.findMany({ where: { id: { in: results.map((r) => r!.approved_by!) } }, select: { id: true, full_name: true } });
    const names = new Map(approvers.map((u) => [u.id, u.full_name]));
    const tenant = await tx.tenants.findUniqueOrThrow({ where: { id: ctx.tenantId }, select: { name: true } });
    const p = order.patients;
    return {
      resultIds,
      previous,
      patientId: order.patient_id,
      data: {
        lang: input.lang,
        organization: tenant.name,
        branch: [order.branches.name, order.branches.address, order.branches.phone].filter(Boolean).join(' · '),
        version: (previous?.version ?? 0) + 1,
        amendmentReason: previous ? input.reason! : null,
        orderNumber: order.order_number,
        patient: {
          name: (input.lang === 'bn' ? (p.name_bn ?? p.name_en) : (p.name_en ?? p.name_bn))!,
          number: p.patient_number,
          sex: p.sex ?? 'unknown',
          ageYears: p.date_of_birth ? Math.floor((order.created_at.getTime() - p.date_of_birth.getTime()) / (365.2425 * 86_400_000)) : null,
        },
        referrer: order.referrers?.name ?? null,
        publishedAt: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' }).format(new Date()),
        tests: order.lab_order_items.map((item) => {
          const result = item.lab_results[0]!;
          return {
            name: item.test_name,
            approvedBy: names.get(result.approved_by!) ?? '',
            values: [...result.lab_result_values]
              .sort((a, b) => a.test_parameters.sort_order - b.test_parameters.sort_order || a.parameter_name.localeCompare(b.parameter_name))
              .map((v) => ({ name: v.parameter_name, value: v.value_numeric?.toString() ?? v.value_text!, unit: v.unit, range: v.ref_range, flag: v.flag })),
          };
        }),
      },
    };
  }

  async publish(ctx: TenantContext, orderId: string, input: PublishInput) {
    if (!ctx.permissions.has('report.publish')) throw forbidden();
    const draft = await this.run(ctx, async (tx, branchId) => {
      const collected = await this.collect(tx, ctx, branchId, orderId, input);
      const [row] = collected.previous ? [] : await tx.$queryRaw<{ value: bigint }[]>`SELECT next_number('report') AS value`;
      const reportNumber = collected.previous?.report_number ?? `R-${String(row!.value).padStart(6, '0')}`;
      return { ...collected, reportNumber };
    });
    // Printing takes seconds, so it happens outside any transaction; the facts are checked again before saving.
    const stored = await this.files.put(ctx.tenantId, await renderPdf(reportHtml({ ...draft.data, reportNumber: draft.reportNumber })));

    const published = await this.run(ctx, async (tx, branchId) => {
      await this.lockOrder(tx, orderId);
      const now = await this.collect(tx, ctx, branchId, orderId, input);
      if (now.resultIds.join() !== draft.resultIds.join() || now.data.version !== draft.data.version) {
        throw new AppError(409, 'RESULT_CHANGED', 'The results changed; publish again');
      }
      const file = await tx.files.create({ data: { tenant_id: ctx.tenantId, ...stored } });
      if (now.previous?.status === 'published') {
        await tx.report_versions.update({ where: { id: now.previous.id }, data: { status: 'superseded', status_reason: input.reason! } });
      }
      const report = await tx.report_versions.create({
        data: {
          tenant_id: ctx.tenantId, branch_id: branchId, order_id: orderId, version: now.data.version,
          report_number: draft.reportNumber, file_id: file.id, published_by: ctx.userId,
        },
      });
      await tx.report_results.createMany({ data: now.resultIds.map((result_id) => ({ tenant_id: ctx.tenantId, report_id: report.id, result_id })) });
      await audit(tx, ctx, 'report.publish', 'report', report.id, { version: String(now.data.version) });
      const notice = await this.notifier.queue(tx, ctx.tenantId, now.patientId, 'report_ready');
      return { id: report.id, number: draft.reportNumber, version: now.data.version, notice };
    });
    const { notice, ...result } = published;
    // After the commit, so a message is never sent for a report that was not saved.
    if (notice) await this.notifier.send(ctx, notice);
    return result;
  }

  /** A correction is a new result version; the approved one and the published report stay as they were. */
  async amend(ctx: TenantContext, itemId: string, reason: string) {
    if (!ctx.permissions.has('result.approve')) throw forbidden();
    return this.run(ctx, async (tx, branchId) => {
      await tx.$queryRaw`SELECT 1 FROM lab_order_items WHERE id = ${itemId}::uuid FOR UPDATE`;
      const item = await tx.lab_order_items.findFirst({
        where: { id: itemId, lab_orders: { branch_id: branchId } },
        include: { lab_results: { orderBy: { version: 'desc' }, take: 1, include: { lab_result_values: true } } },
      });
      if (!item) throw missing();
      const approved = item.lab_results[0];
      if (approved?.status !== 'approved') throw badState('Only an approved result can be amended');
      const next = await tx.lab_results.create({
        data: { tenant_id: ctx.tenantId, order_item_id: itemId, version: approved.version + 1, amendment_reason: reason, entered_by: ctx.userId },
      });
      await tx.lab_result_values.createMany({
        data: approved.lab_result_values.map((v) => ({
          tenant_id: v.tenant_id, result_id: next.id, parameter_id: v.parameter_id, parameter_name: v.parameter_name,
          value_numeric: v.value_numeric, value_text: v.value_text, unit: v.unit, ref_range: v.ref_range, flag: v.flag,
        })),
      });
      await tx.lab_order_items.update({ where: { id: itemId }, data: { status: 'in_progress' } });
      await audit(tx, ctx, 'result.amend', 'lab_result', next.id, { version: String(next.version) });
      return { version: next.version };
    });
  }

  private async find(tx: Tx, branchId: string, id: string) {
    const report = await tx.report_versions.findFirst({ where: { id, branch_id: branchId }, include: { files: true } });
    if (!report) throw missing();
    return report;
  }

  revoke(ctx: TenantContext, id: string, reason: string) {
    if (!ctx.permissions.has('report.publish')) throw forbidden();
    return this.run(ctx, async (tx, branchId) => {
      const report = await this.find(tx, branchId, id);
      await this.lockOrder(tx, report.order_id);
      if ((await this.find(tx, branchId, id)).status !== 'published') throw badState('Only the published version can be revoked');
      await tx.report_versions.update({ where: { id }, data: { status: 'revoked', status_reason: reason } });
      await audit(tx, ctx, 'report.revoke', 'report', id);
      return { id, status: 'revoked' };
    });
  }

  release(ctx: TenantContext, id: string, reason: string) {
    if (!(ctx.isOwner || ctx.permissions.has('report.release_override'))) throw forbidden();
    return this.run(ctx, async (tx, branchId) => {
      const report = await this.find(tx, branchId, id);
      await this.lockOrder(tx, report.order_id);
      const { held } = await holdState(tx, ctx.tenantId, report.order_id, id);
      if (!held || report.status !== 'published') throw badState('This report is not being held');
      await tx.report_releases.create({ data: { tenant_id: ctx.tenantId, report_id: id, reason, released_by: ctx.userId } });
      await audit(tx, ctx, 'report.release', 'report', id);
      return { id };
    });
  }

  /** Staff of the laboratory may open any version; the hold applies to what the patient receives. */
  async download(ctx: TenantContext, id: string) {
    this.mayRead(ctx);
    const report = await this.run(ctx, async (tx, branchId) => {
      const found = await this.find(tx, branchId, id);
      await audit(tx, ctx, 'report.download', 'report', id);
      return found;
    });
    return { name: `${report.report_number}-v${report.version}`, body: await this.files.get(report.files) };
  }
}
