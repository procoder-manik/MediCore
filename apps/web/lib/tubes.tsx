const CAPS = ['bg-cap-blue', 'bg-cap-lavender', 'bg-cap-gold', 'bg-cap-green'];

/** One blood tube for each stage of a patient's visit, filling as the visit goes on. */
export function Tubes({ labels, large }: { labels: string[]; large?: boolean }) {
  return (
    <ol className={`flex ${large ? 'justify-center gap-3 sm:gap-8' : 'gap-5'}`}>
      {labels.map((label, n) => (
        <li key={label} className={`flex flex-col items-center text-center ${large ? 'w-20 sm:w-24' : 'w-24'}`}>
          <span aria-hidden className={`mb-3 block ${large ? 'w-12 sm:w-14' : 'w-9'}`}>
            <span className={`block h-5 rounded-t-lg ${CAPS[n]}`} />
            <span className={`mx-1 flex flex-col justify-end overflow-hidden rounded-b-full border-2 border-t-0 border-white/30 bg-white/5 ${large ? 'h-44' : 'h-28'}`}>
              <span className={`tube-fill block opacity-80 ${CAPS[n]}`} style={{ height: `${35 + n * 17}%`, animationDelay: `${n * 180}ms` }} />
            </span>
          </span>
          <span className="block text-sm font-medium text-white/85">{label}</span>
        </li>
      ))}
    </ol>
  );
}
