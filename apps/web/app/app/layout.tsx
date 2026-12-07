'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { api, codeOf } from '../../lib/api';
import { type Key, useT } from '../../lib/i18n';
import { Alert, Button, Card, Shell } from '../../lib/ui';
import { type Context, type Me, select, WorkspaceContext } from '../../lib/workspace';
import { TwoStep } from './two-step';

const PAGES: { href: string; label: Key }[] = [
  { href: '/app/patients', label: 'nav_patients' },
  { href: '/app/queue', label: 'nav_queue' },
  { href: '/app/clinic', label: 'nav_clinic' },
  { href: '/app/billing', label: 'nav_billing' },
  { href: '/app/cash', label: 'nav_cash' },
  { href: '/app/lab', label: 'nav_lab' },
  { href: '/app/catalog', label: 'nav_catalog' },
  { href: '/app/doctors', label: 'nav_doctors' },
  { href: '/app/reports', label: 'nav_reports' },
  { href: '/app', label: 'nav_admin' },
];

/** Who is signed in and which organization and branch they work in, shared by every staff page. */
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { t, error } = useT();
  const router = useRouter();
  const path = usePathname();
  const [me, setMe] = useState<Me>();
  const [tenant, setTenant] = useState('');
  const [branch, setBranch] = useState('');
  const [context, setContext] = useState<Context>();
  const [problem, setProblem] = useState('');
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    api<Me>('/me').then(
      (data) => {
        if (data.tenants.length === 0) return router.replace('/portal');
        setMe(data);
        setTenant((current) => current || data.tenants[0]?.id || '');
      },
      () => router.replace('/login'),
    );
  }, [router, version]);

  useEffect(() => {
    if (!tenant) return;
    let stale = false;
    api<Context>('/context', { tenant, branch: branch || undefined }).then(
      (next) => {
        if (stale) return;
        setContext(next);
        setProblem('');
      },
      (e) => {
        if (stale) return;
        setContext(undefined);
        setProblem(codeOf(e));
      },
    );
    return () => {
      stale = true;
    };
  }, [tenant, branch, version]);

  async function signOut() {
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    router.replace('/login');
  }

  if (!me) return <Shell>{t('loading')}</Shell>;
  // Only owners may work without a branch.
  const needsBranch = context && !context.isOwner && !context.activeBranchId;

  return (
    <Shell wide actions={<Button quiet onClick={signOut}>{t('signOut')}</Button>}>
      <p className="mb-4 text-muted print:hidden">{me.user.fullName}</p>
      {me.tenants.length === 0 && <Card>{t('noAccess')}</Card>}

      {me.tenants.length > 0 && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 print:hidden">
          <label className="text-sm">
            <span className="mb-1 block text-muted">{t('organization')}</span>
            <select className={select} value={tenant} onChange={(e) => { setTenant(e.target.value); setBranch(''); setContext(undefined); }}>
              {me.tenants.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          {context && (
            <label className="text-sm">
              <span className="mb-1 block text-muted">{t('branch')}</span>
              <select className={select} value={branch || context.activeBranchId || ''} onChange={(e) => setBranch(e.target.value)}>
                {context.isOwner && <option value="">{t('allBranches')}</option>}
                {needsBranch && !branch && <option value="">{t('chooseBranch')}</option>}
                {context.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      <nav className="mb-4 flex flex-wrap gap-4 border-b border-slate-200 text-sm print:hidden">
        {PAGES.map((p) => (
          <Link key={p.href} href={p.href} aria-current={path === p.href ? 'page' : undefined}
            className={`pb-2 ${path === p.href ? 'border-b-2 border-primary font-semibold text-primary' : 'text-muted'}`}>
            {t(p.label)}
          </Link>
        ))}
      </nav>

      {!me.user.mfaEnabled && <TwoStep onDone={reload} />}
      <Alert>{problem && problem !== 'MFA_SETUP_REQUIRED' && error(problem)}</Alert>
      {needsBranch && <Card>{t('chooseBranch')}</Card>}

      {context && !needsBranch && (
        // Keyed so a page never shows one organization's data after switching to another.
        <WorkspaceContext.Provider key={`${tenant}:${branch}`} value={{ tenant, branch: branch || undefined, context, reload }}>
          {children}
        </WorkspaceContext.Provider>
      )}
    </Shell>
  );
}
