'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { useT } from '../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { select, useWorkspace } from '../../../lib/workspace';

interface Data {
  referrers: { referrer: string; earned: string; reversed: string; net: string }[];
  rules: { id: string; referrer: string; department: string | null; percent: string; effectiveFrom: string }[];
}
interface Choice {
  id: string;
  name?: string;
  nameEn?: string;
}

export function Commission({ query, onExport }: { query: string; onExport: () => void }) {
  const { t, error } = useT();
  const { call, context } = useWorkspace();
  const [data, setData] = useState<Data>();
  const [choices, setChoices] = useState<{ referrers: Choice[]; departments: Choice[] }>({ referrers: [], departments: [] });
  const [problem, setProblem] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let stale = false;
    call<Data>(`/commission?${query}`).then((d) => !stale && setData(d), (e) => !stale && setProblem(codeOf(e)));
    return () => {
      stale = true;
    };
  }, [query, version]);

  useEffect(() => {
    if (!context.isOwner) return;
    Promise.all([call<Choice[]>('/referrers'), call<Choice[]>('/departments')]).then(
      ([referrers, departments]) => setChoices({ referrers, departments }),
      (e) => setProblem(codeOf(e)),
    );
  }, []);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setProblem('');
    try {
      await call('/commission-rules', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      form.reset();
      setVersion((v) => v + 1);
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  return (
    <Card title={t('commission')}>
      <Alert>{problem && error(problem)}</Alert>
      {data && data.referrers.length === 0 && <p className="text-sm">{t('noResults')}</p>}
      {data && data.referrers.length > 0 && (
        <table className="w-full text-left text-sm">
          <thead className="text-muted"><tr><th>{t('referrer')}</th><th>{t('earned')}</th><th>{t('reversed')}</th><th>{t('fig_net')}</th></tr></thead>
          <tbody>
            {data.referrers.map((r) => (
              <tr key={r.referrer} className="border-t border-slate-100"><td className="py-1">{r.referrer}</td><td>৳{r.earned}</td><td>৳{r.reversed}</td><td>৳{r.net}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="my-3"><Button quiet onClick={onExport}>{t('exportCommission')}</Button></div>
      {data?.rules.map((r) => (
        <p key={r.id} className="text-sm text-muted">{[r.referrer, r.department ?? t('allDepartments'), `${r.percent}%`, r.effectiveFrom].join(' · ')}</p>
      ))}
      {context.isOwner && (
        <form onSubmit={add} className="mt-3 grid items-end gap-x-3 sm:grid-cols-2">
          <label className="mb-3 text-sm">
            <span className="mb-1 block text-muted">{t('referrer')}</span>
            <select name="referrerId" required className={select}>
              {choices.referrers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          <label className="mb-3 text-sm">
            <span className="mb-1 block text-muted">{t('department')}</span>
            <select name="departmentId" className={select}>
              <option value="">{t('allDepartments')}</option>
              {choices.departments.map((d) => <option key={d.id} value={d.id}>{d.nameEn}</option>)}
            </select>
          </label>
          <Field label={t('percent')} name="percent" required inputMode="decimal" />
          <Field label={t('effectiveFrom')} name="effectiveFrom" type="date" required />
          <div><Button>{t('addRate')}</Button></div>
        </form>
      )}
    </Card>
  );
}
