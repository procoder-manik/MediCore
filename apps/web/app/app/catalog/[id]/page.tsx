'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../../lib/api';
import { type Key, useT } from '../../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../../lib/ui';
import { select, useWorkspace } from '../../../../lib/workspace';

interface Parameter {
  id: string;
  code: string;
  name: string;
  valueType: string;
  unit: string | null;
  choices: string[];
  sortOrder: number;
  ranges: {
    sex: string | null; ageMinDays: number; ageMaxDays: number; low: string | null; high: string | null;
    criticalLow: string | null; criticalHigh: string | null; textRange: string | null; effectiveFrom: string;
  }[];
}

/** What a test measures, and the reference ranges the laboratory approves for it. */
export default function Parameters() {
  const { id } = useParams<{ id: string }>();
  const { t, error } = useT();
  const { call, can, context } = useWorkspace();
  const [rows, setRows] = useState<Parameter[]>();
  const [version, setVersion] = useState(0);
  const [ranging, setRanging] = useState<Parameter>();
  const [problem, setProblem] = useState('');
  const manage = can('catalog.manage');
  const approves = context.permissions.includes('result.approve');

  useEffect(() => {
    call<Parameter[]>(`/catalog/tests/${id}/parameters`).then(setRows, (e) => setProblem(codeOf(e)));
  }, [id, version]);

  function send(path: string, method: string, body: (data: FormData) => object) {
    return async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      setProblem('');
      try {
        await call(path, { method, body: body(new FormData(form)) });
        form.reset();
        setRanging(undefined);
        setVersion((v) => v + 1);
      } catch (e) {
        setProblem(codeOf(e));
      }
    };
  }

  if (!rows) return <Card>{problem ? error(problem) : t('loading')}</Card>;
  const choices = (data: FormData) => ({
    ...Object.fromEntries(data),
    choices: String(data.get('choices')).split(',').map((c) => c.trim()).filter(Boolean),
  });

  return (
    <>
      <div className="mb-3"><Link href="/app/catalog" className="text-sm text-primary underline">{t('back')}</Link></div>
      <Alert>{problem && error(problem)}</Alert>
      <Card title={t('parameters')}>
        <ul className="text-sm">
          {rows.map((p) => (
            <li key={p.id} className="border-t border-slate-100 py-2">
              <div className="flex items-center justify-between gap-2">
                <span>{p.code} · {p.name} · {t(`vt_${p.valueType}` as Key)}{p.unit && ` · ${p.unit}`}{p.choices.length > 0 && ` · ${p.choices.join(', ')}`}</span>
                {approves && <Button quiet onClick={() => setRanging(p)}>{t('setRange')}</Button>}
              </div>
              {p.ranges.map((r, i) => (
                <p key={i} className="text-xs text-muted">
                  {r.effectiveFrom} · {r.sex ? t(`sex_${r.sex}` as Key) : t('anySex')} · {r.ageMinDays}–{r.ageMaxDays} {t('days')} ·{' '}
                  {r.textRange ?? `${r.low ?? ''} – ${r.high ?? ''}`}
                  {(r.criticalLow || r.criticalHigh) && ` · ${t('flag_critical')}: <${r.criticalLow ?? '—'} / >${r.criticalHigh ?? '—'}`}
                </p>
              ))}
            </li>
          ))}
        </ul>
      </Card>

      {ranging && (
        <Card title={`${t('setRange')} · ${ranging.name}`}>
          <form key={ranging.id} onSubmit={send(`/catalog/parameters/${ranging.id}/range`, 'PUT', (d) => Object.fromEntries(d))}>
            <div className="grid gap-x-3 sm:grid-cols-3">
              <label className="mb-3 text-sm">
                <span className="mb-1 block text-muted">{t('sex')}</span>
                <select name="sex" className={select}>
                  <option value="">{t('anySex')}</option>
                  <option value="female">{t('sex_female')}</option>
                  <option value="male">{t('sex_male')}</option>
                </select>
              </label>
              <Field label={t('ageFrom')} name="ageMinDays" type="number" min={0} max={55000} defaultValue={0} />
              <Field label={t('ageTo')} name="ageMaxDays" type="number" min={0} max={55000} defaultValue={55000} />
              <Field label={t('low')} name="low" type="number" step="any" />
              <Field label={t('high')} name="high" type="number" step="any" />
              <Field label={t('textRange')} name="textRange" maxLength={200} />
              <Field label={t('criticalLow')} name="criticalLow" type="number" step="any" />
              <Field label={t('criticalHigh')} name="criticalHigh" type="number" step="any" />
            </div>
            <div className="flex gap-2">
              <Button>{t('save')}</Button>
              <Button quiet type="button" onClick={() => setRanging(undefined)}>{t('cancel')}</Button>
            </div>
          </form>
        </Card>
      )}

      {manage && (
        <Card title={t('addParameter')}>
          <form onSubmit={send(`/catalog/tests/${id}/parameters`, 'POST', choices)}>
            <div className="grid gap-x-3 sm:grid-cols-3">
              <Field label={t('itemCode')} name="code" required maxLength={16} />
              <Field label={t('name')} name="name" required maxLength={160} />
              <label className="mb-3 text-sm">
                <span className="mb-1 block text-muted">{t('valueType')}</span>
                <select name="valueType" className={select}>
                  {['numeric', 'text', 'choice'].map((v) => <option key={v} value={v}>{t(`vt_${v}` as Key)}</option>)}
                </select>
              </label>
              <Field label={t('unit')} name="unit" maxLength={30} />
              <Field label={t('choiceList')} name="choices" />
              <Field label={t('sortOrder')} name="sortOrder" type="number" min={0} max={999} defaultValue={rows.length + 1} />
            </div>
            <Button>{t('add')}</Button>
          </form>
        </Card>
      )}
    </>
  );
}
