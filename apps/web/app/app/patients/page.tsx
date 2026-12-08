'use client';
import { Search, UserPlus } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { type Key, useT } from '../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { select, useWorkspace } from '../../../lib/workspace';

interface Patient {
  id: string;
  patientNumber: string;
  nameEn: string | null;
  nameBn: string | null;
  phone: string | null;
  sex: string;
  dateOfBirth: string | null;
  dobIsEstimated: boolean;
}
interface Detail extends Patient {
  email: string | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
}
interface Found {
  items: Patient[];
  page: number;
  hasMore: boolean;
}

export default function Patients() {
  const { t, error } = useT();
  const { call, can } = useWorkspace();
  const [query, setQuery] = useState({ q: '', page: 1, version: 0 });
  const [found, setFound] = useState<Found>();
  /** 'new' for the registration form, a record for editing, undefined for neither. */
  const [form, setForm] = useState<Detail | 'new'>();
  const [duplicates, setDuplicates] = useState<{ matches: Patient[]; body: Record<string, unknown> }>();
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const allowed = can('patient.read');

  useEffect(() => {
    if (!allowed) return;
    let stale = false;
    call<Found>('/patients/search', { method: 'POST', body: { q: query.q, page: query.page } }).then(
      (data) => !stale && setFound(data),
      (e) => !stale && setProblem(codeOf(e)),
    );
    return () => {
      stale = true;
    };
    // The page is remounted when the organization or branch changes.
  }, [query, allowed]);

  const show = (next: Detail | 'new' | undefined) => {
    setForm(next);
    setDuplicates(undefined);
    setProblem('');
    setNotice('');
  };

  async function open(id: string) {
    try {
      show(await call<Detail>(`/patients/${id}`));
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  async function register(body: Record<string, unknown>) {
    const result = await call<{ created: Patient | null; duplicates: Patient[] }>('/patients', { method: 'POST', body });
    if (!result.created) return setDuplicates({ matches: result.duplicates, body });
    show(undefined);
    setNotice(`${t('registered')}: ${result.created.patientNumber}`);
    setQuery((q) => ({ q: result.created!.patientNumber, page: 1, version: q.version + 1 }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body: Record<string, unknown> = Object.fromEntries(data);
    setProblem('');
    try {
      if (form === 'new') {
        await register({ ...body, consentRecords: data.has('consentRecords'), consentSms: data.has('consentSms') });
      } else if (form) {
        await call(`/patients/${form.id}`, { method: 'PUT', body });
        show(undefined);
        setNotice(t('saved'));
        setQuery((q) => ({ ...q, version: q.version + 1 }));
      }
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  async function givePortal(id: string) {
    if (!window.confirm(t('confirmPortal'))) return;
    setProblem('');
    setNotice('');
    try {
      const { sent } = await call<{ sent: boolean }>(`/patients/${id}/portal`, { method: 'POST', body: { relationship: 'self' } });
      setNotice(t(sent ? 'portalSent' : 'portalLinked'));
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  if (!allowed) return <Card>{t('err_FORBIDDEN')}</Card>;
  const name = (p: Patient) => p.nameBn || p.nameEn;
  const born = (p: Patient) => (p.dateOfBirth ? `${p.dateOfBirth}${p.dobIsEstimated ? ` (${t('estimated')})` : ''}` : '—');
  const record = form === 'new' ? undefined : form;

  return (
    <>
      <Card>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setNotice('');
            const q = String(new FormData(e.currentTarget).get('q'));
            setQuery((old) => ({ q, page: 1, version: old.version + 1 }));
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="min-w-56 flex-1"><Field label={t('searchPatient')} name="q" autoFocus /></div>
          <div className="mb-3 flex gap-2">
            <Button icon={<Search size={17} />}>{t('search')}</Button>
            {can('patient.write') && <Button icon={<UserPlus size={17} />} quiet type="button" onClick={() => show('new')}>{t('newPatient')}</Button>}
          </div>
        </form>
        {notice && <p className="mb-2 text-sm text-success">{notice}</p>}
        {!found ? <p className="text-sm">{t('loading')}</p> : found.items.length === 0 ? <p className="text-sm">{t('noResults')}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-sm">
              <thead className="text-muted">
                <tr><th className="py-2 pr-3">{t('patientNo')}</th><th className="pr-3">{t('name')}</th><th className="pr-3">{t('phone')}</th><th className="pr-3">{t('sex')}</th><th className="pr-3">{t('dob')}</th><th /></tr>
              </thead>
              <tbody>
                {found.items.map((p) => (
                  <tr key={p.id} className="border-t border-slate-100">
                    <td className="py-2 pr-3">{p.patientNumber}</td>
                    <td className="pr-3">{name(p)}</td>
                    <td className="pr-3">{p.phone ?? '—'}</td>
                    <td className="pr-3">{t(`sex_${p.sex}` as Key)}</td>
                    <td className="pr-3">{born(p)}</td>
                    <td><Button quiet onClick={() => open(p.id)}>{t('open')}</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {found && (found.page > 1 || found.hasMore) && (
          <div className="mt-3 flex gap-2">
            <Button quiet disabled={found.page === 1} onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}>{t('previous')}</Button>
            <Button quiet disabled={!found.hasMore} onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}>{t('next')}</Button>
          </div>
        )}
        {!form && <Alert>{problem && error(problem)}</Alert>}
      </Card>

      {form && (
        <Card title={record ? `${t('editPatient')} · ${record.patientNumber}` : t('newPatient')}>
          <form key={record?.id ?? 'new'} onSubmit={save} onChange={() => setDuplicates(undefined)}>
            <div className="grid gap-x-3 sm:grid-cols-2">
              <Field label={t('nameBn')} name="nameBn" maxLength={120} defaultValue={record?.nameBn ?? ''} autoFocus />
              <Field label={t('nameEn')} name="nameEn" maxLength={120} defaultValue={record?.nameEn ?? ''} />
              <Field label={t('phone')} name="phone" inputMode="tel" maxLength={30} defaultValue={record?.phone ?? ''} />
              <label className="mb-3 text-sm">
                <span className="mb-1 block text-muted">{t('sex')}</span>
                <select name="sex" className={select} required defaultValue={record?.sex ?? ''}>
                  <option value="" disabled />
                  {['female', 'male', 'other', 'unknown'].map((s) => <option key={s} value={s}>{t(`sex_${s}` as Key)}</option>)}
                </select>
              </label>
              <Field label={t('dob')} name="dateOfBirth" type="date" defaultValue={record?.dateOfBirth ?? ''} />
              {!record && <Field label={t('age')} name="ageYears" type="number" min={0} max={130} />}
              <Field label={t('email')} name="email" type="email" defaultValue={record?.email ?? ''} />
              <Field label={t('address')} name="address" maxLength={300} defaultValue={record?.address ?? ''} />
              <Field label={t('emergencyName')} name="emergencyContactName" maxLength={120} defaultValue={record?.emergencyContactName ?? ''} />
              <Field label={t('emergencyPhone')} name="emergencyContactPhone" maxLength={30} defaultValue={record?.emergencyContactPhone ?? ''} />
            </div>
            {!record && (
              <div className="mb-3 text-sm">
                <label className="block"><input type="checkbox" name="consentRecords" className="mr-2" />{t('consentRecords')}</label>
                <label className="block"><input type="checkbox" name="consentSms" className="mr-2" />{t('consentSms')}</label>
              </div>
            )}
            <Alert>{problem && error(problem)}</Alert>
            {duplicates && (
              <div role="alert" className="mb-3 rounded-lg border border-slate-300 p-3 text-sm">
                <p className="mb-2 text-warning">{t('maybeSame')}</p>
                <ul>
                  {duplicates.matches.map((p) => (
                    <li key={p.id} className="mb-1 flex flex-wrap items-center gap-2">
                      {p.patientNumber} · {name(p)} · {p.phone ?? '—'} · {born(p)}
                      <Button quiet type="button" onClick={() => open(p.id)}>{t('open')}</Button>
                    </li>
                  ))}
                </ul>
                <Button quiet type="button" onClick={() => register({ ...duplicates.body, confirmNew: true }).catch((e) => setProblem(codeOf(e)))}>
                  {t('registerAnyway')}
                </Button>
              </div>
            )}
            <div className="flex gap-2">
              {(!record || can('patient.write')) && <Button>{record ? t('save') : t('register')}</Button>}
              <Button quiet type="button" onClick={() => show(undefined)}>{t('cancel')}</Button>
              {record && can('patient.write') && <Button quiet type="button" onClick={() => givePortal(record.id)}>{t('givePortal')}</Button>}
            </div>
          </form>
        </Card>
      )}
    </>
  );
}
