import { ROOM_STATE, cn } from '@/lib/utils';

const EXAMPLE: [string, string][] = [
  ['201', 'INSPECTED_READY'], ['202', 'CHECKOUT_PENDING'], ['203', 'OCCUPIED_SERVICE_REQUIRED'], ['204', 'CLEANING_IN_PROGRESS'], ['205', 'INSPECTED_READY'], ['206', 'CHECKOUT_PENDING'],
  ['207', 'OUT_OF_ORDER'], ['208', 'OCCUPIED_CLEAN'], ['209', 'CLEAN_AWAITING_INSPECTION'], ['210', 'INSPECTED_READY'], ['211', 'OCCUPIED_SERVICE_REQUIRED'], ['212', 'CHECKOUT_PENDING'],
];
const LOADS = [
  { name: 'Rosa M.', minutes: 390 },
  { name: 'Devon K.', minutes: 375 },
  { name: 'Priya S.', minutes: 485 },
];
const SHIFT = 480;

const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;

export function BoardPreview({ compact = false }: { compact?: boolean }) {
  return (
    <figure className="w-full">
      <div className="overflow-hidden rounded-xl border border-line bg-white text-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-3 py-2">
          <span className="text-xs font-semibold">Floor 2</span>
          <span className="num text-[11px] text-slate-500">10:42 AM</span>
        </div>
        <div className="grid grid-cols-4 gap-1.5 p-3 sm:grid-cols-6">
          {EXAMPLE.map(([n, s]) => (
            <div key={n} className={cn('rounded-md border px-1.5 py-1', ROOM_STATE[s].tile)}>
              <div className="num text-xs font-semibold leading-tight">{n}</div>
              <div className="truncate text-[9px] font-semibold uppercase leading-tight opacity-80">{ROOM_STATE[s].short}</div>
            </div>
          ))}
        </div>
        {!compact && (
          <div className="border-t border-line px-3 py-2.5">
            {LOADS.map(l => {
              const over = l.minutes > SHIFT;
              return (
                <div key={l.name} className="flex items-center gap-3 py-1">
                  <span className="w-16 text-xs font-medium">{l.name}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <span className={cn('block h-full rounded-full', over ? 'bg-red-500' : 'bg-slate-800')} style={{ width: `${Math.min(100, (l.minutes / SHIFT) * 100)}%` }} />
                  </span>
                  <span className={cn('num w-28 text-right text-[11px]', over ? 'font-semibold text-red-700' : 'text-slate-500')}>{over ? `over by ${l.minutes - SHIFT} min` : hm(l.minutes)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <figcaption className="mt-2 text-center text-[11px] opacity-60">Example screen with made-up rooms and names</figcaption>
    </figure>
  );
}
