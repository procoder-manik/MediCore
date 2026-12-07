import { PrismaPg } from '@prisma/adapter-pg';
import type pg from 'pg';
import { type Prisma, PrismaClient } from '../generated/client.js';

export type Tx = Prisma.TransactionClient;
export interface DbContext {
  userId?: string;
  tenantId?: string;
  /** '*' or comma separated branch ids */
  branchIds?: string;
}

/** The only way to reach the database: every query runs in a transaction with its RLS context. */
export class Db {
  private readonly prisma: PrismaClient;

  constructor(pool: pg.Pool) {
    this.prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  }

  run<T>(context: DbContext, work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id', ${context.userId ?? ''}, true),
        set_config('app.tenant_id', ${context.tenantId ?? ''}, true),
        set_config('app.branch_ids', ${context.branchIds ?? ''}, true)`;
      return work(tx);
      // Requests can queue on a row lock (serials, plan limits); the Prisma defaults are 2 s and 5 s.
    }, { maxWait: 10_000, timeout: 20_000 });
  }

  close() {
    return this.prisma.$disconnect();
  }
}
