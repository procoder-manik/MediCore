'use client';
import { CircleAlert, Languages, Microscope } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { useT } from './i18n';

export function Field({ label, icon, ...props }: { label: string; icon?: ReactNode } & ComponentProps<'input'>) {
  return (
    <label className="mb-3 block text-sm">
      <span className="mb-1 block font-medium text-muted">{label}</span>
      <span className="relative block">
        {icon && <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">{icon}</span>}
        <input {...props} className={`w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 ${icon ? 'pl-10' : 'pl-3'}`} />
      </span>
    </label>
  );
}

export function Button({ quiet, icon, children, className = '', ...props }: { quiet?: boolean; icon?: ReactNode } & ComponentProps<'button'>) {
  const look = quiet
    ? 'border-line bg-white text-primary-dark hover:border-primary hover:bg-primary/5'
    : 'border-transparent bg-linear-to-b from-primary to-primary-dark text-white shadow-md shadow-primary/25 hover:brightness-110';
  return (
    <button
      {...props}
      className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 ${look} ${className}`}
    >
      {icon && <span aria-hidden className="shrink-0">{icon}</span>}
      {children}
    </button>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-5 overflow-x-auto rounded-2xl border border-line bg-white p-5 shadow-sm shadow-night/5 print:shadow-none">
      {title && <h2 className="mb-4 border-b border-line pb-3 text-base font-bold">{title}</h2>}
      {children}
    </section>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="my-3 flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/5 px-3 py-2 text-sm text-danger">
      <CircleAlert aria-hidden size={18} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  ) : null;
}

export function Logo({ light }: { light?: boolean }) {
  const { t } = useT();
  return (
    <span className={`inline-flex items-center gap-2.5 text-xl font-extrabold tracking-tight ${light ? 'text-white' : 'text-night'}`}>
      <span aria-hidden className="grid size-9 place-items-center rounded-xl bg-linear-to-br from-accent to-primary-dark text-white">
        <Microscope size={20} />
      </span>
      {t('title')}
    </span>
  );
}

export function LanguageButton() {
  const { t, toggle } = useT();
  return <Button quiet type="button" icon={<Languages size={17} />} onClick={toggle}>{t('switchTo')}</Button>;
}

/** Header and a single column: the patient portal, the waiting room screen and loading. */
export function Shell({ children, actions, wide }: { children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  const { lang } = useT();
  return (
    <main lang={lang} className={`mx-auto px-4 py-6 ${wide ? 'max-w-4xl' : 'max-w-2xl'}`}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <h1><Logo /></h1>
        <div className="flex gap-2">
          <LanguageButton />
          {actions}
        </div>
      </div>
      {children}
    </main>
  );
}

/** Sign in and password pages: what the product does on one side, the form on the other. */
export function AuthShell({ heading, children }: { heading: string; children: ReactNode }) {
  const { lang, t } = useT();
  const stages = [
    ['bg-cap-blue', 'journeyDesk'],
    ['bg-cap-lavender', 'journeySample'],
    ['bg-cap-gold', 'journeyReport'],
    ['bg-cap-green', 'journeyMoney'],
  ] as const;
  return (
    <main lang={lang} className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-night p-12 text-white lg:flex">
        <Logo light />
        <div>
          <p className="mb-8 max-w-md text-3xl leading-snug font-bold">{t('subtitle')}</p>
          {/* One tube per stage of a patient's visit. */}
          <ol className="flex gap-5">
            {stages.map(([cap, label], n) => (
              <li key={label} className="w-24">
                <span aria-hidden className="mb-3 block w-9">
                  <span className={`block h-4 rounded-t-md ${cap}`} />
                  <span className="mx-1 flex h-28 flex-col justify-end overflow-hidden rounded-b-full border border-t-0 border-white/35 bg-white/5">
                    <span className={`block opacity-70 ${cap}`} style={{ height: `${35 + n * 15}%` }} />
                  </span>
                </span>
                <span className="block text-sm text-white/80">{t(label)}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="text-sm text-white/60">{t('syntheticNote')}</p>
      </aside>
      <div className="flex flex-col p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="lg:invisible"><Logo /></span>
          <LanguageButton />
        </div>
        <div className="m-auto w-full max-w-sm py-10">
          <h1 className="mb-5 text-2xl font-bold">{heading}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}
