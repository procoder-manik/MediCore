'use client';
import { ChevronDown, Search } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { type Key, useT } from '../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { select, useWorkspace } from '../../../lib/workspace';

interface Log {
  events: { id: string; action: string; at: string; actor: string | null; details: Record<string, string> }[];
  next: string | null;
}

const AREAS = ['patient', 'appointment', 'encounter', 'prescription', 'payment', 'invoice', 'cash', 'sample', 'result', 'report', 'staff', 'export'] as const;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

export default function Audit() {
  const { t, lang, error } = useT();
  const { call, can } = useWorkspace();
  const allowed = can('audit.view');
  const [filter, setFilter] = useState(() => `from=${today()}&to=${today()}`);
  const [log, setLog] = useState<Log>();
  const [problem, setProblem] = useState('');

  const load = (after?: string) =>
    call<Log>(`/audit-events?${filter}${after ? `&after=${after}` : ''}`).then(
      (page) => setLog((old) => (after && old ? { events: [...old.events, ...page.events], next: page.next } : page)),
      (e) => setProblem(codeOf(e)),
    );

  useEffect(() => {
    if (!allowed) return;
    setLog(undefined);
    setProblem('');
    load();
  }, [filter, allowed]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (!values.area) delete values.area;
    setFilter(new URLSearchParams(values).toString());
  }

  if (!allowed) return <Card>{t('err_FORBIDDEN')}</Card>;

  return (
    <>
      <Card>
        <form onSubmit={search} className="grid items-end gap-x-3 sm:grid-cols-4">
          <Field label={t('fromDate')} name="from" type="date" required defaultValue={today()} />
          <Field label={t('toDate')} name="to" type="date" required defaultValue={today()} />
          <label className="mb-3 block text-sm">
            <span className="mb-1 block font-medium text-muted">{t('auditArea')}</span>
            <select name="area" className={select}>
              <option value="">{t('auditAll')}</option>
              {AREAS.map((a) => <option key={a} value={a}>{t(`area_${a}`)}</option>)}
            </select>
          </label>
          <div className="mb-3"><Button icon={<Search size={17} />}>{t('show')}</Button></div>
        </form>
      </Card>
      <Alert>{problem && error(problem)}</Alert>
      <Card>
        {!log && !problem && <p>{t('loading')}</p>}
        {log?.events.length === 0 && <p>{t('noResults')}</p>}
        {log && log.events.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead className="text-muted"><tr><th>{t('auditWhen')}</th><th>{t('auditWho')}</th><th>{t('auditWhat')}</th><th>{t('auditDetails')}</th></tr></thead>
            <tbody>
              {log.events.map((e) => (
                <tr key={e.id} className="border-t border-line align-top">
                  <td className="whitespace-nowrap">{new Date(e.at).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka' })}</td>
                  <td>{e.actor ?? '—'}</td>
                  <td>{t(`audit_${e.action.replace('.', '_')}` as Key) ?? e.action}</td>
                  <td className="text-muted">{Object.entries(e.details).map(([k, v]) => `${k}: ${v}`).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {log?.next && <Button quiet className="mt-3" icon={<ChevronDown size={17} />} onClick={() => load(log.next!)}>{t('auditMore')}</Button>}
      </Card>
    </>
  );
}
