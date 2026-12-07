'use client';
import { useEffect } from 'react';

// Code 39, only the characters our sample numbers use (S-000001). n = narrow, w = wide, bars and spaces alternating.
const CODE39: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', S: 'nnwnnnwwn', '-': 'nwnnnnwnw', '*': 'nwnnwnwnn',
};

function Barcode({ value }: { value: string }) {
  let x = 10; // quiet zone
  const bars: [number, number][] = [];
  for (const char of `*${value}*`) {
    [...(CODE39[char] ?? '')].forEach((w, i) => {
      const width = w === 'w' ? 5 : 2;
      if (i % 2 === 0) bars.push([x, width]);
      x += width;
    });
    x += 2;
  }
  return (
    <svg viewBox={`0 0 ${x + 8} 40`} width="100%" height="40" preserveAspectRatio="none" role="img" aria-label={value}>
      {bars.map(([at, width]) => <rect key={at} x={at} width={width} height="40" />)}
    </svg>
  );
}

/** Tube labels. Shown only while printing, and printed as soon as they appear. */
export function Labels({ patient, samples, onDone }: { patient: string; samples: { barcode: string; specimen: string }[]; onDone: () => void }) {
  useEffect(() => {
    window.print();
    onDone();
  }, []);
  return (
    <div className="hidden print:block">
      {samples.map((s) => (
        <div key={s.barcode} className="mb-4 w-60 break-inside-avoid text-center text-xs">
          <Barcode value={s.barcode} />
          <p>{s.barcode} · {s.specimen}</p>
          <p>{patient}</p>
        </div>
      ))}
    </div>
  );
}
