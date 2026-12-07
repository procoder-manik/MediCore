import Link from 'next/link';
import bn from '../messages/bn.json';
import en from '../messages/en.json';

type Health = { database: string; redis: string };

async function health(): Promise<{ api: boolean } & Partial<Health>> {
  try {
    const res = await fetch(`${process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3001'}/api/v1/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    const body = (await res.json()) as Health & { message?: Health };
    return { api: true, ...body };
  } catch {
    return { api: false };
  }
}

// System status. The signed-in screens are under /login and /app.
export default async function Home({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const isEnglish = (await searchParams).lang === 'en';
  const t = isEnglish ? en : bn;
  const state = await health();
  const rows = [
    [t.api, state.api],
    [t.database, state.database === 'up'],
    [t.redis, state.redis === 'up'],
  ] as const;

  return (
    <main lang={isEnglish ? 'en' : 'bn'} className="mx-auto max-w-md px-4 py-12">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-primary">{t.title}</h1>
        <Link className="rounded-lg border border-primary px-3 py-1 text-primary" href={isEnglish ? '/' : '/?lang=en'}>
          {t.switchTo}
        </Link>
      </div>
      <p className="mb-4 text-muted">{t.subtitle}</p>
      <p className="mb-6"><Link className="text-primary underline" href="/login">{t.signIn}</Link></p>
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-2 font-semibold">{t.status}</h2>
        <ul>
          {rows.map(([label, ok]) => (
            <li key={label} className="flex justify-between border-t border-slate-100 py-2">
              <span>{label}</span>
              <span className={ok ? 'text-success' : 'text-danger'}>{ok ? t.up : t.down}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
