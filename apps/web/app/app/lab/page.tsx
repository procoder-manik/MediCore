'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { codeOf } from '../../../lib/api';
import { type Key, useT } from '../../../lib/i18n';
import { Labels } from '../../../lib/labels';
import { Alert, Button, Card, Field } from '../../../lib/ui';
import { useWorkspace } from '../../../lib/workspace';
import { Reports } from './reports';

interface Order {
  id: string;
  number: string;
  patient: { number: string; name: string };
  samples: { id: string; barcode: string; specimen: string; status: string; reason: string | null }[];
  items: { id: string; code: string; name: string; status: string; result: string | null }[];
}

export default function Lab() {
  const { t, error } = useT();
  const { call, can, branch, context } = useWorkspace();
  const [query, setQuery] = useState({ q: '', version: 0 });
  const [orders, setOrders] = useState<Order[]>();
  const [labels, setLabels] = useState<Order>();
  const [problem, setProblem] = useState('');
  const allowed = can('sample.process') || can('result.enter') || can('result.approve');
  const hasBranch = Boolean(branch || context.activeBranchId);

  useEffect(() => {
    if (!allowed || !hasBranch) return;
    let stale = false;
    call<Order[]>(`/lab/worklist?q=${encodeURIComponent(query.q)}`).then(
      (data) => !stale && setOrders(data),
      (e) => !stale && setProblem(codeOf(e)),
    );
    return () => {
      stale = true;
    };
  }, [query, allowed, hasBranch]);

  async function move(sampleId: string, status: string) {
    const reason = status === 'rejected' ? window.prompt(t('askRejectReason')) : '';
    if (reason === null) return;
    setProblem('');
    try {
      await call(`/lab/samples/${sampleId}/status`, { method: 'PUT', body: { status, reason } });
    } catch (e) {
      setProblem(codeOf(e));
    }
    setQuery((q) => ({ ...q, version: q.version + 1 }));
  }

  if (!allowed) return <Card>{t('err_FORBIDDEN')}</Card>;
  if (!hasBranch) return <Card>{t('chooseBranch')}</Card>;

  return (
    <>
      <div className="print:hidden">
        <Card>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = String(new FormData(e.currentTarget).get('q'));
              setQuery((old) => ({ q, version: old.version + 1 }));
            }}
            className="flex items-end gap-3"
          >
            {/* A barcode scanner types the number and presses Enter. */}
            <div className="flex-1"><Field label={t('scanBarcode')} name="q" autoFocus /></div>
            <div className="mb-3"><Button>{t('search')}</Button></div>
          </form>
          <Alert>{problem && error(problem)}</Alert>
          {!orders ? <p className="text-sm">{t('loading')}</p> : orders.length === 0 && <p className="text-sm">{t('noResults')}</p>}
        </Card>
        {orders?.map((o) => (
          <Card key={o.id} title={`${o.number} · ${o.patient.name} · ${o.patient.number}`}>
            <ul className="mb-3 text-sm">
              {o.samples.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 py-2">
                  <span>{s.barcode} · {s.specimen} · {t(`sm_${s.status}` as Key)}{s.reason && ` (${s.reason})`}</span>
                  {can('sample.process') && (
                    <span className="flex gap-2">
                      {s.status === 'pending' && <Button onClick={() => move(s.id, 'collected')}>{t('collect')}</Button>}
                      {s.status === 'collected' && <Button onClick={() => move(s.id, 'received')}>{t('receive')}</Button>}
                      {(s.status === 'collected' || s.status === 'received') && <Button quiet onClick={() => move(s.id, 'rejected')}>{t('reject')}</Button>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <ul className="mb-3 text-sm">
              {o.items.map((i) => (
                <li key={i.id} className="border-t border-slate-100 py-2">
                  <Link href={`/app/lab/${i.id}`} className="text-primary underline">{i.code} · {i.name}</Link>
                  <span className="text-muted"> · {t(i.result ? (`rs_${i.result}` as Key) : 'rs_none')}</span>
                </li>
              ))}
            </ul>
            <Button quiet onClick={() => setLabels(o)}>{t('printLabels')}</Button>
            <Reports orderId={o.id} ready={o.items.every((i) => i.status === 'completed' || i.status === 'cancelled')} />
          </Card>
        ))}
      </div>
      {labels && (
        <Labels
          patient={`${labels.patient.name} · ${labels.patient.number}`}
          samples={labels.samples.filter((s) => s.status !== 'rejected')}
          onDone={() => setLabels(undefined)}
        />
      )}
    </>
  );
}
