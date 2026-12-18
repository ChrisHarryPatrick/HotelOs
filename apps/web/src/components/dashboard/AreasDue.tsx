'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CalendarPlus, X } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { cn } from '@/lib/utils';

export interface AreaDue {
  id: string; name: string; category: string; estimatedMinutes: number; timesPerWeek: number | null;
  doneThisWeek: number; remainingThisWeek: number; lastCleanedAt: string | null;
  state: 'as_needed' | 'done_week' | 'scheduled' | 'ok' | 'due' | 'overdue';
  reason: string; mustBeToday: boolean;
  suggestion: { date: string; spareMinutes: number | null; fits: boolean; reason: string } | null;
  planned: { date: string; status: string; assignedTo: string | null }[];
}
export interface AreasDueData { today: string; weekStart: string; weekEnd: string; summary: { due: number; overdue: number }; areas: AreaDue[] }

export function useAreasDue(propertyId?: string | null) {
  return useQuery<AreasDueData>({
    queryKey: ['areas-due', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/areas/cleaning-due`).then(r => r.data),
    enabled: !!propertyId,
    refetchInterval: 60_000,
  });
}

export const dayName = (ymd: string, today?: string) => {
  if (today && ymd === today) return 'today';
  return new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
};

function useScheduleArea(propertyId?: string | null) {
  const qc = useQueryClient();
  const create = (a: AreaDue, date: string) => api.post(`/properties/${propertyId}/tasks`, {
    type: 'CLEANING_PUBLIC_AREA', title: `Clean ${a.name}`, priority: a.state === 'overdue' ? 'HIGH' : 'NORMAL',
    areaId: a.id, estimatedMinutes: a.estimatedMinutes, scheduledFor: `${date}T00:00:00.000Z`,
  }).then(r => r.data);
  const refresh = () => {
    for (const k of ['areas-due', 'dashboard-summary', 'tasks', 'employee-workload', 'areas']) qc.invalidateQueries({ queryKey: [k] });
  };
  return { create, refresh };
}

function DueRow({ a, today, propertyId }: { a: AreaDue; today: string; propertyId?: string | null }) {
  const { create, refresh } = useScheduleArea(propertyId);
  const s = a.suggestion;
  const mut = useMutation({
    mutationFn: () => create(a, s!.date),
    onSuccess: () => { toast.success(`${a.name} planned for ${dayName(s!.date, today)}`); refresh(); },
    onError: e => toast.error(errorMessage(e, `Could not plan ${a.name}.`)),
  });
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-slate-100 bg-white p-3">
      <span className={cn('h-2.5 w-2.5 flex-shrink-0 rounded-full', a.state === 'overdue' ? 'bg-red-500' : 'bg-amber-500')} aria-hidden />
      <div className="min-w-0 flex-1 basis-48">
        <div className="text-sm font-medium text-slate-800">{a.name}</div>
        <div className="text-xs text-slate-500">{a.reason}{a.timesPerWeek ? ` · ${a.doneThisWeek} of ${a.timesPerWeek} done this week` : ''}</div>
        <div className={cn('mt-0.5 text-xs', s ? (s.fits ? 'text-green-700' : 'text-amber-700') : 'text-slate-400')}>
          {s ? `${a.mustBeToday ? 'Must be today. ' : `Best day: ${dayName(s.date, today)}. `}${s.reason}${s.fits ? '' : ' (tight)'}` : 'Nobody is scheduled in the next few days, so there is no suggested day.'}
        </div>
      </div>
      {s ? (
        <button onClick={() => mut.mutate()} disabled={mut.isPending} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-60">
          <CalendarPlus className="h-3.5 w-3.5" />{mut.isPending ? 'Planning…' : `Plan for ${dayName(s.date, today)}`}
        </button>
      ) : <Link href="/employees" className="text-xs font-medium text-brand-600 underline">Schedule staff</Link>}
    </li>
  );
}

export const nextPlanned = (a: AreaDue, today: string) => a.planned.find(p => p.date >= today)?.date;

export function AreaPlanModal({ area, today, propertyId, onClose }: { area: AreaDue; today: string; propertyId?: string | null; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const due = area.state === 'due' || area.state === 'overdue';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={area.name} className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">{area.name}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <p className="mb-3 text-xs text-slate-500">{area.timesPerWeek ? `${area.doneThisWeek} of ${area.timesPerWeek} done this week` : 'Cleaned as needed'}</p>
        <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">Planned cleaning</h3>
        {area.planned.length === 0 ? <p className="text-sm text-slate-500">No date is planned.</p> : (
          <ul className="space-y-1.5">
            {area.planned.map((p, i) => (
              <li key={i} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                <span className="font-medium text-slate-800">{p.date === today ? 'Today' : dayName(p.date, today)}</span>
                <span className={cn('text-xs', p.date < today ? 'font-medium text-red-600' : 'text-slate-500')}>
                  {[p.date < today ? 'Not finished' : p.status === 'IN_PROGRESS' ? 'Being cleaned' : null, p.assignedTo ?? 'No one assigned yet'].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        )}
        {due && <ul className="mt-3"><DueRow a={area} today={today} propertyId={propertyId} /></ul>}
      </div>
    </div>
  );
}

export function AreasDuePanel({ data, propertyId }: { data?: AreasDueData; propertyId?: string | null }) {
  const due = (data?.areas ?? []).filter(a => a.state === 'due' || a.state === 'overdue');
  if (!data || due.length === 0) return null;
  return (
    <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-900">
        <AlertTriangle className="h-4 w-4" />{due.length} public area{due.length === 1 ? '' : 's'} need{due.length === 1 ? 's' : ''} cleaning
        <span className="text-xs font-normal text-amber-800/80">Suggested days are the ones with the most spare housekeeping time</span>
      </div>
      <ul className="space-y-2">{due.map(a => <DueRow key={a.id} a={a} today={data.today} propertyId={propertyId} />)}</ul>
    </div>
  );
}

const SNOOZE_MS = 3 * 3_600_000;
const key = (userId: string) => `hotelos_areas_due_${userId}`;

export function AreasDuePopup({ data, propertyId }: { data?: AreasDueData; propertyId?: string | null }) {
  const user = useAuthStore(s => s.user);
  const due = (data?.areas ?? []).filter(a => a.state === 'due' || a.state === 'overdue');
  const signature = due.map(a => a.id).sort().join(',');
  const [open, setOpen] = useState(false);
  const { create, refresh } = useScheduleArea(propertyId);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!user?.id || !signature) { setOpen(false); return; }
    try {
      const seen = JSON.parse(localStorage.getItem(key(user.id)) ?? 'null') as { signature: string; at: number } | null;
      // New areas since the last dismissal count as new news; otherwise wait out the snooze
      const newOnes = !seen || signature.split(',').some(id => !seen.signature.split(',').includes(id));
      setOpen(newOnes || Date.now() - seen.at > SNOOZE_MS);
    } catch { setOpen(true); }
  }, [user?.id, signature]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') dismiss(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function dismiss() {
    if (user?.id) { try { localStorage.setItem(key(user.id), JSON.stringify({ signature, at: Date.now() })); } catch { } }
    setOpen(false);
  }

  const planAll = useMutation({
    mutationFn: async () => {
      const results = await Promise.allSettled(due.filter(a => a.suggestion).map(a => create(a, a.suggestion!.date)));
      const failed = results.filter(r => r.status === 'rejected').length;
      return { ok: results.length - failed, failed };
    },
    onSuccess: ({ ok, failed }) => {
      refresh();
      if (failed) toast.error(`${ok} planned, but ${failed} could not be planned. They are still listed here.`);
      else { toast.success(`${ok} cleaning${ok === 1 ? '' : 's'} planned`); dismiss(); }
    },
  });

  if (!open || !data || due.length === 0) return null;
  const withDay = due.filter(a => a.suggestion).length;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={dismiss}>
      <div role="dialog" aria-modal="true" aria-labelledby="areas-due-title" className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="mb-1 flex items-center justify-between">
          <h2 id="areas-due-title" className="flex items-center gap-2 text-base font-semibold text-slate-900"><AlertTriangle className="h-5 w-5 text-amber-500" />Public areas to clean</h2>
          <button ref={closeRef} onClick={dismiss} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <p className="mb-3 text-xs text-slate-500">These are behind their weekly goal. Each suggested day is when housekeeping has the most spare time.</p>
        <ul className="space-y-2">{due.map(a => <DueRow key={a.id} a={a} today={data.today} propertyId={propertyId} />)}</ul>
        <div className="mt-4 flex gap-2">
          <button onClick={dismiss} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600 hover:bg-slate-50">Remind me later</button>
          {withDay > 1 && <button onClick={() => planAll.mutate()} disabled={planAll.isPending} className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">{planAll.isPending ? 'Planning…' : `Plan all ${withDay} on suggested days`}</button>}
        </div>
      </div>
    </div>
  );
}
