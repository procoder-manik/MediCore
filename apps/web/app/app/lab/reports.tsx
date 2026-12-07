'use client';
import { useState } from 'react';
import { codeOf } from '../../../lib/api';
import { download } from '../../../lib/download';
import { type Key, useT } from '../../../lib/i18n';
import { Alert, Button } from '../../../lib/ui';
import { useWorkspace } from '../../../lib/workspace';

interface Report {
  id: string;
  number: string;
  version: number;
  status: string;
  reason: string | null;
  held: boolean;
  released: boolean;
}

/** Report versions of one order: publish, download, revoke, release despite a due. */
export function Reports({ orderId, ready }: { orderId: string; ready: boolean }) {
  const { lang, t, error } = useT();
  const { call, can, context, tenant, branch } = useWorkspace();
  const [reports, setReports] = useState<Report[]>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const publishes = context.permissions.includes('report.publish');

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setProblem('');
    try {
      await work();
      setReports(await call<Report[]>(`/lab/orders/${orderId}/reports`));
    } catch (e) {
      setProblem(codeOf(e));
    }
    setBusy(false);
  }

  function publish() {
    const reason = reports?.length ? window.prompt(t('askAmendReason')) : undefined;
    if (reason === null || !window.confirm(t('confirmPublish'))) return;
    run(() => call(`/lab/orders/${orderId}/reports`, { method: 'POST', body: { lang, reason } }));
  }

  function act(id: string, action: 'revoke' | 'release') {
    const reason = window.prompt(t(action === 'revoke' ? 'askRevokeReason' : 'askReleaseReason'));
    if (reason) run(() => call(`/reports/${id}/${action}`, { method: 'POST', body: { reason } }));
  }

  return (
    <div className="mt-3 border-t border-slate-200 pt-3 text-sm">
      {!reports ? (
        <Button quiet disabled={busy} onClick={() => run(async () => {})}>{t('reports')}</Button>
      ) : (
        <>
          {reports.map((r) => (
            <div key={r.id} className="mb-2 flex flex-wrap items-center gap-2">
              <span>
                {r.number} · v{r.version} · {t(`rp_${r.status}` as Key)}
                {r.reason && ` (${r.reason})`}
                {r.status === 'published' && r.held && <span className="text-danger"> · {t('heldForDue')}</span>}
              </span>
              <Button quiet onClick={() => run(() => download(`/reports/${r.id}/download`, `${r.number}-v${r.version}`, { tenant, branch }))}>{t('download')}</Button>
              {r.status === 'published' && r.held && can('report.release_override') && <Button quiet onClick={() => act(r.id, 'release')}>{t('release')}</Button>}
              {r.status === 'published' && publishes && <Button quiet onClick={() => act(r.id, 'revoke')}>{t('revoke')}</Button>}
            </div>
          ))}
          {publishes && ready && <Button disabled={busy} onClick={publish}>{busy ? t('loading') : t('publish')}</Button>}
          {!ready && <p className="text-muted">{t('err_NOT_APPROVED')}</p>}
        </>
      )}
      <Alert>{problem && error(problem)}</Alert>
    </div>
  );
}
