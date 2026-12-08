'use client';
import { Banknote, Building2, ChartColumn, FlaskConical, ListOrdered, LogOut, type LucideIcon, MapPin, ReceiptText, ScrollText, Settings, Stethoscope, Tags, UserRound, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { api, codeOf } from '../../lib/api';
import { type Key, useT } from '../../lib/i18n';
import { Alert, Button, Card, LanguageButton, Logo, Shell } from '../../lib/ui';
import { type Context, type Me, select, WorkspaceContext } from '../../lib/workspace';
import { TwoStep } from './two-step';

// The colour is the tube cap that marks the area; written in full so that Tailwind sees the class.
const PAGES: { href: string; label: Key; icon: LucideIcon; cap: string; needs: string[] }[] = [
  { href: '/app/patients', label: 'nav_patients', icon: Users, cap: 'bg-cap-blue', needs: ['patient.read'] },
  { href: '/app/queue', label: 'nav_queue', icon: ListOrdered, cap: 'bg-cap-gold', needs: ['patient.read'] },
  { href: '/app/clinic', label: 'nav_clinic', icon: Stethoscope, cap: 'bg-cap-green', needs: ['clinical.sign'] },
  { href: '/app/billing', label: 'nav_billing', icon: ReceiptText, cap: 'bg-cap-red', needs: ['order.create', 'payment.take'] },
  { href: '/app/cash', label: 'nav_cash', icon: Banknote, cap: 'bg-cap-green', needs: ['payment.take', 'refund.approve'] },
  { href: '/app/lab', label: 'nav_lab', icon: FlaskConical, cap: 'bg-cap-lavender', needs: ['sample.process', 'result.enter', 'result.approve'] },
  { href: '/app/catalog', label: 'nav_catalog', icon: Tags, cap: 'bg-cap-gold', needs: ['catalog.manage', 'order.create'] },
  { href: '/app/doctors', label: 'nav_doctors', icon: UserRound, cap: 'bg-cap-blue', needs: ['settings.manage'] },
  { href: '/app/reports', label: 'nav_reports', icon: ChartColumn, cap: 'bg-cap-lavender', needs: ['refund.approve', 'commission.view'] },
  { href: '/app/audit', label: 'nav_audit', icon: ScrollText, cap: 'bg-cap-grey', needs: ['audit.view'] },
  { href: '/app', label: 'nav_admin', icon: Settings, cap: 'bg-cap-grey', needs: ['staff.manage'] },
];

/** Who is signed in and which organization and branch they work in, shared by every staff page. */
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { lang, t, error } = useT();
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
        setProblem('');
        // With a single branch there is nothing to choose, and the daily pages need one.
        if (!branch && next.branches.length === 1) return setBranch(next.branches[0]!.id);
        setContext(next);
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

  // Each person is offered the pages their role can use. The API decides; this only keeps the menu short.
  // Consultation needs the doctor's own permission: owning the organization does not make someone a doctor.
  const menu = PAGES.filter((p) => context && p.needs.some((n) => context.permissions.includes(n) || (context.isOwner && n !== 'clinical.sign')));
  const home = path === '/app' && menu.length > 0 && !menu.some((p) => p.href === '/app') ? menu[0]!.href : '';
  useEffect(() => {
    if (home) router.replace(home);
  }, [home, router]);

  async function signOut() {
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    router.replace('/login');
  }

  if (!me) return <Shell>{t('loading')}</Shell>;
  // Only owners may work without a branch.
  const needsBranch = context && !context.isOwner && !context.activeBranchId;

  const current = PAGES.find((p) => p.href !== '/app' && path.startsWith(p.href)) ?? PAGES.at(-1)!;
  const Icon = current.icon;

  return (
    <div lang={lang} className="min-h-screen lg:flex print:block">
      <aside className="sticky top-0 z-10 bg-night text-white lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col print:hidden">
        <div className="px-5 pt-4 pb-3 lg:py-6"><Logo light /></div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 text-sm lg:flex-col lg:overflow-y-auto">
          {menu.map((p) => {
            const active = p === current;
            return (
              <Link key={p.href} href={p.href} aria-current={active ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 font-medium transition ${active ? 'bg-white text-night shadow' : 'text-white/75 hover:bg-white/10 hover:text-white'}`}>
                <p.icon aria-hidden size={18} />
                {t(p.label)}
                {active && <span aria-hidden className={`ml-auto hidden h-5 w-1.5 rounded-full lg:block ${p.cap}`} />}
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-4 py-3 lg:px-8 print:hidden">
          <div className="flex flex-wrap gap-3">
            {me.tenants.length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <Building2 aria-hidden size={18} className="text-muted" />
                <span className="sr-only">{t('organization')}</span>
                <select className={select} value={tenant} onChange={(e) => { setTenant(e.target.value); setBranch(''); setContext(undefined); }}>
                  {me.tenants.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </label>
            )}
            {context && (
              <label className="flex items-center gap-2 text-sm">
                <MapPin aria-hidden size={18} className="text-muted" />
                <span className="sr-only">{t('branch')}</span>
                <select className={select} value={branch || context.activeBranchId || ''} onChange={(e) => setBranch(e.target.value)}>
                  {context.isOwner && context.branches.length > 1 && <option value="">{t('allBranches')}</option>}
                  {needsBranch && !branch && <option value="">{t('chooseBranch')}</option>}
                  {context.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 flex items-center gap-2 text-sm font-semibold">
              <span aria-hidden className="grid size-9 place-items-center rounded-full bg-primary/10 text-primary-dark">{me.user.fullName.slice(0, 1).toUpperCase()}</span>
              <span className="sr-only sm:not-sr-only">{me.user.fullName}</span>
            </span>
            <LanguageButton />
            <Button quiet icon={<LogOut size={17} />} onClick={signOut}>{t('signOut')}</Button>
          </div>
        </header>

        <main className="mx-auto max-w-5xl px-4 py-6 lg:px-8 print:max-w-none print:p-0">
          <div className="mb-5 flex items-center gap-3 print:hidden">
            <span aria-hidden className={`grid size-11 place-items-center rounded-2xl text-white ${current.cap}`}><Icon size={22} /></span>
            <h1 className="text-2xl font-bold">{t(current.label)}</h1>
          </div>
          {me.tenants.length === 0 && <Card>{t('noAccess')}</Card>}
          {!me.user.mfaEnabled && <div className="print:hidden"><TwoStep onDone={reload} /></div>}
          <Alert>{problem && problem !== 'MFA_SETUP_REQUIRED' && error(problem)}</Alert>
          {needsBranch && <Card>{t('chooseBranch')}</Card>}

          {context && !needsBranch && (
            // Keyed so a page never shows one organization's data after switching to another.
            <WorkspaceContext.Provider key={`${tenant}:${branch}`} value={{ tenant, branch: branch || undefined, context, reload }}>
              {children}
            </WorkspaceContext.Provider>
          )}
        </main>
      </div>
    </div>
  );
}
