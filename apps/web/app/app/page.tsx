'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../lib/api';
import { type Key, useT } from '../../lib/i18n';
import { Alert, Button, Card, Field } from '../../lib/ui';
import { select, useWorkspace } from '../../lib/workspace';

interface Member {
  id: string;
  fullName: string;
  email: string;
  status: string;
  isOwner: boolean;
  assignments: { branch: string; role: string }[];
}

export default function Admin() {
  const { t, error } = useT();
  const { context, call, can, reload, tenant, branch } = useWorkspace();
  const [staff, setStaff] = useState<Member[]>();
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState<Key | ''>('');
  const [version, setVersion] = useState(0);
  const manages = can('staff.manage');

  useEffect(() => {
    if (!manages) return;
    call<Member[]>('/staff').then(setStaff, (e) => setProblem(codeOf(e)));
    // call is rebuilt every render; the workspace it uses is these two values.
  }, [tenant, branch, manages, version]);

  async function act(path: string, method: string, body: unknown, done?: Key) {
    setProblem('');
    setNotice('');
    try {
      await call(path, { method, body });
      setNotice(done ?? '');
      setVersion((v) => v + 1);
      return true;
    } catch (e) {
      setProblem(codeOf(e));
      return false;
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>, path: string, done?: Key) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await act(path, 'POST', Object.fromEntries(new FormData(form)), done)) {
      form.reset();
      if (path === '/branches') reload();
    }
  }

  return (
    <>
      <Alert>{problem && error(problem)}</Alert>
      {notice && <p className="my-3 text-sm text-success">{t(notice)}</p>}
      {!context.isOwner && !manages && <Card>{t('err_FORBIDDEN')}</Card>}

      {context.isOwner && (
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

      {staff && (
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
    </>
  );
}
