import type { TenantContext } from '../access/context.js';
import type { Prisma } from '../generated/client.js';

const LAB = ['sample.process', 'result.enter', 'result.approve'];

/** Whoever registers patients (reception, administrator) and the owner see them all. */
export const seesEveryPatient = (ctx: TenantContext) => ctx.isOwner || ctx.permissions.has('patient.write');

/**
 * Everyone else sees only the patients their work involves: a doctor those on their own serials or notes,
 * the laboratory those with a test order, a cashier those with a bill. Row policies limit the related rows
 * to the working branch. Several roles add up; none of them matching means no patient at all.
 */
export function visiblePatients(ctx: TenantContext): Prisma.patientsWhereInput {
  if (seesEveryPatient(ctx)) return {};
  const any: Prisma.patientsWhereInput[] = [];
  if (ctx.permissions.has('clinical.sign')) {
    const mine = { doctors: { user_id: ctx.userId } };
    any.push({ appointments: { some: { doctor_sessions: mine } } }, { encounters: { some: mine } });
  }
  if (LAB.some((p) => ctx.permissions.has(p))) any.push({ lab_orders: { some: {} } });
  if (ctx.permissions.has('payment.take')) any.push({ invoices: { some: {} } });
  return { OR: any };
}
