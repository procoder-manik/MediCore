'use client';
import { useSyncExternalStore } from 'react';
import bn from '../messages/bn.json';
import en from '../messages/en.json';

export type Key = keyof typeof bn;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useT() {
  const lang = useSyncExternalStore(subscribe, () => localStorage.getItem('lang') ?? 'bn', () => 'bn');
  const messages: Record<string, string> = lang === 'en' ? en : bn;
  return {
    lang,
    t: (key: Key) => messages[key]!,
    error: (code: string) => messages[`err_${code}`] ?? messages.err_generic!,
    toggle: () => {
      localStorage.setItem('lang', lang === 'en' ? 'bn' : 'en');
      listeners.forEach((fn) => fn());
    },
  };
}
