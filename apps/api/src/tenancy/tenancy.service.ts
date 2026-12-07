import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TenantContext } from '../access/context.js';
import { AuthService } from '../auth/auth.service.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';

const forbidden = () => new AppError(403, 'FORBIDDEN', 'You do not have permission');

@Injectable()
export class TenancyService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  private audit(tx: Tx, ctx: TenantContext, action: string, type: string, id: string, metadata: Record<string, string> = {}) {
    return tx.audit_events.createMany({
      data: [{ tenant_id: ctx.tenantId, branch_id: ctx.branchId, actor_user_id: ctx.userId, action, resource_type: type, resource_id: id, metadata }],
    });
  }

  /** Locks per tenant so parallel requests cannot pass the plan limit together. */
  private async plan(tx: Tx, tenantId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
    const subscription = await tx.subscriptions.findFirst({
      where: { status: { in: ['trial', 'active'] } },
      include: { plans: true },
    });
    if (!subscription) throw new AppError(403, 'NO_SUBSCRIPTION', 'The subscription is not active');
    return subscription.plans;
  }

  private canManage(ctx: TenantContext, branchId: string) {
    return ctx.isOwner || Boolean(ctx.byBranch.get(branchId)?.has('staff.manage'));
  }

  /** What the signed-in person may do here, and the branches they can switch between. */
  context(ctx: TenantContext) {
    return this.db.run(ctx, async (tx) => ({
      isOwner: ctx.isOwner,
      activeBranchId: ctx.branchId,
      permissions: [...ctx.permissions],
      branches: await tx.branches.findMany({
        where: ctx.isOwner ? {} : { id: { in: [...ctx.byBranch.keys()] } },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true, is_active: true },
      }),
      roles: await tx.roles.findMany({ orderBy: { name: 'asc' }, select: { code: true, name: true } }),
    }));
  }

  createBranch(ctx: TenantContext, input: { code: string; name: string; phone?: string; address?: string }) {
    if (!ctx.isOwner) throw forbidden();
    return this.db.run(ctx, async (tx) => {
      const plan = await this.plan(tx, ctx.tenantId);
      if ((await tx.branches.count()) >= plan.max_branches) throw new AppError(409, 'PLAN_LIMIT', 'Branch limit of your plan is reached');
      if (await tx.branches.findFirst({ where: { code: input.code } })) throw new AppError(409, 'DUPLICATE', 'This branch code is already used');
      const branch = await tx.branches.create({ data: { tenant_id: ctx.tenantId, ...input }, select: { id: true, code: true, name: true } });
      await this.audit(tx, ctx, 'branch.create', 'branch', branch.id, { code: branch.code });
      return branch;
    });
  }

  listStaff(ctx: TenantContext) {
    return this.db.run(ctx, async (tx) => {
      const members = await tx.memberships.findMany({
        // With an active branch, only the people assigned to it.
        where: ctx.branchId ? { membership_branch_roles: { some: { branch_id: ctx.branchId } } } : {},
        include: {
          users: { select: { full_name: true, email: true } },
          membership_branch_roles: { include: { roles: { select: { code: true } }, branches: { select: { id: true, code: true } } } },
        },
      });
      return members.map((m) => ({
        id: m.id,
        fullName: m.users.full_name,
        email: m.users.email,
        status: m.status,
        isOwner: m.is_owner,
        assignments: m.membership_branch_roles
          .filter((a) => this.canManage(ctx, a.branches.id))
          .map((a) => ({ branchId: a.branches.id, branch: a.branches.code, role: a.roles.code })),
      }));
    });
  }

  async invite(ctx: TenantContext, input: { email: string; fullName: string; branchId: string; role: string }) {
    if (!this.canManage(ctx, input.branchId)) throw forbidden();
    const email = input.email.toLowerCase();

    const result = await this.db.run({ ...ctx, branchIds: '*' }, async (tx) => {
      const plan = await this.plan(tx, ctx.tenantId);
      const branch = await tx.branches.findFirst({ where: { id: input.branchId, is_active: true } });
      const role = await tx.roles.findFirst({ where: { code: input.role }, include: { role_permissions: true } });
      if (!branch || !role) throw new AppError(400, 'VALIDATION', 'Unknown branch or role', ['branchId', 'role']);
      // Nobody can hand out more than they hold.
      const own = ctx.byBranch.get(branch.id);
      if (!ctx.isOwner && !role.role_permissions.every((p) => own?.has(p.permission_code))) throw forbidden();

      const [existing] = await tx.$queryRaw<{ id: string; status: string }[]>`SELECT id, status FROM auth_find_user(${email})`;
      const userId = existing?.id ?? randomUUID();
      // createMany: the new user is not visible to us until the membership exists, so no RETURNING.
      if (!existing) await tx.users.createMany({ data: [{ id: userId, email, full_name: input.fullName }] });

      let membership = await tx.memberships.findFirst({ where: { user_id: userId } });
      if (membership && membership.status !== 'active' && membership.status !== 'invited') {
        throw new AppError(409, 'SUSPENDED', 'This person is suspended. Reactivate them first.');
      }
      if (!membership) {
        if ((await tx.memberships.count({ where: { status: { in: ['active', 'invited'] } } })) >= plan.max_users) {
          throw new AppError(409, 'PLAN_LIMIT', 'User limit of your plan is reached');
        }
        membership = await tx.memberships.create({
          data: { tenant_id: ctx.tenantId, user_id: userId, status: existing?.status === 'active' ? 'active' : 'invited' },
        });
      }
      await tx.membership_branch_roles.createMany({
        data: [{ tenant_id: ctx.tenantId, membership_id: membership.id, branch_id: branch.id, role_id: role.id }],
        skipDuplicates: true,
      });
      await this.audit(tx, ctx, 'staff.assign', 'membership', membership.id, { branch: branch.code, role: role.code });
      return { membershipId: membership.id, userId, needsInvite: !existing || existing.status === 'invited' };
    });

    // The link goes to the invited address, never back to the inviter.
    if (result.needsInvite) await this.auth.issuePasswordLink(result.userId, email, 'invite');
    return { id: result.membershipId };
  }

  setStaffStatus(ctx: TenantContext, membershipId: string, status: 'active' | 'suspended') {
    return this.db.run({ ...ctx, branchIds: '*' }, async (tx) => {
      const target = await tx.memberships.findFirst({
        where: { id: membershipId },
        include: { membership_branch_roles: true, users: { select: { status: true } } },
      });
      if (!target) throw new AppError(404, 'NOT_FOUND', 'Staff member not found');
      // Suspension covers every branch, so the actor must manage all of them.
      const covers = target.membership_branch_roles.length > 0 && target.membership_branch_roles.every((a) => this.canManage(ctx, a.branch_id));
      if (target.is_owner || target.id === ctx.membershipId || !(ctx.isOwner || covers)) throw forbidden();
      const next = status === 'active' && target.users.status === 'invited' ? 'invited' : status;
      await tx.memberships.update({ where: { id: target.id }, data: { status: next } });
      await this.audit(tx, ctx, status === 'active' ? 'staff.reactivate' : 'staff.suspend', 'membership', target.id);
      return { id: target.id, status: next };
    });
  }
}
