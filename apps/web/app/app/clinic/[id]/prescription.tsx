'use client';
import { type FormEvent, useState } from 'react';
import { type Key, useT } from '../../../../lib/i18n';
import { Button, Card, Field } from '../../../../lib/ui';

export interface Medicine {
  medicine: string;
  strength: string | null;
  dose: string;
  route: string | null;
  frequency: string;
  duration: string;
  instructions: string | null;
}
export interface Rx {
  id: string;
  status: string;
  signedAt: string | null;
  header: Record<string, string | null> | null;
  advice: string | null;
  items: Medicine[];
  seen: string;
}

const COLUMNS = ['medicine', 'strength', 'dose', 'route', 'frequency', 'duration', 'instructions'] as const;
const NEEDED: string[] = ['medicine', 'dose', 'frequency', 'duration'];

export const line = (m: Medicine) => [m.medicine, m.strength, m.dose, m.route, m.frequency, m.duration, m.instructions].filter(Boolean).join(' · ');

/** Medicine names are typed by the doctor. Nothing is suggested or checked automatically. */
export function Editor({ start, busy, onSave, onDirty }: {
  start?: Rx;
  busy: boolean;
  onSave: (body: { advice: string; items: object[] }) => void;
  onDirty: () => void;
}) {
  const { t } = useT();
  const [rows, setRows] = useState(() => (start?.items.length ? start.items : [undefined]).map((item, key) => ({ key, item })));

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const items = rows.map((r) => Object.fromEntries(COLUMNS.map((c) => [c, String(data.get(`${r.key}.${c}`) ?? '').trim()])));
    // An untouched row is dropped; a half filled one is left for the server to refuse.
    onSave({ advice: String(data.get('advice')), items: items.filter((i) => Object.values(i).some(Boolean)) });
  }

  return (
    <form onSubmit={save} onChange={onDirty}>
      {rows.map(({ key, item }, n) => (
        <fieldset key={key} className="mb-2 border-t border-slate-100 pt-2">
          <div className="grid gap-x-3 sm:grid-cols-4">
            {COLUMNS.map((c) => (
              <Field key={c} label={t(`rx_${c}` as Key)} name={`${key}.${c}`} defaultValue={item?.[c] ?? ''}
                maxLength={c === 'medicine' || c === 'instructions' ? 200 : 60} required={n > 0 && NEEDED.includes(c)} autoComplete="off" />
            ))}
            {rows.length > 1 && (
              <div className="mb-3 self-end">
                <Button quiet type="button" onClick={() => { setRows(rows.filter((r) => r.key !== key)); onDirty(); }}>{t('remove')}</Button>
              </div>
            )}
          </div>
        </fieldset>
      ))}
      <label className="mb-3 block text-sm">
        <span className="mb-1 block text-muted">{t('advice')}</span>
        <textarea name="advice" rows={3} maxLength={2000} defaultValue={start?.advice ?? ''} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2" />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button quiet type="button" onClick={() => setRows([...rows, { key: Math.max(...rows.map((r) => r.key)) + 1, item: undefined }])}>{t('addMedicine')}</Button>
        <Button disabled={busy}>{t('saveDraft')}</Button>
      </div>
    </form>
  );
}

/** The signed prescription as it is printed; the header is what was recorded at signing. */
export function Sheet({ rx, followUpDate }: { rx: Rx; followUpDate: string | null }) {
  const { t, lang } = useT();
  const h = rx.header ?? {};
  return (
    <Card>
      <div className="text-sm">
        <p className="font-semibold">{h.doctor}</p>
        <p>{[h.specialty, h.qualifications, h.registrationNumber].filter(Boolean).join(' · ')}</p>
        <p className="my-2 border-y border-slate-200 py-2">
          {[h.patient, h.patientNumber, t(`sex_${h.sex ?? 'unknown'}` as Key), h.dateOfBirth,
            rx.signedAt && new Date(rx.signedAt).toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka' })].filter(Boolean).join(' · ')}
        </p>
        <ol className="mb-3 list-decimal pl-5">{rx.items.map((m, n) => <li key={n} className="mb-1">{line(m)}</li>)}</ol>
        {rx.advice && <p className="mb-2 whitespace-pre-wrap">{t('advice')}: {rx.advice}</p>}
        {followUpDate && <p>{t('followUp')}: {followUpDate}</p>}
      </div>
    </Card>
  );
}
