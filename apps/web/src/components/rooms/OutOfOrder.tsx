'use client';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Ban, CalendarClock, X } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

export const fmtDay = (ymd: string) => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const diffDays = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
const REASONS = ['Water leak', 'Air conditioning', 'Plumbing', 'Electrical', 'Renovation', 'Carpet / flooring', 'Pests', 'Damage'];
const inputCls = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500';

export interface OutOfOrderItem { id: string | null; roomId: string; number: string; floor: string | null; startDate: string | null; endDate: string | null; days: number | null; daysLeft: number | null; reason: string | null; noRecord: boolean }

export function useOutOfOrderList(propertyId?: string | null) {
  return useQuery<OutOfOrderItem[]>({
    queryKey: ['out-of-order', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/rooms/out-of-order`).then(r => r.data),
    enabled: !!propertyId,
    refetchInterval: 60_000,
  });
}

function useRefresh() {
  const qc = useQueryClient();
  return () => { for (const k of ['out-of-order', 'room-ooo', 'floor-view', 'rooms', 'dashboard-summary', 'tasks', 'employee-workload']) qc.invalidateQueries({ queryKey: [k] }); };
}

export function OutOfOrderPanel({ room, propertyId }: { room: { id: string; number: string; status?: string }; propertyId: string }) {
  const refresh = useRefresh();
  const hist = useQuery({
    queryKey: ['room-ooo', propertyId, room.id],
    queryFn: () => api.get(`/properties/${propertyId}/rooms/${room.id}/out-of-order`).then(r => r.data),
  });
  const [mode, setMode] = useState<'view' | 'take' | 'change'>('view');
  const [confirmReturn, setConfirmReturn] = useState(false);
  const current = hist.data?.current;
  const noRecord = !!hist.data?.noRecord;

  const back = useMutation({
    mutationFn: () => api.post(`/properties/${propertyId}/rooms/${room.id}/out-of-order/return`).then(r => r.data),
    onSuccess: () => { toast.success(`Room ${room.number} is back in service. It needs a clean first.`); setConfirmReturn(false); refresh(); },
    onError: e => toast.error(errorMessage(e, 'Could not return the room to service.')),
  });

  if (hist.isLoading) return <div className="h-14 animate-pulse rounded-lg bg-slate-100" />;
  if (hist.isError) return <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errorMessage(hist.error, 'Could not load out-of-order details.')} <button className="underline" onClick={() => hist.refetch()}>Try again</button></div>;

  if (mode !== 'view') return <OutOfOrderForm room={room} propertyId={propertyId} current={mode === 'change' ? current : null} onDone={() => { setMode('view'); refresh(); }} onCancel={() => setMode('view')} />;

  if (noRecord) {
    return (
      <div className="rounded-lg border border-fuchsia-300 bg-fuchsia-50 p-3">
        <div className="flex items-start gap-2">
          <Ban className="mt-0.5 h-4 w-4 flex-shrink-0 text-fuchsia-700" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-fuchsia-900">Out of order</div>
            <div className="text-xs text-fuchsia-800">No return date or reason has been recorded for this room.</div>
          </div>
        </div>
        {confirmReturn ? (
          <div className="mt-3 rounded-lg bg-white p-2.5 text-sm" role="alert">
            <p className="text-slate-700">Bring room {room.number} back into service now? It will show as dirty vacant until it is cleaned.</p>
            <div className="mt-2 flex gap-2">
              <button onClick={() => setConfirmReturn(false)} className="flex-1 rounded-lg border border-slate-200 py-1.5 text-slate-600">Keep it out</button>
              <button disabled={back.isPending} onClick={() => back.mutate()} className="flex-1 rounded-lg bg-brand-600 py-1.5 font-medium text-white disabled:opacity-60">{back.isPending ? 'Returning…' : 'Return to service'}</button>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex gap-2">
            <button onClick={() => setMode('take')} className="flex-1 rounded-lg border border-fuchsia-300 bg-white py-1.5 text-sm font-medium text-fuchsia-800 hover:bg-fuchsia-100">Set days and reason</button>
            <button onClick={() => setConfirmReturn(true)} className="flex-1 rounded-lg bg-fuchsia-700 py-1.5 text-sm font-medium text-white hover:bg-fuchsia-800">Return to service</button>
          </div>
        )}
      </div>
    );
  }

  if (current) {
    return (
      <div className="rounded-lg border border-fuchsia-300 bg-fuchsia-50 p-3">
        <div className="flex items-start gap-2">
          <Ban className="mt-0.5 h-4 w-4 flex-shrink-0 text-fuchsia-700" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-fuchsia-900">Out of order until {fmtDay(current.endDate)}</div>
            <div className="text-xs text-fuchsia-800">{current.daysLeft === 1 ? 'Back in service tomorrow' : `${current.daysLeft} days left`} of {current.days} · since {fmtDay(current.startDate)}</div>
            <div className="mt-1 text-sm text-slate-700">Reason: {current.reason}</div>
            {current.createdBy && <div className="text-xs text-slate-400">Set by {current.createdBy}</div>}
          </div>
        </div>
        {confirmReturn ? (
          <div className="mt-3 rounded-lg bg-white p-2.5 text-sm" role="alert">
            <p className="text-slate-700">Bring room {room.number} back now, before {fmtDay(current.endDate)}? It will show as dirty vacant until it is cleaned.</p>
            <div className="mt-2 flex gap-2">
              <button onClick={() => setConfirmReturn(false)} className="flex-1 rounded-lg border border-slate-200 py-1.5 text-slate-600">Keep it out</button>
              <button disabled={back.isPending} onClick={() => back.mutate()} className="flex-1 rounded-lg bg-brand-600 py-1.5 font-medium text-white disabled:opacity-60">{back.isPending ? 'Returning…' : 'Return to service'}</button>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex gap-2">
            <button onClick={() => setMode('change')} className="flex-1 rounded-lg border border-fuchsia-300 bg-white py-1.5 text-sm font-medium text-fuchsia-800 hover:bg-fuchsia-100">Change days or reason</button>
            <button onClick={() => setConfirmReturn(true)} className="flex-1 rounded-lg bg-fuchsia-700 py-1.5 text-sm font-medium text-white hover:bg-fuchsia-800">Return to service</button>
          </div>
        )}
      </div>
    );
  }

  const past = (hist.data?.past ?? []) as any[];
  return (
    <div>
      <button onClick={() => setMode('take')} className="flex w-full items-center justify-center gap-2 rounded-lg border border-fuchsia-300 bg-white py-2 text-sm font-medium text-fuchsia-800 hover:bg-fuchsia-50">
        <Ban className="h-4 w-4" /> Take room {room.number} out of order
      </button>
      {past.length > 0 && (
        <details className="mt-2 text-xs text-slate-500">
          <summary className="cursor-pointer select-none">Earlier out-of-order periods ({past.length})</summary>
          <ul className="mt-1 space-y-1">
            {past.slice(0, 8).map(p => (
              <li key={p.id} className="rounded bg-slate-50 p-1.5">
                <span className="font-medium text-slate-700">{fmtDay(p.startDate)} – {fmtDay(p.endDate)}</span> · {p.days} day{p.days === 1 ? '' : 's'} · {p.reason}
                <span className="text-slate-400"> · {p.endedBy === 'MANUAL' ? `returned early${p.returnedBy ? ` by ${p.returnedBy}` : ''}` : 'returned on schedule'}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function OutOfOrderForm({ room, propertyId, current, onDone, onCancel }: {
  room: { id: string; number: string }; propertyId: string; current?: any | null; onDone: () => void; onCancel: () => void;
}) {
  const today = localToday();
  const start = current?.startDate ?? today;
  const [days, setDays] = useState<string>(current ? String(current.days) : '3');
  const [returnDate, setReturnDate] = useState<string>(current ? current.endDate : addDays(today, 3));
  const [edited, setEdited] = useState<'days' | 'date'>('days');
  const [reason, setReason] = useState<string>(current?.reason ?? '');
  const [overlap, setOverlap] = useState<{ message: string; conflicts: { arrives: string; departs: string }[] } | null>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  useEffect(() => { firstRef.current?.focus(); }, []);

  const n = Number(days);
  const daysOk = Number.isInteger(n) && n >= 1 && n <= 365;
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(returnDate) && returnDate > (current ? today : start) && diffDays(today, returnDate) <= 365;
  const periodOk = edited === 'days' ? daysOk : dateOk;
  const reasonOk = reason.trim().length >= 3 && reason.trim().length <= 300;
  const unchanged = !!current && current.reason === reason.trim() && current.endDate === (edited === 'days' ? addDays(start, n) : returnDate);

  const setDaysSynced = (v: string) => { setDays(v); setEdited('days'); const x = Number(v); if (Number.isInteger(x) && x >= 1 && x <= 365) setReturnDate(addDays(start, x)); };
  const setDateSynced = (v: string) => { setReturnDate(v); setEdited('date'); if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v > start) setDays(String(diffDays(start, v))); };

  const save = useMutation({
    mutationFn: (acknowledge: boolean) => {
      const period = edited === 'days' ? { days: n } : { returnDate };
      return current
        ? api.patch(`/properties/${propertyId}/rooms/${room.id}/out-of-order`, { ...period, reason: reason.trim(), acknowledgeReservations: acknowledge || undefined }).then(r => r.data)
        : api.post(`/properties/${propertyId}/rooms/${room.id}/out-of-order`, { ...period, reason: reason.trim(), acknowledgeReservations: acknowledge || undefined }).then(r => r.data);
    },
    onSuccess: (d: any) => { toast.success(current ? `Room ${room.number} updated` : `Room ${room.number} is out of order until ${fmtDay(d.endDate)}${d.cancelledTasks ? `. ${d.cancelledTasks} cleaning task${d.cancelledTasks === 1 ? '' : 's'} withdrawn.` : ''}`); onDone(); },
    onError: (e: any) => {
      const body = e?.response?.data;
      if (e?.response?.status === 409 && body?.code === 'RESERVATIONS_OVERLAP') setOverlap({ message: body.message, conflicts: body.conflicts ?? [] });
      else toast.error(errorMessage(e, 'Could not save.'));
    },
  });

  return (
    <form className="space-y-3 rounded-lg border border-fuchsia-300 bg-fuchsia-50/50 p-3" onSubmit={e => { e.preventDefault(); if (periodOk && reasonOk && !unchanged && !save.isPending) save.mutate(false); }}>
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-fuchsia-900"><CalendarClock className="h-4 w-4" />{current ? `Change out of order, room ${room.number}` : `Take room ${room.number} out of order`}</h3>
        <button type="button" onClick={onCancel} aria-label="Cancel"><X className="h-4 w-4 text-slate-400" /></button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor="ooo-days">For how many days</label>
          <input id="ooo-days" ref={firstRef} type="number" min={1} max={365} value={days} onChange={e => setDaysSynced(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor="ooo-date">Back in service on</label>
          <input id="ooo-date" type="date" min={addDays(current ? today : start, 1)} value={returnDate} onChange={e => setDateSynced(e.target.value)} className={inputCls} />
        </div>
      </div>
      <p className={cn('text-xs', periodOk ? 'text-fuchsia-900' : 'text-amber-700')} aria-live="polite">
        {periodOk ? (edited === 'days' ? `Out of order ${n} day${n === 1 ? '' : 's'}, back in service ${fmtDay(addDays(start, n))}.` : `Out of order until ${fmtDay(returnDate)}, back in service that day.`) : 'Enter 1 to 365 days, or a day after today.'}
      </p>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor="ooo-reason">Reason *</label>
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          {REASONS.map(r => <button key={r} type="button" onClick={() => setReason(r)} className={cn('rounded-full border px-2 py-0.5 text-xs', reason === r ? 'border-fuchsia-400 bg-fuchsia-100 text-fuchsia-900' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50')}>{r}</button>)}
        </div>
        <textarea id="ooo-reason" value={reason} onChange={e => setReason(e.target.value)} rows={2} maxLength={300} placeholder="What is wrong, or what is being done" className={inputCls} />
      </div>
      {!current && <p className="text-xs text-slate-500">Cleaning for this room that has not started will be withdrawn, and the room will not be planned for housekeeping until it is back.</p>}

      {overlap && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-900" role="alert">
          <p>{overlap.message}</p>
          {overlap.conflicts.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{overlap.conflicts.map((c, i) => <li key={i}>Arrives {fmtDay(c.arrives)}, leaves {fmtDay(c.departs)}</li>)}</ul>}
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setOverlap(null)} className="flex-1 rounded-lg border border-amber-300 bg-white py-1.5">Go back</button>
            <button type="button" disabled={save.isPending} onClick={() => save.mutate(true)} className="flex-1 rounded-lg bg-fuchsia-700 py-1.5 font-medium text-white disabled:opacity-60">{save.isPending ? 'Saving…' : 'Continue anyway'}</button>
          </div>
        </div>
      )}
      {!overlap && (
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="flex-1 rounded-lg border border-slate-200 bg-white py-2 text-sm text-slate-600">Cancel</button>
          <button type="submit" disabled={!periodOk || !reasonOk || unchanged || save.isPending} className="flex-1 rounded-lg bg-fuchsia-700 py-2 text-sm font-medium text-white hover:bg-fuchsia-800 disabled:opacity-50">{save.isPending ? 'Saving…' : current ? 'Save changes' : 'Take out of order'}</button>
        </div>
      )}
    </form>
  );
}

export function RoomOutOfOrderModal({ room, propertyId, onClose }: { room: { id: string; number: string }; propertyId: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Room ${room.number} out of order`} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Room {room.number}</h2>
          <button onClick={onClose} aria-label="Close"><X className="h-4 w-4 text-slate-400" /></button>
        </div>
        <OutOfOrderPanel room={room} propertyId={propertyId} />
      </div>
    </div>
  );
}
