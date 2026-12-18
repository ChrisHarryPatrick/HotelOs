'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { LIVE_QUERY } from '@/lib/live';
import { cn } from '@/lib/utils';
import { ErrorBox } from '@/components/ui/states';

interface Person {
  id: string; name: string; onShift: boolean; limitMinutes: number; committedMinutes: number; doneMinutes: number; remainingMinutes: number;
  freedMinutes: number; freeMinutes: number; overMinutes: number; status: 'OK' | 'FULL' | 'OVER'; rooms: number; openStayovers: number; floors: number; floorPenaltyMinutes: number;
}

export const hm = (m: number) => `${Math.floor(Math.abs(m) / 60)}h ${String(Math.abs(m) % 60).padStart(2, '0')}m`;

// Each housekeeper's day against the productive minutes in their shift. Minutes are counted at what the guests' choices
// take, so a partial service or a Do Not Disturb frees time and a full service on a double uses more than the estimate.
export function ShiftCapacity({ propertyId, date }: { propertyId: string; date: string }) {
  const { data, isError, refetch } = useQuery({
    queryKey: ['shift-capacity', propertyId, date],
    queryFn: () => api.get(`/properties/${propertyId}/tasks/capacity?date=${date}`).then(r => r.data),
    enabled: !!propertyId,
    ...LIVE_QUERY,
  });
  if (isError) return <ErrorBox message="Shift capacity could not load." onRetry={() => refetch()} />;
  const people: Person[] = (data?.housekeepers ?? []).filter((p: Person) => p.onShift || p.rooms > 0);
  if (!data || people.length === 0) return null;
  const over = people.filter(p => p.status === 'OVER');
  const roomy = data.canTakeMore as { id: string; name: string; freeMinutes: number }[];

  return (
    <section className="card overflow-hidden" aria-label="Shift capacity">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">Shift capacity</h2>
        <p className="text-xs text-slate-500">
          {hm(data.activeMinutesPerHousekeeper)} of cleaning per housekeeper{data.restBreaks ? ' (after paid rest breaks)' : ''}. Stayovers count at what the guest chose once it is known.
        </p>
      </div>
      <ul className="divide-y divide-line">
        {people.map(p => {
          const pct = Math.min(100, Math.round((p.committedMinutes / p.limitMinutes) * 100));
          return (
            <li key={p.id} className="grid gap-x-4 gap-y-1 px-4 py-2.5 sm:grid-cols-[11rem_1fr_13rem] sm:items-center">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{p.name}</div>
                <div className="text-xs text-slate-500">{p.rooms} room{p.rooms === 1 ? '' : 's'}{p.floors > 1 ? ` · ${p.floors} floors (+${p.floorPenaltyMinutes} min)` : ''}{p.onShift ? '' : ' · not scheduled'}</div>
              </div>
              <div role="img" aria-label={`${p.name}: ${p.committedMinutes} of ${p.limitMinutes} minutes`} className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                <div className={cn('h-full', p.status === 'OVER' ? 'bg-red-500' : p.status === 'FULL' ? 'bg-amber-400' : 'bg-emerald-600')} style={{ width: `${pct}%` }} />
              </div>
              <div className="text-xs">
                <span className="num font-semibold">{p.committedMinutes}</span>
                <span className="text-slate-500"> of {p.limitMinutes} min · </span>
                {p.status === 'OVER'
                  ? <span className="font-semibold text-red-700">{p.overMinutes} min over (overtime)</span>
                  : <span className={p.status === 'FULL' ? 'font-semibold text-amber-700' : 'font-semibold text-emerald-700'}>{p.freeMinutes} min free</span>}
                {p.freedMinutes > 0 && <span className="block text-slate-500">{p.freedMinutes} min freed by partial services and refusals</span>}
              </div>
            </li>
          );
        })}
      </ul>
      {(over.length > 0 || data.unassigned.jobs > 0) && (
        <div className="border-t border-line bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
          {data.unassigned.jobs > 0 && <p><strong>{data.unassigned.jobs}</strong> job{data.unassigned.jobs === 1 ? '' : 's'} ({data.unassigned.minutes} min) not assigned to anyone.</p>}
          {over.length > 0 && (
            <p>
              {over.map(p => p.name).join(', ')} {over.length === 1 ? 'is' : 'are'} over the shift.{' '}
              {roomy.length > 0
                ? <>Most spare time: {roomy.slice(0, 3).map(r => `${r.name} (${r.freeMinutes} min)`).join(', ')}. Use <strong>Balance rooms</strong> to move unstarted rooms, or hand one over with Assign.</>
                : 'Nobody on shift has time to spare, so this is overtime or extra help.'}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
