'use client';
import { Download, Search } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { download } from '../../../lib/download';
import { type Key, useT } from '../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { useWorkspace } from '../../../lib/workspace';
import { Commission } from './commission';

interface Dashboard {
  bills: string;
  billed: string;
  discount: string;
  voided: string;
  collected: string;
  refunded: string;
  net: string;
  cashOutsideSession: string;
  dueNow: string;
  methods: { method: string; collected: string; refunded: string }[];
  tests: { code: string; name: string; count: number }[];
  turnaround: { reports: number; hours: number | null };
  unsent: { id: string; status: string; createdAt: string }[];
}

const FIGURES = ['billed', 'discount', 'collected', 'refunded', 'net', 'dueNow', 'cashOutsideSession'] as const;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

export default function Reports() {
  const { t, lang, error } = useT();
  const { call, can, context, tenant, branch } = useWorkspace();
  const money = can('refund.approve');
  const commission = can('commission.view');
  const [range, setRange] = useState(() => ({ from: today(), to: today() }));
  const [data, setData] = useState<Dashboard>();
  const [problem, setProblem] = useState('');
  const [version, setVersion] = useState(0);
  const query = `from=${range.from}&to=${range.to}`;

  useEffect(() => {
    if (!money) return;
    let stale = false;
    setProblem('');
    call<Dashboard>(`/dashboard?${query}`).then((d) => !stale && setData(d), (e) => !stale && setProblem(codeOf(e)));
    return () => {
      stale = true;
    };
  }, [query, version, money]);

  function period(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRange(Object.fromEntries(new FormData(event.currentTarget)) as { from: string; to: string });
  }

  const save = (kind: string) =>
    download(`/exports/${kind}?${query}`, `${kind}-${range.from}-${range.to}.csv`, { tenant, branch }).catch((e) => setProblem(codeOf(e)));

  if (!money && !commission) return <Card>{t('err_FORBIDDEN')}</Card>;

  return (
    <>
      <Card>
        <form onSubmit={period} className="grid items-end gap-x-3 sm:grid-cols-3">
          <Field label={t('fromDate')} name="from" type="date" required defaultValue={range.from} />
          <Field label={t('toDate')} name="to" type="date" required defaultValue={range.to} />
          <div className="mb-3"><Button icon={<Search size={17} />}>{t('show')}</Button></div>
        </form>
        {context.isOwner && !branch && <p className="text-sm text-muted">{t('allBranches')}</p>}
      </Card>
      <Alert>{problem && error(problem)}</Alert>

      {money && data && (
        <>
          <Card title={t('summary')}>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 [&_dd]:mt-1 [&_dd]:text-xl [&_div]:rounded-xl [&_div]:bg-canvas [&_div]:p-3">
              {FIGURES.map((k) => (
                <div key={k}><dt className="text-sm text-muted">{t(`fig_${k}`)}</dt><dd className="font-semibold">৳{data[k]}</dd></div>
              ))}
              <div><dt className="text-sm text-muted">{t('fig_bills')}</dt><dd className="font-semibold">{data.bills} / {data.voided}</dd></div>
              <div>
                <dt className="text-sm text-muted">{t('fig_turnaround')}</dt>
                <dd className="font-semibold">{data.turnaround.hours ?? '—'} ({data.turnaround.reports})</dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button icon={<Download size={17} />} quiet onClick={() => save('collections')}>{t('exportCollections')}</Button>
              <Button icon={<Download size={17} />} quiet onClick={() => save('dues')}>{t('exportDues')}</Button>
            </div>
          </Card>
          {data.methods.length > 0 && (
            <Card title={t('byMethod')}>
              <table className="w-full text-left text-sm">
                <thead className="text-muted"><tr><th>{t('method')}</th><th>{t('fig_collected')}</th><th>{t('fig_refunded')}</th></tr></thead>
                <tbody>
                  {data.methods.map((m) => (
                    <tr key={m.method} className="border-t border-slate-100"><td className="py-1">{t(`pay_${m.method}` as Key)}</td><td>৳{m.collected}</td><td>৳{m.refunded}</td></tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          {data.tests.length > 0 && (
            <Card title={t('testVolume')}>
              {data.tests.map((x) => <p key={x.code} className="text-sm">{x.name} · {x.count}</p>)}
            </Card>
          )}
          {data.unsent.length > 0 && (
            <Card title={t('unsentNotices')}>
              {data.unsent.map((n) => (
                <p key={n.id} className="flex items-center justify-between border-t border-slate-100 py-2 text-sm">
                  {new Date(n.createdAt).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka' })} · {t(`notice_${n.status}` as Key)}
                  {n.status !== 'dead' && (
                    <Button quiet onClick={() => call(`/notifications/${n.id}/retry`, { method: 'POST', body: {} }).then(() => setVersion((v) => v + 1), (e) => setProblem(codeOf(e)))}>
                      {t('sendAgain')}
                    </Button>
                  )}
                </p>
              ))}
            </Card>
          )}
        </>
      )}

      {commission && <Commission query={query} onExport={() => save('commission')} />}
    </>
  );
}
