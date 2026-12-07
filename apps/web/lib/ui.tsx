'use client';
import type { ComponentProps, ReactNode } from 'react';
import { useT } from './i18n';

export function Field({ label, ...props }: { label: string } & ComponentProps<'input'>) {
  return (
    <label className="mb-3 block text-sm">
      <span className="mb-1 block text-muted">{label}</span>
      <input {...props} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2" />
    </label>
  );
}

export function Button({ quiet, ...props }: { quiet?: boolean } & ComponentProps<'button'>) {
  const look = quiet ? 'border-primary bg-white text-primary' : 'border-primary bg-primary text-white';
  return <button {...props} className={`rounded-lg border px-4 py-2 text-sm disabled:opacity-50 ${look}`} />;
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-4 overflow-x-auto rounded-xl border border-slate-200 bg-white p-4">
      {title && <h2 className="mb-3 font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="my-3 text-sm text-danger">{children}</p> : null;
}

export function Shell({ children, wide, actions }: { children: ReactNode; wide?: boolean; actions?: ReactNode }) {
  const { lang, t, toggle } = useT();
  return (
    <main lang={lang} className={`mx-auto px-4 py-8 ${wide ? 'max-w-3xl' : 'max-w-sm'}`}>
      <div className="mb-6 flex items-center justify-between gap-2 print:hidden">
        <h1 className="text-2xl font-bold text-primary">{t('title')}</h1>
        <div className="flex gap-2">
          <Button quiet type="button" onClick={toggle}>{t('switchTo')}</Button>
          {actions}
        </div>
      </div>
      {children}
    </main>
  );
}
