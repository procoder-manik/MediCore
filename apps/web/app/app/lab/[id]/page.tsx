'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../../lib/api';
import { type Key, useT } from '../../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../../lib/ui';
import { select, useWorkspace } from '../../../../lib/workspace';

interface Item {
  orderNumber: string;
  test: { code: string; name: string };
  status: string;
  samplesReceived: boolean;
  patient: { number: string; name: string; sex: string | null; dateOfBirth: string | null; dobIsEstimated: boolean };
  result: string | null;
  seen: string;
  parameters: { id: string; name: string; type: string; unit: string | null; choices: string[]; range: string | null; value: string | null; flag: string }[];
  acknowledgements: { person: string; outcome: string; at: string }[];
}

export default function Result() {
  const { id } = useParams<{ id: string }>();
  const { t, error } = useT();
  const { call, context } = useWorkspace();
  const [item, setItem] = useState<Item>();
  const [version, setVersion] = useState(0);
  const [problem, setProblem] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  // The role itself, not ownership: the server refuses an owner who is not a lab approver.
  const holds = (permission: string) => context.permissions.includes(permission);

  useEffect(() => {
    call<Item>(`/lab/items/${id}`).then(setItem, (e) => setProblem(codeOf(e)));
  }, [id, version]);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setProblem('');
    try {
      await work();
      setDirty(false);
    } catch (e) {
      setProblem(codeOf(e));
    }
    setBusy(false);
    setVersion((v) => v + 1);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = [...new FormData(event.currentTarget)]
      .map(([parameterId, value]) => ({ parameterId, value: String(value).trim() }))
      .filter((v) => v.value);
    run(() => call(`/lab/items/${id}/result`, { method: 'PUT', body: { values } }));
  }

  function move(to: string) {
    const reason = to === 'draft' ? window.prompt(t('askSendBack')) : '';
    if (reason === null) return;
    if (to === 'approved' && !window.confirm(t('confirmApprove'))) return;
    run(() => call(`/lab/items/${id}/result/status`, { method: 'POST', body: { to, reason, seen: item!.seen } }));
  }

  function amend() {
    const reason = window.prompt(t('askAmendReason'));
    if (reason) run(() => call(`/lab/items/${id}/amend`, { method: 'POST', body: { reason } }));
  }

  function acknowledge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    run(() => call(`/lab/items/${id}/critical-ack`, { method: 'POST', body }));
  }

  if (!item) return <Card>{problem ? error(problem) : t('loading')}</Card>;
  const editable = holds('result.enter') && item.samplesReceived && item.status !== 'cancelled' && (!item.result || item.result === 'draft');
  const critical = item.parameters.some((p) => p.flag === 'critical');
  const hasValues = item.parameters.some((p) => p.value !== null);
  const flag = (value: string) =>
    value !== 'none' && value !== 'normal' ? <strong className="text-danger">{t(`flag_${value}` as Key)}</strong> : value === 'normal' ? t('flag_normal') : '';

  return (
    <>
      <div className="mb-3"><Link href="/app/lab" className="text-sm text-primary underline">{t('back')}</Link></div>
      <Card title={`${item.test.code} · ${item.test.name}`}>
        {/* Patient identity stays in view while values are typed or approved. */}
        <p className="mb-3 text-sm font-semibold">
          {item.patient.name} · {item.patient.number} · {t(`sex_${item.patient.sex ?? 'unknown'}` as Key)} · {item.patient.dateOfBirth ?? '—'}
          {item.patient.dobIsEstimated && ` (${t('estimated')})`} · {item.orderNumber}
        </p>
        <p className="mb-3 text-sm text-muted">{t(item.result ? (`rs_${item.result}` as Key) : 'rs_none')}{!item.samplesReceived && ` · ${t('err_SAMPLE_NOT_RECEIVED')}`}</p>
        {item.parameters.length === 0 && <p className="text-sm text-danger">{t('noParameters')}</p>}
        <form key={`${version}:${item.seen}`} onSubmit={save} onChange={() => setDirty(true)}>
          <table className="mb-3 w-full text-left text-sm">
            <thead className="text-muted">
              <tr><th className="py-2 pr-3">{t('parameter')}</th><th className="pr-3">{t('value')}</th><th className="pr-3">{t('unit')}</th><th className="pr-3">{t('refRange')}</th><th /></tr>
            </thead>
            <tbody>
              {item.parameters.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="py-2 pr-3">{p.name}</td>
                  <td className="pr-3">
                    {!editable ? (p.value ?? '—') : p.type === 'choice' ? (
                      <select name={p.id} aria-label={p.name} className={select} defaultValue={p.value ?? ''}>
                        <option value="" />
                        {p.choices.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    ) : (
                      <input name={p.id} aria-label={p.name} defaultValue={p.value ?? ''} inputMode={p.type === 'numeric' ? 'decimal' : 'text'}
                        autoComplete="off" className="w-32 rounded-lg border border-slate-300 bg-white px-3 py-1" />
                    )}
                  </td>
                  <td className="pr-3">{p.unit}</td>
                  <td className="pr-3">{p.range ?? '—'}</td>
                  <td>{flag(p.flag)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {editable && item.parameters.length > 0 && <Button disabled={busy}>{t('saveValues')}</Button>}
        </form>
        <Alert>{problem && error(problem)}</Alert>
        {item.result === 'approved' && holds('result.approve') && (
          <div className="mt-3"><Button quiet disabled={busy} onClick={amend}>{t('amend')}</Button></div>
        )}
        {/* Unsaved typing hides the review steps, so nobody submits values other than the ones on screen. */}
        {!dirty && hasValues && (
          <div className="mt-3 flex flex-wrap gap-2">
            {item.result === 'draft' && holds('result.enter') && <Button disabled={busy} onClick={() => move('submitted')}>{t('submitResult')}</Button>}
            {item.result === 'submitted' && holds('result.approve') && <Button disabled={busy} onClick={() => move('verified')}>{t('verify')}</Button>}
            {item.result === 'verified' && holds('result.approve') && <Button disabled={busy} onClick={() => move('approved')}>{t('approve')}</Button>}
            {(item.result === 'submitted' || item.result === 'verified') && holds('result.approve') && (
              <Button quiet disabled={busy} onClick={() => move('draft')}>{t('sendBack')}</Button>
            )}
          </div>
        )}
      </Card>
      {critical && (
        <Card title={t('criticalTitle')}>
          {item.acknowledgements.length === 0 && <p className="mb-3 text-sm text-danger">{t('criticalPending')}</p>}
          <ul className="mb-3 text-sm">
            {item.acknowledgements.map((a) => <li key={a.at}>{a.person} · {a.outcome}</li>)}
          </ul>
          {(holds('result.enter') || holds('result.approve')) && (
            <form onSubmit={acknowledge} className="grid items-end gap-x-3 sm:grid-cols-3">
              <Field label={t('notifiedPerson')} name="notifiedPerson" required maxLength={120} />
              <Field label={t('outcome')} name="outcome" required maxLength={300} />
              <div className="mb-3"><Button disabled={busy}>{t('record')}</Button></div>
            </form>
          )}
        </Card>
      )}
    </>
  );
}
