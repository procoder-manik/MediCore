'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { useT } from '../../../lib/i18n';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { useWorkspace } from '../../../lib/workspace';
import { NewOrder } from './new-order';

interface Found {
  items: { id: string; number: string; status: string; createdAt: string; total: string; due: string; patientNumber: string; patient: string }[];
  page: number;
  hasMore: boolean;
}

export default function Billing() {
  const { t, error } = useT();
  const { call, can, branch, context } = useWorkspace();
  const router = useRouter();
  const [query, setQuery] = useState({ q: '', dueOnly: false, page: 1 });
  const [found, setFound] = useState<Found>();
  const [ordering, setOrdering] = useState(false);
  const [problem, setProblem] = useState('');
  const allowed = can('order.create') || can('payment.take');
  const hasBranch = Boolean(branch || context.activeBranchId);

  useEffect(() => {
    if (!allowed || !hasBranch) return;
    let stale = false;
    call<Found>('/invoices/search', { method: 'POST', body: query }).then(
      (data) => !stale && setFound(data),
      (e) => !stale && setProblem(codeOf(e)),
    );
    return () => {
      stale = true;
    };
  }, [query, allowed, hasBranch]);

  if (!allowed) return <Card>{t('err_FORBIDDEN')}</Card>;
  if (!hasBranch) return <Card>{t('chooseBranch')}</Card>;
  if (ordering) return <NewOrder onCancel={() => setOrdering(false)} onDone={(invoiceId) => router.push(`/app/billing/${invoiceId}`)} />;

  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          setQuery({ q: String(data.get('q')), dueOnly: data.has('dueOnly'), page: 1 });
        }}
        className="flex flex-wrap items-end gap-3"
      >
        <div className="min-w-56 flex-1"><Field label={t('searchInvoice')} name="q" /></div>
        <label className="mb-5 text-sm"><input type="checkbox" name="dueOnly" className="mr-2" />{t('dueOnly')}</label>
        <div className="mb-3 flex gap-2">
          <Button>{t('search')}</Button>
          {can('order.create') && <Button quiet type="button" onClick={() => setOrdering(true)}>{t('newOrder')}</Button>}
        </div>
      </form>
      <Alert>{problem && error(problem)}</Alert>
      {!found ? <p className="text-sm">{t('loading')}</p> : found.items.length === 0 ? <p className="text-sm">{t('noResults')}</p> : (
        <table className="w-full text-left text-sm">
          <thead className="text-muted">
            <tr><th className="py-2 pr-3">{t('invoiceNo')}</th><th className="pr-3">{t('patient')}</th><th className="pr-3 text-right">{t('total')}</th><th className="text-right">{t('due')}</th></tr>
          </thead>
          <tbody>
            {found.items.map((i) => (
              <tr key={i.id} className="border-t border-slate-100">
                <td className="py-2 pr-3"><Link className="text-primary underline" href={`/app/billing/${i.id}`}>{i.number}</Link></td>
                <td className="pr-3">{i.patient} · {i.patientNumber}</td>
                <td className="pr-3 text-right">৳{i.total}</td>
                <td className={`text-right ${Number(i.due) > 0 && i.status !== 'void' ? 'text-danger' : ''}`}>{i.status === 'void' ? t('voided') : `৳${i.due}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {found && (found.page > 1 || found.hasMore) && (
        <div className="mt-3 flex gap-2">
          <Button quiet disabled={found.page === 1} onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}>{t('previous')}</Button>
          <Button quiet disabled={!found.hasMore} onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}>{t('next')}</Button>
        </div>
      )}
    </Card>
  );
}
