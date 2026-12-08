import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { audit } from '../common/audit.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';
import { Prisma } from '../generated/client.js';
import { Notifier } from '../notifications/notifier.js';
import { todayInDhaka } from '../patients/patients.input.js';
import type { AuditQuery, ExportKind, Range, RuleInput } from './analytics.controller.js';

const ROWS = 10_000;
const PAGE = 50;
const forbidden = () => new AppError(403, 'FORBIDDEN', 'You do not have permission');

/** A calendar day is a day in Dhaka. */
const within = (column: Prisma.Sql, r: Range) => Prisma.sql`(${column} AT TIME ZONE 'Asia/Dhaka')::date BETWEEN ${r.from}::date AND ${r.to}::date`;
const dhaka = (column: Prisma.Sql) => Prisma.sql`to_char(${column} AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI')`;

/** Quoted, and a leading = + - @ is defused so a spreadsheet does not run a name as a formula. Money may be negative. */
export function csv(rows: Record<string, string | null>[], columns: string[]) {
  const cell = (v: string | null) => {
    const text = v ?? '';
    const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  // The byte order mark makes Excel read Bangla correctly.
  return `\uFEFF${[columns, ...rows.map((r) => columns.map((c) => r[c] ?? ''))].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(Notifier) private readonly notifier: Notifier,
  ) {}

  /** The chosen branch, or every branch for an owner who chose none. Row policies do the filtering. */
  private run<T>(ctx: TenantContext, work: (tx: Tx) => Promise<T>) {
    return this.db.run(ctx.branchId ? { ...ctx, branchIds: ctx.branchId } : ctx, work);
  }

  private seesMoney(ctx: TenantContext) {
    if (!(ctx.isOwner || ctx.permissions.has('refund.approve'))) throw forbidden();
  }

  private seesCommission(ctx: TenantContext) {
    if (!(ctx.isOwner || ctx.permissions.has('commission.view'))) throw forbidden();
  }

  /** Newest first. Row policies keep the organization; the branch is filtered here because the audit table has no branch policy. */
  auditEvents(ctx: TenantContext, q: AuditQuery) {
    if (!(ctx.isOwner || ctx.permissions.has('audit.view'))) throw forbidden();
    // Only an owner may read across branches.
    if (!ctx.isOwner && !ctx.branchId) throw forbidden();
    return this.run(ctx, async (tx) => {
      const rows = await tx.audit_events.findMany({
        where: {
          tenant_id: ctx.tenantId,
          // An owner also sees what belongs to no branch, such as setting up the organization.
          ...(ctx.branchId && (ctx.isOwner ? { OR: [{ branch_id: ctx.branchId }, { branch_id: null }] } : { branch_id: ctx.branchId })),
          action: q.area ? { startsWith: `${q.area}.` } : undefined,
          occurred_at: { gte: new Date(`${q.from}T00:00:00+06:00`), lt: new Date(Date.parse(`${q.to}T00:00:00+06:00`) + 86_400_000) },
        },
        orderBy: [{ occurred_at: 'desc' }, { id: 'desc' }],
        take: PAGE + 1,
        ...(q.after && { cursor: { id: q.after }, skip: 1 }),
        select: { id: true, action: true, occurred_at: true, metadata: true, users: { select: { full_name: true } } },
      });
      const events = rows.slice(0, PAGE).map((e) => ({ id: e.id, action: e.action, at: e.occurred_at, actor: e.users?.full_name ?? null, details: e.metadata }));
      return { events, next: rows.length > PAGE ? events.at(-1)!.id : null };
    });
  }

  dashboard(ctx: TenantContext, r: Range) {
    this.seesMoney(ctx);
    return this.run(ctx, async (tx) => {
      const [money] = await tx.$queryRaw<Record<string, string>[]>`
        SELECT
          (SELECT count(*) FROM invoices WHERE status = 'issued' AND ${within(Prisma.sql`created_at`, r)})::text AS bills,
          (SELECT COALESCE(sum(total), 0)::numeric(14,2) FROM invoices WHERE status = 'issued' AND ${within(Prisma.sql`created_at`, r)})::text AS billed,
          (SELECT COALESCE(sum(discount), 0)::numeric(14,2) FROM invoices WHERE status = 'issued' AND ${within(Prisma.sql`created_at`, r)})::text AS discount,
          (SELECT count(*) FROM invoices WHERE status = 'void' AND ${within(Prisma.sql`created_at`, r)})::text AS voided,
          (SELECT COALESCE(sum(amount), 0)::numeric(14,2) FROM payments WHERE ${within(Prisma.sql`received_at`, r)})::text AS collected,
          (SELECT COALESCE(sum(amount), 0)::numeric(14,2) FROM refunds WHERE ${within(Prisma.sql`created_at`, r)})::text AS refunded,
          ((SELECT COALESCE(sum(amount), 0) FROM payments WHERE ${within(Prisma.sql`received_at`, r)})
            - (SELECT COALESCE(sum(amount), 0) FROM refunds WHERE ${within(Prisma.sql`created_at`, r)}))::numeric(14,2)::text AS net,
          (SELECT COALESCE(sum(amount), 0)::numeric(14,2) FROM payments
             WHERE method = 'cash' AND cash_session_id IS NULL AND ${within(Prisma.sql`received_at`, r)})::text AS "cashOutsideSession",
          (SELECT COALESCE(sum(due), 0)::numeric(14,2) FROM invoice_balances WHERE status = 'issued')::text AS "dueNow"`;
      const methods = await tx.$queryRaw<{ method: string; collected: string; refunded: string }[]>`
        SELECT p.method,
               COALESCE(sum(p.amount) FILTER (WHERE ${within(Prisma.sql`p.received_at`, r)}), 0)::numeric(14,2)::text AS collected,
               COALESCE(sum(f.amount), 0)::numeric(14,2)::text AS refunded
        FROM payments p
        LEFT JOIN LATERAL (SELECT sum(amount) AS amount FROM refunds
                           WHERE payment_id = p.id AND ${within(Prisma.sql`created_at`, r)}) f ON true
        WHERE ${within(Prisma.sql`p.received_at`, r)} OR f.amount IS NOT NULL
        GROUP BY p.method ORDER BY p.method`;
      const tests = await tx.$queryRaw<{ code: string; name: string; count: number }[]>`
        SELECT i.test_code AS code, max(i.test_name) AS name, count(*)::int AS count
        FROM lab_order_items i JOIN lab_orders o ON o.id = i.order_id
        WHERE i.status <> 'cancelled' AND ${within(Prisma.sql`o.created_at`, r)}
        GROUP BY i.test_code ORDER BY count DESC, code LIMIT 10`;
      // Order to first published report, for reports first published in the period.
      const [turnaround] = await tx.$queryRaw<{ reports: number; hours: number | null }[]>`
        SELECT count(*)::int AS reports, round(avg(extract(epoch FROM v.published_at - o.created_at)) / 3600, 1)::float AS hours
        FROM report_versions v JOIN lab_orders o ON o.id = v.order_id
        WHERE v.version = 1 AND ${within(Prisma.sql`v.published_at`, r)}`;
      // Messages belong to the organization, not to a branch.
      const unsent = await tx.notification_jobs.findMany({
        where: { status: { in: ['queued', 'failed', 'dead'] } },
        select: { id: true, template_key: true, status: true, created_at: true },
        orderBy: { created_at: 'desc' },
        take: 20,
      });
      return {
        ...r,
        ...money!,
        methods,
        tests,
        turnaround: turnaround!,
        unsent: unsent.map((n) => ({ id: n.id, template: n.template_key, status: n.status, createdAt: n.created_at })),
      };
    });
  }

  private byReferrer(tx: Tx, r: Range) {
    // Joined to the order so that branch policies apply to the ledger too.
    return tx.$queryRaw<{ referrer: string; earned: string; reversed: string; net: string }[]>`
      SELECT f.name AS referrer,
             COALESCE(sum(e.amount) FILTER (WHERE e.amount > 0), 0)::numeric(14,2)::text AS earned,
             COALESCE(-sum(e.amount) FILTER (WHERE e.amount < 0), 0)::numeric(14,2)::text AS reversed,
             sum(e.amount)::numeric(14,2)::text AS net
      FROM commission_entries e
      JOIN lab_order_items i ON i.id = e.order_item_id
      JOIN lab_orders o ON o.id = i.order_id
      JOIN referrers f ON f.id = e.referrer_id
      WHERE ${within(Prisma.sql`e.created_at`, r)}
      GROUP BY f.id, f.name ORDER BY f.name`;
  }

  commission(ctx: TenantContext, r: Range) {
    this.seesCommission(ctx);
    return this.run(ctx, async (tx) => {
      const rules = await tx.commission_rules.findMany({
        include: { referrers: true, departments: true },
        orderBy: [{ effective_from: 'desc' }],
        take: 200,
      });
      return {
        ...r,
        referrers: await this.byReferrer(tx, r),
        rules: rules.map((x) => ({
          id: x.id, referrer: x.referrers.name, department: x.departments?.name_en ?? null,
          percent: x.percent.toFixed(2), effectiveFrom: x.effective_from.toISOString().slice(0, 10),
        })),
      };
    });
  }

  /** Setting a rate is the owner's decision. It applies to orders from its date, never to past ones. */
  async addRule(ctx: TenantContext, input: RuleInput) {
    if (!ctx.isOwner) throw forbidden();
    if (input.effectiveFrom < todayInDhaka()) throw new AppError(400, 'VALIDATION', 'The date cannot be in the past', ['effectiveFrom']);
    try {
      return await this.db.run(ctx, async (tx) => {
        if (!(await tx.referrers.count({ where: { id: input.referrerId, is_active: true } }))) {
          throw new AppError(400, 'VALIDATION', 'Check referrerId', ['referrerId']);
        }
        if (input.departmentId && !(await tx.departments.count({ where: { id: input.departmentId } }))) {
          throw new AppError(400, 'VALIDATION', 'Check departmentId', ['departmentId']);
        }
        const row = await tx.commission_rules.create({
          data: {
            tenant_id: ctx.tenantId, referrer_id: input.referrerId, department_id: input.departmentId,
            percent: input.percent, effective_from: new Date(input.effectiveFrom), approved_by: ctx.userId,
          },
        });
        await audit(tx, ctx, 'commission.rule', 'commission_rule', row.id, { percent: input.percent });
        return { id: row.id };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(409, 'DUPLICATE', 'A rate for this date already exists');
      }
      throw error;
    }
  }

  export(ctx: TenantContext, kind: ExportKind, r: Range) {
    if (kind === 'commission') this.seesCommission(ctx);
    else this.seesMoney(ctx);
    return this.run(ctx, async (tx) => {
      let rows: Record<string, string | null>[];
      let columns: string[];
      if (kind === 'collections') {
        columns = ['date', 'type', 'invoice', 'method', 'amount', 'reference'];
        rows = await tx.$queryRaw`
          SELECT * FROM (
            SELECT ${dhaka(Prisma.sql`p.received_at`)} AS date, 'payment' AS type, i.invoice_number AS invoice, p.method,
                   p.amount::text AS amount, p.reference
            FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE ${within(Prisma.sql`p.received_at`, r)}
            UNION ALL
            SELECT ${dhaka(Prisma.sql`f.created_at`)}, 'refund', i.invoice_number, p.method, (-f.amount)::text, f.reason
            FROM refunds f JOIN payments p ON p.id = f.payment_id JOIN invoices i ON i.id = p.invoice_id
            WHERE ${within(Prisma.sql`f.created_at`, r)}
          ) x ORDER BY date, invoice LIMIT ${ROWS + 1}`;
      } else if (kind === 'dues') {
        // What is owed now, whatever the period.
        columns = ['date', 'invoice', 'patientNumber', 'patient', 'total', 'due'];
        rows = await tx.$queryRaw`
          SELECT ${dhaka(Prisma.sql`i.created_at`)} AS date, i.invoice_number AS invoice, p.patient_number AS "patientNumber",
                 COALESCE(p.name_bn, p.name_en) AS patient, i.total::text AS total, b.due::text AS due
          FROM invoices i JOIN invoice_balances b ON b.invoice_id = i.id JOIN patients p ON p.id = i.patient_id
          WHERE i.status = 'issued' AND b.due > 0 ORDER BY i.created_at LIMIT ${ROWS + 1}`;
      } else {
        columns = ['referrer', 'earned', 'reversed', 'net'];
        rows = await this.byReferrer(tx, r);
      }
      if (rows.length > ROWS) throw new AppError(400, 'TOO_MANY_ROWS', 'Choose a shorter period');
      await audit(tx, ctx, `export.${kind}`, 'tenant', ctx.tenantId, { from: r.from, to: r.to, rows: String(rows.length) });
      return csv(rows, columns);
    });
  }

  async retry(ctx: TenantContext, id: string) {
    this.seesMoney(ctx);
    await this.notifier.send(ctx, id);
    const job = await this.db.run(ctx, (tx) => tx.notification_jobs.findFirst({ where: { id } }));
    if (!job) throw new AppError(404, 'NOT_FOUND', 'Not found');
    return { status: job.status };
  }
}
