import type { TenantContext } from '../access/context.js';
import type { Tx } from './db.js';

/** Written in the same transaction as the action. Never put patient data in metadata. */
export function audit(tx: Tx, ctx: Pick<TenantContext, 'tenantId' | 'userId'> & { branchId?: string | null }, action: string, type: string, id: string, metadata: Record<string, string> = {}) {
  return tx.audit_events.createMany({
    data: [{ tenant_id: ctx.tenantId, branch_id: ctx.branchId, actor_user_id: ctx.userId, action, resource_type: type, resource_id: id, metadata }],
  });
}
