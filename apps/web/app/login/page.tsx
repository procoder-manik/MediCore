'use client';
import { KeyRound, Lock, LogIn, ShieldCheck } from 'lucide-react';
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
    </AuthShell>
  );
}
