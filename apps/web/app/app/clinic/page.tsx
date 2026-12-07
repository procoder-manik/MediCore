'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { type Key, useT } from '../../../lib/i18n';
import { Alert, Button, Card } from '../../../lib/ui';
import { useWorkspace } from '../../../lib/workspace';

interface Visit {
  appointmentId: string;
  serial: number;
  status: string;
  reason: string | null;
  patient: string;
  patientNumber: string;
  encounterStatus: string | null;
}

/** The signed-in doctor's own patients for today. */
export default function Clinic() {
  const { t, error } = useT();
  const router = useRouter();
  const { call, context, branch } = useWorkspace();
  const [visits, setVisits] = useState<Visit[]>();
  const [problem, setProblem] = useState('');
  const [version, setVersion] = useState(0);
  // The role itself: the server refuses an owner who is not a doctor.
  const allowed = context.permissions.includes('clinical.sign');
  const hasBranch = Boolean(branch || context.activeBranchId);

  useEffect(() => {
    if (!allowed || !hasBranch) return;
    call<Visit[]>('/clinic/queue').then(setVisits, (e) => setProblem(codeOf(e)));
  }, [version, allowed, hasBranch]);

  async function act(work: () => Promise<unknown>) {
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(codeOf(e));
    }
    setVersion((v) => v + 1);
  }

  const move = (v: Visit, status: string) =>
    act(() => call(`/appointments/${v.appointmentId}/status`, { method: 'PUT', body: { status } }));
  const open = (v: Visit) =>
    act(async () => {
      const { id } = await call<{ id: string }>('/encounters', { method: 'POST', body: { appointmentId: v.appointmentId } });
      router.push(`/app/clinic/${id}`);
    });

  if (!allowed) return <Card>{t('err_FORBIDDEN')}</Card>;
  if (!hasBranch) return <Card>{t('chooseBranch')}</Card>;

  return (
    <Card title={t('myPatients')}>
      <Alert>{problem && error(problem)}</Alert>
      {!visits ? !problem && <p className="text-sm">{t('loading')}</p> : visits.length === 0 && <p className="text-sm">{t('noResults')}</p>}
      <ul className="mb-3 text-sm">
        {visits?.map((v) => (
          <li key={v.appointmentId} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 py-2">
            <span>
              {t('serial')} {v.serial} · {v.patient} · {v.patientNumber}
              <span className="block text-muted">{[t(`ap_${v.status}` as Key), v.reason, v.encounterStatus === 'signed' && t('signed')].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="flex gap-2">
              {v.status === 'checked_in' && <Button onClick={() => move(v, 'in_consultation')}>{t('callIn')}</Button>}
              {(v.status === 'in_consultation' || v.status === 'completed') && <Button onClick={() => open(v)}>{t('openConsultation')}</Button>}
              {v.status === 'in_consultation' && <Button quiet onClick={() => move(v, 'completed')}>{t('finishVisit')}</Button>}
            </span>
          </li>
        ))}
      </ul>
      <Button quiet onClick={() => setVersion((v) => v + 1)}>{t('refresh')}</Button>
    </Card>
  );
}
