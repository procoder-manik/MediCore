'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { api, codeOf } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { Alert, Button, Card, Field, Shell } from '../../lib/ui';

export default function SetPassword() {
  const { t, error } = useT();
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get('password');
    setProblem('');
    try {
      await api('/auth/password/set', { method: 'POST', body: { token: location.hash.slice(1), password } });
      history.replaceState(null, '', location.pathname);
      setDone(true);
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  return (
    <Shell>
      <Card>
        {done ? (
          <>
            <p className="mb-3 text-success">{t('passwordSaved')}</p>
            <Link className="text-primary underline" href="/login">{t('signIn')}</Link>
          </>
        ) : (
          <form onSubmit={submit}>
            <Field label={t('newPassword')} name="password" type="password" minLength={10} autoComplete="new-password" required />
            <Alert>{problem && error(problem)}</Alert>
            <Button>{t('savePassword')}</Button>
          </form>
        )}
      </Card>
    </Shell>
  );
}
