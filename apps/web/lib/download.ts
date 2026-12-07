import { ApiError } from './api';

/** Files need the same headers as other calls, so a plain link will not do. */
export async function download(path: string, name: string, scope: { tenant?: string; branch?: string } = {}) {
  const headers: Record<string, string> = {};
  if (scope.tenant) headers['x-tenant-id'] = scope.tenant;
  if (scope.branch) headers['x-branch-id'] = scope.branch;
  const res = await fetch(`/api/v1${path}`, { headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, (body as { code?: string }).code ?? 'generic');
  }
  const url = URL.createObjectURL(await res.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: name.includes('.') ? name : `${name}.pdf` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
