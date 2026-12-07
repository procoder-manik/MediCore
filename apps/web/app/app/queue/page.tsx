'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { type Key, useT } from '../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { select, useWorkspace } from '../../../lib/workspace';

interface Doctor { id: string; name: string; isActive: boolean }
interface Session { id: string; doctor: string; startsAt: string; endsAt: string; capacity: number; booked: number; status: string }
interface Appointment { id: string; serial: number; status: string; patientNumber: string; name: string }
interface Schedule { id: string; doctor: string; weekday: number; startTime: string; endTime: string; capacity: number }
interface Patient { id: string; patientNumber: string; nameBn: string | null; nameEn: string | null; phone: string | null }

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
const time = (iso: string, lang: string) =>
  new Intl.DateTimeFormat(lang === 'en' ? 'en-BD' : 'bn-BD', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const NEXT: Record<string, string[]> = { booked: ['checked_in', 'no_show', 'cancelled'], checked_in: ['in_consultation', 'cancelled'], in_consultation: ['completed'] };

export default function Queue() {
  const { t } = useT();
  const { context, branch } = useWorkspace();
  const { can } = useWorkspace();
  if (!can('patient.read')) return <Card>{t('err_FORBIDDEN')}</Card>;
  // Chambers belong to one branch.
  const active = branch ?? context.activeBranchId;
  return active ? <Board branchId={active} /> : <Card>{t('chooseBranch')}</Card>;
}

function Board({ branchId }: { branchId: string }) {
  const { t, lang, error } = useT();
  const { call, can, tenant } = useWorkspace();
  const [date, setDate] = useState(today);
  const [sessions, setSessions] = useState<Session[]>();
  const [selected, setSelected] = useState('');
  const [list, setList] = useState<Appointment[]>();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [matches, setMatches] = useState<Patient[]>();
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [version, setVersion] = useState(0);
  const manages = can('appointment.manage');
  const configures = can('settings.manage');
  const session = sessions?.find((s) => s.id === selected);

  useEffect(() => {
    let stale = false;
    const fail = (e: unknown) => !stale && setProblem(codeOf(e));
    call<Session[]>(`/doctor-sessions?date=${date}`).then((rows) => !stale && setSessions(rows), fail);
    call<Doctor[]>('/doctors').then((rows) => !stale && setDoctors(rows.filter((d) => d.isActive)), fail);
    call<Schedule[]>('/schedules').then((rows) => !stale && setSchedules(rows), fail);
    if (selected) call<Appointment[]>(`/doctor-sessions/${selected}/appointments`).then((rows) => !stale && setList(rows), fail);
    return () => {
      stale = true;
    };
    // The page is remounted when the organization or branch changes.
  }, [date, selected, version]);

  async function act(work: () => Promise<string | void>) {
    setProblem('');
    setNotice('');
    try {
      setNotice((await work()) ?? '');
    } catch (e) {
      setProblem(codeOf(e));
    }
    setVersion((v) => v + 1);
  }

  function create(event: FormEvent<HTMLFormElement>, path: string, extra: object) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = { ...Object.fromEntries(new FormData(form)), ...extra };
    void act(async () => {
      await call(path, { method: 'POST', body });
      form.reset();
    });
  }

  function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = String(new FormData(event.currentTarget).get('q')).trim();
    if (q) void act(async () => setMatches((await call<{ items: Patient[] }>('/patients/search', { method: 'POST', body: { q } })).items.slice(0, 5)));
  }

  const book = (patientId: string) =>
    act(async () => {
      const done = await call<{ serial: number }>('/appointments', { method: 'POST', body: { sessionId: selected, patientId } });
      setMatches(undefined);
      return `${t('gaveSerial')} ${done.serial}`;
    });

  /** Cancelling always needs a reason; no reason, no change. */
  function move(path: string, status: string) {
    let reason: string | undefined;
    if (status === 'cancelled') {
      reason = prompt(t('askReason'))?.trim();
      if (!reason) return;
    }
    void act(async () => {
      await call(path, { method: 'PUT', body: { status, reason } });
    });
  }

  const doctorSelect = (
    <label className="mb-3 text-sm">
      <span className="mb-1 block text-muted">{t('doctor')}</span>
      <select name="doctorId" className={select} required defaultValue="">
        <option value="" disabled />
        {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
    </label>
  );
  const timeFields = (
    <>
      <Field label={t('startTime')} name="startTime" type="time" required />
      <Field label={t('endTime')} name="endTime" type="time" required />
      <Field label={t('capacity')} name="capacity" type="number" min={1} max={500} required />
    </>
  );

  return (
    <>
      <Alert>{problem && error(problem)}</Alert>
      {notice && <p role="status" className="my-3 text-lg font-semibold text-success">{notice}</p>}

      <Card title={t('chambers')}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t('date')} type="date" value={date} onChange={(e) => { if (e.target.value) { setDate(e.target.value); setSelected(''); } }} />
          {manages && date >= today() && (
            <div className="mb-3">
              <Button quiet onClick={() => act(async () => `${t('opened')} ${(await call<{ created: number }>('/doctor-sessions/generate', { method: 'POST', body: { date } })).created}`)}>
                {t('fromSchedule')}
              </Button>
            </div>
          )}
        </div>
        {!sessions ? <p className="text-sm">{t('loading')}</p> : sessions.length === 0 ? <p className="text-sm">{t('noSessions')}</p> : (
          <ul className="text-sm">
            {sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 py-2">
                <span>
                  <strong>{s.doctor}</strong> · {time(s.startsAt, lang)}–{time(s.endsAt, lang)}
                  <span className="block text-muted">{t('booked')} {s.booked}/{s.capacity} · {t(`ses_${s.status}` as Key)}</span>
                </span>
                <Button quiet={selected !== s.id} aria-pressed={selected === s.id} onClick={() => { setSelected(s.id); setList(undefined); setMatches(undefined); }}>{t('open')}</Button>
              </li>
            ))}
          </ul>
        )}
        {manages && date >= today() && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-primary">{t('newSession')}</summary>
            <form onSubmit={(e) => create(e, '/doctor-sessions', { date })} className="mt-2 grid items-end gap-x-3 sm:grid-cols-2">
              {doctorSelect}
              {timeFields}
              <div className="mb-3"><Button>{t('add')}</Button></div>
            </form>
          </details>
        )}
      </Card>

      {session && (
        <Card title={`${session.doctor} · ${time(session.startsAt, lang)}`}>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <a className="text-sm text-primary underline" href={`/display/${tenant}/${branchId}/${session.id}`} target="_blank" rel="noreferrer">{t('displayScreen')}</a>
            {manages && session.status !== 'cancelled' && (
              <>
                <Button quiet onClick={() => move(`/doctor-sessions/${session.id}/status`, session.status === 'open' ? 'closed' : 'open')}>
                  {session.status === 'open' ? t('closeSession') : t('reopenSession')}
                </Button>
                <Button quiet onClick={() => move(`/doctor-sessions/${session.id}/status`, 'cancelled')}>{t('cancelSession')}</Button>
              </>
            )}
          </div>

          {manages && session.status === 'open' && (
            <>
              <form onSubmit={find} className="flex flex-wrap items-end gap-3">
                <div className="min-w-56 flex-1"><Field label={t('bookFor')} name="q" /></div>
                <div className="mb-3"><Button>{t('search')}</Button></div>
              </form>
              {matches && (matches.length === 0 ? <p className="mb-3 text-sm">{t('noResults')}</p> : (
                <ul className="mb-3 text-sm">
                  {matches.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                      <span>{p.patientNumber} · {p.nameBn ?? p.nameEn} · {p.phone ?? '—'}</span>
                      <Button onClick={() => book(p.id)}>{t('book')}</Button>
                    </li>
                  ))}
                </ul>
              ))}
            </>
          )}

          {!list ? <p className="text-sm">{t('loading')}</p> : list.length === 0 ? <p className="text-sm">{t('noSerials')}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left text-sm">
                <thead className="text-muted">
                  <tr><th className="py-2 pr-3">{t('serial')}</th><th className="pr-3">{t('patient')}</th><th className="pr-3">{t('statusCol')}</th><th /></tr>
                </thead>
                <tbody>
                  {list.map((a) => (
                    <tr key={a.id} className="border-t border-slate-100">
                      <td className="py-2 pr-3 text-lg font-semibold">{a.serial}</td>
                      <td className="pr-3">{a.name}<span className="block text-muted">{a.patientNumber}</span></td>
                      <td className="pr-3">{t(`ap_${a.status}` as Key)}</td>
                      <td className="space-x-2">
                        {(NEXT[a.status] ?? [])
                          .filter((s) => manages || (can('clinical.sign') && (s === 'in_consultation' || s === 'completed')))
                          .map((s) => <Button key={s} quiet onClick={() => move(`/appointments/${a.id}/status`, s)}>{t(`do_${s}` as Key)}</Button>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {configures && (
        <Card title={t('weekly')}>
          <ul className="mb-3 text-sm">
            {schedules.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 py-2">
                <span>{t(`day${s.weekday}` as Key)} · {s.doctor} · {s.startTime}–{s.endTime} · {s.capacity}</span>
                <Button quiet onClick={() => act(async () => { await call(`/schedules/${s.id}/remove`, { method: 'PUT', body: {} }); })}>{t('remove')}</Button>
              </li>
            ))}
          </ul>
          <form onSubmit={(e) => create(e, '/schedules', {})} className="grid items-end gap-x-3 sm:grid-cols-2">
            {doctorSelect}
            <label className="mb-3 text-sm">
              <span className="mb-1 block text-muted">{t('weekday')}</span>
              <select name="weekday" className={select} defaultValue="6">
                {[6, 0, 1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>{t(`day${d}` as Key)}</option>)}
              </select>
            </label>
            {timeFields}
            <div className="mb-3"><Button>{t('add')}</Button></div>
          </form>
        </Card>
      )}
    </>
  );
}
