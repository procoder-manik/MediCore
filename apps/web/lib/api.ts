export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export async function api<T = void>(path: string, options: { method?: string; body?: unknown; tenant?: string; branch?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.tenant) headers['x-tenant-id'] = options.tenant;
  if (options.branch) headers['x-branch-id'] = options.branch;
  const res = await fetch(`/api/v1${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    throw new ApiError(res.status, 'generic');
  }
  if (!res.ok) throw new ApiError(res.status, (data as { code?: string })?.code ?? 'generic');
  return data as T;
}

export const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : 'generic');
