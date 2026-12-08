'use client';
import { Download, LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, ApiError, codeOf } from '../../lib/api';
import { line, type Medicine } from '../app/clinic/[id]/prescription';
import { download } from '../../lib/download';
import { type Key, useT } from '../../lib/i18n';
import { Alert, Button, Card, Shell } from '../../lib/ui';

interface Organization {
  tenantId: string;
  name: string;
  reports: { id: string; number: string; version: number; publishedAt: string; held: boolean; patient: string; tests: string[] }[];
  bills: { number: string; createdAt: string; total: string; due: string; patient: string }[];
  prescriptions: { id: string; signedAt: string; patient: string; doctor: string; followUpDate: string | null; advice: string | null; items: Medicine[] }[];
  appointments: { date: string; serial: number; status: string; doctor: string; patient: string }[];
}

/** What a patient sees: their own and their dependants' reports, bills and serials. Built for a phone. */
export default function Portal() {
  const { lang, t, error } = useT();
  const router = useRouter();
  const [organizations, setOrganizations] = useState<Organization[]>();
  const [problem, setProblem] = useState('');

  useEffect(() => {
    api<Organization[]>('/portal').then(setOrganizations, (e) => (e instanceof ApiError && e.status === 401 ? router.replace('/login') : setProblem(codeOf(e))));
  }, [router]);

  async function signOut() {
    await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    router.replace('/login');
  }

  const day = (value: string) => new Date(value).toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka' });

  return (
    <Shell actions={<Button quiet icon={<LogOut size={17} />} onClick={signOut}>{t('signOut')}</Button>}>
      <Alert>{problem && error(problem)}</Alert>
      {!organizations && !problem && <p>{t('loading')}</p>}
      {organizations?.length === 0 && <Card>{t('noAccess')}</Card>}
      {organizations?.map((o) => (
        <section key={o.tenantId}>
          <h2 className="mb-2 font-semibold">{o.name}</h2>
          <Card title={t('reports')}>
            {o.reports.length === 0 && <p className="text-sm">{t('noResults')}</p>}
            {o.reports.map((r) => (
              <div key={r.id} className="border-t border-slate-100 py-2 text-sm">
                <p>{r.patient} · {r.tests.join(', ')}</p>
                <p className="mb-2 text-muted">{r.number} · v{r.version} · {day(r.publishedAt)}</p>
                {r.held ? <p className="text-danger">{t('err_REPORT_HELD')}</p> : (
                  <Button icon={<Download size={17} />} onClick={() => download(`/portal/reports/${o.tenantId}/${r.id}/download`, `${r.number}-v${r.version}`).catch((e) => setProblem(codeOf(e)))}>
                    {t('download')}
                  </Button>
                )}
              </div>
            ))}
          </Card>
          <Card title={t('prescriptions')}>
            {o.prescriptions.length === 0 && <p className="text-sm">{t('noResults')}</p>}
            {o.prescriptions.map((p) => (
              <div key={p.id} className="border-t border-slate-100 py-2 text-sm">
                <p className="text-muted">{p.patient} · {p.doctor} · {day(p.signedAt)}</p>
                {p.items.map((m, n) => <p key={n}>{line(m)}</p>)}
                {p.advice && <p className="whitespace-pre-wrap">{t('advice')}: {p.advice}</p>}
                {p.followUpDate && <p>{t('followUp')}: {p.followUpDate}</p>}
              </div>
            ))}
          </Card>
          <Card title={t('bills')}>
            {o.bills.map((b) => (
              <p key={b.number} className="border-t border-slate-100 py-2 text-sm">
                {b.number} · {b.patient} · {day(b.createdAt)} · {t('total')} ৳{b.total} · {t('due')} ৳{b.due}
              </p>
            ))}
          </Card>
          <Card title={t('appointments')}>
            {o.appointments.map((a) => (
              <p key={`${a.date}-${a.doctor}-${a.serial}`} className="border-t border-slate-100 py-2 text-sm">
                {a.date} · {a.doctor} · {t('serial')} {a.serial} · {a.patient} · {t(`ap_${a.status}` as Key)}
              </p>
            ))}
          </Card>
        </section>
      ))}
    </Shell>
  );
}
