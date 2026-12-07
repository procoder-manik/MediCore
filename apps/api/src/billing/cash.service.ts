import { Inject, Injectable } from '@nestjs/common';
import type { TenantContext } from '../access/context.js';
import { audit } from '../common/audit.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';
import { paisa, taka } from '../common/money.js';
import { Prisma } from '../generated/client.js';

/** The open drawer of the person handling the money, if they opened one. */
export async function openDrawer(tx: Tx, ctx: TenantContext, branchId: string) {
  const row = await tx.cash_sessions.findFirst({ where: { branch_id: branchId, cashier_id: ctx.userId, closed_at: null }, select: { id: true } });
  return row?.id ?? null;
}

/** Money in and out of a session, in paisa. Open sessions show what should be in the drawer now. */
async function totals(tx: Tx, id: string) {
  const [row] = await tx.$queryRaw<{ taken: string; returned: string }[]>`
    SELECT (SELECT COALESCE(sum(amount), 0)::text FROM payments WHERE cash_session_id = ${id}::uuid) AS taken,
           (SELECT COALESCE(sum(amount), 0)::text FROM refunds WHERE cash_session_id = ${id}::uuid) AS returned`;
  return { taken: paisa(row!.taken), returned: paisa(row!.returned) };
}

@Injectable()
export class CashService {
  constructor(@Inject(Db) private readonly db: Db) {}

  private run<T>(ctx: TenantContext, work: (tx: Tx, branchId: string) => Promise<T>) {
    const branchId = ctx.branchId;
    if (!branchId) throw new AppError(400, 'BRANCH_REQUIRED', 'Choose a branch');
    return this.db.run({ ...ctx, branchIds: branchId }, (tx) => work(tx, branchId));
  }

  private supervises(ctx: TenantContext) {
    return ctx.isOwner || ctx.permissions.has('refund.approve');
  }

  /** A cashier sees their own sessions; a supervisor sees the branch. */
  list(ctx: TenantContext) {
    if (!(this.supervises(ctx) || ctx.permissions.has('payment.take'))) throw new AppError(403, 'FORBIDDEN', 'You do not have permission');
    return this.run(ctx, async (tx, branchId) => {
      const rows = await tx.cash_sessions.findMany({
        where: { branch_id: branchId, ...(this.supervises(ctx) ? {} : { cashier_id: ctx.userId }) },
        orderBy: { opened_at: 'desc' },
        take: 30,
      });
      const users = await tx.users.findMany({ where: { id: { in: rows.map((r) => r.cashier_id) } }, select: { id: true, full_name: true } });
      const names = new Map(users.map((u) => [u.id, u.full_name]));
      const out = [];
      for (const r of rows) {
        const { taken, returned } = await totals(tx, r.id);
        out.push({
          id: r.id, cashier: names.get(r.cashier_id) ?? '', mine: r.cashier_id === ctx.userId, openedAt: r.opened_at, closedAt: r.closed_at,
          openingFloat: r.opening_float.toFixed(2), taken: taka(taken), returned: taka(returned),
          expected: r.expected_cash?.toFixed(2) ?? null, counted: r.counted_cash?.toFixed(2) ?? null, reason: r.variance_reason,
        });
      }
      return out;
    });
  }

  async open(ctx: TenantContext, openingFloat: string) {
    try {
      return await this.run(ctx, async (tx, branchId) => {
        const row = await tx.cash_sessions.create({
          data: { tenant_id: ctx.tenantId, branch_id: branchId, cashier_id: ctx.userId, opening_float: openingFloat },
        });
        await audit(tx, ctx, 'cash.open', 'cash_session', row.id, { openingFloat });
        return { id: row.id };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(409, 'BAD_STATE', 'You already have an open cash session');
      }
      throw error;
    }
  }

  close(ctx: TenantContext, id: string, countedCash: string, reason: string | null) {
    return this.run(ctx, async (tx, branchId) => {
      // Waits for any payment still being written into this session.
      await tx.$queryRaw`SELECT 1 FROM cash_sessions WHERE id = ${id}::uuid FOR UPDATE`;
      const session = await tx.cash_sessions.findFirst({ where: { id, branch_id: branchId } });
      if (!session || (session.cashier_id !== ctx.userId && !this.supervises(ctx))) throw new AppError(404, 'NOT_FOUND', 'Not found');
      if (session.closed_at) throw new AppError(409, 'BAD_STATE', 'Already closed');
      const { taken, returned } = await totals(tx, id);
      const expected = paisa(session.opening_float) + taken - returned;
      const differs = expected !== paisa(countedCash);
      if (differs && !reason) throw new AppError(400, 'VALIDATION', 'Explain the difference', ['reason']);
      await tx.cash_sessions.update({
        where: { id },
        data: { closed_at: new Date(), expected_cash: taka(expected), counted_cash: countedCash, variance_reason: differs ? reason : null },
      });
      await audit(tx, ctx, 'cash.close', 'cash_session', id, { expected: taka(expected), counted: countedCash });
      return { id, expected: taka(expected) };
    });
  }
}
