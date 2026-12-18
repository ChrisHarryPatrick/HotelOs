'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, TrendingUp, UserPlus } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { cn } from '@/lib/utils';

const STYLE: Record<string, { bar: string; dot: string; chip: string; label: string }> = {
  short: { bar: 'border-red-300 bg-red-50', dot: 'bg-red-500', chip: 'bg-red-600 text-white', label: 'Needs more' },
  tight: { bar: 'border-amber-300 bg-amber-50', dot: 'bg-amber-400', chip: 'bg-amber-500 text-white', label: 'Tight' },
  ok: { bar: 'border-slate-200 bg-white', dot: 'bg-green-400', chip: 'bg-green-100 text-green-700', label: 'Covered' },
  over: { bar: 'border-sky-200 bg-sky-50', dot: 'bg-sky-400', chip: 'bg-sky-100 text-sky-700', label: 'Extra' },
  unknown: { bar: 'border-dashed border-slate-200 bg-white', dot: 'bg-slate-200', chip: 'bg-slate-100 text-slate-500', label: 'No data' },
};
const mdy = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function StaffingOutlook() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['staffing-outlook', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/staffing/outlook`).then(r => r.data),
    enabled: !!propertyId, refetchInterval: 120_000,
  });
  const o = q.data;
  const days: any[] = o?.days ?? [];
  const selected = days.find(d => d.date === open) ?? days.find(d => d.status === 'short') ?? days.find(d => d.status === 'tight') ?? null;
  const flagged = days.filter(d => d.status === 'short' || d.status === 'tight').length;
  const sel = selected ? STYLE[selected.status] ?? STYLE.unknown : STYLE.unknown;

  return (
    <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-5">
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2"><TrendingUp className="w-4 h-4 text-brand-500" />Staffing outlook · next 14 days</h2>
        <Link href="/employees" className="ml-auto text-xs font-medium text-brand-600 hover:underline">Edit schedule</Link>
      </div>
      {q.isError && <p className="text-sm text-red-600">{errorMessage(q.error, 'Could not load the outlook.')} <button className="underline" onClick={() => q.refetch()}>Try again</button></p>}
      {q.isLoading && <div className="h-28 animate-pulse rounded-lg bg-slate-100" />}
      {o && (
        <>
          <p className={cn('mb-3 flex items-start gap-1.5 text-sm', flagged ? 'text-amber-800' : 'text-slate-600')}>
            {flagged ? <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-500" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-500" />}{o.headline}
          </p>
          <div className="grid grid-cols-7 gap-1.5" role="list">
            {days.map(d => {
              const st = STYLE[d.status] ?? STYLE.unknown;
              return (
                <button key={d.date} role="listitem" onClick={() => setOpen(d.date)} aria-pressed={selected?.date === d.date} title={d.reasons[0]}
                  className={cn('rounded-lg border p-1.5 text-center transition hover:shadow-sm', st.bar, selected?.date === d.date && 'ring-2 ring-brand-400')}>
                  <div className="text-[10px] font-medium uppercase text-slate-500">{d.weekday.slice(0, 3)}</div>
                  <div className="text-xs font-semibold text-slate-800">{mdy(d.date).replace(/^\w+ /, '')}</div>
                  <div className="mt-1 text-[11px] text-slate-600">{d.needed === null ? '–' : `${d.scheduled}/${d.needed}`}{d.needed !== null && d.confidence !== 'high' && <span className="text-slate-400" title="Partly estimated"> ~</span>}</div>
                  <div className={cn('mx-auto mt-1 h-1.5 w-full rounded-full', st.dot)} />
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400">Each box shows housekeepers scheduled / suggested. A ~ means part of the day is estimated, not yet on the guest list. Tap a day for the reasons.</p>

          {selected && (
            <div className={cn('mt-3 rounded-lg border p-3 text-sm', sel.bar)}>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-slate-900">{selected.weekday}, {mdy(selected.date)}</span>
                <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', sel.chip)}>{sel.label}</span>
                {selected.expectedHours !== null && <span className="ml-auto text-xs text-slate-500">about {selected.expectedHours} cleaning hours</span>}
              </div>
              {selected.expectedHours !== null && (
                <div className="mt-2">
                  <div className="flex h-2.5 overflow-hidden rounded-full bg-white/70 ring-1 ring-slate-200" role="img" aria-label={`${selected.knownHours ?? 0} hours from guests on the list and ${selected.estimatedHours} hours estimated`}>
                    <div className="bg-brand-500" style={{ width: `${Math.round(((selected.knownHours ?? 0) / Math.max(0.1, selected.expectedHours)) * 100)}%` }} />
                    <div className="bg-brand-200" style={{ width: `${Math.round((selected.estimatedHours / Math.max(0.1, selected.expectedHours)) * 100)}%` }} />
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 text-[11px] text-slate-500">
                    <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-brand-500" />Guests already on the list: {selected.knownHours ?? 0} h</span>
                    <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-brand-200" />Estimated from history: {selected.estimatedHours} h</span>
                    <span className="ml-auto">Confidence: {selected.confidence}</span>
                  </div>
                </div>
              )}
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-slate-700">{selected.reasons.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul>
              {selected.availableToAdd?.length > 0 && selected.status !== 'ok' && selected.status !== 'over' && (
                <p className="mt-2 flex items-start gap-1.5 text-slate-700"><UserPlus className="mt-0.5 h-4 w-4 flex-shrink-0 text-brand-500" /><span><b>Could be added:</b> {selected.availableToAdd.join(', ')} <span className="text-slate-400">(not scheduled and not on time off)</span></span></p>
              )}
              {selected.leaveWouldCauseShortage && <p className="mt-2 text-amber-800">Approving the time off waiting for this day would leave you short. <Link href="/time-off" className="font-medium underline">Review time off</Link></p>}
            </div>
          )}

          {o.model && (
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              <b>How days beyond the guest list are estimated:</b> {o.model.method === 'guest-list' ? 'there are not enough finished days of cleaning to test a method yet, so later days assume work similar to what the current guest list shows' : `using ${o.model.label}, which has been the most accurate method over the past ${o.model.testedDays} days (off by about ${o.model.errorPct}%)`}. It re-checks itself every time you open this page and gets more reliable as more days of cleaning are recorded.
            </p>
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
            Based on {o.sources.reservationsThrough ? `guests arriving through ${mdy(o.sources.reservationsThrough)} and everyone already in-house` : 'no guest list loaded'}{o.sources.lastGuestListUpload ? `, the guest list uploaded ${new Date(o.sources.lastGuestListUpload).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}, and the last {o.sources.historyDays} days of cleaning{o.sources.trendPct !== null && o.sources.trendPct !== undefined ? ` (trend ${o.sources.trendPct > 0 ? '+' : ''}${o.sources.trendPct}%)` : ''}. Upload a fresh guest list on Import Reservations to sharpen the later days.
          </p>
        </>
      )}
    </div>
  );
}
