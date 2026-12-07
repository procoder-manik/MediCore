/** Choosing a reference range and flagging a value: plain comparison against what the laboratory approved. */
export interface Range {
  sex: string | null;
  ageMinDays: number;
  ageMaxDays: number;
  low: number | null;
  high: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  textRange: string | null;
  effectiveFrom: string;
}
export const ANY_AGE = 55000;

/** Without a date of birth or a recorded sex, only ranges that do not depend on it apply. */
export function pickRange<T extends Range>(ranges: T[], sex: string, ageDays: number | null, today: string): T | null {
  const fits = ranges.filter(
    (r) =>
      r.effectiveFrom <= today &&
      (r.sex === null || r.sex === sex) &&
      (ageDays === null ? r.ageMinDays === 0 && r.ageMaxDays >= ANY_AGE : ageDays >= r.ageMinDays && ageDays <= r.ageMaxDays),
  );
  // The most specific first: matching sex, then the narrowest age band, then the newest.
  fits.sort(
    (a, b) =>
      Number(b.sex !== null) - Number(a.sex !== null) ||
      a.ageMaxDays - a.ageMinDays - (b.ageMaxDays - b.ageMinDays) ||
      b.effectiveFrom.localeCompare(a.effectiveFrom),
  );
  return fits[0] ?? null;
}

export function flagFor(value: number, range: Range | null): 'none' | 'normal' | 'low' | 'high' | 'critical' {
  if (!range) return 'none';
  const { low, high, criticalLow, criticalHigh } = range;
  if ((criticalLow !== null && value < criticalLow) || (criticalHigh !== null && value > criticalHigh)) return 'critical';
  if (low !== null && value < low) return 'low';
  if (high !== null && value > high) return 'high';
  return low === null && high === null ? 'none' : 'normal';
}

export function rangeText(range: Range | null): string | null {
  if (!range) return null;
  if (range.textRange) return range.textRange;
  const { low, high } = range;
  if (low !== null && high !== null) return `${low} - ${high}`;
  if (low !== null) return `≥ ${low}`;
  return high !== null ? `≤ ${high}` : null;
}
