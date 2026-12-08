'use client';
import { Check, Lock, LogIn } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { api, codeOf } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { Alert, AuthShell, Button, Card, Field } from '../../lib/ui';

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
    <AuthShell heading={t('savePassword')}>
      <Card>
        {done ? (
          <>
            <p className="mb-3 text-success">{t('passwordSaved')}</p>
            <Link className="inline-flex items-center gap-2 font-semibold text-primary hover:underline" href="/login"><LogIn aria-hidden size={18} />{t('signIn')}</Link>
          </>
        ) : (
          <form onSubmit={submit}>
            <Field label={t('newPassword')} icon={<Lock size={18} />} name="password" type="password" minLength={10} autoComplete="new-password" required />
            <p className="mb-3 text-sm text-muted">{t('passwordRule')}</p>
            <Alert>{problem && error(problem)}</Alert>
            <Button className="w-full" icon={<Check size={18} />}>{t('savePassword')}</Button>
          </form>
        )}
      </Card>
    </AuthShell>
  );
}
