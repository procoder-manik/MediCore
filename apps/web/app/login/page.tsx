'use client';
import { Info, KeyRound, Lock, LogIn, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { api, codeOf } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { Alert, AuthShell, Button, Card, Field } from '../../lib/ui';

export default function Login() {
  const { t, error } = useT();
  const router = useRouter();
  const [needCode, setNeedCode] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem('');
    try {
      await api('/auth/login', { method: 'POST', body: { login: email, password: form.get('password'), code: form.get('code') ?? undefined } });
      router.push('/app');
    } catch (e) {
      if (codeOf(e) === 'MFA_REQUIRED') setNeedCode(true);
      setProblem(codeOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    setProblem('');
    // The link goes to the address typed above.
    const input = document.querySelector<HTMLInputElement>('input[autocomplete="username"]');
    if (!input?.reportValidity()) return;
    try {
      await api('/auth/password/forgot', { method: 'POST', body: { email } });
      setSent(true);
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  return (
    <AuthShell heading={t('signIn')}>
      <Card>
        <form onSubmit={submit}>
          <Field label={t('loginId')} icon={<KeyRound size={18} />} type="text" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Field label={t('password')} icon={<Lock size={18} />} name="password" type="password" autoComplete="current-password" required />
          {needCode && <Field label={t('code')} icon={<ShieldCheck size={18} />} name="code" autoComplete="one-time-code" required autoFocus />}
          <Alert>{problem && error(problem)}</Alert>
          <Button disabled={busy} className="w-full" icon={<LogIn size={18} />}>{t('signIn')}</Button>
          <button type="button" className="mt-3 w-full cursor-pointer text-sm font-medium text-primary hover:underline" onClick={forgot}>{t('forgot')}</button>
          {sent && <p className="mt-3 text-sm text-success">{t('forgotSent')}</p>}
        </form>
      </Card>
      <section className="flex gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 text-sm">
        <Info aria-hidden size={20} className="mt-0.5 shrink-0 text-primary" />
        <div>
          <h2 className="font-bold">{t('noAccountTitle')}</h2>
          <p className="mt-1 text-muted">{t('noAccountText')}</p>
        </div>
      </section>
      {process.env.NODE_ENV !== 'production' && (
        <p className="mt-3 rounded-2xl border border-dashed border-warning/50 p-4 text-sm text-warning">{t('devSignInHint')}</p>
      )}
    </AuthShell>
  );
}
