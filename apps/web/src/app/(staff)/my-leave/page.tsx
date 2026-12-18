'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CalendarOff, Clock, Send } from 'lucide-react';
import { LIVE_QUERY } from '@/lib/live';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { cn } from '@/lib/utils';
import { Empty, ErrorBox, Loading, Pill, dayLabel } from '@/components/staff/ui';

const STATUS: Record<string, { text: string; style: string }> = {
  PENDING: { text: 'Waiting for approval', style: 'bg-amber-100 text-amber-800' },
  APPROVED: { text: 'Approved', style: 'bg-green-100 text-green-700' },
  DENIED: { text: 'Not approved', style: 'bg-red-100 text-red-700' },
  CANCELLED: { text: 'Cancelled', style: 'bg-slate-100 text-slate-500' },
};
const fld = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-3 text-base focus:outline-none focus:ring-2 focus:ring-brand-500';
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const t12 = (hhmm: string) => new Date(`2000-01-01T${hhmm}:00`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const short = (d: string) => dayLabel(d, { weekday: 'short', month: 'short', day: 'numeric' });

export default function MyLeavePage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const qc = useQueryClient();
  const base = `/properties/${propertyId}/my/leave`;
  const list = useQuery({ queryKey: ['my-leave', propertyId], queryFn: () => api.get(base).then(r => r.data), enabled: !!propertyId, ...LIVE_QUERY });

  const [open, setOpen] = useState(false);
  const [partDay, setPartDay] = useState(false);
  const [start, setStart] = useState(localToday());
  const [end, setEnd] = useState('');
  const [from, setFrom] = useState('09:00');
  const [to, setTo] = useState('12:00');
  const [reason, setReason] = useState('');

  const problem = !start ? 'Pick the first day.'
    : !partDay && end && end < start ? 'The last day cannot be before the first day.'
    : partDay && to <= from ? 'The end time has to be after the start time.'
    : reason.trim().length < 3 ? 'Add a short reason.' : '';

  const send = useMutation({
    mutationFn: () => api.post(base, { startDate: start, endDate: partDay ? undefined : end || undefined, allDay: !partDay, startTime: partDay ? from : undefined, endTime: partDay ? to : undefined, reason: reason.trim() }).then(r => r.data),
    onSuccess: () => { toast.success('Sent to your manager'); qc.invalidateQueries({ queryKey: ['my-leave'] }); setOpen(false); setReason(''); setEnd(''); },
    onError: e => toast.error(errorMessage(e, 'Could not send the request.')),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api.post(`${base}/${id}/cancel`).then(r => r.data),
    onSuccess: () => { toast.success('Request withdrawn'); qc.invalidateQueries({ queryKey: ['my-leave'] }); },
    onError: e => toast.error(errorMessage(e)),
  });

  const items: any[] = list.data ?? [];
  const today = localToday();
  const upcoming = items.filter(i => i.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = items.filter(i => i.endDate < today);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Time off</h1>
          <p className="text-sm text-slate-500">Ask for a day or a few hours off. Your manager approves it.</p>
        </div>
        {!open && <button onClick={() => setOpen(true)} className="flex-shrink-0 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white active:bg-brand-700">Ask for time off</button>}
      </div>

      {open && (
        <form className="space-y-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100" onSubmit={e => { e.preventDefault(); if (!problem && !send.isPending) send.mutate(); }}>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-sm font-medium">
            {[['Whole day(s)', false], ['Part of a day', true]].map(([label, v]) => (
              <button type="button" key={String(label)} onClick={() => setPartDay(v as boolean)} className={cn('rounded-md py-2', partDay === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}>{label}</button>
            ))}
          </div>
          <div className={cn('grid gap-3', partDay ? 'grid-cols-1' : 'grid-cols-2')}>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">{partDay ? 'Day' : 'First day'}</label>
              <input type="date" min={today} value={start} onChange={e => setStart(e.target.value)} className={fld} />
            </div>
            {!partDay && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Last day <span className="font-normal">(if more than one)</span></label>
                <input type="date" min={start || today} value={end} onChange={e => setEnd(e.target.value)} className={fld} />
              </div>
            )}
          </div>
          {partDay && (
            <div className="grid grid-cols-2 gap-3">
              <div><label className="mb-1 block text-xs font-medium text-slate-500">From</label><input type="time" value={from} onChange={e => setFrom(e.target.value)} className={fld} /></div>
              <div><label className="mb-1 block text-xs font-medium text-slate-500">Until</label><input type="time" value={to} onChange={e => setTo(e.target.value)} className={fld} /></div>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Reason</label>
            <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={300} placeholder="Doctor appointment, family event…" className={fld} />
          </div>
          {problem && reason.length + (end ? 1 : 0) > 0 && <p className="text-xs text-amber-700">{problem}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setOpen(false)} className="flex-1 rounded-lg border border-slate-200 py-3 text-sm font-medium text-slate-600">Cancel</button>
            <button type="submit" disabled={!!problem || send.isPending} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-brand-600 py-3 text-sm font-semibold text-white disabled:opacity-50"><Send className="h-4 w-4" />{send.isPending ? 'Sending…' : 'Send request'}</button>
          </div>
        </form>
      )}

      {list.isLoading && <Loading rows={2} />}
      {list.isError && !list.data && <ErrorBox message={errorMessage(list.error, 'Could not load your requests.')} onRetry={() => list.refetch()} />}
      {list.data && items.length === 0 && !open && <Empty icon={<CalendarOff className="h-10 w-10" />} title="No requests yet" hint="Tap “Ask for time off” when you need a day." />}

      {upcoming.length > 0 && <Section title="Coming up" items={upcoming} onCancel={id => cancel.mutate(id)} busy={cancel.isPending} />}
      {past.length > 0 && <Section title="Earlier" items={past} muted />}
    </div>
  );
}

function Section({ title, items, onCancel, busy, muted }: { title: string; items: any[]; onCancel?: (id: string) => void; busy?: boolean; muted?: boolean }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-slate-600">{title}</h2>
      <div className="space-y-2">
        {items.map(r => {
          const st = STATUS[r.status] ?? STATUS.CANCELLED;
          return (
            <div key={r.id} className={cn('rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100', muted && 'opacity-70')}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-900">{r.startDate === r.endDate ? short(r.startDate) : `${short(r.startDate)} to ${short(r.endDate)}`}</div>
                  <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><Clock className="h-3 w-3" />{r.allDay ? (r.days > 1 ? `${r.days} days` : 'Whole day') : `${t12(r.startTime)} to ${t12(r.endTime)}`}</div>
                </div>
                <Pill className={st.style}>{st.text}</Pill>
              </div>
              <p className="mt-2 text-sm text-slate-600">{r.reason}</p>
              {r.decisionNote && r.status !== 'PENDING' && (
                <p className={cn('mt-2 rounded-lg p-2 text-xs', r.status === 'DENIED' ? 'bg-red-50 text-red-800' : 'bg-slate-50 text-slate-600')}>
                  <span className="font-medium">{r.decidedBy ? `${r.decidedBy} wrote:` : 'Note:'}</span> {r.decisionNote}
                </p>
              )}
              {r.status === 'PENDING' && onCancel && <button disabled={busy} onClick={() => onCancel(r.id)} className="mt-3 text-sm font-medium text-slate-500 underline">Withdraw request</button>}
              {r.status === 'APPROVED' && onCancel && <p className="mt-2 text-xs text-slate-400">To change an approved day, ask your manager.</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
