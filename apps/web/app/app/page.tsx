'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { api, codeOf } from '../../lib/api';
import { type Key, useT } from '../../lib/i18n';
import { Alert, Button, Card, Field, Shell } from '../../lib/ui';

interface Me {
  user: { fullName: string; mfaEnabled: boolean };
  tenants: { id: string; name: string; isOwner: boolean }[];
}
interface Context {
  isOwner: boolean;
  activeBranchId: string | null;
  permissions: string[];
  branches: { id: string; code: string; name: string }[];
  roles: { code: string; name: string }[];
}
interface Member {
  id: string;
  fullName: string;
  email: string;
  status: string;
  isOwner: boolean;
  assignments: { branch: string; role: string }[];
}

const select = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2';

export default function Workspace() {
  const { t, error } = useT();
  const router = useRouter();
  const [me, setMe] = useState<Me>();
  const [tenant, setTenant] = useState('');
  const [branch, setBranch] = useState('');
  const [context, setContext] = useState<Context>();
  const [staff, setStaff] = useState<Member[]>();
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState<Key | ''>('');
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    api<Me>('/me').then(
      (data) => {
        setMe(data);
        setTenant((current) => current || data.tenants[0]?.id || '');
      },
      () => router.replace('/login'),
    );
  }, [router, version]);

  useEffect(() => {
    if (!tenant) return;
    let stale = false;
    const scope = { tenant, branch: branch || undefined };
    (async () => {
      const next = await api<Context>('/context', scope);
      const manages = next.isOwner || next.permissions.includes('staff.manage');
      const members = manages ? await api<Member[]>('/staff', scope) : undefined;
      if (stale) return;
      setContext(next);
      setStaff(members);
      setProblem('');
    })().catch((e) => {
      if (stale) return;
      setContext(undefined);
      setStaff(undefined);
      setProblem(codeOf(e));
    });
    return () => {
      stale = true;
    };
  }, [tenant, branch, version]);

  async function act(path: string, method: string, body: unknown, done?: Key) {
    setProblem('');
    setNotice('');
    try {
      await api(path, { method, body, tenant, branch: branch || undefined });
      setNotice(done ?? '');
      reload();
      return true;
    } catch (e) {
      setProblem(codeOf(e));
      return false;
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>, path: string, done?: Key) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await act(path, 'POST', Object.fromEntries(new FormData(form)), done)) form.reset();
  }

  async function signOut() {
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    router.replace('/login');
  }

  if (!me) return <Shell>{t('loading')}</Shell>;
  const mfaNeeded = problem === 'MFA_SETUP_REQUIRED';

  return (
    <Shell wide actions={<Button quiet onClick={signOut}>{t('signOut')}</Button>}>
      <p className="mb-4 text-muted">{me.user.fullName}</p>
      {me.tenants.length === 0 && <Card>{t('noAccess')}</Card>}

      {me.tenants.length > 0 && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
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
                {!context.isOwner && !context.activeBranchId && !branch && <option value="">{t('chooseBranch')}</option>}
                {context.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      {!me.user.mfaEnabled && <TwoStep onDone={reload} />}
      <Alert>{problem && !mfaNeeded && error(problem)}</Alert>
      {notice && <p className="my-3 text-sm text-success">{t(notice)}</p>}

      {context?.isOwner && (
        <Card title={t('branches')}>
          <ul className="mb-3 text-sm">
            {context.branches.map((b) => <li key={b.id}>{b.code} · {b.name}</li>)}
          </ul>
          <form onSubmit={(e) => submit(e, '/branches')} className="grid items-end gap-x-3 sm:grid-cols-3">
            <Field label={t('branchCode')} name="code" required maxLength={12} />
            <Field label={t('name')} name="name" required minLength={2} />
            <div className="mb-3"><Button>{t('addBranch')}</Button></div>
          </form>
        </Card>
      )}

      {context && staff && (
        <Card title={t('staff')}>
          <div className="mb-4 overflow-x-auto">
          <table className="w-full whitespace-nowrap text-left text-sm">
            <thead className="text-muted">
              <tr><th className="py-2 pr-3">{t('name')}</th><th className="pr-3">{t('role')}</th><th className="pr-3">{t('statusCol')}</th><th /></tr>
            </thead>
            <tbody>
              {staff.map((m) => (
                <tr key={m.id} className="border-t border-slate-100">
                  <td className="py-2 pr-3">{m.fullName}<span className="block text-muted">{m.email}</span></td>
                  <td className="pr-3">{m.isOwner ? t('owner') : m.assignments.map((a) => `${t(`role_${a.role}` as Key)} (${a.branch})`).join(', ')}</td>
                  <td className="pr-3">{t(`st_${m.status}` as Key)}</td>
                  <td>
                    {!m.isOwner && (
                      <Button quiet onClick={() => {
                        const suspend = m.status !== 'suspended';
                        if (suspend && !confirm(t('confirmSuspend'))) return;
                        void act(`/staff/${m.id}/status`, 'PUT', { status: suspend ? 'suspended' : 'active' });
                      }}>
                        {m.status === 'suspended' ? t('reactivate') : t('suspend')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <form onSubmit={(e) => submit(e, '/staff', 'invited')} className="grid gap-x-3 sm:grid-cols-2">
            <Field label={t('name')} name="fullName" required minLength={2} />
            <Field label={t('email')} name="email" type="email" required />
            <label className="mb-3 text-sm">
              <span className="mb-1 block text-muted">{t('branch')}</span>
              <select name="branchId" className={select} defaultValue={context.activeBranchId ?? context.branches[0]?.id}>
                {context.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label className="mb-3 text-sm">
              <span className="mb-1 block text-muted">{t('role')}</span>
              <select name="role" className={select} defaultValue="reception">
                {context.roles.map((r) => <option key={r.code} value={r.code}>{t(`role_${r.code}` as Key)}</option>)}
              </select>
            </label>
            <div><Button>{t('invite')}</Button></div>
          </form>
        </Card>
      )}
    </Shell>
  );
}

function TwoStep({ onDone }: { onDone: () => void }) {
  const { t, error } = useT();
  const [secret, setSecret] = useState('');
  const [codes, setCodes] = useState<string[]>();
  const [problem, setProblem] = useState('');

  async function start() {
    try {
      setSecret((await api<{ secret: string }>('/auth/mfa/setup', { method: 'POST', body: {} })).secret);
      setProblem('');
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  async function confirmCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const code = new FormData(event.currentTarget).get('code');
      setCodes((await api<{ recoveryCodes: string[] }>('/auth/mfa/enable', { method: 'POST', body: { code } })).recoveryCodes);
      setProblem('');
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  return (
    <Card title={t('mfaTitle')}>
      {codes ? (
        <>
          <p className="mb-2 text-sm">{t('recovery')}</p>
          <ul className="mb-3 grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
          <Button onClick={onDone}>{t('done')}</Button>
        </>
      ) : secret ? (
        <form onSubmit={confirmCode}>
          <p className="mb-2 text-sm">{t('mfaHelp')}</p>
          <p className="mb-3 break-all font-mono">{secret}</p>
          <Field label={t('code')} name="code" inputMode="numeric" pattern="[0-9]{6}" required autoComplete="one-time-code" />
          <Button>{t('mfaConfirm')}</Button>
        </form>
      ) : (
        <Button onClick={start}>{t('mfaStart')}</Button>
      )}
      <Alert>{problem && error(problem)}</Alert>
    </Card>
  );
}
