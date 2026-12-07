'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { useT } from '../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { useWorkspace } from '../../../lib/workspace';

interface Department {
  id: string;
  code: string;
  nameEn: string;
  nameBn: string | null;
}
interface Doctor {
  id: string;
  name: string;
  specialty: string | null;
  qualifications: string | null;
  registrationNumber: string | null;
  consultationFee: string;
  isActive: boolean;
  linked: boolean;
}

const money = (value: string, lang: string) =>
  new Intl.NumberFormat(lang === 'en' ? 'en-BD' : 'bn-BD', { style: 'currency', currency: 'BDT' }).format(Number(value));

export default function Doctors() {
  const { t, lang, error } = useT();
  const { call, can } = useWorkspace();
  const [data, setData] = useState<{ departments: Department[]; doctors: Doctor[] }>();
  const [editing, setEditing] = useState<Doctor>();
  const [problem, setProblem] = useState('');
  const [version, setVersion] = useState(0);
  const manages = can('settings.manage');

  useEffect(() => {
    Promise.all([call<Department[]>('/departments'), call<Doctor[]>('/doctors')]).then(
      ([departments, doctors]) => setData({ departments, doctors }),
      (e) => setProblem(codeOf(e)),
    );
    // The page is remounted when the organization or branch changes.
  }, [version]);

  async function submit(event: FormEvent<HTMLFormElement>, path: string, method: string, extra: object = {}) {
    event.preventDefault();
    const form = event.currentTarget;
    setProblem('');
    try {
      await call(path, { method, body: { ...Object.fromEntries(new FormData(form)), ...extra } });
      form.reset();
      setEditing(undefined);
      setVersion((v) => v + 1);
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  async function link(d: Doctor) {
    const email = window.prompt(t('askAccountEmail'));
    if (email === null) return;
    setProblem('');
    try {
      await call(`/doctors/${d.id}/account`, { method: 'PUT', body: { email: email.trim() } });
      setVersion((v) => v + 1);
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  if (!data) return <Card>{problem ? error(problem) : t('loading')}</Card>;

  return (
    <>
      <Alert>{problem && error(problem)}</Alert>
      <Card title={t('doctors')}>
        {data.doctors.length === 0 ? <p className="mb-3 text-sm">{t('noResults')}</p> : (
          <ul className="mb-3 text-sm">
            {data.doctors.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 py-2">
                <span>
                  <strong>{d.name}</strong>{d.specialty && ` · ${d.specialty}`} · {money(d.consultationFee, lang)}
                  <span className="block text-muted">{[d.qualifications, d.registrationNumber, d.isActive ? t('activeDoctor') : t('inactiveDoctor'), d.linked && t('accountLinked')].filter(Boolean).join(' · ')}</span>
                </span>
                {manages && (
                  <span className="flex gap-2">
                    <Button quiet onClick={() => link(d)}>{t('linkAccount')}</Button>
                    <Button quiet onClick={() => setEditing(d)}>{t('edit')}</Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {manages && (
          <form
            key={editing?.id ?? 'new'}
            onSubmit={(e) => {
              const active = new FormData(e.currentTarget).has('active');
              void submit(e, editing ? `/doctors/${editing.id}` : '/doctors', editing ? 'PUT' : 'POST', { isActive: editing ? active : true });
            }}
          >
            <div className="grid gap-x-3 sm:grid-cols-2">
              <Field label={t('name')} name="name" required minLength={2} maxLength={120} defaultValue={editing?.name ?? ''} />
              <Field label={t('specialty')} name="specialty" maxLength={120} defaultValue={editing?.specialty ?? ''} />
              <Field label={t('qualifications')} name="qualifications" maxLength={200} defaultValue={editing?.qualifications ?? ''} />
              <Field label={t('regNo')} name="registrationNumber" maxLength={60} defaultValue={editing?.registrationNumber ?? ''} />
              <Field label={t('fee')} name="consultationFee" required inputMode="decimal" pattern="\d{1,9}(\.\d{1,2})?" defaultValue={editing?.consultationFee ?? ''} />
            </div>
            {editing && <label className="mb-3 block text-sm"><input type="checkbox" name="active" className="mr-2" defaultChecked={editing.isActive} />{t('activeDoctor')}</label>}
            <div className="flex gap-2">
              <Button>{editing ? t('save') : t('addDoctor')}</Button>
              {editing && <Button quiet type="button" onClick={() => setEditing(undefined)}>{t('cancel')}</Button>}
            </div>
          </form>
        )}
      </Card>

      <Card title={t('departments')}>
        <ul className="mb-3 text-sm">
          {data.departments.map((d) => <li key={d.id}>{d.code} · {(lang === 'bn' && d.nameBn) || d.nameEn}</li>)}
        </ul>
        {manages && (
          <form onSubmit={(e) => submit(e, '/departments', 'POST')} className="grid items-end gap-x-3 sm:grid-cols-2">
            <Field label={t('deptCode')} name="code" required maxLength={12} />
            <Field label={t('nameEn')} name="nameEn" required minLength={2} maxLength={120} />
            <Field label={t('nameBn')} name="nameBn" maxLength={120} />
            <div className="mb-3"><Button>{t('addDepartment')}</Button></div>
          </form>
        )}
      </Card>
    </>
  );
}
