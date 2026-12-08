'use client';
import { Banknote, Printer, ScanBarcode } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { codeOf } from '../../../../lib/api';
import { type Key, useT } from '../../../../lib/i18n';
import { Labels } from '../../../../lib/labels';
import { Alert, Button, Card, Field } from '../../../../lib/ui';
import { select, useWorkspace } from '../../../../lib/workspace';

interface Invoice {
  number: string;
  status: string;
  createdAt: string;
  organization: string;
  branch: { name: string; address: string | null; phone: string | null };
  patient: { number: string; name: string; phone: string | null };
  orderNumber: string | null;
  referrer: string | null;
  samples: { barcode: string; specimen: string }[];
  items: { description: string; total: string }[];
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
  paid: string;
  due: string;
  voidReason: string | null;
  payments: { id: string; method: string; amount: string; reference: string | null; receivedAt: string; refunds: { id: string; amount: string; reason: string }[] }[];
}

const METHODS = ['cash', 'mfs', 'card', 'bank', 'other'];

export default function Receipt() {
  const { id } = useParams<{ id: string }>();
  const { lang, t, error } = useT();
  const { call, can } = useWorkspace();
  const [invoice, setInvoice] = useState<Invoice>();
  const [version, setVersion] = useState(0);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [labels, setLabels] = useState(false);
  // Renewed only after a payment is stored, so a retry repeats the same payment.
  const [key, setKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    call<Invoice>(`/invoices/${id}`).then(setInvoice, (e) => setProblem(codeOf(e)));
  }, [id, version]);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (e) {
      setProblem(codeOf(e));
    }
    setBusy(false);
    setVersion((v) => v + 1);
  }

  function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = { ...Object.fromEntries(new FormData(form)), idempotencyKey: key };
    run(async () => {
      await call(`/invoices/${id}/payments`, { method: 'POST', body });
      setKey(crypto.randomUUID());
      form.reset();
    });
  }

  // One key per question asked, so a lost reply cannot refund twice.
  const [refundKey, setRefundKey] = useState(() => crypto.randomUUID());
  function refund(payment: Invoice['payments'][number]) {
    const amount = window.prompt(t('askRefundAmount'))?.trim();
    if (!amount) return;
    const reason = window.prompt(t('askRefundReason'))?.trim();
    if (!reason) return;
    run(async () => {
      await call(`/payments/${payment.id}/refunds`, { method: 'POST', body: { amount, reason, idempotencyKey: refundKey } });
      setRefundKey(crypto.randomUUID());
    });
  }

  function cancelBill() {
    const reason = window.prompt(t('askVoidReason'));
    if (reason) run(() => call(`/invoices/${id}/void`, { method: 'POST', body: { reason } }));
  }

  if (!invoice) return <Card>{problem ? error(problem) : t('loading')}</Card>;
  const when = (value: string) => new Date(value).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka' });
  const line = (label: Key, value: string, strong = false) => (
    <tr className={strong ? 'font-semibold' : ''}><td className="py-1">{t(label)}</td><td className="text-right">৳{value}</td></tr>
  );

  return (
    <>
      <div className="mb-3 flex gap-2 print:hidden">
        <Link href="/app/billing" className="rounded-lg border border-primary bg-white px-4 py-2 text-sm text-primary">{t('back')}</Link>
        <Button icon={<Printer size={17} />} onClick={() => window.print()}>{t('printReceipt')}</Button>
        {invoice.status === 'issued' && <Button icon={<ScanBarcode size={17} />} quiet onClick={() => setLabels(true)}>{t('printLabels')}</Button>}
        {can('refund.approve') && invoice.status === 'issued' && Number(invoice.paid) === 0 && <Button quiet disabled={busy} onClick={cancelBill}>{t('voidBill')}</Button>}
      </div>
      {labels && <Labels patient={`${invoice.patient.name} · ${invoice.patient.number}`} samples={invoice.samples} onDone={() => setLabels(false)} />}
      <div className={labels ? 'print:hidden' : ''}>
      <Card>
        <div className="text-center">
          <h2 className="text-lg font-bold">{invoice.organization}</h2>
          <p className="text-sm">{[invoice.branch.name, invoice.branch.address, invoice.branch.phone].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="my-3 flex flex-wrap justify-between gap-2 text-sm">
          <p>{invoice.patient.name}<br />{invoice.patient.number} · {invoice.patient.phone ?? '—'}{invoice.referrer && <><br />{t('referredBy')}: {invoice.referrer}</>}</p>
          <p className="text-right">{invoice.number}<br />{invoice.orderNumber}<br />{when(invoice.createdAt)}</p>
        </div>
        {invoice.status === 'void' && <p className="my-2 text-center font-bold text-danger">{t('voided')} · {invoice.voidReason}</p>}
        <table className="w-full text-sm">
          <tbody>
            {invoice.items.map((i, n) => (
              <tr key={n} className="border-t border-slate-100"><td className="py-1">{i.description}</td><td className="text-right">৳{i.total}</td></tr>
            ))}
          </tbody>
          <tbody className="border-t border-slate-300">
            {line('subtotal', invoice.subtotal)}
            {Number(invoice.discount) > 0 && line('discount', invoice.discount)}
            {Number(invoice.tax) > 0 && line('tax', invoice.tax)}
            {line('total', invoice.total, true)}
            {line('paid', invoice.paid)}
            {line('due', invoice.due, true)}
          </tbody>
        </table>
        {invoice.payments.length > 0 && (
          <ul className="mt-3 text-xs text-muted">
            {invoice.payments.map((p) => (
              <li key={p.id}>
                {when(p.receivedAt)} · {t(`pay_${p.method}` as Key)} · ৳{p.amount}{p.reference && ` · ${p.reference}`}
                {p.refunds.map((f) => <span key={f.id} className="block text-danger">{t('refunded')}: ৳{f.amount} · {f.reason}</span>)}
                {can('refund.approve') && invoice.status === 'issued' && p.refunds.reduce((sum, f) => sum + Number(f.amount), 0) < Number(p.amount) && (
                  <button type="button" disabled={busy} onClick={() => refund(p)} className="ml-2 underline print:hidden">{t('refund')}</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      </div>
      <Alert>{problem && error(problem)}</Alert>
      {can('payment.take') && invoice.status === 'issued' && Number(invoice.due) > 0 && (
        <div className="print:hidden">
          <Card title={t('takePayment')}>
            <form onSubmit={pay} className="grid items-end gap-x-3 sm:grid-cols-4">
              <Field key={invoice.due} label={t('amount')} name="amount" required inputMode="decimal" defaultValue={invoice.due} autoFocus />
              <label className="mb-3 text-sm">
                <span className="mb-1 block text-muted">{t('method')}</span>
                <select name="method" className={select}>{METHODS.map((m) => <option key={m} value={m}>{t(`pay_${m}` as Key)}</option>)}</select>
              </label>
              <Field label={t('reference')} name="reference" maxLength={200} />
              <div className="mb-3"><Button icon={<Banknote size={17} />} disabled={busy}>{t('takePayment')}</Button></div>
            </form>
          </Card>
        </div>
      )}
    </>
  );
}
