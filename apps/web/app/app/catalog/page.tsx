'use client';
import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { type Key, useT } from '../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { select, useWorkspace } from '../../../lib/workspace';

interface Test {
  id: string;
  code: string;
  nameEn: string;
  nameBn: string | null;
  departmentId: string;
  specimen: string;
  preparation: string | null;
  turnaroundHours: number | null;
  price: string;
  branchPrice: string | null;
  isActive: boolean;
}
interface Package {
  id: string;
  code: string;
  nameEn: string;
  nameBn: string | null;
  price: string;
  testIds: string[];
  isActive: boolean;
}
interface Data {
  tests: Test[];
  packages: Package[];
  departments: { id: string; code: string; nameEn: string; nameBn: string | null }[];
  referrers: { id: string; kind: string; name: string; phone: string | null }[];
}

export default function Catalog() {
  const { lang, t, error } = useT();
  const { call, can, branch } = useWorkspace();
  const [data, setData] = useState<Data>();
  const [version, setVersion] = useState(0);
  const [test, setTest] = useState<Test | 'new'>();
  const [pack, setPack] = useState<Package | 'new'>();
  const [problem, setProblem] = useState('');
  const manage = can('catalog.manage');

  useEffect(() => {
    let stale = false;
    Promise.all([
      call<Data['tests']>('/catalog/tests'),
      call<Data['packages']>('/catalog/packages'),
      call<Data['departments']>('/departments'),
      call<Data['referrers']>('/referrers'),
    ]).then(
      ([tests, packages, departments, referrers]) => !stale && setData({ tests, packages, departments, referrers }),
      (e) => !stale && setProblem(codeOf(e)),
    );
    return () => {
      stale = true;
    };
  }, [version]);

  async function run(work: () => Promise<unknown>) {
    setProblem('');
    try {
      await work();
      setTest(undefined);
      setPack(undefined);
      setVersion((v) => v + 1);
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  const submit = (path: string, editing: { id: string } | 'new' | undefined, extra?: (data: FormData) => object) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const body = { ...Object.fromEntries(values), ...extra?.(values) };
    const record = editing === 'new' ? undefined : editing;
    run(async () => {
      await call(record ? `${path}/${record.id}` : path, { method: record ? 'PUT' : 'POST', body });
      form.reset();
    });
  };

  function setBranchPrice(row: Test) {
    const price = window.prompt(t('askBranchPrice'), row.branchPrice ?? '');
    if (price === null) return;
    run(() => call(`/catalog/tests/${row.id}/branch-price`, { method: 'PUT', body: { price: price.trim() || null } }));
  }

  if (!data) return <Card>{problem ? error(problem) : t('loading')}</Card>;
  const name = (x: { nameEn: string; nameBn: string | null }) => (lang === 'bn' && x.nameBn) || x.nameEn;
  const editingTest = test === 'new' ? undefined : test;
  const editingPack = pack === 'new' ? undefined : pack;

  return (
    <>
      <Alert>{problem && error(problem)}</Alert>
      <Card title={t('tests')}>
        <table className="w-full text-left text-sm">
          <tbody>
            {data.tests.map((x) => (
              <tr key={x.id} className={`border-t border-slate-100 ${x.isActive ? '' : 'text-muted line-through'}`}>
                <td className="py-2 pr-3">{x.code}</td>
                <td className="pr-3"><Link href={`/app/catalog/${x.id}`} className="text-primary underline">{name(x)}</Link></td>
                <td className="pr-3 text-right">
                  ৳{x.branchPrice ?? x.price}
                  {x.branchPrice && <span className="block text-xs text-muted">{t('branchPrice')} · {t('listPrice')} ৳{x.price}</span>}
                </td>
                <td className="whitespace-nowrap text-right">
                  {manage && <Button quiet onClick={() => setTest(x)}>{t('edit')}</Button>}{' '}
                  {manage && branch && <Button quiet onClick={() => setBranchPrice(x)}>{t('branchPrice')}</Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {manage && !test && <div className="mt-3"><Button quiet onClick={() => setTest('new')}>{t('newTest')}</Button></div>}
        {manage && test && (
          <form key={editingTest?.id ?? 'new'} className="mt-3" onSubmit={submit('/catalog/tests', test, (f) => ({ isActive: f.has('isActive') }))}>
            {data.departments.length === 0 && <p className="mb-2 text-sm text-danger">{t('needDepartment')}</p>}
            <div className="grid gap-x-3 sm:grid-cols-2">
              <Field label={t('itemCode')} name="code" required maxLength={16} defaultValue={editingTest?.code} autoFocus />
              <label className="mb-3 text-sm">
                <span className="mb-1 block text-muted">{t('departments')}</span>
                <select name="departmentId" required className={select} defaultValue={editingTest?.departmentId ?? ''}>
                  <option value="" disabled />
                  {data.departments.map((d) => <option key={d.id} value={d.id}>{name(d)}</option>)}
                </select>
              </label>
              <Field label={t('nameEn')} name="nameEn" required maxLength={160} defaultValue={editingTest?.nameEn} />
              <Field label={t('nameBn')} name="nameBn" maxLength={160} defaultValue={editingTest?.nameBn ?? ''} />
              <Field label={t('specimen')} name="specimen" required maxLength={60} defaultValue={editingTest?.specimen} />
              <Field label={t('listPrice')} name="price" required inputMode="decimal" defaultValue={editingTest?.price} />
              <Field label={t('preparation')} name="preparation" maxLength={300} defaultValue={editingTest?.preparation ?? ''} />
              <Field label={t('turnaround')} name="turnaroundHours" type="number" min={1} max={2000} defaultValue={editingTest?.turnaroundHours ?? ''} />
            </div>
            <label className="mb-3 block text-sm"><input type="checkbox" name="isActive" className="mr-2" defaultChecked={editingTest?.isActive ?? true} />{t('activeDoctor')}</label>
            <div className="flex gap-2">
              <Button>{t('save')}</Button>
              <Button quiet type="button" onClick={() => setTest(undefined)}>{t('cancel')}</Button>
            </div>
          </form>
        )}
      </Card>

      <Card title={t('packages')}>
        <ul className="text-sm">
          {data.packages.map((p) => (
            <li key={p.id} className={`flex items-center justify-between gap-2 border-t border-slate-100 py-2 ${p.isActive ? '' : 'text-muted line-through'}`}>
              <span>{p.code} · {name(p)} · ৳{p.price} · {p.testIds.map((id) => data.tests.find((x) => x.id === id)?.code).join(', ')}</span>
              {manage && <Button quiet onClick={() => setPack(p)}>{t('edit')}</Button>}
            </li>
          ))}
        </ul>
        {manage && !pack && <div className="mt-3"><Button quiet onClick={() => setPack('new')}>{t('newPackage')}</Button></div>}
        {manage && pack && (
          <form key={editingPack?.id ?? 'new'} className="mt-3"
            onSubmit={submit('/catalog/packages', pack, (f) => ({ testIds: f.getAll('testIds'), isActive: f.has('isActive') }))}>
            <div className="grid gap-x-3 sm:grid-cols-2">
              <Field label={t('itemCode')} name="code" required maxLength={16} defaultValue={editingPack?.code} autoFocus />
              <Field label={t('listPrice')} name="price" required inputMode="decimal" defaultValue={editingPack?.price} />
              <Field label={t('nameEn')} name="nameEn" required maxLength={160} defaultValue={editingPack?.nameEn} />
              <Field label={t('nameBn')} name="nameBn" maxLength={160} defaultValue={editingPack?.nameBn ?? ''} />
            </div>
            <fieldset className="mb-3 grid gap-1 text-sm sm:grid-cols-2">
              <legend className="mb-1 text-muted">{t('tests')}</legend>
              {data.tests.filter((x) => x.isActive).map((x) => (
                <label key={x.id}><input type="checkbox" name="testIds" value={x.id} className="mr-2" defaultChecked={editingPack?.testIds.includes(x.id)} />{name(x)}</label>
              ))}
            </fieldset>
            <label className="mb-3 block text-sm"><input type="checkbox" name="isActive" className="mr-2" defaultChecked={editingPack?.isActive ?? true} />{t('activeDoctor')}</label>
            <div className="flex gap-2">
              <Button>{t('save')}</Button>
              <Button quiet type="button" onClick={() => setPack(undefined)}>{t('cancel')}</Button>
            </div>
          </form>
        )}
      </Card>

      <Card title={t('referrers')}>
        <ul className="mb-3 text-sm">
          {data.referrers.map((r) => <li key={r.id} className="border-t border-slate-100 py-1">{r.name} · {t(`ref_${r.kind}` as Key)} · {r.phone ?? '—'}</li>)}
        </ul>
        {manage && (
          <form onSubmit={submit('/referrers', 'new')} className="grid items-end gap-x-3 sm:grid-cols-4">
            <label className="mb-3 text-sm">
              <span className="mb-1 block text-muted">{t('referrerKind')}</span>
              <select name="kind" className={select}>{['doctor', 'agent', 'organization'].map((k) => <option key={k} value={k}>{t(`ref_${k}` as Key)}</option>)}</select>
            </label>
            <Field label={t('name')} name="name" required maxLength={160} />
            <Field label={t('phone')} name="phone" maxLength={30} />
            <div className="mb-3"><Button>{t('add')}</Button></div>
          </form>
        )}
      </Card>
    </>
  );
}
