'use client';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../../../../lib/api';
import { useT } from '../../../../../lib/i18n';
import { Shell } from '../../../../../lib/ui';

interface State {
  doctor: string;
  current: number | null;
  waiting: number[];
}

/** For a waiting room screen: serial numbers only, no names. */
export default function Display() {
  const { t, lang } = useT();
  const { tenant, branch, session } = useParams<{ tenant: string; branch: string; session: string }>();
  const [state, setState] = useState<State | null>();
  const digits = (n: number) => n.toLocaleString(lang === 'en' ? 'en-BD' : 'bn-BD');

  useEffect(() => {
    const load = () =>
      api<State>(`/public/queue/${tenant}/${branch}/${session}`).then(setState, (e) => {
        // A dropped connection keeps the last numbers; a missing queue clears them.
        if (e instanceof ApiError && e.status === 404) setState(null);
      });
    void load();
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, [tenant, branch, session]);

  return (
    <Shell wide>
      {state === undefined ? <p>{t('loading')}</p> : state === null ? <p className="text-center text-xl">{t('queueClosed')}</p> : (
        <div className="text-center" aria-live="polite">
          <p className="text-2xl">{state.doctor}</p>
          <p className="mt-6 text-muted">{t('nowServing')}</p>
          <p className="text-[10rem] font-bold leading-none text-primary">{state.current === null ? '—' : digits(state.current)}</p>
          <p className="mt-6 text-muted">{t('nextUp')}</p>
          <p className="text-5xl font-semibold">{state.waiting.length ? state.waiting.map(digits).join('  ·  ') : '—'}</p>
        </div>
      )}
    </Shell>
  );
}
