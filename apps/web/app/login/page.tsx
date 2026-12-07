'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { api, codeOf } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { Alert, Button, Card, Field, Shell } from '../../lib/ui';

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
    <Shell>
      <Card>
        <form onSubmit={submit}>
          <Field label={t('loginId')} type="text" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Field label={t('password')} name="password" type="password" autoComplete="current-password" required />
          {needCode && <Field label={t('code')} name="code" autoComplete="one-time-code" required autoFocus />}
          <Alert>{problem && error(problem)}</Alert>
          <div className="flex items-center justify-between">
            <Button disabled={busy}>{t('signIn')}</Button>
            <button type="button" className="text-sm text-primary underline" onClick={forgot}>{t('forgot')}</button>
          </div>
          {sent && <p className="mt-3 text-sm text-success">{t('forgotSent')}</p>}
        </form>
      </Card>
    </Shell>
  );
}
