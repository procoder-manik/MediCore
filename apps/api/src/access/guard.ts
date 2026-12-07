import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { z } from 'zod';
import { sha256 } from '../common/crypto.js';
import { Db } from '../common/db.js';
import { AppError } from '../common/errors.js';
import type { Env } from '../env.js';
import { type AppRequest, readCookie, SESSION_COOKIE, type Session, type TenantContext } from './context.js';

const uuid = z.uuid();
/** Holding any of these means the account must use MFA. */
const PRIVILEGED = ['staff.manage', 'settings.manage'];

/** Deny by default: every route needs a session unless marked @Public. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(Db) private readonly db: Db,
    @Inject('ENV') private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AppRequest>();
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T>(key, [context.getHandler(), context.getClass()]);

    // CSRF: browsers always send Origin on state-changing requests.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin !== new URL(this.env.APP_ORIGIN).origin) {
      throw new AppError(403, 'BAD_ORIGIN', 'Request origin is not allowed');
    }
    if (meta<boolean>('public')) return true;

    req.session = await this.session(req);
    const permission = meta<string>('permission');
    if (!permission && !meta<boolean>('tenant')) return true;

    req.tenant = await this.tenant(req, req.session);
    if (permission && !req.tenant.isOwner) {
      if (!req.tenant.branchId) throw new AppError(400, 'BRANCH_REQUIRED', 'Choose a branch');
      if (!req.tenant.permissions.has(permission)) throw new AppError(403, 'FORBIDDEN', 'You do not have permission');
    }
    return true;
  }

  private async session(req: AppRequest): Promise<Session> {
    const token = readCookie(req, SESSION_COOKIE);
    const rows = token
      ? await this.db.run({}, (tx) => tx.$queryRaw<{ session_id: string; user_id: string }[]>`
          SELECT session_id, user_id FROM auth_session_user(${sha256(token)})`)
      : [];
    if (!rows[0]) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in');
    return { sessionId: rows[0].session_id, userId: rows[0].user_id };
  }

  /** The tenant and branch headers are only a choice; both are checked against the database. */
  private async tenant(req: AppRequest, session: Session): Promise<TenantContext> {
    const denied = new AppError(403, 'NO_ACCESS', 'You do not have access to this organization or branch');
    const tenantId = uuid.safeParse(req.headers['x-tenant-id']).data;
    if (!tenantId) throw denied;

    const membership = await this.db.run({ userId: session.userId }, (tx) =>
      tx.memberships.findFirst({
        where: { tenant_id: tenantId, user_id: session.userId, status: 'active', tenants: { status: { in: ['trial', 'active'] } } },
      }),
    );
    if (!membership) throw denied;

    const { assignments, user } = await this.db.run({ userId: session.userId, tenantId, branchIds: '*' }, async (tx) => ({
      assignments: await tx.membership_branch_roles.findMany({
        where: { membership_id: membership.id, branches: { is_active: true } },
        include: { roles: { include: { role_permissions: true } } },
      }),
      user: await tx.users.findUniqueOrThrow({ where: { id: session.userId }, select: { mfa_enabled_at: true } }),
    }));

    const byBranch = new Map<string, Set<string>>();
    for (const a of assignments) {
      const set = byBranch.get(a.branch_id) ?? new Set<string>();
      a.roles.role_permissions.forEach((p) => set.add(p.permission_code));
      byBranch.set(a.branch_id, set);
    }

    const privileged = membership.is_owner || [...byBranch.values()].some((s) => PRIVILEGED.some((p) => s.has(p)));
    if (privileged && !user.mfa_enabled_at) throw new AppError(403, 'MFA_SETUP_REQUIRED', 'Set up two-step verification first');

    const header = req.headers['x-branch-id'];
    let branchId: string | null = null;
    if (header !== undefined) {
      const wanted = uuid.safeParse(header).data;
      if (!wanted) throw denied;
      if (membership.is_owner) {
        const found = await this.db.run({ tenantId, branchIds: '*' }, (tx) => tx.branches.count({ where: { id: wanted } }));
        if (!found) throw denied;
      } else if (!byBranch.has(wanted)) throw denied;
      branchId = wanted;
    } else if (!membership.is_owner && byBranch.size === 1) {
      branchId = [...byBranch.keys()][0]!;
    }

    return {
      ...session,
      tenantId,
      membershipId: membership.id,
      isOwner: membership.is_owner,
      branchId,
      // No active branch for a non-owner means no branch rows at all.
      branchIds: branchId ?? (membership.is_owner ? '*' : ''),
      permissions: (branchId && byBranch.get(branchId)) || new Set<string>(),
      byBranch,
    };
  }
}
