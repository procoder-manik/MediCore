import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

export interface Session {
  sessionId: string;
  userId: string;
}

export interface TenantContext extends Session {
  tenantId: string;
  membershipId: string;
  isOwner: boolean;
  /** The branch the person is working in; null means the owner looking at every branch. */
  branchId: string | null;
  branchIds: string;
  /** Permissions held at the active branch. */
  permissions: Set<string>;
  /** Permissions held at each assigned branch. */
  byBranch: Map<string, Set<string>>;
}

export type AppRequest = Request & { session?: Session; tenant?: TenantContext };

export const Public = () => SetMetadata('public', true);
/** Needs a chosen tenant. */
export const InTenant = () => SetMetadata('tenant', true);
/** Needs a chosen tenant and this permission at the active branch. */
export const Requires = (permission: string) => SetMetadata('permission', permission);

export const CurrentSession = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AppRequest>().session);
export const Tenant = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AppRequest>().tenant);

export const SESSION_COOKIE = 'mc_session';
export function readCookie(req: Request, name: string): string | undefined {
  const pair = req.headers.cookie?.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
  return pair?.slice(name.length + 1);
}
