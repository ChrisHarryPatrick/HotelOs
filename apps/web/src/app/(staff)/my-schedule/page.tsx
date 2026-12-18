'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Shirt, Timer } from 'lucide-react';
import Link from 'next/link';
import { LIVE_QUERY } from '@/lib/live';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { cn } from '@/lib/utils';
import { Empty, ErrorBox, Loading, dayLabel, timeOf } from '@/components/staff/ui';

function addDays(day: string, n: number) { return new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10); }
const hrs = (m: number) => `${Math.round((m / 60) * 10) / 10}`;
function sundayOf(day: string) { return addDays(day, -new Date(day + 'T00:00:00Z').getUTCDay()); }

export default function MySchedulePage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const isTech = useAuthStore(s => s.user?.role === 'MAINTENANCE_EMPLOYEE');
  const [start, setStart] = useState<string | undefined>(undefined);

  const q = useQuery({ ...LIVE_QUERY,
    queryKey: ['hk-schedule', propertyId, isTech, start],
    queryFn: () => api.get(`/properties/${propertyId}/my/${isTech ? 'maintenance' : 'housekeeping'}/schedule`, { params: { start } }).then(r => r.data),
    enabled: !!propertyId,
  });
  const d = q.data;
  const weekStart: string | undefined = d?.start;
  const days = weekStart ? Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)) : [];
  const byDay = new Map<string, any>((d?.shifts ?? []).map((s: any) => [s.date.slice(0, 10), s]));
  const thisWeek = d ? sundayOf(d.today) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button disabled={!weekStart} onClick={() => weekStart && setStart(addDays(weekStart, -7))} className="rounded-lg p-2 text-slate-500 active:bg-slate-100 disabled:opacity-30" aria-label="Previous week"><ChevronLeft className="h-5 w-5" /></button>
        <div className="text-center">
          <div className="text-base font-semibold text-slate-900">{weekStart ? `${dayLabel(weekStart, { month: 'short', day: 'numeric' })} – ${dayLabel(addDays(weekStart, 6), { month: 'short', day: 'numeric' })}` : '…'}</div>
          {weekStart && weekStart !== thisWeek && <button onClick={() => setStart(undefined)} className="text-xs font-medium text-brand-600 underline">Back to this week</button>}
        </div>
        <button disabled={!weekStart} onClick={() => weekStart && setStart(addDays(weekStart, 7))} className="rounded-lg p-2 text-slate-500 active:bg-slate-100 disabled:opacity-30" aria-label="Next week"><ChevronRight className="h-5 w-5" /></button>
      </div>

      {q.isLoading && <Loading rows={7} />}
      {q.isError && !q.data && <ErrorBox message={errorMessage(q.error, 'Could not load your schedule.')} onRetry={() => q.refetch()} />}
      {d && (d.shifts.length === 0
        ? <Empty icon={<CalendarDays className="h-10 w-10" />} title="No shifts this week" hint="Your manager has not scheduled you for this week yet." />
        : null)}
      {d && (
        <div className="space-y-2">
          {weekStart && d.weeks?.[weekStart] && d.weeks[weekStart].workedMinutes > 0 && (
            <div className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-sm', d.weeks[weekStart].overtimeMinutes > 0 ? 'bg-orange-50 text-orange-800' : 'bg-white text-slate-600 ring-1 ring-slate-100')}>
              <Timer className="h-4 w-4" />
              <span>{hrs(d.weeks[weekStart].workedMinutes)} paid hours this week{d.lunchMinutes ? ` (${d.lunchMinutes} min unpaid lunch each day)` : ''}{d.weeks[weekStart].overtimeMinutes > 0 ? `, including ${hrs(d.weeks[weekStart].overtimeMinutes)} h of overtime` : ''}</span>
            </div>
          )}
          {days.map(day => {
            const s = byDay.get(day);
            const today = day === d.today;
            const content = (
              <div className={cn('flex items-center justify-between rounded-xl p-4 shadow-sm ring-1', s?.hours?.overtimeMinutes > 0 ? 'bg-orange-50' : 'bg-white', today ? 'ring-2 ring-brand-400' : s?.hours?.overtimeMinutes > 0 ? 'ring-orange-200' : 'ring-slate-100', !s && 'opacity-60')}>
                <div>
                  <div className="text-sm font-semibold text-slate-900">{dayLabel(day, { weekday: 'long' })}{today && <span className="ml-2 text-xs font-medium text-brand-600">Today</span>}</div>
                  <div className="text-xs text-slate-400">{dayLabel(day, { month: 'long', day: 'numeric' })}</div>
                </div>
                {s ? (
                  <div className="text-right text-sm font-medium text-slate-800">
                    {s.isLaundry && <span className="mr-2 inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700"><Shirt className="h-3 w-3" />Laundry</span>}
                    {timeOf(s.shiftStart)} – {timeOf(s.shiftEnd)}
                    {s.hours?.overtimeMinutes > 0 && <div className="mt-0.5"><span className="rounded-full bg-orange-500 px-2 py-0.5 text-xs font-semibold text-white">Overtime +{hrs(s.hours.overtimeMinutes)} h</span></div>}
                    {!isTech && <div className="text-xs font-normal text-brand-600">See rooms ›</div>}
                  </div>
                ) : <div className="text-sm text-slate-400">Off</div>}
              </div>
            );
            return s && !isTech ? <Link key={day} href={`/my-day?d=${day}`} className="block">{content}</Link> : <div key={day}>{content}</div>;
          })}
        </div>
      )}
    </div>
  );
}
