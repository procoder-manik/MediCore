'use client';
import { Lock, LockOpen } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { useT } from '../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { useWorkspace } from '../../../lib/workspace';

interface Session {
  id: string;
  cashier: string;
  mine: boolean;
  openedAt: string;
  closedAt: string | null;
  openingFloat: string;
  taken: string;
  returned: string;
  expected: string | null;
  counted: string | null;
  reason: string | null;
}

export default function Cash() {
  const { t, lang, error } = useT();
  const { call, can } = useWorkspace();
  const [sessions, setSessions] = useState<Session[]>();
  const [problem, setProblem] = useState('');
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<Session[]>('/cash-sessions').then(setSessions, (e) => setProblem(codeOf(e)));
  }, [version]);

  async function submit(event: FormEvent<HTMLFormElement>, path: string, question?: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    if (question && !window.confirm(question)) return;
    setBusy(true);
    setProblem('');
    try {
      await call(path, { method: 'POST', body });
      form.reset();
      setVersion((v) => v + 1);
    } catch (e) {
      setProblem(codeOf(e));
    }
    setBusy(false);
  }

  if (!sessions) return <Card>{problem ? error(problem) : t('loading')}</Card>;
  const when = (value: string) => new Date(value).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka' });

  return (
    <>
      <Alert>{problem && error(problem)}</Alert>
      {can('payment.take') && !sessions.some((s) => s.mine && !s.closedAt) && (
        <Card title={t('openDrawer')}>
          <form onSubmit={(e) => submit(e, '/cash-sessions')} className="grid items-end gap-x-3 sm:grid-cols-2">
            <Field label={t('openingFloat')} name="openingFloat" required inputMode="decimal" defaultValue="0" />
            <div className="mb-3"><Button icon={<LockOpen size={17} />} disabled={busy}>{t('openDrawer')}</Button></div>
          </form>
        </Card>
      )}
      {sessions.length === 0 && <Card>{t('noResults')}</Card>}
      {sessions.map((s) => (
        <Card key={s.id} title={`${s.cashier} · ${when(s.openedAt)}`}>
          <p className="text-sm">
            {t('openingFloat')}: ৳{s.openingFloat} · {t('cashTaken')}: ৳{s.taken} · {t('cashReturned')}: ৳{s.returned}
          </p>
          {s.closedAt ? (
            <p className="text-sm">
              {t('closedAt')}: {when(s.closedAt)} · {t('expectedCash')}: ৳{s.expected} · {t('countedCash')}: ৳{s.counted}
              {s.reason && <span className="block text-danger">{s.reason}</span>}
            </p>
          ) : (
            <form onSubmit={(e) => submit(e, `/cash-sessions/${s.id}/close`, t('confirmClose'))} className="mt-3 grid items-end gap-x-3 sm:grid-cols-3">
              <Field label={t('countedCash')} name="countedCash" required inputMode="decimal" />
              <Field label={t('differenceReason')} name="reason" maxLength={200} />
              <div className="mb-3"><Button icon={<Lock size={17} />} disabled={busy}>{t('closeDrawer')}</Button></div>
            </form>
          )}
        </Card>
      ))}
    </>
  );
}
