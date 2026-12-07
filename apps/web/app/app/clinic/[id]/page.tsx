'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../../lib/api';
import { type Key, useT } from '../../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../../lib/ui';
import { useWorkspace } from '../../../../lib/workspace';
import { Editor, line, type Rx, Sheet } from './prescription';

const TEXTS = ['chiefComplaint', 'history', 'examination', 'assessment', 'plan'] as const;
const VITALS = ['bloodPressure', 'pulse', 'temperature', 'weight', 'spo2'] as const;

type Encounter = Record<(typeof TEXTS)[number], string | null> & {
  status: string;
  mine: boolean;
  doctor: string;
  date: string | null;
  followUpDate: string | null;
  vitals: Record<string, string | null>;
  patient: { number: string; name: string; sex: string | null; dateOfBirth: string | null; dobIsEstimated: boolean };
  seen: string;
  addenda: { id: string; note: string; reason: string; createdAt: string }[];
  prescriptions: Rx[];
  pastVisits: { id: string; signedAt: string; doctor: string; chiefComplaint: string | null; assessment: string | null }[];
};

const area = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2';

export default function Consultation() {
  const { id } = useParams<{ id: string }>();
  const { t, lang, error } = useT();
  const { call } = useWorkspace();
  const [data, setData] = useState<Encounter>();
  const [version, setVersion] = useState(0);
  const [problem, setProblem] = useState('');
  const [dirty, setDirty] = useState({ note: false, rx: false });
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<Encounter>(`/encounters/${id}`).then(setData, (e) => setProblem(codeOf(e)));
  }, [id, version]);

  // A failed save keeps what was typed; only success reloads from the server.
  async function run(work: () => Promise<unknown>, part?: 'note' | 'rx') {
    setBusy(true);
    setProblem('');
    try {
      await work();
      if (part) setDirty((d) => ({ ...d, [part]: false }));
      setReplacing(false);
      setVersion((v) => v + 1);
    } catch (e) {
      setProblem(codeOf(e));
      if (codeOf(e) === 'RECORD_CHANGED') setVersion((v) => v + 1);
    }
    setBusy(false);
  }

  function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '');
    const body = {
      ...Object.fromEntries(TEXTS.map((k) => [k, value(k)])),
      followUpDate: value('followUpDate'),
      vitals: Object.fromEntries(VITALS.map((k) => [k, value(k)])),
    };
    void run(() => call(`/encounters/${id}`, { method: 'PUT', body }), 'note');
  }

  function addendum(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    void run(async () => {
      await call(`/encounters/${id}/addenda`, { method: 'POST', body });
      form.reset();
    });
  }

  const sign = (path: string, seen: string) => {
    if (window.confirm(t('confirmSign'))) void run(() => call(path, { method: 'POST', body: { seen } }));
  };

  if (!data) return <Card>{problem ? error(problem) : t('loading')}</Card>;
  const draft = data.mine && data.status === 'draft';
  const rxDraft = data.prescriptions.find((p) => p.status === 'draft');
  const rxSigned = data.prescriptions.find((p) => p.status === 'signed');
  const day = (value: string) => new Date(value).toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka' });

  return (
    <>
      <div className="print:hidden">
        <div className="mb-3"><Link href="/app/clinic" className="text-sm text-primary underline">{t('back')}</Link></div>
        <Card>
          {/* Patient identity stays at the top of the record. */}
          <p className="text-sm font-semibold">
            {data.patient.name} · {data.patient.number} · {t(`sex_${data.patient.sex ?? 'unknown'}` as Key)} · {data.patient.dateOfBirth ?? '—'}
            {data.patient.dobIsEstimated && ` (${t('estimated')})`}
          </p>
          <p className="text-sm text-muted">{[data.date, data.doctor, data.status === 'signed' ? t('signed') : t('draft')].filter(Boolean).join(' · ')}</p>
        </Card>
        <Alert>{problem && error(problem)}</Alert>

        <Card title={t('consultation')}>
          {draft ? (
            <form key={data.seen} onSubmit={saveNote} onChange={() => setDirty((d) => ({ ...d, note: true }))}>
              <div className="grid gap-x-3 sm:grid-cols-3">
                {VITALS.map((k) => <Field key={k} label={t(`vital_${k}`)} name={k} maxLength={20} defaultValue={data.vitals[k] ?? ''} autoComplete="off" />)}
              </div>
              {TEXTS.map((k) => (
                <label key={k} className="mb-3 block text-sm">
                  <span className="mb-1 block text-muted">{t(`note_${k}`)}</span>
                  <textarea name={k} rows={3} maxLength={k === 'chiefComplaint' ? 2000 : 4000} defaultValue={data[k] ?? ''} className={area} />
                </label>
              ))}
              <Field label={t('followUp')} name="followUpDate" type="date" defaultValue={data.followUpDate ?? ''} />
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy}>{t('saveDraft')}</Button>
                {/* Signing is offered only for what is already saved. */}
                {!dirty.note && <Button quiet type="button" disabled={busy} onClick={() => sign(`/encounters/${id}/sign`, data.seen)}>{t('sign')}</Button>}
              </div>
            </form>
          ) : (
            <div className="text-sm">
              <p className="mb-2">{VITALS.filter((k) => data.vitals[k]).map((k) => `${t(`vital_${k}`)}: ${data.vitals[k]}`).join(' · ')}</p>
              {TEXTS.filter((k) => data[k]).map((k) => (
                <p key={k} className="mb-2 whitespace-pre-wrap"><span className="text-muted">{t(`note_${k}`)}: </span>{data[k]}</p>
              ))}
              {data.followUpDate && <p>{t('followUp')}: {data.followUpDate}</p>}
            </div>
          )}
        </Card>

        {data.status === 'signed' && (
          <Card title={t('addenda')}>
            {data.addenda.map((a) => (
              <p key={a.id} className="border-t border-slate-100 py-2 text-sm whitespace-pre-wrap">
                {a.note}<span className="block text-muted">{a.reason} · {day(a.createdAt)}</span>
              </p>
            ))}
            {data.mine && (
              <form onSubmit={addendum} className="grid items-end gap-x-3 sm:grid-cols-3">
                <Field label={t('addendumNote')} name="note" required maxLength={4000} />
                <Field label={t('reason')} name="reason" required maxLength={200} />
                <div className="mb-3"><Button disabled={busy}>{t('addAddendum')}</Button></div>
              </form>
            )}
          </Card>
        )}

        {data.mine && (
          <Card title={t('prescription')}>
            {rxDraft || replacing || !rxSigned ? (
              <>
                {rxSigned && <p className="mb-2 text-sm text-danger">{t('oldRxStays')}</p>}
                <Editor key={rxDraft ? `${rxDraft.id}:${rxDraft.seen}` : 'new'} start={rxDraft ?? rxSigned} busy={busy}
                  onDirty={() => setDirty((d) => ({ ...d, rx: true }))}
                  onSave={(body) => run(() => call(`/encounters/${id}/prescription`, { method: 'PUT', body }), 'rx')} />
                {rxDraft && !dirty.rx && (
                  <div className="mt-2"><Button quiet disabled={busy} onClick={() => sign(`/prescriptions/${rxDraft.id}/sign`, rxDraft.seen)}>{t('signRx')}</Button></div>
                )}
              </>
            ) : (
              <div className="flex gap-2">
                <Button onClick={() => window.print()}>{t('print')}</Button>
                <Button quiet onClick={() => setReplacing(true)}>{t('replaceRx')}</Button>
              </div>
            )}
          </Card>
        )}

        {data.pastVisits.length > 0 && (
          <Card title={t('pastVisits')}>
            {data.pastVisits.map((h) => (
              <p key={h.id} className="border-t border-slate-100 py-2 text-sm">
                <Link href={`/app/clinic/${h.id}`} className="text-primary underline">{day(h.signedAt)} · {h.doctor}</Link>
                <span className="block text-muted">{[h.chiefComplaint, h.assessment].filter(Boolean).join(' · ')}</span>
              </p>
            ))}
          </Card>
        )}
        {data.prescriptions.filter((p) => p.status === 'superseded').map((p) => (
          <Card key={p.id} title={t('oldRx')}>{p.items.map((m, n) => <p key={n} className="text-sm text-muted">{line(m)}</p>)}</Card>
        ))}
      </div>
      {rxSigned && <Sheet rx={rxSigned} followUpDate={data.followUpDate} />}
    </>
  );
}
