'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { useT } from '../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { select, useWorkspace } from '../../../lib/workspace';

interface Choice {
  kind: 'test' | 'package';
  id: string;
  code: string;
  nameEn: string;
  nameBn: string | null;
  price: string;
}
interface Patient {
  id: string;
  patientNumber: string;
  nameEn: string | null;
  nameBn: string | null;
  phone: string | null;
}
type Row = Omit<Choice, 'kind' | 'price'> & { price: string; branchPrice?: string | null; isActive: boolean };

/** Keyboard first: search the patient, then type a test code and press Enter for each test. */
export function NewOrder({ onDone, onCancel }: { onDone: (invoiceId: string) => void; onCancel: () => void }) {
  const { lang, t, error } = useT();
  const { call, can } = useWorkspace();
  const [choices, setChoices] = useState<Choice[]>([]);
  const [referrers, setReferrers] = useState<{ id: string; name: string }[]>([]);
  const [patients, setPatients] = useState<Patient[]>();
  const [patient, setPatient] = useState<Patient>();
  const [chosen, setChosen] = useState<Choice[]>([]);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  // One key per form, so a double click or a retry cannot bill twice.
  const [key] = useState(() => crypto.randomUUID());

  useEffect(() => {
    Promise.all([call<Row[]>('/catalog/tests'), call<Row[]>('/catalog/packages'), call<{ id: string; name: string }[]>('/referrers')]).then(
      ([tests, packages, referred]) => {
        const as = (kind: Choice['kind']) => (x: Row): Choice => ({ kind, id: x.id, code: x.code, nameEn: x.nameEn, nameBn: x.nameBn, price: x.branchPrice ?? x.price });
        setChoices([...tests.filter((x) => x.isActive).map(as('test')), ...packages.filter((x) => x.isActive).map(as('package'))]);
        setReferrers(referred);
      },
      (e) => setProblem(codeOf(e)),
    );
  }, []);

  const name = (x: { nameEn: string | null; nameBn: string | null }) => (lang === 'bn' && x.nameBn) || x.nameEn || x.nameBn;
  const needle = typed.trim().toLowerCase();
  const matches = needle
    ? choices
        .filter((c) => !chosen.includes(c) && `${c.code} ${c.nameEn} ${c.nameBn ?? ''}`.toLowerCase().includes(needle))
        .sort((a, b) => Number(b.code.toLowerCase() === needle) - Number(a.code.toLowerCase() === needle))
        .slice(0, 8)
    : [];
  const pick = (c: Choice) => {
    setChosen((list) => [...list, c]);
    setTyped('');
  };
  // Shown for the desk's convenience; the server prices the order itself.
  const subtotal = chosen.reduce((sum, c) => sum + Math.round(Number(c.price) * 100), 0) / 100;

  async function findPatient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem('');
    try {
      const found = await call<{ items: Patient[] }>('/patients/search', { method: 'POST', body: { q: String(new FormData(event.currentTarget).get('q')), page: 1 } });
      setPatients(found.items);
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const ids = (kind: Choice['kind']) => chosen.filter((c) => c.kind === kind).map((c) => c.id);
    setBusy(true);
    setProblem('');
    try {
      const result = await call<{ invoiceId: string }>('/orders', {
        method: 'POST',
        body: { ...Object.fromEntries(data), patientId: patient!.id, testIds: ids('test'), packageIds: ids('package'), idempotencyKey: key },
      });
      onDone(result.invoiceId);
    } catch (e) {
      setProblem(codeOf(e));
      setBusy(false);
    }
  }

  return (
    <Card title={t('newOrder')}>
      {!patient ? (
        <>
          <form onSubmit={findPatient} className="flex items-end gap-3">
            <div className="flex-1"><Field label={t('searchPatient')} name="q" autoFocus /></div>
            <div className="mb-3"><Button>{t('search')}</Button></div>
          </form>
          {patients?.length === 0 && <p className="text-sm">{t('noResults')}</p>}
          <ul className="mb-3 text-sm">
            {patients?.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 border-t border-slate-100 py-2">
                <span>{p.patientNumber} · {name(p)} · {p.phone ?? '—'}</span>
                <Button quiet type="button" onClick={() => setPatient(p)}>{t('choose')}</Button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="mb-3 text-sm font-semibold">{patient.patientNumber} · {name(patient)}</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (matches[0]) pick(matches[0]);
            }}
          >
            <Field label={t('addTest')} value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" />
          </form>
          <ul className="mb-3 text-sm">
            {matches.map((c, i) => (
              <li key={c.id}>
                <button type="button" onClick={() => pick(c)} className={`w-full rounded px-2 py-1 text-left hover:bg-slate-100 ${i === 0 ? 'bg-slate-100' : ''}`}>
                  {c.code} · {name(c)} · ৳{c.price}
                </button>
              </li>
            ))}
          </ul>
          <table className="mb-3 w-full text-left text-sm">
            <tbody>
              {chosen.map((c) => (
                <tr key={c.id} className="border-t border-slate-100">
                  <td className="py-2">{c.code} · {name(c)}</td>
                  <td className="text-right">৳{c.price}</td>
                  <td className="text-right"><Button quiet type="button" onClick={() => setChosen((list) => list.filter((x) => x !== c))}>{t('remove')}</Button></td>
                </tr>
              ))}
              <tr className="border-t border-slate-300 font-semibold">
                <td className="py-2">{t('subtotal')}</td>
                <td className="text-right">৳{subtotal.toFixed(2)}</td>
                <td />
              </tr>
            </tbody>
          </table>
          <form onSubmit={submit}>
            <label className="mb-3 block text-sm">
              <span className="mb-1 block text-muted">{t('referredBy')}</span>
              <select name="referrerId" className={select}>
                <option value="">—</option>
                {referrers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            {can('discount.approve') && (
              <div className="grid gap-x-3 sm:grid-cols-2">
                <Field label={t('discount')} name="discount" inputMode="decimal" />
                <Field label={t('discountReason')} name="discountReason" maxLength={200} />
              </div>
            )}
            <Button disabled={busy || chosen.length === 0}>{t('makeBill')}</Button>
          </form>
        </>
      )}
      <Alert>{problem && error(problem)}</Alert>
      <div className="mt-3"><Button quiet type="button" onClick={onCancel}>{t('cancel')}</Button></div>
    </Card>
  );
}
