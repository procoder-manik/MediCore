'use client';
import { type FormEvent, useState } from 'react';
import { api, codeOf } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { Alert, Button, Card, Field } from '../../lib/ui';

export function TwoStep({ onDone }: { onDone: () => void }) {
  const { t, error } = useT();
  const [secret, setSecret] = useState('');
  const [codes, setCodes] = useState<string[]>();
  const [problem, setProblem] = useState('');

  async function start() {
    try {
      setSecret((await api<{ secret: string }>('/auth/mfa/setup', { method: 'POST', body: {} })).secret);
      setProblem('');
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  async function confirmCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const code = new FormData(event.currentTarget).get('code');
      setCodes((await api<{ recoveryCodes: string[] }>('/auth/mfa/enable', { method: 'POST', body: { code } })).recoveryCodes);
      setProblem('');
    } catch (e) {
      setProblem(codeOf(e));
    }
  }

  return (
    <Card title={t('mfaTitle')}>
      {codes ? (
        <>
          <p className="mb-2 text-sm">{t('recovery')}</p>
          <ul className="mb-3 grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
          <Button onClick={onDone}>{t('done')}</Button>
        </>
      ) : secret ? (
        <form onSubmit={confirmCode}>
          <p className="mb-2 text-sm">{t('mfaHelp')}</p>
          <p className="mb-3 break-all font-mono">{secret}</p>
          <Field label={t('code')} name="code" inputMode="numeric" pattern="[0-9]{6}" required autoComplete="one-time-code" />
          <Button>{t('mfaConfirm')}</Button>
        </form>
      ) : (
        <Button onClick={start}>{t('mfaStart')}</Button>
      )}
      <Alert>{problem && error(problem)}</Alert>
    </Card>
  );
}
