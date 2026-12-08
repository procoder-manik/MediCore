import { CircleCheck, CircleX, Languages, LogIn, Microscope } from 'lucide-react';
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
    <main lang={isEnglish ? 'en' : 'bn'} className="grid min-h-screen place-items-center bg-night px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-between gap-2 text-white">
          <h1 className="flex items-center gap-3 text-3xl font-extrabold">
            <span aria-hidden className="grid size-12 place-items-center rounded-2xl bg-linear-to-br from-accent to-primary"><Microscope size={26} /></span>
            {t.title}
          </h1>
          <Link className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-3 py-2 text-sm hover:bg-white/10" href={isEnglish ? '/' : '/?lang=en'}>
            <Languages aria-hidden size={17} />
            {t.switchTo}
          </Link>
        </div>
        <p className="mb-6 text-xl leading-relaxed text-white/85">{t.subtitle}</p>
        <Link className="mb-8 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white font-bold text-night shadow-lg transition hover:bg-canvas" href="/login">
          <LogIn aria-hidden size={19} />
          {t.signIn}
        </Link>
        <section className="rounded-2xl bg-white p-5">
          <h2 className="mb-2 font-bold">{t.status}</h2>
          <ul>
            {rows.map(([label, ok]) => (
              <li key={label} className="flex items-center justify-between border-t border-line py-2.5">
                <span>{label}</span>
                <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${ok ? 'text-success' : 'text-danger'}`}>
                  {ok ? <CircleCheck aria-hidden size={17} /> : <CircleX aria-hidden size={17} />}
                  {ok ? t.up : t.down}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
