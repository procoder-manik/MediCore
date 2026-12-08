import { CircleCheck, CircleX, FileText, FlaskConical, Languages, ListOrdered, LogIn, Microscope, ReceiptText, Stethoscope, Users } from 'lucide-react';
import Link from 'next/link';
import bn from '../messages/bn.json';
import en from '../messages/en.json';
import { Tubes } from '../lib/tubes';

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

// Colours are written in full so that Tailwind sees the classes.
const FEATURES = [
  ['feat1', Users, 'bg-cap-blue'],
  ['feat2', ListOrdered, 'bg-cap-gold'],
  ['feat3', Stethoscope, 'bg-cap-green'],
  ['feat4', ReceiptText, 'bg-cap-red'],
  ['feat5', FlaskConical, 'bg-cap-lavender'],
  ['feat6', FileText, 'bg-cap-grey'],
] as const;

export default async function Home({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const isEnglish = (await searchParams).lang === 'en';
  const t = isEnglish ? en : bn;
  const state = await health();
  const up = state.api && state.database === 'up' && state.redis === 'up';
  const signIn = (
    <Link className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-7 font-bold text-night shadow-lg transition hover:bg-canvas" href="/login">
      <LogIn aria-hidden size={19} />
      {t.signIn}
    </Link>
  );

  return (
    <main lang={isEnglish ? 'en' : 'bn'}>
      <div className="bg-night bg-radial-[at_80%_20%] from-primary-dark to-night text-white">
        <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-5">
          <span className="flex items-center gap-2.5 text-xl font-extrabold">
            <span aria-hidden className="grid size-10 place-items-center rounded-xl bg-linear-to-br from-accent to-primary"><Microscope size={22} /></span>
            {t.title}
          </span>
          <Link className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/30 px-3 text-sm hover:bg-white/10" href={isEnglish ? '/' : '/?lang=en'}>
            <Languages aria-hidden size={17} />
            {t.switchTo}
          </Link>
        </header>
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-8 pb-20 lg:grid-cols-[1.2fr_1fr] lg:pt-14">
          <div>
            <h1 className="text-4xl leading-tight font-extrabold text-balance sm:text-5xl sm:leading-tight">{t.heroTitle}</h1>
            <p className="mt-5 mb-8 max-w-xl text-lg text-white/80">{t.heroText}</p>
            {signIn}
          </div>
          <Tubes large labels={[t.journeyDesk, t.journeySample, t.journeyReport, t.journeyMoney]} />
        </div>
      </div>

      <section className="mx-auto max-w-6xl px-5 py-16">
        <h2 className="mb-8 text-2xl font-bold sm:text-3xl">{t.featuresTitle}</h2>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([key, Icon, cap]) => (
            <li key={key} className="rounded-3xl border border-line bg-white p-6 shadow-sm">
              <span aria-hidden className={`mb-4 grid size-12 place-items-center rounded-2xl text-white ${cap}`}><Icon size={24} /></span>
              <h3 className="text-lg font-bold">{t[key]}</h3>
              <p className="mt-2 text-muted">{t[`${key}d`]}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-t border-line bg-white">
        <div className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="mb-8 text-2xl font-bold sm:text-3xl">{t.accessTitle}</h2>
          <dl className="grid gap-8 sm:grid-cols-3">
            {(['access1', 'access2', 'access3'] as const).map((key) => (
              <div key={key} className="border-l-4 border-accent pl-4">
                <dt className="font-bold">{t[key]}</dt>
                <dd className="mt-1 text-muted">{t[`${key}d`]}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <footer className="bg-night text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8">
          <p className="flex items-center gap-2 text-sm">
            {up ? <CircleCheck aria-hidden size={18} className="text-accent" /> : <CircleX aria-hidden size={18} className="text-cap-red" />}
            {t.status}: {up ? t.up : t.down}
          </p>
          {signIn}
        </div>
      </footer>
    </main>
  );
}
