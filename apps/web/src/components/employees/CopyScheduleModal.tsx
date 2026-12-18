'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, X } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

type Choice = 'NEXT_WEEK' | 'WEEKS' | 'THIS_MONTH' | 'NEXT_MONTH';
const fmt = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function CopyScheduleModal({ propertyId, weekStart, weekEnd, department, onClose }: { propertyId: string; weekStart: string; weekEnd: string; department: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [choice, setChoice] = useState<Choice>('NEXT_WEEK');
  const [weeks, setWeeks] = useState(2);
  const [dept, setDept] = useState(['HOUSEKEEPING', 'MAINTENANCE'].includes(department) ? department : 'ALL');
  const [overwrite, setOverwrite] = useState(false);

  const body = (() => {
    const base = { sourceDate: weekStart, department: dept, overwrite };
    if (choice === 'NEXT_WEEK') return { ...base, mode: 'NEXT_WEEK' };
    if (choice === 'WEEKS') return { ...base, mode: 'WEEKS', weeks };
    const [y, m] = weekEnd.split('-').map(Number);
    const month = choice === 'THIS_MONTH' ? weekEnd.slice(0, 7) : `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
    return { ...base, mode: 'MONTH', month };
  })();

  const preview = useQuery({
    queryKey: ['copy-preview', propertyId, JSON.stringify(body)],
    queryFn: () => api.post(`/properties/${propertyId}/schedules/copy`, { ...body, dryRun: true }).then(r => r.data),
    retry: false, staleTime: 0, gcTime: 0,
  });
  const run = useMutation({
    mutationFn: () => api.post(`/properties/${propertyId}/schedules/copy`, body).then(r => r.data),
    onSuccess: (r: any) => {
      toast.success(`Copied ${r.shiftsToAdd + r.shiftsToReplace} shift${r.shiftsToAdd + r.shiftsToReplace === 1 ? '' : 's'} (${fmt(r.from)} to ${fmt(r.to)})`);
      for (const k of ['week-schedules', 'staffing-outlook', 'employees']) qc.invalidateQueries({ queryKey: [k] });
      onClose();
    },
    onError: e => toast.error(errorMessage(e, 'Could not copy the schedule.')),
  });

  const p = preview.data;
  const nothing = p && p.shiftsToAdd + p.shiftsToReplace === 0;
  const options: [Choice, string][] = [['NEXT_WEEK', 'Next week'], ['WEEKS', 'The next few weeks'], ['THIS_MONTH', 'Rest of this month'], ['NEXT_MONTH', 'All of next month']];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold text-slate-900"><Copy className="h-4 w-4 text-brand-500" />Copy this schedule forward</h2>
          <button onClick={onClose} aria-label="Close"><X className="h-4 w-4 text-slate-400" /></button>
        </div>
        <p className="text-sm text-slate-600">Repeats the week of <b>{fmt(weekStart)} to {fmt(weekEnd)}</b> day for day, at the same clock times.</p>

        <div className="grid grid-cols-2 gap-2">
          {options.map(([k, label]) => (
            <button key={k} onClick={() => setChoice(k)} className={cn('rounded-lg border px-3 py-2 text-left text-sm transition', choice === k ? 'border-brand-500 bg-brand-50 text-brand-700 ring-1 ring-brand-300' : 'border-slate-200 text-slate-600 hover:bg-slate-50')}>{label}</button>
          ))}
        </div>
        {choice === 'WEEKS' && (
          <div className="flex items-center gap-2 text-sm text-slate-600">
            Copy onto the next
            <select value={weeks} onChange={e => setWeeks(Number(e.target.value))} className="rounded-lg border border-slate-200 px-2 py-1">{[2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n}</option>)}</select>
            weeks
          </div>
        )}

        <div className="flex items-center gap-2 text-sm">
          <span className="text-slate-500">Who</span>
          <select value={dept} onChange={e => setDept(e.target.value)} className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5">
            <option value="ALL">Everyone</option><option value="HOUSEKEEPING">Housekeeping only</option><option value="MAINTENANCE">Maintenance only</option>
          </select>
        </div>
        <label className="flex items-start gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={overwrite} onChange={e => setOverwrite(e.target.checked)} className="mt-0.5" />
          <span>Replace shifts that are already there <span className="text-slate-400">(otherwise they are left alone)</span></span>
        </label>

        <div className={cn('rounded-lg p-3 text-sm', preview.isError ? 'bg-red-50 text-red-700' : nothing ? 'bg-amber-50 text-amber-800' : 'bg-slate-50 text-slate-700')} aria-live="polite">
          {preview.isFetching ? 'Checking…' : preview.isError ? errorMessage(preview.error, 'Nothing can be copied with these choices.') : p && (
            <>
              <div className="font-medium">{nothing ? 'Nothing new to copy.' : `${p.shiftsToAdd} shift${p.shiftsToAdd === 1 ? '' : 's'} will be added${p.shiftsToReplace ? ` and ${p.shiftsToReplace} replaced` : ''}.`}</div>
              <div className="mt-0.5 text-xs text-slate-500">{fmt(p.from)} to {fmt(p.to)}.{p.skippedBecauseOfLeave ? ` ${p.skippedBecauseOfLeave} skipped because the person has approved time off.` : ''}{p.skippedBecauseAlreadyScheduled ? ` ${p.skippedBecauseAlreadyScheduled} skipped because a shift is already there.` : ''}</div>
            </>
          )}
        </div>

        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600">Cancel</button>
          <button disabled={!p || !!nothing || run.isPending || preview.isFetching} onClick={() => run.mutate()} className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-medium text-white disabled:opacity-50">{run.isPending ? 'Copying…' : 'Copy schedule'}</button>
        </div>
      </div>
    </div>
  );
}
