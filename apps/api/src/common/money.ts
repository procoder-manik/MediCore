import { z } from 'zod';

/** Money crosses the API as a decimal string and is added up in whole paisa, never in floating point. */
export const amount = z.string().trim().regex(/^\d{1,9}(\.\d{1,2})?$/);

export function paisa(value: { toString(): string }): number {
  const [whole, fraction = ''] = value.toString().split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
}

export const taka = (value: number) => `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;

/** Splits a package price over its tests in proportion to their own prices; the shares add up exactly. */
export function share(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const parts = weights.map((w) => Math.floor(sum ? (total * w) / sum : total / weights.length));
  parts[parts.length - 1]! += total - parts.reduce((a, b) => a + b, 0);
  return parts;
}
