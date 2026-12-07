'use client';
import { createContext, useContext } from 'react';
import { api } from './api';

export interface Me {
  user: { fullName: string; mfaEnabled: boolean };
  tenants: { id: string; name: string; isOwner: boolean }[];
}
export interface Context {
  isOwner: boolean;
  activeBranchId: string | null;
  permissions: string[];
  branches: { id: string; code: string; name: string }[];
  roles: { code: string; name: string }[];
}
export interface Workspace {
  tenant: string;
  branch?: string;
  context: Context;
  reload: () => void;
}

export const select = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2';
export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace() {
  const workspace = useContext(WorkspaceContext)!;
  const { tenant, branch, context } = workspace;
  return {
    ...workspace,
    can: (permission: string) => context.isOwner || context.permissions.includes(permission),
    call: <T = void,>(path: string, options: { method?: string; body?: unknown } = {}) => api<T>(path, { ...options, tenant, branch }),
  };
}
